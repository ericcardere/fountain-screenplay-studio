import * as vscode from 'vscode';
import { fixObvious } from '../../core';
import { lintSettings } from '../config';
import { currentScriptEditor, givenFile } from '../currentScript';

export const FIX_OBVIOUS_COMMAND = 'fountainScreenplayStudio.lint.fixObvious';

/**
 * "Fix obvious problems" (see core/lint/obvious.ts). Only the writer starts it, from
 * the Command Palette, the Actions panel, the editor menu or the light bulb: nothing runs it
 * on its own. Asked from the preview, it shows the script first, so that the change is seen.
 * The whole change is one step, undone with a single Undo. Returns the number of
 * problems fixed, or undefined when there is no Fountain document.
 */
export async function fixObviousProblems(target?: unknown): Promise<number | undefined> {
  const file = givenFile(target);
  const doc = file ? vscode.workspace.textDocuments.find((d) => d.uri.toString() === file.toString()) : (await currentScriptEditor())?.document;
  if (!doc || doc.languageId !== 'fountain') {
    void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to fix its obvious problems.'));
    return undefined;
  }
  const result = fixObvious(doc.getText(), { config: lintSettings().config });
  if (result.count === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('No obvious problem to fix.'));
    return 0;
  }
  const edit = new vscode.WorkspaceEdit();
  for (const e of result.edits) edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.newText);
  if (!(await vscode.workspace.applyEdit(edit))) return 0;
  void vscode.window.showInformationMessage(
    result.count === 1 ? vscode.l10n.t('1 obvious problem fixed.') : vscode.l10n.t('{0} obvious problems fixed.', result.count),
  );
  return result.count;
}
