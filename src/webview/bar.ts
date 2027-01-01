/**
 * The bar at the top of the preview, as HTML (pure: the extension puts it in the page, in the
 * language of the interface; main.ts makes it work). On a bilingual script it shows the three
 * versions, the current one marked; on every script, the exports.
 */
import type { TranslationVersion } from '../core/layout/types';
import type { ExportFormatId } from './protocol';

export interface BarChoice<T extends string> {
  readonly id: T;
  readonly label: string;
  /** Said when the pointer stays on it. */
  readonly detail: string;
}

export interface BarTexts {
  readonly translations: string;
  readonly versions: readonly BarChoice<TranslationVersion>[];
  readonly export: string;
  readonly exports: readonly BarChoice<ExportFormatId>[];
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function barHtml(texts: BarTexts): string {
  const t = escapeHtml;
  const versions = texts.versions.map((v) => `<button type="button" data-version="${v.id}" aria-pressed="false" title="${t(v.detail)}">${t(v.label)}</button>`);
  const exports = texts.exports.map((e) => `<button type="button" role="menuitem" tabindex="-1" data-export="${e.id}" title="${t(e.detail)}">${t(e.label)}</button>`);
  return `<header id="bar" hidden>
<div id="versions" role="group" aria-label="${t(texts.translations)}" hidden><span aria-hidden="true">${t(texts.translations)}</span>${versions.join('')}</div>
<div id="export"><button type="button" id="export-button" aria-haspopup="menu" aria-expanded="false" aria-controls="export-menu">${t(texts.export)}</button>
<div id="export-menu" role="menu" aria-label="${t(texts.export)}" hidden>${exports.join('')}</div></div>
</header>`;
}
