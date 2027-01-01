/**
 * "Format Script": the cautious formatter (core/editing/formatter.ts) on the open script.
 * Only the writer starts it, from the editor's menu or the Command Palette: it is not a
 * VS Code formatter, so "Format Document" and "format on save" never run it.
 *
 * The changes are shown side by side (the script, and the script once tidied) before
 * anything changes; the writer applies them or not. Applied, they are one step, undone with
 * a single Undo.
 */

import * as path from 'node:path';
import * as vscode from 'vscode';
import { FORMAT_RULES, formatScript, type DroppedChange, type FormatScriptResult } from '../../core';
import { formatterRules, layoutOptions, lintSettings, locale } from '../config';
import { currentScript, givenFile } from '../currentScript';

export const FORMAT_SCRIPT_COMMAND = 'fountainScreenplayStudio.formatScript';
const SCHEME = 'fountain-formatted';

/** What the command did, for tests. */
export interface FormatOutcome {
  readonly applied: boolean;
  readonly changes: number;
  readonly dropped: number;
}

/** The tidied texts shown on the right of the comparison, by URI. */
class TidiedDocuments implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  set(uri: vscode.Uri, text: string): void {
    this.texts.set(uri.toString(), text);
  }
  delete(uri: vscode.Uri): void {
    this.texts.delete(uri.toString());
  }
  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? '';
  }
}

const tidied = new TidiedDocuments();
let counter = 0;

export function registerFormatScript(): vscode.Disposable[] {
  return [
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, tidied),
    vscode.commands.registerCommand(FORMAT_SCRIPT_COMMAND, (target?: unknown, options?: unknown) => formatOpenScript(target, options)),
  ];
}

function label(rule: string): string {
  return FORMAT_RULES.find((r) => r.id === rule)?.label[locale()] ?? rule;
}

/** "blank lines (3), spaces at the end of lines (12)". */
function summary(result: FormatScriptResult): string {
  return result.applied.map((a) => `${label(a.rule)} (${a.count})`).join(', ');
}

function why(d: DroppedChange): string {
  return d.reason === 'script' ? vscode.l10n.t('it would have changed the script') : vscode.l10n.t('it would have changed the pages');
}

/** The changes the checks left out, one per line; picking one shows its line. */
async function showLeftOut(doc: vscode.TextDocument, dropped: readonly DroppedChange[]): Promise<void> {
  const picked = await vscode.window.showQuickPick(
    dropped.map((d) => ({
      label: vscode.l10n.t('Line {0}', d.line + 1),
      description: label(d.rule),
      detail: vscode.l10n.t('Left out: {0}.', why(d)),
      line: d.line,
    })),
    { title: vscode.l10n.t('Format Script: changes left out'), placeHolder: vscode.l10n.t('Pick one to see its line') },
  );
  if (!picked) return;
  const editor = await vscode.window.showTextDocument(doc);
  const at = new vscode.Position(Math.min(picked.line, doc.lineCount - 1), 0);
  editor.selection = new vscode.Selection(at, at);
  editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
}

async function closeComparison(uri: vscode.Uri): Promise<void> {
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (tab.input instanceof vscode.TabInputTextDiff && tab.input.modified.toString() === uri.toString()) await vscode.window.tabGroups.close(tab);
    }
  }
}

/**
 * Formats the given or active Fountain document. `options.confirmed`: apply without showing
 * the comparison (tests, which cannot answer a notification).
 */
export async function formatOpenScript(target?: unknown, options?: unknown): Promise<FormatOutcome | undefined> {
  const file = givenFile(target);
  const doc = file ? vscode.workspace.textDocuments.find((d) => d.uri.toString() === file.toString()) : await currentScript();
  if (!doc || doc.languageId !== 'fountain') {
    void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to format it.'));
    return undefined;
  }
  const confirmed = typeof options === 'object' && options !== null && (options as { confirmed?: unknown }).confirmed === true;
  const version = doc.version;
  const source = doc.getText();
  const result = formatScript(source, { rules: formatterRules(), layout: layoutOptions(), lint: lintSettings().config });
  const changes = result.applied.reduce((n, a) => n + a.count, 0);
  const outcome = (applied: boolean): FormatOutcome => ({ applied, changes, dropped: result.dropped.length });
  const leftOutButton = vscode.l10n.t('Show Left Out');

  if (!result.edits.length) {
    const message = result.dropped.length
      ? vscode.l10n.t('Nothing to tidy: the {0} possible changes would have changed the script or its pages, and were left out.', result.dropped.length)
      : vscode.l10n.t('Nothing to tidy: the script is already formatted.');
    if (confirmed) return outcome(false);
    const answer = await vscode.window.showInformationMessage(message, ...(result.dropped.length ? [leftOutButton] : []));
    if (answer === leftOutButton) await showLeftOut(doc, result.dropped);
    return outcome(false);
  }

  if (!confirmed) {
    const name = path.basename(doc.fileName) || 'script.fountain';
    const right = vscode.Uri.from({ scheme: SCHEME, path: `/${counter++}/${name.endsWith('.fountain') ? name : `${name}.fountain`}` });
    tidied.set(right, result.text);
    await vscode.commands.executeCommand('vscode.diff', doc.uri, right, vscode.l10n.t('{0} ↔ Formatted', name), { preview: true });
    const apply = vscode.l10n.t('Apply');
    const leftOut = result.dropped.length ? vscode.l10n.t(' {0} changes were left out: they would have changed the script or its pages.', result.dropped.length) : '';
    const ask = (): Thenable<string | undefined> =>
      vscode.window.showInformationMessage(
        vscode.l10n.t('Format Script: {0}.{1} Apply these changes?', summary(result), leftOut),
        apply,
        vscode.l10n.t('Cancel'),
        ...(result.dropped.length ? [leftOutButton] : []),
      );
    let answer = await ask();
    // Seeing what was left out is not an answer: the question comes back.
    while (answer === leftOutButton) {
      await showLeftOut(doc, result.dropped);
      answer = await ask();
    }
    await closeComparison(right);
    tidied.delete(right);
    if (answer !== apply) return outcome(false);
    if (doc.isClosed || doc.version !== version) {
      void vscode.window.showWarningMessage(vscode.l10n.t('The script changed in the meantime: run Format Script again.'));
      return outcome(false);
    }
  }

  const edit = new vscode.WorkspaceEdit();
  for (const e of result.edits) edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.newText);
  if (!(await vscode.workspace.applyEdit(edit))) return outcome(false);
  if (!confirmed) void vscode.window.showInformationMessage(vscode.l10n.t('Script formatted: {0}. One Undo takes it all back.', summary(result)));
  return outcome(true);
}
