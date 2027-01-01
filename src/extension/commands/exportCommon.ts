import * as path from 'node:path';
import * as vscode from 'vscode';
import { hasTranslations, type TranslationVersion } from '../../core';
import { translationVersion } from '../config';
import { scriptFor } from '../currentScript';
import type { DocumentCache } from '../documentCache';
import { offerScript } from './startScript';
import { askExportVersion, versionSuffix } from './translationVersion';

export interface ExportFormat {
  /** File extension, without the dot. */
  readonly extension: string;
  /** Name of the file type in the save dialog. */
  readonly fileType: string;
  /** Title of the save dialog. */
  readonly title: string;
  /** Offer to open the file once written (in the program the system uses for it). */
  readonly offerToOpen: boolean;
  /** Bilingual scripts: the version to write, when it is already chosen (the writer is asked otherwise). */
  readonly version?: TranslationVersion | undefined;
  /** Added to the name offered for the file, after the version of a bilingual script ("-ANNA" for her sides). */
  readonly suffix?: string;
  /** The file content, in one version of a bilingual script, and a warning to show once it is written. */
  render(doc: vscode.TextDocument, version: TranslationVersion): Promise<{ data: Uint8Array; warning?: string }>;
}

/** The file offered in the save dialog: beside the script, under its name. */
function defaultTarget(doc: vscode.TextDocument, extension: string, suffix = ''): vscode.Uri {
  if (doc.uri.scheme === 'file') {
    const parsed = path.parse(doc.uri.fsPath);
    return vscode.Uri.file(path.join(parsed.dir, `${parsed.name}${suffix}.${extension}`));
  }
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  return folder ? vscode.Uri.joinPath(folder, `script${suffix}.${extension}`) : vscode.Uri.file(`script${suffix}.${extension}`);
}

/** The Fountain document to export: the one given, else the current script. Says so when there is none. */
export async function documentToExport(source?: unknown): Promise<vscode.TextDocument | undefined> {
  const doc = await scriptFor(source);
  if (doc) return doc;
  void offerScript(vscode.l10n.t('Open a Fountain file to export it.'));
  return undefined;
}

/**
 * Exports a Fountain document. The last two arguments are optional: the current script and a
 * save dialog are used otherwise. When the script has translations, the writer is first asked
 * which version to write; when it has none, there is one version and no question. (With a
 * target given, as in tests, nothing is asked or shown but warnings, and the version is that of
 * the preview.) Returns the written file.
 */
export async function runExport(cache: DocumentCache, format: ExportFormat, source?: unknown, target?: unknown): Promise<vscode.Uri | undefined> {
  const doc = await documentToExport(source);
  if (!doc) return undefined;
  const asks = !format.version && !(target instanceof vscode.Uri) && hasTranslations(cache.get(doc));
  const version = asks ? await askExportVersion() : (format.version ?? translationVersion());
  if (!version) return undefined;
  const destination =
    target instanceof vscode.Uri
      ? target
      : await vscode.window.showSaveDialog({
          defaultUri: defaultTarget(doc, format.extension, versionSuffix(cache.get(doc), version) + (format.suffix ?? '')),
          filters: { [format.fileType]: [format.extension] },
          saveLabel: vscode.l10n.t('Export'),
          title: format.title,
        });
  if (!destination) return undefined;
  let warning: string | undefined;
  try {
    const result = await format.render(doc, version);
    warning = result.warning;
    await vscode.workspace.fs.writeFile(destination, result.data);
  } catch (e) {
    void vscode.window.showErrorMessage(vscode.l10n.t('The export failed: {0}', String(e)));
    return undefined;
  }
  if (warning) void vscode.window.showWarningMessage(warning);
  if (!(target instanceof vscode.Uri)) {
    const open = vscode.l10n.t('Open');
    const show = vscode.l10n.t('Show in folder');
    const buttons = format.offerToOpen ? [open, show] : [show];
    void vscode.window.showInformationMessage(vscode.l10n.t('Exported to {0}', path.basename(destination.fsPath)), ...buttons).then((choice) => {
      if (choice === open) void vscode.env.openExternal(destination);
      if (choice === show) void vscode.commands.executeCommand('revealFileInOS', destination);
    });
  }
  return destination;
}
