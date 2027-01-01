import * as vscode from 'vscode';
import { toggleBoneyard, toggleEmphasis, toggleNote, type FormatProblem, type FormatResult, type Script, type TextSelection } from '../../core';
import { currentScriptEditor } from '../currentScript';
import type { DocumentCache } from '../documentCache';

export const FORMAT_COMMANDS = {
  bold: 'fountainScreenplayStudio.format.bold',
  italic: 'fountainScreenplayStudio.format.italic',
  underline: 'fountainScreenplayStudio.format.underline',
  note: 'fountainScreenplayStudio.format.note',
  boneyard: 'fountainScreenplayStudio.format.boneyard',
} as const;

async function fountainEditor(): Promise<vscode.TextEditor | undefined> {
  const editor = await currentScriptEditor();
  if (editor) return editor;
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to use this command.'));
  return undefined;
}

function problemText(problem: FormatProblem): string {
  return problem === 'noteBlankLine'
    ? vscode.l10n.t('A note cannot hold an empty line: Fountain would not read it as a note.')
    : vscode.l10n.t('The selection holds part of a hidden text: select inside it to show the text again, or around it to hide more.');
}

type Compute = (source: string, script: Script, selections: readonly TextSelection[]) => FormatResult;

/** Runs a toggle on every selection of the script's editor; one Undo reverts it. */
async function runToggle(cache: DocumentCache, compute: Compute): Promise<boolean> {
  const editor = await fountainEditor();
  if (!editor) return false;
  const doc = editor.document;
  const selections = editor.selections.map((s) => ({ anchor: doc.offsetAt(s.anchor), active: doc.offsetAt(s.active) }));
  const result = compute(doc.getText(), cache.get(doc), selections);
  if (result.problem) void vscode.window.showInformationMessage(problemText(result.problem));
  if (result.edits.length === 0) return false;
  const done = await editor.edit((b) => {
    for (const e of result.edits) b.replace(new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.newText);
  });
  if (!done) return false;
  editor.selections = result.selections.map((s) => new vscode.Selection(doc.positionAt(s.anchor), doc.positionAt(s.active)));
  return true;
}

export function registerFormatCommands(cache: DocumentCache): vscode.Disposable[] {
  const r = vscode.commands.registerCommand;
  return [
    r(FORMAT_COMMANDS.bold, () => runToggle(cache, (s, sc, sel) => toggleEmphasis(s, sc, sel, 'bold'))),
    r(FORMAT_COMMANDS.italic, () => runToggle(cache, (s, sc, sel) => toggleEmphasis(s, sc, sel, 'italic'))),
    r(FORMAT_COMMANDS.underline, () => runToggle(cache, (s, sc, sel) => toggleEmphasis(s, sc, sel, 'underline'))),
    r(FORMAT_COMMANDS.note, () => runToggle(cache, toggleNote)),
    r(FORMAT_COMMANDS.boneyard, () => runToggle(cache, toggleBoneyard)),
  ];
}
