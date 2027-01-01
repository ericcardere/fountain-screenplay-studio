/**
 * Statistics webview script: renders the page, sizes the presence map to the
 * window, shows a tooltip for the scene under the pointer (or the keyboard focus),
 * sorts the characters table, and asks the editor to open what is clicked.
 */

import type { ScriptStats } from '../../core/query/stats';
import { DEFAULT_MAP_VIEW, type FromStats, type Locale, type MapView, type ToStats } from './protocol';
import {
  DEFAULT_SORT,
  LABEL_WIDTH,
  mapColumns,
  mapRows,
  renderCharacterTable,
  renderMap,
  renderPage,
  ROW_HEIGHT,
  tooltipHtml,
  type CharacterSortKey,
  type TableSort,
} from './render';

interface State {
  readonly view: MapView;
  readonly sort: TableSort;
}

interface VsCodeApi {
  postMessage(message: FromStats): void;
  setState(state: State): void;
  getState(): State | undefined;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const root = document.getElementById('stats') as HTMLElement;
const saved = vscode.getState();
let view: MapView = saved?.view ?? DEFAULT_MAP_VIEW;
let sort: TableSort = saved?.sort ?? DEFAULT_SORT;
let data: { stats: ScriptStats; title: string; locale: Locale } | null = null;
let columns: { x: number; w: number }[] = [];
let focus = { scene: 0, row: 0 };

function save(): void {
  vscode.setState({ view, sort });
}

function plotWidth(): number {
  const map = document.getElementById('map');
  return Math.max(200, (map?.clientWidth ?? 600) - LABEL_WIDTH - 8);
}

function drawMap(): void {
  const map = document.getElementById('map');
  if (!map || !data) return;
  const width = plotWidth();
  map.innerHTML = renderMap(data.stats, view, width, data.locale);
  columns = mapColumns(data.stats, view, width);
}

function render(): void {
  if (!data) return;
  root.innerHTML = renderPage(data.stats, data.title, data.locale, view, sort);
  drawMap();
}

function sceneAt(x: number): number {
  let lo = 0;
  let hi = columns.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (columns[mid]!.x <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function tooltip(): HTMLElement | null {
  return document.getElementById('tooltip');
}

/** Highlights a scene column (and a cell, when a row is given) and shows the tooltip near (clientX, clientY). */
function show(scene: number, row: number | null, clientX: number, clientY: number): void {
  if (!data) return;
  const col = columns[scene];
  if (!col) return;
  for (const r of Array.from(document.querySelectorAll<SVGRectElement>('.hover-col'))) {
    r.setAttribute('x', String(col.x));
    r.setAttribute('width', String(Math.max(1, col.w)));
  }
  const cell = document.querySelector<SVGRectElement>('.hover-cell');
  if (cell) {
    cell.setAttribute('x', String(col.x));
    cell.setAttribute('width', row === null ? '0' : String(Math.max(1, col.w)));
    cell.setAttribute('y', String((row ?? 0) * ROW_HEIGHT + 1));
    cell.setAttribute('height', row === null ? '0' : String(ROW_HEIGHT - 2));
  }
  const rows = mapRows(data.stats, view);
  const name = row === null ? null : (rows[row]?.name ?? null);
  const tip = tooltip();
  if (!tip) return;
  tip.innerHTML = tooltipHtml(data.stats, scene, name, data.locale);
  tip.hidden = false;
  const pad = 14;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const left = clientX + pad + w > window.innerWidth ? clientX - pad - w : clientX + pad;
  const top = clientY + pad + h > window.innerHeight ? clientY - pad - h : clientY + pad;
  tip.style.left = `${Math.max(4, left) + window.scrollX}px`;
  tip.style.top = `${Math.max(4, top) + window.scrollY}px`;
}

function hide(): void {
  const tip = tooltip();
  if (tip) tip.hidden = true;
  for (const r of Array.from(document.querySelectorAll<SVGRectElement>('.hover-col, .hover-cell'))) r.setAttribute('width', '0');
}

/** Which scene (and row) the pointer is on, if it is over the map or the lengths. */
function hit(e: PointerEvent | MouseEvent): { scene: number; row: number | null } | null {
  const target = e.target as Element | null;
  const svg = target?.closest('svg.map-plot, svg.map-length');
  if (!svg || !columns.length) return null;
  const box = svg.getBoundingClientRect();
  const scene = sceneAt(e.clientX - box.left);
  if (!svg.classList.contains('map-plot')) return { scene, row: null };
  const row = Math.floor((e.clientY - box.top) / ROW_HEIGHT);
  return { scene, row };
}

function reveal(line: number): void {
  vscode.postMessage({ type: 'reveal', line });
}

root.addEventListener('pointermove', (e) => {
  const h = hit(e);
  if (h) show(h.scene, h.row, e.clientX, e.clientY);
  else hide();
});
root.addEventListener('pointerleave', hide);

root.addEventListener('click', (e) => {
  if (!data) return;
  const target = e.target as HTMLElement;
  const h = hit(e);
  if (h) {
    const s = data.stats.scenes[h.scene];
    if (s) reveal(s.line);
    return;
  }
  const link = target.closest<HTMLElement>('[data-line]');
  if (link) {
    e.preventDefault();
    reveal(Number(link.dataset['line']));
    return;
  }
  const sortButton = target.closest<HTMLElement>('[data-sort]');
  if (sortButton) {
    const key = sortButton.dataset['sort'] as CharacterSortKey;
    sort = sort.key === key ? { key, descending: !sort.descending } : { key, descending: key !== 'name' && key !== 'first' };
    save();
    const table = document.getElementById('characters');
    if (table) table.innerHTML = renderCharacterTable(data.stats, sort, data.locale);
    return;
  }
  const order = target.closest<HTMLElement>('[data-order]')?.dataset['order'];
  const scale = target.closest<HTMLElement>('[data-scale]')?.dataset['scale'];
  if (order === 'appearance' || order === 'speeches') view = { ...view, order };
  else if (scale === 'scenes' || scale === 'pages') view = { ...view, scale };
  else if (target.matches('[data-mentions]')) view = { ...view, mentions: (target as HTMLInputElement).checked };
  else {
    const toggle = target.closest<HTMLElement>('[data-toggle="places"]');
    const table = document.getElementById('places');
    if (toggle && table) {
      const collapsed = table.classList.toggle('collapsed');
      toggle.textContent = (collapsed ? toggle.dataset['more'] : toggle.dataset['less']) ?? '';
    }
    return;
  }
  save();
  render();
});

// Keyboard: arrows move through scenes (left/right) and characters (up/down), Enter opens the scene.
root.addEventListener('keydown', (e) => {
  const map = document.getElementById('map');
  if (!data || !map || document.activeElement !== map || !columns.length) return;
  const rows = mapRows(data.stats, view).length;
  const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const move = moves[e.key];
  if (move) {
    e.preventDefault();
    focus = {
      scene: Math.min(columns.length - 1, Math.max(0, focus.scene + move[0])),
      row: Math.min(Math.max(0, rows - 1), Math.max(0, focus.row + move[1])),
    };
  } else if (e.key === 'Enter') {
    const s = data.stats.scenes[focus.scene];
    if (s) reveal(s.line);
    return;
  } else if (e.key === 'Escape') {
    hide();
    return;
  } else return;
  const svg = map.querySelector('svg.map-plot');
  const col = columns[focus.scene];
  if (!svg || !col) return;
  const box = svg.getBoundingClientRect();
  show(focus.scene, rows ? focus.row : null, box.left + col.x + col.w, box.top + (focus.row + 1) * ROW_HEIGHT);
});
root.addEventListener('focusout', (e) => {
  if ((e.target as HTMLElement).id === 'map') hide();
});

let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawMap, 100);
});

window.addEventListener('message', (event: MessageEvent<ToStats>) => {
  const msg = event.data;
  if (msg.type === 'stats') {
    const scrollY = window.scrollY;
    data = { stats: msg.stats, title: msg.title, locale: msg.locale };
    const open = Array.from(document.querySelectorAll('details')).map((d) => d.open);
    render();
    Array.from(document.querySelectorAll('details')).forEach((d, i) => (d.open = open[i] ?? false));
    window.scrollTo(0, scrollY);
  } else if (msg.type === 'message') {
    data = null;
    root.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = msg.text;
    root.appendChild(p);
  }
});

vscode.postMessage({ type: 'ready' });
