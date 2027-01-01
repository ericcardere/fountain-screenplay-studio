import * as vscode from 'vscode';
import { toHtml, type PdfFonts } from '../../core';
import { pdfOptions } from '../config';
import type { DocumentCache } from '../documentCache';
import { printedTexts } from '../pageTexts';
import { loadFonts } from './exportPdf';
import { runExport } from './exportCommon';

export const EXPORT_HTML_COMMAND = 'fountainScreenplayStudio.export.html';

/**
 * Exports a Fountain document to one HTML file holding its pages, Courier Prime included,
 * with the PDF's settings (see runExport for the arguments).
 */
export function exportHtml(extensionUri: vscode.Uri, cache: DocumentCache, source?: unknown, target?: unknown): Promise<vscode.Uri | undefined> {
  return runExport(
    cache,
    {
      extension: 'html',
      fileType: vscode.l10n.t('Web page'),
      title: vscode.l10n.t('Export to HTML'),
      offerToOpen: true,
      render: async (doc, version) => {
        const script = cache.get(doc);
        const fonts: PdfFonts = await loadFonts(extensionUri);
        const { html } = toHtml(script, fonts, { ...pdfOptions(version), ...printedTexts(doc, script), language: vscode.env.language.split('-')[0] ?? 'en' });
        return { data: new TextEncoder().encode(html) };
      },
    },
    source,
    target,
  );
}
