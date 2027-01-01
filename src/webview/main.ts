/**
 * Preview webview script: renders pages, keeps scrolling in sync with the editor,
 * highlights the active line and moves the editor cursor on click. Makes the bar at the top work
 * (its HTML is in bar.ts).
 */

import type { LayoutResult, TranslationVersion } from '../core/layout/types';
import type { PageTexts } from '../core/pageTexts';
import type { ExportFormatId, FromWebview, PreviewState, ToWebview, ViewSettings } from './protocol';
import { applyGeometry, applyTheme, placeItems, shrinkFontLines } from './pages';
import { renderPages } from './render';

interface VsCodeApi {
  postMessage(message: FromWebview): void;
  setState(state: PreviewState): void;
  getState(): PreviewState | undefined;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const container = document.getElementById('pages') as HTMLElement;
const bar = document.getElementById('bar') as HTMLElement;
const versions = document.getElementById('versions') as HTMLElement;
const exportButton = document.getElementById('export-button') as HTMLButtonElement;
const exportMenu = document.getElementById('export-menu') as HTMLElement;

/** Elements tied to source lines, in document order. */
let mapped: { el: HTMLElement; line: number; endLine: number }[] = [];
let geometryWidthEm = 51;
let settings: ViewSettings | null = null;
let currentUri = '';
let ignoreScrollUntil = 0;
let activeLine = -1;

function post(message: FromWebview): void {
  vscode.postMessage(message);
}

function applySettings(s: ViewSettings): void {
  settings = s;
  const body = document.body;
  body.classList.toggle('hide-notes', !s.showNotes);
  body.classList.toggle('hide-synopses', !s.showSynopses);
  body.classList.toggle('hide-sections', !s.showSections);
  body.classList.toggle('hide-scene-numbers', !s.showSceneNumbers);
  applyTheme(s.theme);
}

/** Scales the pages so that one fits the panel width, never above real size. */
function fit(): void {
  const available = Math.max(200, window.innerWidth - 24);
  const px = Math.min(16, available / geometryWidthEm);
  container.style.fontSize = `${px}px`;
}

function collectMapped(): void {
  mapped = Array.from(container.querySelectorAll<HTMLElement>('[data-l]')).map((el) => ({
    el,
    line: Number(el.dataset['l']),
    endLine: Number(el.dataset['le'] ?? el.dataset['l']),
  }));
}

/** The height of the bar, which stays over the pages while they scroll. */
function barHeight(): number {
  return bar.offsetHeight;
}

/** Shows the bar, with the versions on a bilingual script only. */
function showBar(version: TranslationVersion | null): void {
  bar.hidden = false;
  versions.hidden = version === null;
  for (const b of versionButtons()) b.setAttribute('aria-pressed', String(b.dataset['version'] === version));
}

function versionButtons(): HTMLElement[] {
  return Array.from(versions.querySelectorAll<HTMLElement>('[data-version]'));
}

function markedVersion(): string | null {
  if (versions.hidden) return null;
  return versionButtons().find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset['version'] ?? null;
}

function render(layout: LayoutResult, texts: PageTexts, s: ViewSettings, uri: string, version: TranslationVersion | null): void {
  const sameDocument = uri === currentUri;
  const scrollY = window.scrollY;
  currentUri = uri;
  vscode.setState({ uri });
  geometryWidthEm = applyGeometry(layout.geometry).width;
  applySettings(s);
  showBar(version);
  container.innerHTML = renderPages(layout, texts);
  placeItems(container);
  collectMapped();
  fit();
  if (sameDocument) {
    ignoreScrollUntil = Date.now() + 300;
    window.scrollTo(0, scrollY);
  }
  if (activeLine >= 0) markActive(activeLine);
  void document.fonts.ready.then(() => {
    shrinkFontLines(container);
    post({
      type: 'rendered',
      pages: container.querySelectorAll('.page').length,
      mapped: mapped.length,
      fontReady: document.fonts.check('12px "Courier Prime"'),
      version: markedVersion(),
    });
  });
}

function isVisible(el: HTMLElement): boolean {
  return el.offsetParent !== null;
}

/** First visible mapped element at or after `line`. */
function elementForLine(line: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const m of mapped) {
    if (!isVisible(m.el)) continue;
    if (m.endLine >= line) return m.el;
    best = m.el;
  }
  return best;
}

function scrollToLine(line: number): void {
  const el = elementForLine(line);
  if (!el) return;
  ignoreScrollUntil = Date.now() + 300;
  const top = el.getBoundingClientRect().top + window.scrollY - barHeight() - 8;
  window.scrollTo(0, Math.max(0, top));
}

function markActive(line: number): void {
  activeLine = line;
  for (const m of mapped) m.el.classList.toggle('active', m.line <= line && line <= m.endLine);
}

/** Source line of the first mapped element visible at the top of the panel. */
function lineAtTop(): number | null {
  const top = barHeight();
  let lo = 0;
  let hi = mapped.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = mapped[mid];
    if (!m) break;
    const r = m.el.getBoundingClientRect();
    if (r.bottom > top) {
      found = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  for (let i = Math.max(0, found); i < mapped.length && found >= 0; i++) {
    const m = mapped[i];
    if (m && isVisible(m.el)) return m.line;
  }
  return null;
}

let scrollFrame = 0;
window.addEventListener('scroll', () => {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    if (Date.now() < ignoreScrollUntil || !settings?.scrollSync) return;
    const line = lineAtTop();
    if (line !== null) post({ type: 'revealLine', line });
  });
});

window.addEventListener('resize', fit);

versions.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-version]');
  // The mark moves when the pages come back in the version chosen.
  if (button && button.getAttribute('aria-pressed') !== 'true') post({ type: 'version', version: button.dataset['version'] as TranslationVersion });
});

const menuItems = (): HTMLElement[] => Array.from(exportMenu.querySelectorAll<HTMLElement>('[data-export]'));

function openMenu(open: boolean): void {
  exportMenu.hidden = !open;
  exportButton.setAttribute('aria-expanded', String(open));
  if (open) menuItems()[0]?.focus();
}

exportButton.addEventListener('click', () => openMenu(exportButton.getAttribute('aria-expanded') !== 'true'));

exportMenu.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-export]');
  if (!item) return;
  openMenu(false);
  post({ type: 'export', format: item.dataset['export'] as ExportFormatId });
});

/** The keys of a menu: arrows, Home and End move, Escape closes and goes back to the button. */
exportMenu.addEventListener('keydown', (event) => {
  const items = menuItems();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to: Record<string, number> = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 };
  const next = to[event.key];
  if (next !== undefined) items[next]?.focus();
  else if (event.key === 'Escape') {
    openMenu(false);
    exportButton.focus();
  } else return;
  event.preventDefault();
});

// A click elsewhere, in the page or out of it, or Tab out of the menu, closes it.
document.addEventListener('pointerdown', (event) => {
  if (!exportMenu.hidden && !(event.target as HTMLElement | null)?.closest('#export')) openMenu(false);
});
exportMenu.addEventListener('focusout', (event) => {
  const to = event.relatedTarget as HTMLElement | null;
  if (!to?.closest('#export')) openMenu(false);
});

/** Clicking text moves the editor cursor to the matching place in the source. */
container.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  const item = target?.closest<HTMLElement>('[data-l]');
  if (!item) return;
  const line = Number(item.dataset['l']);
  let offset: number | null = null;
  const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  const node = caret?.startContainer;
  const run = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null))?.closest<HTMLElement>('[data-s]');
  if (run && item.contains(run)) {
    const index = node?.nodeType === Node.TEXT_NODE ? (caret?.startOffset ?? 0) : 0;
    offset = Number(run.dataset['s']) + index;
  }
  post({ type: 'click', line, offset });
});

window.addEventListener('message', (event: MessageEvent<ToWebview>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'render':
      render(msg.layout, msg.texts, msg.settings, msg.uri, msg.version);
      break;
    case 'settings':
      applySettings(msg.settings);
      collectMapped();
      break;
    case 'scrollToLine':
      scrollToLine(msg.line);
      break;
    case 'activeLine':
      markActive(msg.line);
      break;
    case 'message':
      bar.hidden = true;
      container.innerHTML = '';
      container.textContent = msg.text;
      container.classList.add('message');
      return;
  }
  container.classList.remove('message');
});

post({ type: 'ready' });
