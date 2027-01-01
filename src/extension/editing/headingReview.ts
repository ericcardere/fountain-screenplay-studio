import * as vscode from 'vscode';
import {
  canFixEverywhere,
  fixEverywhere,
  fixHeading,
  reviewHeadings,
  TIMES_OF_DAY,
  type HeadingProblem,
  type HeadingProblemKind,
  type HeadingReviewOptions,
  type HeadingStop,
  type OffsetEdit,
  type TimeSuggestion,
} from '../../core';
import { lintSettings, locale, suggestionLists } from '../config';
import type { DocumentCache } from '../documentCache';
import { cursorLine, documentFor, openFountainFirst, SCENE_NUMBER_COMMANDS, type ScriptDocument } from './sceneNumbers';

export const REVIEW_HEADINGS_COMMAND = 'fountainScreenplayStudio.scenes.reviewHeadings';

interface Item extends vscode.QuickPickItem {
  readonly run?: () => Promise<void>;
  /** The check whose fix the item's button makes in every heading. */
  readonly everywhere?: string;
}

export function reviewOptions(): HeadingReviewOptions {
  return { config: lintSettings().config, locale: locale(), offeredTimes: suggestionLists().timesOfDay ?? TIMES_OF_DAY[locale()] };
}

export function kindLabel(kind: HeadingProblemKind): string {
  switch (kind) {
    case 'typo':
      return vscode.l10n.t('Typo in INT / EXT');
    case 'blankLines':
      return vscode.l10n.t('Blank lines');
    case 'prefix':
      return vscode.l10n.t('INT. / EXT.');
    case 'capitals':
      return vscode.l10n.t('Capitals');
    case 'separator':
      return vscode.l10n.t('Between place and time');
    case 'time':
      return vscode.l10n.t('Time of day');
    case 'place':
      return vscode.l10n.t('Place');
    case 'number':
      return vscode.l10n.t('Scene number');
  }
}

export function reasonText(s: TimeSuggestion): string {
  const atLine = (): string => vscode.l10n.t('as in the scene at line {0}', (s.line ?? 0) + 1);
  switch (s.reason) {
    case 'previous':
      return s.adjacent ? vscode.l10n.t('as in the previous scene') : atLine();
    case 'next':
      return s.adjacent ? vscode.l10n.t('as in the next scene') : atLine();
    case 'used':
      return s.count === 1 ? vscode.l10n.t('used in 1 scene') : vscode.l10n.t('used in {0} scenes', s.count ?? 0);
    default:
      return '';
  }
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** Asks for a time of day among all those offered, or typed. */
function askTime(problem: HeadingProblem, heading: string): Promise<string | undefined> {
  const suggestions = problem.time?.suggestions ?? [];
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<vscode.QuickPickItem & { time: string }>();
    qp.title = vscode.l10n.t('Time of day: {0}', heading);
    qp.placeholder = vscode.l10n.t('Choose a time of day or type one.');
    qp.ignoreFocusOut = true;
    const fixed = suggestions.map((s) => ({ label: s.time, description: reasonText(s), time: s.time }));
    qp.items = fixed;
    qp.onDidChangeValue((value) => {
      const typed = value.trim().toUpperCase();
      const exists = typed === '' || suggestions.some((s) => s.time.toUpperCase() === typed);
      qp.items = exists ? fixed : [{ label: typed, description: vscode.l10n.t('your own time of day'), time: typed, alwaysShow: true }, ...fixed];
    });
    let answer: string | undefined;
    qp.onDidAccept(() => {
      answer = qp.selectedItems[0]?.time;
      qp.hide();
    });
    qp.onDidHide(() => {
      qp.dispose();
      resolve(answer);
    });
    qp.show();
  });
}

/**
 * One review: a list at the top of the window for the heading under review, highlighted in
 * the editor. Each fix is made when picked; the list follows the text, typed changes included.
 */
class Review {
  private readonly qp = vscode.window.createQuickPick<Item>();
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.rangeHighlightForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Full,
  });
  private readonly disposables: vscode.Disposable[] = [];
  private readonly options = reviewOptions();
  private stops: HeadingStop[] = [];
  private version = -1;
  private renderedVersion = -1;
  private ordinal = 0;
  /** Every heading, not only those with a problem. */
  private all = false;
  /** Another question is open: hiding the list then does not end the review. */
  private asking = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private finish!: () => void;
  readonly done = new Promise<void>((resolve) => (this.finish = resolve));

  private readonly previousButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('arrow-left'), tooltip: vscode.l10n.t('Previous heading') };
  private readonly nextButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('arrow-right'), tooltip: vscode.l10n.t('Next heading') };
  private readonly allButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('list-flat'), tooltip: vscode.l10n.t('Go through every scene heading') };
  private readonly problemsButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('filter'), tooltip: vscode.l10n.t('Go through the headings with a problem only') };
  private readonly everywhereButton = (n: number): vscode.QuickInputButton => ({
    iconPath: new vscode.ThemeIcon('replace-all'),
    tooltip: vscode.l10n.t('Do this in the {0} headings that need it', n),
  });

  constructor(
    private readonly cache: DocumentCache,
    private readonly doc: vscode.TextDocument,
    start: HeadingStop,
  ) {
    this.ordinal = start.ordinal;
    this.qp.ignoreFocusOut = true;
    this.qp.matchOnDescription = true;
    this.disposables.push(
      this.qp.onDidAccept(() => void this.run(this.qp.activeItems[0])),
      this.qp.onDidTriggerButton((b) => this.onButton(b)),
      this.qp.onDidTriggerItemButton((e) => void this.fixEverywhere(e.item)),
      this.qp.onDidHide(() => {
        if (!this.asking) this.end();
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document !== this.doc || this.asking) return;
        clearTimeout(this.timer);
        // The writer typed in the script: the list follows, the cursor stays where they type.
        this.timer = setTimeout(() => {
          if (this.doc.version !== this.renderedVersion) this.render(false);
        }, 150);
      }),
      vscode.workspace.onDidCloseTextDocument((d) => {
        if (d === this.doc) this.qp.hide();
      }),
    );
  }

  /** The stops of the current text. */
  private refresh(): HeadingStop[] {
    if (this.doc.version !== this.version) {
      this.stops = reviewHeadings(this.doc.getText(), this.options, this.cache.get(this.doc));
      this.version = this.doc.version;
    }
    return this.stops;
  }

  private withProblems(): HeadingStop[] {
    return this.refresh().filter((s) => s.problems.length > 0);
  }

  /** The stops the arrows go through. */
  private route(): HeadingStop[] {
    return this.all ? this.refresh() : this.withProblems();
  }

  private neighbour(step: 1 | -1): HeadingStop | undefined {
    const route = this.route();
    if (route.length === 0) return undefined;
    const after = step === 1 ? route.find((s) => s.ordinal > this.ordinal) : [...route].reverse().find((s) => s.ordinal < this.ordinal);
    const wrapped = after ?? (step === 1 ? route[0] : route[route.length - 1]);
    return wrapped?.ordinal === this.ordinal ? undefined : wrapped;
  }

  private go(stop: HeadingStop | undefined): void {
    if (!stop) return;
    this.ordinal = stop.ordinal;
    this.render();
  }

  show(): void {
    this.render();
    if (!this.ended) this.qp.show();
  }

  /** Fills the list for the heading under review. `move` takes the editor there: not when the text only changed. */
  private render(move = true): void {
    const stops = this.refresh();
    const stop = stops[Math.min(this.ordinal, stops.length - 1)];
    if (!stop) return this.end();
    this.ordinal = stop.ordinal;
    this.renderedVersion = this.doc.version;
    if (move) void this.reveal(stop);
    else this.mark(stop);

    const route = this.route();
    const at = route.findIndex((s) => s.ordinal === stop.ordinal);
    this.qp.title = stop.text;
    this.qp.step = at >= 0 ? at + 1 : undefined;
    this.qp.totalSteps = at >= 0 ? route.length : undefined;
    const where = stop.scene === null ? vscode.l10n.t('Not read as a scene heading') : vscode.l10n.t('Scene {0} of {1}', stop.scene, stops.filter((s) => s.scene !== null).length);
    const count = stop.problems.length;
    const problems = count === 0 ? vscode.l10n.t('no problem') : plural(count, vscode.l10n.t('1 problem'), vscode.l10n.t('{0} problems', count));
    this.qp.placeholder = `${where} · ${problems}`;
    this.qp.buttons = [this.previousButton, this.nextButton, this.all ? this.problemsButton : this.allButton];
    this.qp.value = '';

    const items = this.items(stop);
    this.qp.items = items;
    const first = count === 0 ? items.find((i) => i.label.startsWith('$(arrow-right)')) : items.find((i) => i.run && i.kind !== vscode.QuickPickItemKind.Separator);
    if (first) this.qp.activeItems = [first];
  }

  private items(stop: HeadingStop): Item[] {
    const items: Item[] = [];
    const source = this.doc.getText();
    if (stop.problems.filter((p) => p.certain).length > 1) {
      const fixed = fixHeading(source, stop.ordinal, this.options);
      if (fixed.count > 0) items.push({ label: `$(check-all) ${vscode.l10n.t('Fix everything certain')}`, description: fixed.heading, run: () => this.apply(fixed.edits) });
    }
    for (const problem of stop.problems) {
      items.push({ label: kindLabel(problem.kind), kind: vscode.QuickPickItemKind.Separator });
      if (problem.kind === 'time') {
        items.push(...this.timeItems(stop, problem));
        continue;
      }
      if (problem.fixes.length === 0) items.push({ label: problem.message });
      const everywhere = canFixEverywhere(problem.ruleId) ? this.withProblems().flatMap((s) => s.problems).filter((p) => p.ruleId === problem.ruleId).length : 0;
      problem.fixes.forEach((fix, i) => {
        items.push({
          label: fix.title,
          ...(fix.result && fix.result !== stop.text ? { description: fix.result } : {}),
          ...(i === 0 ? { detail: problem.message } : {}),
          ...(fix.preferred && everywhere > 1 ? { buttons: [this.everywhereButton(everywhere)], everywhere: problem.ruleId } : {}),
          run: () => this.apply(fix.edits),
        });
      });
    }
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: `$(edit) ${vscode.l10n.t('Edit the line…')}`, run: () => this.editLine(stop) });
    const heading = stop.scene === null ? undefined : this.cache.get(this.doc).elements.find((e) => e.kind === 'sceneHeading' && e.range.start.line === stop.line);
    if (heading?.kind === 'sceneHeading') {
      const own = heading.sceneNumber?.text;
      items.push({
        label: `$(symbol-numeric) ${vscode.l10n.t('Change the scene number…')}`,
        description: own ? vscode.l10n.t('now {0}', own) : vscode.l10n.t('no number yet'),
        run: () => this.ask(async () => void (await vscode.commands.executeCommand(SCENE_NUMBER_COMMANDS.change, this.doc.uri, stop.line))),
      });
    }
    const next = this.neighbour(1);
    const previous = this.neighbour(-1);
    if (next || previous) items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    if (next) items.push({ label: `$(arrow-right) ${vscode.l10n.t('Next heading')}`, description: next.text, run: async () => this.go(next) });
    if (previous) items.push({ label: `$(arrow-left) ${vscode.l10n.t('Previous heading')}`, description: previous.text, run: async () => this.go(previous) });
    return items;
  }

  /** The nearest scenes' times and the most used ones, then the whole list. */
  private timeItems(stop: HeadingStop, problem: HeadingProblem): Item[] {
    const near = problem.fixes.filter((f) => f.suggestion?.reason === 'previous' || f.suggestion?.reason === 'next');
    const used = problem.fixes.filter((f) => f.suggestion?.reason === 'used').slice(0, Math.max(1, 3 - near.length));
    const shown = [...near, ...used];
    const items: Item[] = shown.map((fix, i) => ({
      label: vscode.l10n.t('Add "{0}"', fix.title),
      ...(fix.suggestion ? { description: reasonText(fix.suggestion) } : {}),
      ...(i === 0 ? { detail: problem.message } : {}),
      run: () => this.apply(fix.edits),
    }));
    items.push({
      label: vscode.l10n.t('Another time of day…'),
      ...(shown.length === 0 ? { detail: problem.message } : {}),
      run: () =>
        this.ask(async () => {
          const time = await askTime(problem, stop.text);
          // The text may have changed while the question was open: the place is read again.
          const at = this.unchanged(stop)?.problems.find((p) => p.kind === 'time')?.time;
          if (time && at) await this.apply([{ start: at.at.offset, end: at.at.offset, newText: at.separator + time }], true);
        }),
    });
    return items;
  }

  private async run(item: Item | undefined): Promise<void> {
    await item?.run?.();
  }

  private onButton(button: vscode.QuickInputButton): void {
    if (button === this.previousButton) this.go(this.neighbour(-1));
    else if (button === this.nextButton) this.go(this.neighbour(1));
    else {
      this.all = button === this.allButton;
      this.render();
    }
  }

  /** Opens another question; the list comes back after it, unless nothing is left to review. */
  private async ask(question: () => Promise<void>): Promise<void> {
    this.asking = true;
    try {
      await question();
    } finally {
      this.asking = false;
    }
    if (this.doc.isClosed) return this.end();
    this.afterChange();
    if (!this.ended) this.qp.show();
  }

  /** The heading of `stop` in the current text, if it still reads the same. */
  private unchanged(stop: HeadingStop): HeadingStop | undefined {
    const now = this.refresh()[stop.ordinal];
    return now && now.text === stop.text ? now : undefined;
  }

  private async apply(edits: readonly OffsetEdit[], inQuestion = false): Promise<void> {
    if (edits.length === 0) return;
    const edit = new vscode.WorkspaceEdit();
    for (const e of edits) edit.replace(this.doc.uri, new vscode.Range(this.doc.positionAt(e.start), this.doc.positionAt(e.end)), e.newText);
    if (!(await vscode.workspace.applyEdit(edit))) return;
    if (!inQuestion) this.afterChange();
  }

  /** Once the heading has no problem left, goes on to the next one that has. */
  private afterChange(): void {
    const stop = this.refresh()[this.ordinal];
    if (!this.all && stop && stop.problems.length === 0) {
      const next = this.neighbour(1);
      if (!next) {
        this.end();
        void vscode.window.showInformationMessage(vscode.l10n.t('No problem left in the scene headings.'));
        return;
      }
      this.ordinal = next.ordinal;
    }
    this.render();
  }

  private async editLine(stop: HeadingStop): Promise<void> {
    await this.ask(async () => {
      const answer = await vscode.window.showInputBox({ title: vscode.l10n.t('Edit the line'), value: stop.text, valueSelection: [stop.text.length, stop.text.length] });
      const now = this.unchanged(stop);
      if (answer === undefined || answer === stop.text || this.doc.isClosed || !now) return;
      const line = this.doc.lineAt(now.line);
      const start = line.firstNonWhitespaceCharacterIndex;
      const end = line.text.trimEnd().length;
      await this.apply([{ start: this.doc.offsetAt(line.range.start) + start, end: this.doc.offsetAt(line.range.start) + Math.max(start, end), newText: answer.trim() }], true);
    });
  }

  private async fixEverywhere(item: Item): Promise<void> {
    const ruleId = item.everywhere;
    if (!ruleId) return;
    const result = fixEverywhere(this.doc.getText(), ruleId, this.options);
    if (result.count === 0) return;
    const version = this.doc.version;
    await this.ask(async () => {
      const yes = vscode.l10n.t('Fix {0} Headings', result.count);
      const answer = await vscode.window.showWarningMessage(
        vscode.l10n.t('Make this fix in {0} scene headings?', result.count),
        { modal: true, detail: item.label },
        yes,
      );
      // The edits were worked out from the text before the question: not if it changed since.
      if (answer === yes && !this.doc.isClosed && this.doc.version === version) await this.apply(result.edits, true);
    });
  }

  /** Shows the heading in the lower part of the editor (the list covers the top) and highlights it. */
  private async reveal(stop: HeadingStop): Promise<void> {
    const editor =
      vscode.window.visibleTextEditors.find((e) => e.document === this.doc) ?? (await vscode.window.showTextDocument(this.doc, { preserveFocus: true, preview: false }));
    if (this.ended) return;
    const at = new vscode.Position(stop.line, 0);
    editor.selection = new vscode.Selection(at, at);
    const visible = editor.visibleRanges[0];
    const height = visible ? visible.end.line - visible.start.line : 30;
    const top = Math.max(0, stop.line - Math.floor(height * 0.6));
    editor.revealRange(new vscode.Range(top, 0, top, 0), vscode.TextEditorRevealType.AtTop);
    this.mark(stop);
  }

  /** Highlights the heading, without moving the cursor or the view. */
  private mark(stop: HeadingStop): void {
    const at = new vscode.Position(stop.line, 0);
    for (const editor of vscode.window.visibleTextEditors) if (editor.document === this.doc) editor.setDecorations(this.highlight, [new vscode.Range(at, at)]);
  }

  private ended = false;

  end(): void {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
    this.highlight.dispose();
    this.qp.dispose();
    if (current === this) current = undefined;
    this.finish();
  }
}

let current: Review | undefined;

/**
 * Starts the review at the heading of `line` (from the lightbulb), else at the first heading with
 * a problem from the cursor on. Resolves when the review closes.
 */
async function reviewHeadingsCommand(cache: DocumentCache, scriptDocument: ScriptDocument, arg?: unknown, line?: unknown): Promise<void> {
  const doc = await documentFor(arg, scriptDocument);
  if (!doc) return openFountainFirst();
  const stops = reviewHeadings(doc.getText(), reviewOptions(), cache.get(doc));
  if (stops.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('This script has no scene heading.'));
    return;
  }
  const withProblems = stops.filter((s) => s.problems.length > 0);
  if (withProblems.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('No problem found in the scene headings.'));
    return;
  }
  // From the lightbulb: that heading, problem or not. Otherwise: the next one with a problem.
  const asked = typeof line === 'number' ? stops.find((s) => s.line === line) : undefined;
  const from = typeof line === 'number' ? line : cursorLine(doc);
  const start = asked ?? withProblems.find((s) => from === undefined || s.line >= from) ?? withProblems[0]!;
  current?.end();
  current = new Review(cache, doc, start);
  current.show();
  await current.done;
}

/** On a scene heading, or a line that looks like one, the lightbulb offers to review the headings from there. */
export class HeadingReviewCodeActionProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.RefactorRewrite];

  constructor(private readonly cache: DocumentCache) {}

  provideCodeActions(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    if (context.only && !context.only.intersects(vscode.CodeActionKind.RefactorRewrite)) return [];
    const line = range.start.line;
    const onHeading =
      this.cache.get(document).elements.some((e) => e.kind === 'sceneHeading' && e.range.start.line <= line && line <= e.range.end.line) ||
      vscode.languages.getDiagnostics(document.uri).some((d) => (d.code === 'scene-heading-spacing' || d.code === 'scene-heading-typo') && d.range.start.line === line);
    if (!onHeading) return [];
    const action = new vscode.CodeAction(vscode.l10n.t('Review Scene Headings…'), vscode.CodeActionKind.RefactorRewrite);
    action.command = { command: REVIEW_HEADINGS_COMMAND, title: action.title, arguments: [document.uri, line] };
    return [action];
  }
}

export function registerHeadingReview(cache: DocumentCache, scriptDocument: ScriptDocument, selector: vscode.DocumentSelector): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand(REVIEW_HEADINGS_COMMAND, (arg?: unknown, line?: unknown) => reviewHeadingsCommand(cache, scriptDocument, arg, line)),
    vscode.languages.registerCodeActionsProvider(selector, new HeadingReviewCodeActionProvider(cache), { providedCodeActionKinds: HeadingReviewCodeActionProvider.kinds }),
    { dispose: () => current?.end() },
  ];
}
