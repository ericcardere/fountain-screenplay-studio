/**
 * Export to HTML: a web page of the script, to send to someone who has no screenwriting
 * software, or to read on a phone or a tablet.
 *
 * The pages are those of the preview and the PDF: the same layout, the same page breaks,
 * every character on the same 1/10 inch column. One file holds everything: Courier Prime is
 * embedded in it (its licence, the SIL Open Font License, allows it), and nothing is loaded
 * from anywhere else. Printed from a browser, with no margins, it gives the PDF's pages.
 *
 * As in the PDF, only what is printed goes in: no sections, synopses or notes (unless notes
 * are printed, in grey), and the PDF's settings apply (bold scene headings, scene numbers),
 * with the header, the footer and the watermark of the script (see pageTexts.ts).
 *
 * A line in a font the writer chose (`Title Font:`) asks the reader's computer for that font
 * by name, and falls back to Courier Prime when it is not there: most font licences forbid
 * putting a font inside a file sent to others.
 *
 * Musical notes (the symbol before lyrics, and those the writer types) are not in Courier
 * Prime. A page that has one carries a second, very small font made of the notes the PDF draws
 * (see notesFont.ts): the same note, one column wide, and still text that can be copied.
 *
 * Pure: the caller passes the font files.
 */

import type { Script } from '../ast';
import { fontRows } from '../fonts';
import { layout } from '../layout';
import { CENTER, FORMAT } from '../layout/geometry';
import type { LayoutItem, Page, PageGeometry, TextRun } from '../layout/types';
import { isMusicalNote } from '../notes';
import { textsAround, watermarkCss } from '../pageTexts';
import { NOTES_FONT_FAMILY, notesFont } from './notesFont';
import { DEFAULT_PDF_OPTIONS, titlePageValue, type PdfFonts, type PdfOptions } from './pdf/pdf';

/** What the HTML export takes from the PDF's options: the layout, scene numbers, what goes around the script. */
export type HtmlOptions = Pick<PdfOptions, 'paper' | 'moreLabel' | 'continuedLabel' | 'boldSceneHeadings' | 'printNotes' | 'translations' | 'lyricsSymbol' | 'sceneNumbers' | 'header' | 'footer' | 'watermark'> & {
  /** Language of the page (`lang`), for the reader's browser: "en", "fr"… */
  readonly language?: string;
};

export interface HtmlResult {
  readonly html: string;
  readonly pageCount: number;
}

/** Width of a line of action, in columns: a line in a chosen font is made smaller to fit it. */
const TEXT_COLUMNS = FORMAT.action.right - FORMAT.action.left;
/** One column is 0.6 em (Courier: 7.2 pt at 12 pt). */
const COLUMN_EM = 0.6;

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += BASE64[(n >> 18) & 63]! + BASE64[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? BASE64[(n >> 6) & 63]! : '=';
    out += i + 2 < bytes.length ? BASE64[n & 63]! : '=';
  }
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** A number for CSS, without needless decimals. */
const css = (n: number): string => String(Math.round(n * 10000) / 10000);

const left = (col: number): string => `left:${css(Math.max(0, col) * COLUMN_EM)}em`;

function renderRuns(runs: readonly TextRun[]): string {
  return runs
    .filter((r) => r.note === undefined && r.text !== '')
    .map((r) => {
      const cls = [r.bold ? 'b' : '', r.italic ? 'i' : '', r.underline ? 'u' : ''].filter(Boolean).join(' ');
      return cls ? `<span class="${cls}">${escapeHtml(r.text)}</span>` : escapeHtml(r.text);
    })
    .join('');
}

function renderItem(it: LayoutItem): string {
  if (it.font) {
    // Centred on the page, in the middle of the rows its height takes.
    const f = it.font;
    const family = `font-family:'${f.family.replace(/['"\\;{}]/g, '')}','Courier Prime',monospace`;
    const style = `${family};font-size:${css(f.size / 12)}em${f.bold ? ';font-weight:bold' : ''}${f.italic ? ';font-style:italic' : ''}`;
    return `<span class="it fnt" style="${left(CENTER)};height:${fontRows(f)}em"><span class="fx" data-size="${css(f.size / 12)}" style="${escapeHtml(style)}">${renderRuns(it.runs)}</span></span>`;
  }
  return `<span class="it${it.kind === 'note' ? ' note' : ''}" style="${left(it.col)}">${renderRuns(it.runs)}</span>`;
}

function renderPage(page: Page, geometry: PageGeometry, opts: HtmlOptions, watermark: string): string {
  let html = `<section class="page page-${page.kind}">`;
  if (watermark) html += `<div class="wm" aria-hidden="true"><span>${escapeHtml(watermark)}</span></div>`;
  for (const t of textsAround(page, geometry, opts)) html += `<div class="top" style="top:${t.row}em;${left(t.col)}">${escapeHtml(t.text)}</div>`;
  for (const entry of page.entries) {
    if (entry.type === 'annotation') continue; // not printed
    const items = entry.row.items.filter((it) => opts.sceneNumbers || it.kind !== 'sceneNumber');
    html += `<div class="row">${items.map(renderItem).join('')}</div>`;
  }
  return html + '</section>';
}

function fontFace(data: Uint8Array, weight: string, style: string): string {
  return `@font-face{font-family:'Courier Prime';src:url(data:font/ttf;base64,${base64(data)}) format('truetype');font-weight:${weight};font-style:${style}}`;
}

/**
 * The font of the musical notes. One face stands for upright and italic text and for every
 * weight: a browser then neither slants nor thickens the note, which is drawn as in the PDF.
 */
function notesFontFaces(): string[] {
  const src = `url(data:font/ttf;base64,${base64(notesFont())}) format('truetype')`;
  return ['normal', 'italic'].map((style) => `@font-face{font-family:'${NOTES_FONT_FAMILY}';src:${src};font-weight:100 900;font-style:${style}}`);
}

/** The watermark, in the same place as in the PDF: under the text, and as pale on paper as on a screen. */
function watermarkStyle(text: string, geometry: PageGeometry): string[] {
  if (!text) return [];
  const { em, transform } = watermarkCss(text, geometry);
  return [
    '.page{isolation:isolate}',
    '.wm{position:absolute;inset:0;z-index:-1;display:flex;align-items:center;justify-content:center;color:#e6e6e6;font-weight:bold;white-space:pre;pointer-events:none;-webkit-user-select:none;user-select:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    `.wm span{flex:none;font-size:${css(em)}em;line-height:1;transform:${transform}}`,
  ];
}

function stylesheet(fonts: PdfFonts, geometry: PageGeometry, notes: boolean, watermark: string): string {
  const width = geometry.width * 6; // in rows of 1/6 inch, the em of the page
  const height = geometry.height * 6;
  return [
    '/* Courier Prime: Copyright 2013 Quote-Unquote Apps, SIL Open Font License 1.1 (https://openfontlicense.org). */',
    fontFace(fonts.regular, 'normal', 'normal'),
    fontFace(fonts.bold, 'bold', 'normal'),
    fontFace(fonts.italic, 'normal', 'italic'),
    fontFace(fonts.boldItalic, 'bold', 'italic'),
    ...(notes ? notesFontFaces() : []),
    `@page{size:${css(geometry.width)}in ${css(geometry.height)}in;margin:0}`,
    'html,body{margin:0;padding:0;background:#d6d6d6}',
    // One row is 1 em: 12 pt at real size, smaller when the screen is narrower than a page.
    // After Courier Prime, which has no musical note, and before the fonts of the reader's computer.
    // No ligatures: Courier Prime Italic joins "fi" and "fl" into one character, one column short.
    `#pages{font-family:'Courier Prime','${NOTES_FONT_FAMILY}','Courier New',Courier,monospace;font-variant-ligatures:none;color:#111;font-size:min(16px,calc((100vw - 24px) / ${css(width)}));padding:12px 0}`,
    `.page{position:relative;box-sizing:border-box;width:${css(width)}em;height:${css(height)}em;padding-top:${geometry.topRows}em;margin:0 auto 1em;background:#fff;box-shadow:0 .1em .5em rgba(0,0,0,.25);overflow:hidden}`,
    '.row{position:relative;height:1em;line-height:1em;white-space:pre}',
    '.it,.top{position:absolute;white-space:pre;line-height:1em}',
    '.it{top:0}',
    '.it.fnt{display:flex;align-items:center;transform:translateX(-50%)}',
    '.fx{line-height:1.15}',
    '.note{color:#666}',
    ...watermarkStyle(watermark, geometry),
    '.b{font-weight:bold}.i{font-style:italic}.u{text-decoration:underline}',
    // Printed: the pages of the PDF, one per sheet.
    `@media print{html,body{background:none}#pages{font-size:12pt;padding:0}.page{margin:0;box-shadow:none;height:calc(${css(height)}em - 1pt);break-after:page}.page:last-child{break-after:auto}}`,
  ].join('\n');
}

/** As in the PDF, a line in a chosen font wider than a line of action is made smaller (the page works without it). */
const SHRINK_SCRIPT = `(function(){var cols=${TEXT_COLUMNS * COLUMN_EM};function fit(){var p=document.getElementById('pages');var em=parseFloat(getComputedStyle(p).fontSize);document.querySelectorAll('.fx').forEach(function(el){var s=parseFloat(el.getAttribute('data-size'));el.style.fontSize=s+'em';var w=el.getBoundingClientRect().width/em;if(w>cols)el.style.fontSize=(s*cols/w)+'em';});}if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);else window.addEventListener('load',fit);})();`;

export function toHtml(script: Script, fonts: PdfFonts, options: Partial<HtmlOptions> = {}): HtmlResult {
  const opts: HtmlOptions = { ...DEFAULT_PDF_OPTIONS, ...options };
  const { geometry, pages } = layout(script, opts);
  const watermark = (opts.watermark ?? '').replace(/\s+/g, ' ').trim();
  const title = titlePageValue(script, 'title');
  const author = titlePageValue(script, 'author');
  const body = pages.map((p) => renderPage(p, geometry, opts, watermark)).join('\n');
  const usesFonts = pages.some((p) => p.entries.some((e) => e.type === 'row' && e.row.items.some((it) => it.font)));
  const usesNotes = pages.some((p) => p.entries.some((e) => e.type === 'row' && e.row.items.some((it) => it.runs.some((r) => r.note === undefined && Array.from(r.text).some(isMusicalNote)))));
  const html = [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtml(opts.language ?? 'en')}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="generator" content="Fountain Screenplay Studio">',
    ...(author ? [`<meta name="author" content="${escapeHtml(author)}">`] : []),
    `<title>${escapeHtml(title ?? 'Screenplay')}</title>`,
    `<style>\n${stylesheet(fonts, geometry, usesNotes, watermark)}\n</style>`,
    '</head>',
    '<body>',
    `<main id="pages">\n${body}\n</main>`,
    ...(usesFonts ? [`<script>${SHRINK_SCRIPT}</script>`] : []),
    '</body>',
    '</html>',
    '',
  ].join('\n');
  return { html, pageCount: pages.length };
}
