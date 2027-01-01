import * as vscode from 'vscode';
import { enterAction } from '../../core';

export const SMART_ENTER_COMMAND = 'fountainScreenplayStudio.editor.enter';

function defaultEnter(): Thenable<unknown> {
  return vscode.commands.executeCommand('type', { source: 'keyboard', text: '\n' });
}

/**
 * Enter in Fountain files: a blank line after a scene heading or a transition, a
 * plain line break (no indentation) after a character name or a parenthetical,
 * and the usual Enter everywhere else. The closing bracket the editor added after the
 * cursor, as in `(beat|)`, is not carried to the next line.
 */
export async function smartEnter(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'fountain' || editor.selections.length !== 1 || !editor.selection.isEmpty) {
    await defaultEnter();
    return;
  }
  const doc = editor.document;
  const position = editor.selection.active;
  const first = Math.max(0, position.line - 200);
  const lines: string[] = [];
  for (let l = 0; l <= position.line; l++) lines.push(l < first ? '' : doc.lineAt(l).text);
  if (first > 0) lines[first - 1] = '';
  const action = enterAction(lines, position.line, position.character);
  if (action === 'default') {
    await defaultEnter();
    return;
  }
  const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const lineEnd = doc.lineAt(position.line).range.end;
  // Only spaces after the cursor are taken out; a closing bracket (`(beat|)`) stays on its line.
  const from = doc.getText(new vscode.Range(position, lineEnd)).trim() === '' ? position : lineEnd;
  const ok = await editor.edit((b) => b.replace(new vscode.Range(from, lineEnd), action === 'blankLine' ? eol + eol : eol));
  if (!ok) return;
  const target = new vscode.Position(position.line + (action === 'blankLine' ? 2 : 1), 0);
  editor.selection = new vscode.Selection(target, target);
  editor.revealRange(new vscode.Range(target, target));
}
