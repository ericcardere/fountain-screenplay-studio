import { deflateSync } from 'node:zlib';
import * as vscode from 'vscode';
import { characterKey, chosenFontFamilies, fillPlaces, sidesOf, toPdf, type PdfFonts, type PdfOptions, type Script, type TranslationVersion } from '../../core';
import { pdfOptions } from '../config';
import type { DocumentCache } from '../documentCache';
import { findFonts } from '../fonts';
import { placeValues, printedTexts } from '../pageTexts';
import { runExport } from './exportCommon';
import { isTranslationVersion } from './translationVersion';

export const EXPORT_PDF_COMMAND = 'fountainScreenplayStudio.export.pdf';

/** What one export adds to the settings and to what the script says. */
export interface PdfExtras {
  /** Printed large and pale across every page, in place of the watermark of the script; empty for none. */
  readonly watermark?: string;
  /** Sides: only the scenes of these characters, their speeches highlighted. */
  readonly characters?: readonly string[];
  /** Bilingual scripts: the version to print, when it is already chosen (asked otherwise). */
  readonly translations?: TranslationVersion;
}

let fonts: Promise<PdfFonts> | undefined;

/** The four Courier Prime files shipped with the extension, read once. */
export function loadFonts(extensionUri: vscode.Uri): Promise<PdfFonts> {
  const read = (style: string): Thenable<Uint8Array> =>
    vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, 'media', 'fonts', `CourierPrime-${style}.ttf`));
  fonts ??= Promise.all([read('Regular'), read('Bold'), read('Italic'), read('BoldItalic')]).then(([regular, bold, italic, boldItalic]) => ({
    regular,
    bold,
    italic,
    boldItalic,
  }));
  fonts.catch(() => (fonts = undefined)); // try again next time
  return fonts;
}

function extrasOf(value: unknown): PdfExtras {
  if (typeof value !== 'object' || value === null) return {};
  const v = value as { watermark?: unknown; characters?: unknown; translations?: unknown };
  return {
    ...(isTranslationVersion(v.translations) ? { translations: v.translations } : {}),
    ...(typeof v.watermark === 'string' ? { watermark: v.watermark } : {}),
    ...(Array.isArray(v.characters) ? { characters: v.characters.filter((c): c is string => typeof c === 'string') } : {}),
  };
}

/** The script to print and the options of this export: the settings, what goes on every page, the extras. */
function printed(script: Script, doc: vscode.TextDocument, extras: PdfExtras, version: TranslationVersion): { script: Script; options: Partial<PdfOptions> } {
  const texts = printedTexts(doc, script);
  const watermark = extras.watermark === undefined ? texts.watermark : fillPlaces(extras.watermark, script, placeValues(doc));
  const base: Partial<PdfOptions> = { ...pdfOptions(version), ...texts, watermark };
  const names = [...new Set((extras.characters ?? []).map(characterKey).filter(Boolean))];
  if (names.length === 0) return { script, options: base };
  const sides = sidesOf(script, names);
  if (sides.scenes.length === 0) throw new Error(vscode.l10n.t('{0}: in no scene of this script.', names.join(', ')));
  // Sides have no title page: the first page says whose they are and of which script.
  const of = texts.header || fillPlaces('{title}', script);
  const separator = ` ${String.fromCharCode(0xb7)} `;
  return { script: sides.script, options: { ...base, header: [names.join(', '), of].filter(Boolean).join(separator), headerOnFirstPage: true, highlightLines: sides.speechLines } };
}

/** Added to the name offered for the PDF: whose sides they are. */
function sidesSuffix(extras: PdfExtras): string {
  const names = (extras.characters ?? []).map(characterKey).filter(Boolean);
  return names.length ? `-${names.join('-').replace(/[\\/:*?"<>|\s]+/g, '-')}` : '';
}

/**
 * Exports a Fountain document to PDF, with the pages of the preview (see runExport for the
 * first two arguments). `extras`: a watermark, or the characters whose sides to print.
 */
export function exportPdf(extensionUri: vscode.Uri, cache: DocumentCache, source?: unknown, target?: unknown, extras?: unknown): Promise<vscode.Uri | undefined> {
  const asked = extrasOf(extras);
  return runExport(
    cache,
    {
      extension: 'pdf',
      fileType: vscode.l10n.t('PDF document'),
      title: vscode.l10n.t('Export to PDF'),
      offerToOpen: true,
      version: asked.translations,
      suffix: sidesSuffix(asked),
      render: async (doc, version) => {
        const { script, options } = printed(cache.get(doc), doc, asked, version);
        const chosen = await findFonts(chosenFontFamilies(script));
        const result = toPdf(script, { fonts: await loadFonts(extensionUri), chosenFonts: chosen.files, compress: (d) => deflateSync(d), date: new Date() }, options);
        const warnings: string[] = [];
        if (result.missing.length) warnings.push(vscode.l10n.t('These characters are not in the font and print as empty boxes: {0}', result.missing.join(' ')));
        if (result.missingFonts.length)
          warnings.push(
            vscode.l10n.t(
              'These fonts are not installed, or not as TrueType fonts (.ttf, .ttc), and print in Courier Prime or in another style: {0}',
              result.missingFonts.join(', '),
            ),
          );
        return { data: result.bytes, ...(warnings.length ? { warning: warnings.join(' ') } : {}) };
      },
    },
    source,
    target,
  );
}
