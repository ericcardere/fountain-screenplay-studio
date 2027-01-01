import * as path from 'node:path';
import * as vscode from 'vscode';
import { newScriptSnippet } from '../../core';
import { locale } from '../config';
import { importFadeIn } from './importFadeIn';
import { importFdx } from './importFdx';

export const NEW_SCRIPT_COMMAND = 'fountainScreenplayStudio.script.new';
/** The same as New Script, under the name it has in File > New File…. */
export const NEW_FILE_COMMAND = 'fountainScreenplayStudio.script.newFile';
export const OPEN_EXAMPLE_COMMAND = 'fountainScreenplayStudio.example.open';
export const IMPORT_COMMAND = 'fountainScreenplayStudio.import.any';
export const FIRST_STEPS_COMMAND = 'fountainScreenplayStudio.firstSteps';

/** The example scripts in the package. */
const EXAMPLES = { demo: 'demo.fountain', bilingual: 'bilingual.fountain' } as const;

/** Opens a new, unsaved script: a title page to fill in, and the heading of the first scene. */
export async function newScript(): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: '' });
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  await editor.insertSnippet(new vscode.SnippetString(newScriptSnippet(locale(), new Date())), new vscode.Position(0, 0));
  return doc;
}

/** Opens a copy of an example script (the demonstration, unless told otherwise): the writer can change it freely. */
export async function openExample(extensionUri: vscode.Uri, name?: unknown): Promise<vscode.TextDocument> {
  const file = name === 'bilingual' ? EXAMPLES.bilingual : EXAMPLES.demo;
  const content = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, 'examples', file)));
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc, { preview: false });
  return doc;
}

/** Asks for a file of Final Draft or Fade In and imports it. */
export async function importAny(source?: unknown): Promise<vscode.TextDocument | undefined> {
  const uri =
    source instanceof vscode.Uri
      ? source
      : (
          await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: { [vscode.l10n.t('Final Draft or Fade In script')]: ['fdx', 'fadein'] },
            openLabel: vscode.l10n.t('Import'),
            title: vscode.l10n.t('Import from Final Draft or Fade In'),
          })
        )?.[0];
  if (!uri) return undefined;
  return path.extname(uri.path).toLowerCase() === '.fadein' ? importFadeIn(uri) : importFdx(uri);
}

/** Opens the page of first steps (VS Code opens it by itself only after a first install, and not always). */
export async function openFirstSteps(extensionId: string): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.openWalkthrough', `${extensionId}#firstSteps`, false);
}

/** Says that a command needs a script, and offers ways to get one. */
export async function offerScript(message: string): Promise<void> {
  const create = vscode.l10n.t('New Script');
  const example = vscode.l10n.t('Open the Example');
  const picked = await vscode.window.showInformationMessage(message, create, example);
  if (picked === create) await vscode.commands.executeCommand(NEW_SCRIPT_COMMAND);
  if (picked === example) await vscode.commands.executeCommand(OPEN_EXAMPLE_COMMAND);
}
