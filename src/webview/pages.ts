/**
 * Puts the pages made by render.ts in place: what the Content Security Policy forbids to write in
 * the HTML (inline styles). For the preview and for the page beside the form of the title page.
 */

import type { PageGeometry } from '../core/layout/types';
import type { ViewSettings } from './protocol';

const COLUMN_EM = 0.6; // Courier: one character is 0.6 em wide
const TEXT_COLUMNS = 60; // a line of action, which a line in a chosen font may not exceed

/** Gives the page its measures; returns its size in em (one em is a row). */
export function applyGeometry(g: PageGeometry): { width: number; height: number } {
  const size = { width: g.width * 6, height: g.height * 6 };
  const { style } = document.documentElement;
  style.setProperty('--pw', String(size.width));
  style.setProperty('--ph', String(size.height));
  style.setProperty('--top', String(g.topRows));
  style.setProperty('--num', String(g.numberRow));
  // From the bottom: a page that shows notes between its rows is longer than the paper.
  style.setProperty('--foot', String(size.height - g.footerRow - 1));
  style.setProperty('--bottom', String(Math.max(0, size.height - g.topRows - g.linesPerPage)));
  return size;
}

/** The colours of the pages: paper, dark, or as VS Code. */
export function applyTheme(theme: ViewSettings['theme']): void {
  const { classList } = document.body;
  const dark = theme === 'dark' || (theme === 'auto' && (classList.contains('vscode-dark') || classList.contains('vscode-high-contrast')));
  classList.toggle('theme-dark', dark);
  classList.toggle('theme-paper', !dark);
}

/** Puts every item in its column, and the lines in a font of their own in that font. */
export function placeItems(container: HTMLElement): void {
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-c]'))) {
    el.style.left = `${Number(el.dataset['c']) * COLUMN_EM}em`;
  }
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('.wm > span'))) {
    el.style.fontSize = `${Number(el.dataset['em'])}em`;
    el.style.transform = el.dataset['transform'] ?? '';
  }
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('.fnt'))) {
    const inner = el.firstElementChild as HTMLElement | null;
    if (!inner) continue;
    el.style.height = `${Number(el.dataset['fr'])}em`;
    inner.style.fontFamily = `"${(el.dataset['ff'] ?? '').replace(/["\\]/g, '')}", "Courier Prime", monospace`;
    inner.style.fontSize = `${Number(el.dataset['fs']) / 12}em`;
  }
  shrinkFontLines(container);
}

/** As in the PDF, a line in a chosen font wider than a line of action is made smaller. */
export function shrinkFontLines(container: HTMLElement): void {
  const room = TEXT_COLUMNS * COLUMN_EM * parseFloat(getComputedStyle(container).fontSize);
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('.fnt'))) {
    const inner = el.firstElementChild as HTMLElement | null;
    if (!inner) continue;
    const size = Number(el.dataset['fs']) / 12;
    inner.style.fontSize = `${size}em`;
    const width = inner.getBoundingClientRect().width;
    if (width > room && width > 0) inner.style.fontSize = `${(size * room) / width}em`;
  }
}
