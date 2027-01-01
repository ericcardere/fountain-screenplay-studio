import * as vscode from 'vscode';
import type { ExportFormatId } from '../../webview/protocol';
import { documentToExport } from './exportCommon';
import { EXPORT_FADEIN_COMMAND } from './exportFadeIn';
import { EXPORT_FDX_COMMAND } from './exportFdx';
import { EXPORT_HTML_COMMAND } from './exportHtml';
import { EXPORT_PDF_COMMAND } from './exportPdf';
import { EXPORT_PDF_OPTIONS_COMMAND } from './exportPdfOptions';

export const CHOOSE_EXPORT_COMMAND = 'fountainScreenplayStudio.export.choose';

interface ExportItem extends vscode.QuickPickItem {
  readonly id: ExportFormatId;
  readonly detail: string;
  readonly command: string;
}

/** The five exports, in the order of the Export button above the script and of the one in the preview. */
export function exportItems(): ExportItem[] {
  return [
    { id: 'pdf', label: vscode.l10n.t('PDF'), detail: vscode.l10n.t('The pages of the preview, to print or to send.'), command: EXPORT_PDF_COMMAND },
    { id: 'pdfOptions', label: vscode.l10n.t('PDF with options…'), detail: vscode.l10n.t('With a header or a watermark, or only the scenes of some characters.'), command: EXPORT_PDF_OPTIONS_COMMAND },
    { id: 'html', label: vscode.l10n.t('HTML'), detail: vscode.l10n.t('One web page, easy to read on a phone.'), command: EXPORT_HTML_COMMAND },
    { id: 'fdx', label: 'Final Draft', description: '.fdx', detail: vscode.l10n.t('To go on writing in Final Draft.'), command: EXPORT_FDX_COMMAND },
    { id: 'fadein', label: 'Fade In', description: '.fadein', detail: vscode.l10n.t('To go on writing in Fade In.'), command: EXPORT_FADEIN_COMMAND },
  ];
}

/** "Export…": asks which export, and runs it on the script given, else on the current one. */
export async function chooseExport(source?: unknown): Promise<unknown> {
  const doc = await documentToExport(source);
  if (!doc) return undefined;
  const picked = await vscode.window.showQuickPick(exportItems(), { title: vscode.l10n.t('Export'), placeHolder: vscode.l10n.t('Export the script to…') });
  return picked && vscode.commands.executeCommand(picked.command, doc.uri);
}
