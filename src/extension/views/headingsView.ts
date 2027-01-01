/**
 * The "Scene Headings" side view: the review of scene headings as a list beside the script.
 * Each heading with a problem (or every heading, when asked) opens on its problems, and each
 * problem on its fixes; a fix is made when clicked, never on its own. The list follows the
 * script as it changes.
 */

import * as vscode from 'vscode';
import { canFixEverywhere, fixEverywhere, fixHeading, reviewHeadings, type HeadingFix, type HeadingProblem, type HeadingStop, type OffsetEdit } from '../../core';
import type { DocumentCache } from '../documentCache';
import { kindLabel, reasonText, REVIEW_HEADINGS_COMMAND, reviewOptions } from '../editing/headingReview';
import { GO_TO_COMMAND, type ScriptModel } from './scriptViews';

export const HEADINGS_VIEW = 'fountainScreenplayStudio.headings';
export const HEADING_COMMANDS = {
  apply: 'fountainScreenplayStudio.headings.apply',
  everywhere: 'fountainScreenplayStudio.headings.fixEverywhere',
  review: 'fountainScreenplayStudio.headings.reviewFrom',
  showAll: 'fountainScreenplayStudio.headings.showAll',
  showProblems: 'fountainScreenplayStudio.headings.showProblems',
} as const;
const SHOW_ALL_KEY = 'fountainScreenplayStudio.headingsShowAll';

/** Every node knows the script it was listed from: a click never acts on another one. */
export type HeadingNode = { readonly uri: string } & (
  | { readonly kind: 'stop'; readonly stop: HeadingStop }
  | { readonly kind: 'fixAll'; readonly stop: HeadingStop }
  | { readonly kind: 'problem'; readonly stop: HeadingStop; readonly problem: HeadingProblem }
  | { readonly kind: 'fix'; readonly stop: HeadingStop; readonly problem: HeadingProblem; readonly fix: HeadingFix; readonly everywhere: number }
  | { readonly kind: 'otherTime'; readonly stop: HeadingStop }
);

/** Suggested times of day shown under a missing time: the nearest scenes', then the most used. */
const SHOWN_TIMES = 3;

export class HeadingsProvider implements vscode.TreeDataProvider<HeadingNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private cached: { uri: string; version: number; stops: HeadingStop[] } | undefined;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  /** Says when the list is empty, and why. */
  onMessage: (message: string | undefined) => void = () => undefined;

  constructor(
    private readonly model: ScriptModel,
    private readonly cache: DocumentCache,
    private readonly state: vscode.Memento,
  ) {
    this.disposables.push(model.onDidChange(() => this.changed.fire()));
    void vscode.commands.executeCommand('setContext', SHOW_ALL_KEY, this.showAll);
  }

  get showAll(): boolean {
    return this.state.get<boolean>(SHOW_ALL_KEY, false);
  }

  async setShowAll(all: boolean): Promise<void> {
    await this.state.update(SHOW_ALL_KEY, all);
    await vscode.commands.executeCommand('setContext', SHOW_ALL_KEY, all);
    this.changed.fire();
  }

  /** The stops of the script as it is now, computed once per version. */
  stops(): HeadingStop[] {
    const doc = this.model.document;
    if (!doc) return [];
    const uri = doc.uri.toString();
    if (this.cached?.uri !== uri || this.cached.version !== doc.version) {
      this.cached = { uri, version: doc.version, stops: reviewHeadings(doc.getText(), reviewOptions(), this.cache.get(doc)) };
    }
    return this.cached.stops;
  }

  getChildren(node?: HeadingNode): HeadingNode[] {
    if (!node) {
      const stops = this.stops();
      const shown = this.showAll ? stops : stops.filter((s) => s.problems.length > 0);
      this.onMessage(
        !this.model.document
          ? undefined
          : stops.length === 0
            ? vscode.l10n.t('This script has no scene heading.')
            : shown.length === 0
              ? vscode.l10n.t('No problem found in the scene headings.')
              : undefined,
      );
      const uri = this.model.document?.uri.toString() ?? '';
      return shown.map((stop) => ({ uri, kind: 'stop', stop }));
    }
    const { uri } = node;
    if (node.kind === 'stop') {
      const out: HeadingNode[] = [];
      // The heading once fixed is not shown: working it out reads the whole script again, for
      // each heading, at every change (seconds on a long script). It is done when clicked.
      if (node.stop.problems.filter((p) => p.certain).length > 1) out.push({ uri, kind: 'fixAll', stop: node.stop });
      for (const problem of node.stop.problems) out.push({ uri, kind: 'problem', stop: node.stop, problem });
      return out;
    }
    if (node.kind === 'problem') {
      const { stop, problem } = node;
      const everywhere = canFixEverywhere(problem.ruleId)
        ? this.stops()
            .flatMap((s) => s.problems)
            .filter((p) => p.ruleId === problem.ruleId).length
        : 0;
      if (problem.kind === 'time') {
        const near = problem.fixes.filter((f) => f.suggestion?.reason === 'previous' || f.suggestion?.reason === 'next');
        const used = problem.fixes.filter((f) => f.suggestion?.reason === 'used');
        const shown = [...near, ...used].slice(0, SHOWN_TIMES);
        return [...shown.map((fix): HeadingNode => ({ uri, kind: 'fix', stop, problem, fix, everywhere: 0 })), { uri, kind: 'otherTime', stop }];
      }
      return problem.fixes.map((fix) => ({ uri, kind: 'fix', stop, problem, fix, everywhere: fix.preferred ? everywhere : 0 }));
    }
    return [];
  }

  getTreeItem(node: HeadingNode): vscode.TreeItem {
    const uri = node.uri;
    const key = `${uri}#${node.stop.ordinal}:${node.stop.text}`;
    switch (node.kind) {
      case 'stop': {
        const { stop } = node;
        const count = stop.problems.length;
        const t = new vscode.TreeItem(stop.text || ' ', count ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
        t.id = key;
        const where = stop.scene === null ? vscode.l10n.t('not read as a scene heading') : vscode.l10n.t('scene {0}', stop.scene);
        const problems = count === 0 ? '' : count === 1 ? ` · ${vscode.l10n.t('1 problem')}` : ` · ${vscode.l10n.t('{0} problems', count)}`;
        t.description = where + problems;
        t.iconPath = new vscode.ThemeIcon(stop.scene === null ? 'warning' : count ? 'info' : 'pass');
        t.contextValue = 'headingStop';
        t.command = { command: GO_TO_COMMAND, title: '', arguments: [uri, stop.line] };
        return t;
      }
      case 'fixAll': {
        const t = new vscode.TreeItem(vscode.l10n.t('Fix everything certain'));
        t.id = `${key}/all`;
        t.iconPath = new vscode.ThemeIcon('check-all');
        t.command = { command: HEADING_COMMANDS.apply, title: '', arguments: [node] };
        return t;
      }
      case 'problem': {
        const t = new vscode.TreeItem(kindLabel(node.problem.kind), vscode.TreeItemCollapsibleState.Expanded);
        t.id = `${key}/${node.problem.ruleId}`;
        t.description = node.problem.message;
        t.tooltip = node.problem.message;
        t.iconPath = new vscode.ThemeIcon('circle-small');
        return t;
      }
      case 'fix': {
        const { fix } = node;
        const time = node.problem.kind === 'time';
        const t = new vscode.TreeItem(time ? vscode.l10n.t('Add "{0}"', fix.title) : fix.title);
        t.id = `${key}/${node.problem.ruleId}/${fix.title}`;
        if (time && fix.suggestion) t.description = reasonText(fix.suggestion);
        else if (fix.result && fix.result !== node.stop.text) t.description = fix.result;
        t.tooltip = fix.result ?? fix.title;
        t.iconPath = new vscode.ThemeIcon(fix.preferred ? 'lightbulb' : 'lightbulb-autofix');
        if (node.everywhere > 1) t.contextValue = 'headingFixEverywhere';
        t.command = { command: HEADING_COMMANDS.apply, title: '', arguments: [node] };
        return t;
      }
      case 'otherTime': {
        const t = new vscode.TreeItem(vscode.l10n.t('Another time of day…'));
        t.id = `${key}/otherTime`;
        t.iconPath = new vscode.ThemeIcon('edit');
        t.command = { command: HEADING_COMMANDS.review, title: '', arguments: [node] };
        return t;
      }
    }
  }

  /** The node's script, if the views still show it. */
  private documentOf(node: HeadingNode): vscode.TextDocument | undefined {
    const doc = this.model.document;
    return doc && doc.uri.toString() === node.uri ? doc : undefined;
  }

  /** The node's heading in the current text, if it still reads the same. */
  private current(node: HeadingNode): HeadingStop | undefined {
    if (!this.documentOf(node)) return undefined;
    const now = this.stops()[node.stop.ordinal];
    return now && now.text === node.stop.text ? now : undefined;
  }

  /** Makes the fix of a node, found again in the current text (it may have changed since the list was drawn). */
  async apply(node: HeadingNode): Promise<boolean> {
    const doc = this.documentOf(node);
    const now = this.current(node);
    if (!doc || !now) {
      this.changed.fire();
      return false;
    }
    let edits: readonly OffsetEdit[] | undefined;
    if (node.kind === 'fixAll') edits = fixHeading(doc.getText(), now.ordinal, reviewOptions()).edits;
    else if (node.kind === 'fix') edits = now.problems.find((p) => p.ruleId === node.problem.ruleId)?.fixes.find((f) => f.title === node.fix.title)?.edits;
    if (!edits?.length) return false;
    return this.edit(doc, edits);
  }

  /** Makes a fix in every heading that needs it, once the writer agrees. `confirmed`: without asking (tests). */
  async fixEverywhere(node: HeadingNode, confirmed = false): Promise<boolean> {
    const doc = this.documentOf(node);
    if (!doc || node.kind !== 'fix' || !this.current(node)) return false;
    const result = fixEverywhere(doc.getText(), node.problem.ruleId, reviewOptions());
    if (result.count === 0) return false;
    const version = doc.version;
    if (!confirmed) {
      const yes = vscode.l10n.t('Fix {0} Headings', result.count);
      const answer = await vscode.window.showWarningMessage(vscode.l10n.t('Make this fix in {0} scene headings?', result.count), { modal: true, detail: node.fix.title }, yes);
      if (answer !== yes) return false;
    }
    // The edits were worked out from the text before the question: not if it changed since.
    if (doc.isClosed || doc.version !== version) return false;
    return this.edit(doc, result.edits);
  }

  /** Opens the review (the list at the top of the window) at the node's heading. */
  async review(node: HeadingNode): Promise<void> {
    const doc = this.documentOf(node);
    if (doc) await vscode.commands.executeCommand(REVIEW_HEADINGS_COMMAND, doc.uri, node.stop.line);
  }

  private async edit(doc: vscode.TextDocument, edits: readonly OffsetEdit[]): Promise<boolean> {
    const edit = new vscode.WorkspaceEdit();
    for (const e of edits) edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.newText);
    const done = await vscode.workspace.applyEdit(edit);
    this.changed.fire(); // at once, not after the views' delay
    return done;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** The view, its commands, and its message when the list is empty. */
export function registerHeadingsView(provider: HeadingsProvider): vscode.Disposable[] {
  const view = vscode.window.createTreeView(HEADINGS_VIEW, { treeDataProvider: provider });
  provider.onMessage = (message) => {
    if (view.message !== message) view.message = message;
  };
  const r = vscode.commands.registerCommand;
  return [
    view,
    provider,
    r(HEADING_COMMANDS.apply, (node: HeadingNode) => provider.apply(node)),
    r(HEADING_COMMANDS.everywhere, (node: HeadingNode, confirmed?: unknown) => provider.fixEverywhere(node, confirmed === true)),
    r(HEADING_COMMANDS.review, (node: HeadingNode) => provider.review(node)),
    r(HEADING_COMMANDS.showAll, () => provider.setShowAll(true)),
    r(HEADING_COMMANDS.showProblems, () => provider.setShowAll(false)),
  ];
}
