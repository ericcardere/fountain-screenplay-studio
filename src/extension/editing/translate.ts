import * as vscode from 'vscode';
import { addTranslation, type TranslateProblem } from '../../core';
import { currentScriptEditor } from '../currentScript';
import type { DocumentCache } from '../documentCache';

export const ADD_TRANSLATION_COMMAND = 'fountainScreenplayStudio.translations.add';

function problemText(problem: TranslateProblem): string {
  return problem === 'notDialogue'
    ? vscode.l10n.t('In a speech, a translation goes under lines of dialogue: put the cursor on one, or select them.')
    : vscode.l10n.t('Select the words to translate in one paragraph of action, a centred line or lyrics, or put the cursor on a line of dialogue.');
}

/**
 * Types the marks of a translation for the selection in the script's editor and puts the
 * cursor where the translation is written; one Undo reverts it. It only adds marks: the
 * writer types the translation.
 */
async function run(cache: DocumentCache): Promise<boolean> {
  const editor = await currentScriptEditor();
  if (!editor) {
    void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to use this command.'));
    return false;
  }
  const doc = editor.document;
  const selection = editor.selection;
  const result = addTranslation(doc.getText(), cache.get(doc), { anchor: doc.offsetAt(selection.anchor), active: doc.offsetAt(selection.active) });
  if (result.problem) void vscode.window.showInformationMessage(problemText(result.problem));
  if (result.edits.length === 0 || result.cursor === null) return false;
  const done = await editor.edit((b) => {
    for (const e of result.edits) b.insert(doc.positionAt(e.start), e.newText);
  });
  if (!done) return false;
  const cursor = doc.positionAt(result.cursor);
  editor.selection = new vscode.Selection(cursor, cursor);
  editor.revealRange(new vscode.Range(cursor, cursor));
  return true;
}

export function registerAddTranslation(cache: DocumentCache): vscode.Disposable {
  return vscode.commands.registerCommand(ADD_TRANSLATION_COMMAND, () => run(cache));
}
