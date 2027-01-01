/**
 * Turns a layout into HTML. Pure (no DOM), so it can be tested outside a browser.
 *
 * Columns are written as data-c attributes: the webview script turns them into
 * positions (inline style attributes are forbidden by the Content Security Policy).
 */

import type { Annotation, LayoutItem, LayoutResult, Page, PageGeometry, TextRun } from '../core/layout/types';
import { fontRows } from '../core/fonts';
import { CENTER } from '../core/layout/geometry';
import { textsAround, watermarkCss, type PageTexts } from '../core/pageTexts';

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function renderRun(r: TextRun): string {
  if (r.note !== undefined) return `<span class="nm" title="${escapeHtml(r.note)}"></span>`;
  const cls = ['r', r.bold ? 'b' : '', r.italic ? 'i' : '', r.underline ? 'u' : ''].filter(Boolean).join(' ');
  const src = r.src >= 0 ? ` data-s="${r.src}"` : '';
  return `<span class="${cls}"${src}>${escapeHtml(r.text)}</span>`;
}

function renderItem(it: LayoutItem): string {
  const lines = it.line >= 0 ? ` data-l="${it.line}" data-le="${it.endLine}"` : '';
  if (it.font) {
    // A line in a font the writer chose: centred, over the rows its height takes; the
    // webview script sets the font (see main.ts).
    const f = it.font;
    const style = (f.bold ? ' b' : '') + (f.italic ? ' i' : '');
    return (
      `<span class="it fnt k-${it.kind}" data-c="${CENTER}"${lines} data-ff="${escapeHtml(f.family)}" data-fs="${f.size}" data-fr="${fontRows(f)}">` +
      `<span class="fx${style}">${it.runs.map(renderRun).join('')}</span></span>`
    );
  }
  return `<span class="it k-${it.kind}" data-c="${Math.max(0, it.col)}"${lines}>${it.runs.map(renderRun).join('')}</span>`;
}

function renderAnnotation(a: Annotation): string {
  const depth = a.kind === 'section' ? ` d${Math.min(a.depth, 6)}` : '';
  const prefix = a.kind === 'section' ? `${'#'.repeat(a.depth)} ` : a.kind === 'synopsis' ? '= ' : '';
  return `<div class="ann ann-${a.kind}${depth}" data-l="${a.line}" data-le="${a.line}">${escapeHtml(prefix + a.text)}</div>`;
}

/** Under the text, for the eye only: the words are the same on every page. */
function renderWatermark(text: string, geometry: PageGeometry): string {
  if (!text) return '';
  const { em, transform } = watermarkCss(text, geometry);
  return `<div class="wm" aria-hidden="true"><span data-em="${em}" data-transform="${transform}">${escapeHtml(text)}</span></div>`;
}

function renderPage(p: Page, index: number, geometry: PageGeometry, texts: Partial<PageTexts>, watermark: string): string {
  let html = `<section class="page page-${p.kind}" data-page="${index}">${watermark}`;
  for (const t of textsAround(p, geometry, texts)) html += `<div class="around ${t.kind}" data-c="${t.col}">${escapeHtml(t.text)}</div>`;
  for (const e of p.entries) {
    if (e.type === 'annotation') html += renderAnnotation(e.annotation);
    else html += `<div class="row">${e.row.items.map(renderItem).join('')}</div>`;
  }
  return html + '</section>';
}

/** The pages, with what is printed around the script. */
export function renderPages(result: LayoutResult, texts: Partial<PageTexts> = {}): string {
  const watermark = renderWatermark(texts.watermark ?? '', result.geometry);
  return result.pages.map((p, i) => renderPage(p, i, result.geometry, texts, watermark)).join('');
}
