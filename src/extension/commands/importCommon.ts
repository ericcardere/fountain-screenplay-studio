import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ImportedTranslations } from '../../core';

export interface ImportFormat {
  /** File extension, without the dot. */
  readonly extension: string;
  /** Name of the file type in the open dialog. */
  readonly fileType: string;
  /** Title of the open dialog. */
  readonly title: string;
  /**
   * The Fountain text of the file, the paragraph kinds Fountain has no equivalent for, and the
   * dual dialogues with the same name on both sides (read as translations, or kept). Throws
   * when the file cannot be read.
   */
  read(bytes: Uint8Array): { readonly fountain: string; readonly unknownTypes: readonly { readonly type: string; readonly count: number }[]; readonly translations: ImportedTranslations };
  /** What to tell the writer when `read` threw; undefined for an error that is not the format's own. */
  errorText(e: unknown): string | undefined;
  /** The warning for paragraphs imported as action ("Custom (2), Other (1)"). */
  unknownText(list: string): string;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** A name for the new document next to the file: "script.fountain", or "script (imported).fountain" if that one exists. */
async function freeTarget(source: vscode.Uri, extension: string): Promise<vscode.Uri> {
  const base = source.path.toLowerCase().endsWith(`.${extension}`) ? source.path.slice(0, -extension.length - 1) : source.path;
  for (let n = 0; ; n++) {
    const suffix = n === 0 ? '' : n === 1 ? ` (${vscode.l10n.t('imported')})` : ` (${vscode.l10n.t('imported')} ${n})`;
    const file = source.with({ path: `${base}${suffix}.fountain` });
    if (source.scheme !== 'file' || !(await exists(file))) return vscode.Uri.from({ scheme: 'untitled', path: file.path });
  }
}

/** The file shown in the active tab, when it is of the format (a text editor, or the viewer of a file VS Code does not read as text). */
function activeFile(extension: string): vscode.Uri | undefined {
  const input: unknown = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const uri = input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : vscode.window.activeTextEditor?.document.uri;
  return uri?.path.toLowerCase().endsWith(`.${extension}`) ? uri : undefined;
}

/**
 * Imports a script written by another program: the given file (Explorer menu, tests), the
 * one open in the editor, or one chosen in a dialog. The Fountain text opens in a new,
 * unsaved document named after the file, so nothing is overwritten. Returns that document.
 */
export async function runImport(format: ImportFormat, source?: unknown): Promise<vscode.TextDocument | undefined> {
  let uri = source instanceof vscode.Uri ? source : activeFile(format.extension);
  if (!uri) {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { [format.fileType]: [format.extension] },
      openLabel: vscode.l10n.t('Import'),
      title: format.title,
    });
    uri = picked?.[0];
  }
  if (!uri) return undefined;
  let result: ReturnType<ImportFormat['read']>;
  try {
    result = format.read(await vscode.workspace.fs.readFile(uri));
  } catch (e) {
    void vscode.window.showErrorMessage(format.errorText(e) ?? vscode.l10n.t('The import failed: {0}', String(e)));
    return undefined;
  }
  const target = await freeTarget(uri, format.extension);
  const doc = await vscode.workspace.openTextDocument(target);
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  const whole = new vscode.Range(0, 0, doc.lineCount, 0);
  await editor.edit((b) => b.replace(whole, result.fountain));
  if (doc.languageId !== 'fountain') await vscode.languages.setTextDocumentLanguage(doc, 'fountain');
  if (result.unknownTypes.length) void vscode.window.showWarningMessage(format.unknownText(result.unknownTypes.map((u) => `${u.type} (${u.count})`).join(', ')));
  // A dual dialogue with the same name on both sides is a speech and its translation. Those
  // whose sides do not match up are left as they were: nothing is guessed.
  const kept = result.translations.kept;
  if (kept > 0) {
    void vscode.window.showWarningMessage(
      kept === 1
        ? vscode.l10n.t('1 dual dialogue with the same name on both sides could not be read as a speech and its translation: it is left as a dual dialogue.')
        : vscode.l10n.t('{0} dual dialogues with the same name on both sides could not be read as a speech and its translation: they are left as dual dialogues.', kept),
    );
  }
  void vscode.window.showInformationMessage(vscode.l10n.t('Imported from {0}. Save the new document to keep it.', path.basename(uri.path)));
  return doc;
}
