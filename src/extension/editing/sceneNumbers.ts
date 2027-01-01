import * as vscode from 'vscode';
import {
  isValidSceneNumber,
  sceneAt,
  sceneNumbers,
  sceneNumberState,
  scenesNumbered,
  setSceneNumber,
  type NumberingResult,
  type SceneNumberChange,
  type SceneNumbering,
  type SceneNumberState,
} from '../../core';
import { currentScriptEditor, givenFile } from '../currentScript';
import type { DocumentCache } from '../documentCache';

export const SCENE_NUMBER_COMMANDS = {
  menu: 'fountainScreenplayStudio.scenes.numbers',
  number: 'fountainScreenplayStudio.scenes.number',
  renumber: 'fountainScreenplayStudio.scenes.renumber',
  removeNumbers: 'fountainScreenplayStudio.scenes.removeNumbers',
  change: 'fountainScreenplayStudio.scenes.changeNumber',
  remove: 'fountainScreenplayStudio.scenes.removeNumber',
} as const;

/** The script the commands work on: the one given, the current one (brought to the front), or the side views' one. */
export type ScriptDocument = () => vscode.TextDocument | undefined;

export function openFountainFirst(): undefined {
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to use this command.'));
  return undefined;
}

export async function documentFor(arg: unknown, fallback: ScriptDocument): Promise<vscode.TextDocument | undefined> {
  let doc: vscode.TextDocument | undefined;
  const uri = typeof arg === 'string' ? vscode.Uri.parse(arg) : givenFile(arg);
  if (uri) doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString()) ?? (await vscode.workspace.openTextDocument(uri));
  else doc = (await currentScriptEditor())?.document ?? fallback();
  return doc?.languageId === 'fountain' ? doc : undefined;
}

/** The cursor line in the document, when an editor shows it. */
export function cursorLine(doc: vscode.TextDocument): number | undefined {
  const editor = vscode.window.activeTextEditor?.document === doc ? vscode.window.activeTextEditor : vscode.window.visibleTextEditors.find((e) => e.document === doc);
  return editor?.selection.active.line;
}

async function apply(doc: vscode.TextDocument, result: NumberingResult): Promise<boolean> {
  const edit = new vscode.WorkspaceEdit();
  for (const e of result.edits) edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.newText);
  return vscode.workspace.applyEdit(edit);
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** The first numbers of a list, "12A, 30A, 41…". */
function examples(changes: readonly SceneNumberChange[]): string {
  const shown = changes.slice(0, 3).map((c) => c.to ?? '');
  return shown.join(', ') + (changes.length > 3 ? '…' : '');
}

const changedNumbers = (r: NumberingResult): SceneNumberChange[] => r.changes.filter((c) => c.from !== null && c.to !== null);
const addedNumbers = (r: NumberingResult): SceneNumberChange[] => r.changes.filter((c) => c.from === null);

function doneMessage(mode: SceneNumbering, r: NumberingResult): string {
  if (mode === 'remove') return plural(r.count, vscode.l10n.t('1 scene number removed.'), vscode.l10n.t('{0} scene numbers removed.', r.count));
  const added = addedNumbers(r).length;
  const changed = changedNumbers(r).length;
  const parts: string[] = [];
  if (added > 0) parts.push(plural(added, vscode.l10n.t('1 scene numbered.'), vscode.l10n.t('{0} scenes numbered.', added)));
  if (changed > 0) parts.push(plural(changed, vscode.l10n.t('1 scene number changed.'), vscode.l10n.t('{0} scene numbers changed.', changed)));
  return parts.join(' ');
}

function nothingMessage(mode: SceneNumbering): string {
  if (mode === 'number') return vscode.l10n.t('Every scene already has a number.');
  if (mode === 'renumber') return vscode.l10n.t('The scenes are already numbered 1, 2, 3…');
  return vscode.l10n.t('No scene has a number.');
}

/** Final Draft asks before renumbering a numbered script: production uses those numbers. */
async function confirmRenumber(changed: number): Promise<boolean> {
  const yes = vscode.l10n.t('Renumber');
  const answer = await vscode.window.showWarningMessage(
    plural(changed, vscode.l10n.t('Renumber all scenes? 1 scene number will change.'), vscode.l10n.t('Renumber all scenes? {0} scene numbers will change.', changed)),
    {
      modal: true,
      detail: vscode.l10n.t('Once a script is in production, schedules and call sheets use its scene numbers. "Complete and fix the numbers" keeps them: new scenes then take a letter (12A).'),
    },
    yes,
  );
  return answer === yes;
}

interface NumberingOptions {
  /** The writer has already agreed to renumber (tests, scripts). */
  readonly confirmed?: boolean;
}

/** Numbers, renumbers or removes the numbers of the whole script; returns how many scenes changed. */
async function runNumbering(cache: DocumentCache, scriptDocument: ScriptDocument, mode: SceneNumbering, arg?: unknown): Promise<number> {
  const options: NumberingOptions = typeof arg === 'object' && arg !== null && !(arg instanceof vscode.Uri) ? (arg as NumberingOptions) : {};
  const doc = await documentFor(arg instanceof vscode.Uri ? arg : undefined, scriptDocument);
  if (!doc) return openFountainFirst() ?? 0;
  const result = sceneNumbers(doc.getText(), cache.get(doc), mode);
  if (result.scenes === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('This script has no scene heading.'));
    return 0;
  }
  if (result.count === 0) {
    void vscode.window.showInformationMessage(nothingMessage(mode));
    return 0;
  }
  const changed = changedNumbers(result).length;
  if (mode === 'renumber' && changed > 0 && options.confirmed !== true && !(await confirmRenumber(changed))) return 0;
  // The text may have changed while the question was open.
  const fresh = mode === 'renumber' && options.confirmed !== true ? sceneNumbers(doc.getText(), cache.get(doc), mode) : result;
  if (!(await apply(doc, fresh))) return 0;
  void vscode.window.showInformationMessage(doneMessage(mode, fresh));
  return fresh.count;
}

/** "54 scenes · 4 without a number · 2 with a number already used". */
function summary(s: SceneNumberState): string {
  const scenes = plural(s.scenes, vscode.l10n.t('1 scene'), vscode.l10n.t('{0} scenes', s.scenes));
  if (s.numbered === 0) return plural(s.scenes, vscode.l10n.t('1 scene, not numbered'), vscode.l10n.t('{0} scenes, none numbered', s.scenes));
  const parts = [scenes];
  if (s.missing > 0) parts.push(vscode.l10n.t('{0} without a number', s.missing));
  if (s.repeats > 0) parts.push(vscode.l10n.t('{0} with a number already used', s.repeats));
  if (s.backwards > 0) parts.push(vscode.l10n.t('{0} out of order', s.backwards));
  if (parts.length === 1) parts.push(vscode.l10n.t('all numbered'));
  return parts.join(' · ');
}

function completeDetail(r: NumberingResult, s: SceneNumberState): string {
  const added = addedNumbers(r);
  const renamed = changedNumbers(r);
  const parts: string[] = [];
  if (added.length > 0) parts.push(plural(added.length, vscode.l10n.t('Numbers 1 scene ({0}).', examples(added)), vscode.l10n.t('Numbers {0} scenes ({1}).', added.length, examples(added))));
  if (renamed.length > 0) {
    parts.push(
      plural(
        renamed.length,
        vscode.l10n.t('Gives a new number to 1 scene whose number was already used ({0}).', examples(renamed)),
        vscode.l10n.t('Gives a new number to {0} scenes whose number was already used ({1}).', renamed.length, examples(renamed)),
      ),
    );
  }
  const kept = s.numbered - renamed.length;
  if (kept > 0) parts.push(plural(kept, vscode.l10n.t('The other one keeps its number.'), vscode.l10n.t('The other {0} keep their numbers.', kept)));
  return parts.join(' ');
}

function renumberDetail(r: NumberingResult): string {
  const changed = changedNumbers(r).length;
  const added = addedNumbers(r).length;
  const parts: string[] = [];
  if (changed > 0) parts.push(plural(changed, vscode.l10n.t('1 number changes.'), vscode.l10n.t('{0} numbers change.', changed)));
  if (added > 0) parts.push(plural(added, vscode.l10n.t('1 scene gets a number.'), vscode.l10n.t('{0} scenes get a number.', added)));
  return parts.join(' ');
}

interface MenuItem extends vscode.QuickPickItem {
  readonly run?: () => Promise<unknown>;
}

/**
 * The one entry point: shows the state of the script's numbers and, for each thing that
 * can be done, what it would change, then does what the writer picks.
 */
async function showMenu(cache: DocumentCache, scriptDocument: ScriptDocument, arg?: unknown): Promise<void> {
  const doc = await documentFor(arg, scriptDocument);
  if (!doc) return openFountainFirst();
  const script = cache.get(doc);
  const source = doc.getText();
  const state = sceneNumberState(script);
  if (state.scenes === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('This script has no scene heading.'));
    return;
  }
  const whole = (mode: SceneNumbering) => (): Promise<number> => runNumbering(cache, scriptDocument, mode, doc.uri);
  const items: MenuItem[] = [];
  if (state.numbered === 0) {
    items.push({
      label: plural(state.scenes, vscode.l10n.t('Give the scene the number 1'), vscode.l10n.t('Number all scenes 1 to {0}', state.scenes)),
      detail: vscode.l10n.t('Writes each number at the end of its scene heading (#1#), where Final Draft and the other Fountain apps find it.'),
      run: whole('number'),
    });
  } else {
    const complete = sceneNumbers(source, script, 'number');
    if (complete.count > 0) items.push({ label: vscode.l10n.t('Complete and fix the numbers'), detail: completeDetail(complete, state), run: whole('number') });
    const renumber = sceneNumbers(source, script, 'renumber');
    if (renumber.count > 0) {
      items.push({ label: plural(state.scenes, vscode.l10n.t('Give the scene the number 1'), vscode.l10n.t('Renumber all scenes 1 to {0}', state.scenes)), detail: renumberDetail(renumber), run: whole('renumber') });
    }
    items.push({
      label: vscode.l10n.t('Remove all scene numbers'),
      detail: plural(state.numbered, vscode.l10n.t('Takes out 1 number.'), vscode.l10n.t('Takes out {0} numbers.', state.numbered)),
      run: whole('remove'),
    });
  }
  const line = cursorLine(doc);
  const scene = line === undefined ? undefined : sceneAt(script, line);
  if (scene) {
    const own = scene.heading.sceneNumber?.text;
    items.push({ label: vscode.l10n.t('This scene: {0}', scene.text), kind: vscode.QuickPickItemKind.Separator });
    items.push({
      label: vscode.l10n.t('Change its number…'),
      description: own ? vscode.l10n.t('now {0}', own) : vscode.l10n.t('no number yet'),
      run: () => changeNumber(cache, scriptDocument, doc.uri, scene.heading.range.start.line),
    });
    if (own) items.push({ label: vscode.l10n.t('Remove its number'), run: () => removeNumber(cache, scriptDocument, doc.uri, scene.heading.range.start.line) });
  }
  const picked = await vscode.window.showQuickPick(items, { title: vscode.l10n.t('Scene Numbers'), placeHolder: summary(state) });
  await picked?.run?.();
}

/** The scene a command is about: (uri, line) from a lightbulb, a scene of the Scenes view, or the cursor's. */
async function targetScene(cache: DocumentCache, scriptDocument: ScriptDocument, arg: unknown, line: unknown): Promise<{ doc: vscode.TextDocument; line: number } | undefined> {
  const node = arg as { kind?: unknown; scene?: { line?: unknown } } | undefined;
  if (node && typeof node === 'object' && node.kind === 'scene' && typeof node.scene?.line === 'number') {
    const doc = scriptDocument();
    return doc ? { doc, line: node.scene.line } : undefined;
  }
  const doc = await documentFor(arg, scriptDocument);
  if (!doc) return undefined;
  const at = typeof line === 'number' ? line : cursorLine(doc);
  if (at === undefined || !sceneAt(cache.get(doc), at)) {
    void vscode.window.showInformationMessage(vscode.l10n.t('Put the cursor in a scene to change its number.'));
    return undefined;
  }
  return { doc, line: at };
}

/**
 * Asks for the number of one scene (filled with its own, or with the one "Complete and fix"
 * would give it), as Final Draft's Edit Scene Number does: an empty box takes the number out.
 * `value` skips the question. Returns the number written, or undefined.
 */
async function changeNumber(cache: DocumentCache, scriptDocument: ScriptDocument, arg?: unknown, line?: unknown, value?: unknown): Promise<string | undefined> {
  const target = await targetScene(cache, scriptDocument, arg, line);
  if (!target) return undefined;
  const { doc } = target;
  const script = cache.get(doc);
  const scene = sceneAt(script, target.line)!;
  const own = scene.heading.sceneNumber?.text ?? '';
  let answer: string | undefined = typeof value === 'string' ? value : undefined;
  if (answer === undefined) {
    const initial = own && !scene.repeat ? own : scene.suggested;
    answer = await vscode.window.showInputBox({
      title: vscode.l10n.t('Scene number: {0}', scene.text),
      prompt: own
        ? scene.repeat
          ? vscode.l10n.t('Now {0}, which an earlier scene already has. Leave empty to take the number out.', own)
          : vscode.l10n.t('Now {0}. Leave empty to take the number out.', own)
        : vscode.l10n.t('This scene has no number yet.'),
      value: initial,
      valueSelection: [0, initial.length],
      validateInput: (v) => {
        const n = v.trim();
        if (!n) return null;
        if (!isValidSceneNumber(n)) return vscode.l10n.t('A scene number can only hold letters, digits, "." and "-".');
        const other = scenesNumbered(script, n, scene.index)[0];
        if (other) return { message: vscode.l10n.t('The scene at line {0} already has this number: {1}', other.line + 1, other.heading), severity: vscode.InputBoxValidationSeverity.Warning };
        return null;
      },
    });
  }
  if (answer === undefined) return undefined;
  // The text may have changed while the box was open: find the scene again.
  const fresh = cache.get(doc);
  const now = sceneAt(fresh, scene.heading.range.start.line);
  if (!now) return undefined;
  const result = setSceneNumber(doc.getText(), fresh, now.index, answer);
  if (result.count > 0) await apply(doc, result);
  return answer.trim();
}

async function removeNumber(cache: DocumentCache, scriptDocument: ScriptDocument, arg?: unknown, line?: unknown): Promise<boolean> {
  const target = await targetScene(cache, scriptDocument, arg, line);
  if (!target) return false;
  const script = cache.get(target.doc);
  const scene = sceneAt(script, target.line)!;
  const result = setSceneNumber(target.doc.getText(), script, scene.index, null);
  return result.count > 0 && apply(target.doc, result);
}

/** On a scene heading, the lightbulb offers to change its number and opens the Scene Numbers menu. */
export class SceneNumberCodeActionProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.RefactorRewrite];

  constructor(private readonly cache: DocumentCache) {}

  provideCodeActions(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    if (context.only && !context.only.intersects(vscode.CodeActionKind.RefactorRewrite)) return [];
    const line = range.start.line;
    const onHeading = this.cache.get(document).elements.some((e) => e.kind === 'sceneHeading' && e.range.start.line <= line && line <= e.range.end.line);
    if (!onHeading) return [];
    const change = new vscode.CodeAction(vscode.l10n.t('Change Scene Number…'), vscode.CodeActionKind.RefactorRewrite);
    change.command = { command: SCENE_NUMBER_COMMANDS.change, title: change.title, arguments: [document.uri, line] };
    const menu = new vscode.CodeAction(vscode.l10n.t('Scene Numbers…'), vscode.CodeActionKind.RefactorRewrite);
    menu.command = { command: SCENE_NUMBER_COMMANDS.menu, title: menu.title, arguments: [document.uri] };
    return [change, menu];
  }
}

export function registerSceneNumberFeatures(cache: DocumentCache, scriptDocument: ScriptDocument, selector: vscode.DocumentSelector): vscode.Disposable[] {
  const r = vscode.commands.registerCommand;
  return [
    r(SCENE_NUMBER_COMMANDS.menu, (arg?: unknown) => showMenu(cache, scriptDocument, arg)),
    r(SCENE_NUMBER_COMMANDS.number, (arg?: unknown) => runNumbering(cache, scriptDocument, 'number', arg)),
    r(SCENE_NUMBER_COMMANDS.renumber, (arg?: unknown) => runNumbering(cache, scriptDocument, 'renumber', arg)),
    r(SCENE_NUMBER_COMMANDS.removeNumbers, (arg?: unknown) => runNumbering(cache, scriptDocument, 'remove', arg)),
    r(SCENE_NUMBER_COMMANDS.change, (arg?: unknown, line?: unknown, value?: unknown) => changeNumber(cache, scriptDocument, arg, line, value)),
    r(SCENE_NUMBER_COMMANDS.remove, (arg?: unknown, line?: unknown) => removeNumber(cache, scriptDocument, arg, line)),
    vscode.languages.registerCodeActionsProvider(selector, new SceneNumberCodeActionProvider(cache), { providedCodeActionKinds: SceneNumberCodeActionProvider.kinds }),
  ];
}
