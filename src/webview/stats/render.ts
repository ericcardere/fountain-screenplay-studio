/**
 * The statistics page as HTML. Pure (no DOM), so it can be tested outside a browser.
 *
 * Charts follow one method (see docs/stats.md): one colour for bars, a single-hue
 * ordered ramp for how much a character speaks in a scene, colours only for the
 * interior/exterior split (four fixed slots), every chart with a table twin, text
 * in the theme's ink, never in a data colour. No inline styles (the Content Security
 * Policy forbids them): sizes are SVG attributes, colours are CSS classes.
 */

import { formatEighths } from '../../core/layout/positions';
import type { CharacterStat, SceneCast, SceneStat, ScriptStats, Setting } from '../../core/query/stats';
import type { Locale, MapView } from './protocol';

type Text2 = { readonly en: string; readonly fr: string };

const TEXTS = {
  title: { en: 'Statistics', fr: 'Statistiques' },
  pages: { en: 'Pages', fr: 'Pages' },
  duration: { en: 'Estimated length', fr: 'Durée estimée' },
  scenes: { en: 'Scenes', fr: 'Scènes' },
  characters: { en: 'Speaking characters', fr: 'Personnages qui parlent' },
  places: { en: 'Places', fr: 'Lieux' },
  speeches: { en: 'Speeches', fr: 'Répliques' },
  words: { en: 'Words', fr: 'Mots' },
  inDialogue: { en: '{0} in dialogue', fr: 'dont {0} en dialogue' },
  method: {
    en: 'Length: one A4 page per minute (French convention). Speaking time: {0} words per minute. Words are counted in action and dialogue.',
    fr: 'Durée : une page A4 par minute. Temps de parole : {0} mots par minute. Les mots sont comptés dans l’action et les répliques.',
  },
  presence: { en: 'Who is in which scene', fr: 'Présence des personnages' },
  order: { en: 'Order', fr: 'Ordre' },
  byAppearance: { en: 'First appearance', fr: 'Apparition' },
  bySpeeches: { en: 'Most speeches', fr: 'Nombre de répliques' },
  width: { en: 'Width', fr: 'Largeur' },
  perScene: { en: 'One column per scene', fr: 'Une colonne par scène' },
  perLength: { en: 'Scene length', fr: 'Longueur des scènes' },
  showMentions: { en: 'Names in the action', fr: 'Noms dans l’action' },
  level1: { en: 'Named in the action', fr: 'Nommé dans l’action' },
  level2: { en: '1–2 speeches', fr: '1–2 répliques' },
  level3: { en: '3–5 speeches', fr: '3–5 répliques' },
  level4: { en: '6 speeches or more', fr: '6 répliques ou plus' },
  mapNote: {
    en: 'Click a scene to open it. “Named in the action”: the character’s name is written in the action of a scene where they do not speak (it may only be a mention).',
    fr: 'Cliquez sur une scène pour l’ouvrir. « Nommé dans l’action » : le nom du personnage est écrit dans l’action d’une scène où il ne parle pas (ce peut n’être qu’une évocation).',
  },
  length: { en: 'Length', fr: 'Longueur' },
  scene: { en: 'Scene', fr: 'Scène' },
  page: { en: 'Page', fr: 'Page' },
  allScenes: { en: 'All scenes (table)', fr: 'Toutes les scènes (tableau)' },
  number: { en: 'No.', fr: 'N°' },
  heading: { en: 'Scene heading', fr: 'En-tête' },
  cast: { en: 'Characters', fr: 'Personnages' },
  named: { en: 'named', fr: 'nommé' },
  character: { en: 'Character', fr: 'Personnage' },
  speakingTime: { en: 'Speaking time', fr: 'Temps de parole' },
  share: { en: 'Share of dialogue', fr: 'Part du dialogue' },
  scenesSpoken: { en: 'Scenes', fr: 'Scènes' },
  mentions: { en: 'Named only', fr: 'Nommé seulement' },
  span: { en: 'From – to', fr: 'De – à' },
  setting: { en: 'Interior / exterior', fr: 'Intérieur / extérieur' },
  int: { en: 'Interior', fr: 'Intérieur' },
  ext: { en: 'Exterior', fr: 'Extérieur' },
  intExt: { en: 'Interior / exterior', fr: 'Intérieur / extérieur' },
  other: { en: 'Not stated', fr: 'Non précisé' },
  times: { en: 'Time of day', fr: 'Moment de la journée' },
  noTime: { en: 'Not stated', fr: 'Non précisé' },
  place: { en: 'Place', fr: 'Lieu' },
  moreRows: { en: 'Show the {0} other places', fr: 'Afficher les {0} autres lieux' },
  fewerRows: { en: 'Show fewer places', fr: 'Afficher moins de lieux' },
  structure: { en: 'Structure', fr: 'Structure' },
  section: { en: 'Section', fr: 'Section' },
  starts: { en: 'Starts', fr: 'Début' },
  longestScenes: { en: 'Longest scenes', fr: 'Scènes les plus longues' },
  longestSpeeches: { en: 'Longest speeches', fr: 'Plus longues répliques' },
  beforeFirst: { en: 'before the first scene', fr: 'avant la première scène' },
  noScenes: { en: 'No scene heading yet: the map appears with the first one.', fr: 'Aucun en-tête de scène pour l’instant : la carte apparaît avec le premier.' },
  noCharacters: { en: 'No character speaks yet.', fr: 'Aucun personnage ne parle pour l’instant.' },
  speechesN: { en: '{0} speeches', fr: '{0} répliques' },
  speech1: { en: '1 speech', fr: '1 réplique' },
  wordsN: { en: '{0} words', fr: '{0} mots' },
  namedInAction: { en: 'named in the action', fr: 'nommé dans l’action' },
  absent: { en: 'not in this scene', fr: 'absent de cette scène' },
  sceneN: { en: 'Scene {0}', fr: 'Scène {0}' },
  numbered: { en: 'no. {0}', fr: 'n° {0}' },
  pageN: { en: 'page {0}', fr: 'page {0}' },
  sortBy: { en: 'Sort by {0}', fr: 'Trier par {0}' },
  mapLabel: {
    en: 'Map of {0} characters across {1} scenes. The same information is in the table “All scenes”.',
    fr: 'Carte de {0} personnages sur {1} scènes. Les mêmes informations sont dans le tableau « Toutes les scènes ».',
  },
} satisfies Record<string, Text2>;

export type TextKey = keyof typeof TEXTS;

export function t(key: TextKey, locale: Locale, ...args: (string | number)[]): string {
  return args.reduce<string>((s, a, i) => s.replace(`{${i}}`, String(a)), TEXTS[key][locale]);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

const tag = (locale: Locale): string => (locale === 'fr' ? 'fr-FR' : 'en-US');

export function formatNumber(n: number, locale: Locale): string {
  return new Intl.NumberFormat(tag(locale)).format(n);
}

export function formatPercent(x: number, locale: Locale): string {
  return new Intl.NumberFormat(tag(locale), { style: 'percent', maximumFractionDigits: 0 }).format(x);
}

/** "1 h 54", "52 min", "< 1 min". */
export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 1) return '< 1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** "15 min 42 s", "42 s". */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
}

const SETTINGS: readonly Setting[] = ['int', 'ext', 'intExt', 'other'];

// ---------------------------------------------------------------------------
// Presence map

/** 0: absent, 1: named in the action, 2: 1–2 speeches, 3: 3–5, 4: 6 or more. */
export function presenceLevel(c: SceneCast | undefined): 0 | 1 | 2 | 3 | 4 {
  if (!c) return 0;
  if (c.speeches === 0) return c.mentioned ? 1 : 0;
  return c.speeches <= 2 ? 2 : c.speeches <= 5 ? 3 : 4;
}

/** Map rows: characters in the chosen order. */
export function mapRows(stats: ScriptStats, view: MapView): CharacterStat[] {
  const rows = stats.characters.filter((c) => c.first >= 0 || (view.mentions && c.mentions > 0));
  return view.order === 'speeches' ? [...rows].sort((a, b) => b.speeches - a.speeches || b.words - a.words) : rows;
}

/** Left edge and width of each scene's column, in pixels. */
export function mapColumns(stats: ScriptStats, view: MapView, width: number): { x: number; w: number }[] {
  const n = stats.scenes.length;
  if (n === 0) return [];
  if (view.scale === 'scenes') return stats.scenes.map((_, i) => ({ x: (i * width) / n, w: width / n }));
  const total = stats.scenes.reduce((s, x) => s + x.eighths, 0);
  let acc = 0;
  return stats.scenes.map((s) => {
    const x = (acc * width) / total;
    acc += s.eighths;
    return { x, w: (s.eighths * width) / total };
  });
}

export const ROW_HEIGHT = 20;
export const LENGTH_HEIGHT = 56;
export const LABEL_WIDTH = 168;

const px = (n: number): string => String(Math.round(n * 10) / 10);

/** A "nice" step so that tick labels are at least `minGap` pixels apart. */
function tickStep(count: number, width: number, minGap = 44): number {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]) if ((width / Math.max(1, count)) * s >= minGap) return s;
  return 1000;
}

/** Tick positions: scene positions (1, 1+step…) or the scene where each page (1, 1+step…) starts. */
function ticks(stats: ScriptStats, view: MapView, cols: readonly { x: number; w: number }[], width: number): { x: number; label: string }[] {
  if (view.scale === 'scenes') {
    const step = tickStep(cols.length, width);
    const out: { x: number; label: string }[] = [];
    for (let i = 0; i < cols.length; i += step) out.push({ x: cols[i]!.x, label: String(i + 1) });
    return out;
  }
  const lastPage = stats.scenes[stats.scenes.length - 1]?.page ?? 1;
  const step = tickStep(lastPage, width);
  const out: { x: number; label: string }[] = [];
  for (let p = 1; p <= lastPage; p += step) {
    const i = stats.scenes.findIndex((s) => s.page >= p);
    if (i >= 0 && (out.length === 0 || cols[i]!.x - out[out.length - 1]!.x >= 30)) out.push({ x: cols[i]!.x, label: String(p) });
  }
  return out;
}

/** The presence map, scene lengths and axis, for a plot `width` pixels wide. */
export function renderMap(stats: ScriptStats, view: MapView, width: number, locale: Locale): string {
  if (stats.scenes.length === 0) return `<p class="empty">${escapeHtml(t('noScenes', locale))}</p>`;
  const rows = mapRows(stats, view);
  const cols = mapColumns(stats, view, width);
  const gapOf = (w: number): number => (w >= 6 ? 2 : w >= 3 ? 1 : 0);
  const tickList = ticks(stats, view, cols, width);
  const grid = (h: number): string => tickList.map((k) => `<line class="grid" x1="${px(k.x)}" x2="${px(k.x)}" y1="0" y2="${h}"/>`).join('');
  const height = rows.length * ROW_HEIGHT;

  let cells = '';
  rows.forEach((c, r) => {
    if (r % 2 === 1) cells += `<rect class="stripe" x="0" y="${r * ROW_HEIGHT}" width="${px(width)}" height="${ROW_HEIGHT}"/>`;
    stats.scenes.forEach((s, i) => {
      const cast = s.cast.find((x) => x.name === c.name);
      const level = presenceLevel(cast);
      if (level === 0 || (level === 1 && !view.mentions)) return;
      const col = cols[i]!;
      const gap = gapOf(col.w);
      cells += `<rect class="cell l${level}" x="${px(col.x + gap / 2)}" y="${r * ROW_HEIGHT + 3}" width="${px(Math.max(0.5, col.w - gap))}" height="${ROW_HEIGHT - 6}" rx="${col.w - gap >= 4 ? 2 : 0}"/>`;
    });
  });

  const maxEighths = Math.max(...stats.scenes.map((s) => s.eighths));
  let bars = '';
  stats.scenes.forEach((s, i) => {
    const col = cols[i]!;
    const gap = gapOf(col.w);
    const h = Math.max(1, (s.eighths / maxEighths) * (LENGTH_HEIGHT - 4));
    bars += `<rect class="len" x="${px(col.x + gap / 2)}" y="${px(LENGTH_HEIGHT - h)}" width="${px(Math.max(0.5, col.w - gap))}" height="${px(h)}" rx="${col.w - gap >= 4 ? 2 : 0}"/>`;
  });

  const labels = rows.map((c) => `<div class="map-label" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</div>`).join('');
  const axis = tickList.map((k) => `<text class="tick" x="${px(k.x + 2)}" y="12">${escapeHtml(k.label)}</text>`).join('');
  const hover = (h: number): string => `<rect class="hover-col" x="0" y="0" width="0" height="${h}"/>`;
  return `<div class="map-grid">
<div class="map-labels">${labels}</div>
<svg class="map-plot" width="${px(width)}" height="${height}" role="img" aria-label="${escapeHtml(t('mapLabel', locale, rows.length, stats.scenes.length))}">${grid(height)}${cells}${hover(height)}<rect class="hover-cell" x="0" y="0" width="0" height="0"/></svg>
<div class="map-label axis-label">${escapeHtml(t('length', locale))}</div>
<svg class="map-length" width="${px(width)}" height="${LENGTH_HEIGHT}" aria-hidden="true">${grid(LENGTH_HEIGHT)}<line class="base" x1="0" x2="${px(width)}" y1="${LENGTH_HEIGHT - 0.5}" y2="${LENGTH_HEIGHT - 0.5}"/>${bars}${hover(LENGTH_HEIGHT)}</svg>
<div class="map-label axis-label">${escapeHtml(t(view.scale === 'scenes' ? 'scene' : 'page', locale))}</div>
<svg class="map-axis" width="${px(width)}" height="16" aria-hidden="true">${axis}</svg>
</div>`;
}

/** Tooltip for a scene, and for a character in it when the pointer is on their row. */
export function tooltipHtml(stats: ScriptStats, sceneIndex: number, character: string | null, locale: Locale): string {
  const s = stats.scenes[sceneIndex];
  if (!s) return '';
  const where = [
    t('sceneN', locale, sceneIndex + 1),
    ...(s.number && s.number !== String(sceneIndex + 1) ? [t('numbered', locale, s.number)] : []),
    t('pageN', locale, s.page),
    formatEighths(s.eighths),
  ].join(' · ');
  let who = '';
  if (character) {
    const c = s.cast.find((x) => x.name === character);
    const what = !c
      ? t('absent', locale)
      : c.speeches === 0
        ? t('namedInAction', locale)
        : `${c.speeches === 1 ? t('speech1', locale) : t('speechesN', locale, c.speeches)}, ${t('wordsN', locale, formatNumber(c.words, locale))}`;
    who = `<div class="tt-who"><strong>${escapeHtml(what)}</strong> <span>${escapeHtml(character)}</span></div>`;
  }
  return `<div class="tt-head">${escapeHtml(s.heading)}</div><div class="tt-where">${escapeHtml(where)}</div>${who}`;
}

// ---------------------------------------------------------------------------
// Tables

export type CharacterSortKey = 'name' | 'speeches' | 'words' | 'seconds' | 'share' | 'scenes' | 'mentions' | 'first';

export interface TableSort {
  readonly key: CharacterSortKey;
  readonly descending: boolean;
}

export const DEFAULT_SORT: TableSort = { key: 'speeches', descending: true };

function barSvg(value: number, max: number, cls = 'bar'): string {
  const pct = max > 0 ? Math.max(value > 0 ? 1 : 0, (value / max) * 100) : 0;
  return `<svg class="${cls}" width="100%" height="8" aria-hidden="true"><rect width="${px(pct)}%" height="8" rx="4"/></svg>`;
}

/** Scenes are named by their position, like on the map's axis (the written number is in the tooltip and the full table). */
const sceneLabel = (_stats: ScriptStats, index: number, locale: Locale): string => (index < 0 ? t('beforeFirst', locale) : String(index + 1));

export function sortCharacters(characters: readonly CharacterStat[], sort: TableSort): CharacterStat[] {
  const value = (c: CharacterStat): number | string =>
    sort.key === 'name' ? c.name : sort.key === 'share' ? c.dialogueShare : sort.key === 'first' ? c.first : c[sort.key];
  return [...characters].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const cmp = typeof va === 'string' ? va.localeCompare(String(vb)) : va - (vb as number);
    return (sort.descending ? -cmp : cmp) || a.line - b.line;
  });
}

export function renderCharacterTable(stats: ScriptStats, sort: TableSort, locale: Locale): string {
  if (stats.characters.length === 0) return `<p class="empty">${escapeHtml(t('noCharacters', locale))}</p>`;
  const max = Math.max(...stats.characters.map((c) => c.speeches));
  const head = (key: CharacterSortKey, label: TextKey, numeric = true): string => {
    const active = sort.key === key;
    const aria = active ? ` aria-sort="${sort.descending ? 'descending' : 'ascending'}"` : '';
    return `<th${aria} class="${numeric ? 'num' : ''}"><button data-sort="${key}" title="${escapeHtml(t('sortBy', locale, t(label, locale)))}">${escapeHtml(t(label, locale))}</button></th>`;
  };
  const rows = sortCharacters(stats.characters, sort)
    .map(
      (c) => `<tr>
<td><a href="#" data-line="${c.line}">${escapeHtml(c.name)}</a></td>
<td class="num with-bar"><span>${formatNumber(c.speeches, locale)}</span>${barSvg(c.speeches, max)}</td>
<td class="num">${formatNumber(c.words, locale)}</td>
<td class="num">${escapeHtml(formatSeconds(c.seconds))}</td>
<td class="num">${escapeHtml(formatPercent(c.dialogueShare, locale))}</td>
<td class="num">${formatNumber(c.scenes, locale)}</td>
<td class="num">${c.mentions ? formatNumber(c.mentions, locale) : ''}</td>
<td class="num">${c.first < 0 ? escapeHtml(t('beforeFirst', locale)) : `${escapeHtml(sceneLabel(stats, c.first, locale))} – ${escapeHtml(sceneLabel(stats, c.last, locale))}`}</td>
</tr>`,
    )
    .join('');
  return `<table class="data characters">
<thead><tr>${head('name', 'character', false)}${head('speeches', 'speeches')}${head('words', 'words')}${head('seconds', 'speakingTime')}${head('share', 'share')}${head('scenes', 'scenesSpoken')}${head('mentions', 'mentions')}${head('first', 'span')}</tr></thead>
<tbody>${rows}</tbody></table>`;
}

function allScenesTable(stats: ScriptStats, locale: Locale): string {
  const castText = (s: SceneStat): string =>
    s.cast.map((c) => (c.mentioned ? `<span class="muted">${escapeHtml(c.name)} (${escapeHtml(t('named', locale))})</span>` : escapeHtml(c.name))).join(', ');
  const rows = stats.scenes
    .map(
      (s) =>
        `<tr><td class="num">${s.index + 1}</td><td class="num">${escapeHtml(s.number ?? '')}</td><td><a href="#" data-line="${s.line}">${escapeHtml(s.heading)}</a></td><td class="num">${s.page}</td><td class="num">${escapeHtml(formatEighths(s.eighths))}</td><td>${castText(s)}</td></tr>`,
    )
    .join('');
  return `<table class="data"><thead><tr><th class="num">${escapeHtml(t('scene', locale))}</th><th class="num">${escapeHtml(t('number', locale))}</th><th>${escapeHtml(t('heading', locale))}</th><th class="num">${escapeHtml(t('page', locale))}</th><th class="num">${escapeHtml(t('length', locale))}</th><th>${escapeHtml(t('cast', locale))}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

const PLACES_SHOWN = 12;

function placesTable(stats: ScriptStats, locale: Locale): string {
  const max = Math.max(1, ...stats.locations.map((l) => l.scenes));
  const rows = stats.locations
    .map(
      (l, i) =>
        `<tr class="${i >= PLACES_SHOWN ? 'extra' : ''}"><td><a href="#" data-line="${l.line}">${escapeHtml(l.name)}</a></td><td class="num with-bar"><span>${formatNumber(l.scenes, locale)}</span>${barSvg(l.scenes, max)}</td><td class="num">${escapeHtml(formatEighths(l.eighths))}</td><td>${escapeHtml(l.settings.map((s) => t(s, locale)).join(', '))}</td></tr>`,
    )
    .join('');
  const more = stats.locations.length - PLACES_SHOWN;
  const toggle =
    more > 0
      ? `<button class="link" data-toggle="places" data-more="${escapeHtml(t('moreRows', locale, more))}" data-less="${escapeHtml(t('fewerRows', locale))}">${escapeHtml(t('moreRows', locale, more))}</button>`
      : '';
  return `<table class="data places collapsed" id="places"><thead><tr><th>${escapeHtml(t('place', locale))}</th><th class="num">${escapeHtml(t('scenes', locale))}</th><th class="num">${escapeHtml(t('length', locale))}</th><th>${escapeHtml(t('setting', locale))}</th></tr></thead><tbody>${rows}</tbody></table>${toggle}`;
}

/** Interior/exterior: a thin segmented bar beside its figures (fixed colour per category). */
function settingsBlock(stats: ScriptStats, locale: Locale): string {
  const total = stats.scenes.length;
  if (!total) return '';
  let x = 0;
  const parts = SETTINGS.filter((s) => stats.settings[s] > 0);
  const segments = parts
    .map((s) => {
      const w = (stats.settings[s] / total) * 100;
      const r = `<rect class="seg s-${s}" x="${px(x)}%" y="0" width="${px(w)}%" height="8"/>`;
      x += w;
      return r;
    })
    .join('');
  const rows = parts
    .map(
      (s) =>
        `<li><svg class="swatch" width="10" height="10" aria-hidden="true"><rect class="seg s-${s}" width="10" height="10" rx="2"/></svg><span class="label">${escapeHtml(t(s, locale))}</span><span class="num">${formatNumber(stats.settings[s], locale)}</span><span class="num muted">${escapeHtml(formatPercent(stats.settings[s] / total, locale))}</span></li>`,
    )
    .join('');
  return `<svg class="segmented" width="100%" height="8" role="img" aria-label="${escapeHtml(t('setting', locale))}"><clipPath id="segmented-ends"><rect width="100%" height="8" rx="4"/></clipPath><g clip-path="url(#segmented-ends)">${segments}</g></svg><ul class="figures">${rows}</ul>`;
}

/** Time of day: ranked bars, one colour; "not stated" in grey. */
function timesBlock(stats: ScriptStats, locale: Locale): string {
  const rows = [...stats.times.map((x) => ({ label: x.label, n: x.scenes, muted: false })), ...(stats.scenesWithoutTime ? [{ label: t('noTime', locale), n: stats.scenesWithoutTime, muted: true }] : [])];
  if (!rows.length) return '';
  const max = Math.max(...rows.map((r) => r.n));
  return `<table class="data ranked"><tbody>${rows
    .map((r) => `<tr><td class="${r.muted ? 'muted' : ''}">${escapeHtml(r.label)}</td><td class="with-bar wide">${barSvg(r.n, max, r.muted ? 'bar muted-bar' : 'bar')}</td><td class="num">${formatNumber(r.n, locale)}</td></tr>`)
    .join('')}</tbody></table>`;
}

function structureBlock(stats: ScriptStats, locale: Locale): string {
  if (!stats.sections.length) return '';
  const max = Math.max(...stats.sections.map((s) => s.pages));
  const pages = (n: number): string => new Intl.NumberFormat(tag(locale), { maximumFractionDigits: 1 }).format(n);
  const rows = stats.sections
    .map(
      (s) =>
        `<tr><td class="${s.depth > 1 ? 'indent' : ''}"><a href="#" data-line="${s.line}">${escapeHtml(s.title)}</a></td><td class="num">${s.page}</td><td class="num with-bar"><span>${pages(s.pages)}</span>${barSvg(s.pages, max)}</td><td class="num">${formatNumber(s.scenes, locale)}</td></tr>`,
    )
    .join('');
  return `<section class="card"><h2>${escapeHtml(t('structure', locale))}</h2><table class="data"><thead><tr><th>${escapeHtml(t('section', locale))}</th><th class="num">${escapeHtml(t('starts', locale))}</th><th class="num">${escapeHtml(t('pages', locale))}</th><th class="num">${escapeHtml(t('scenes', locale))}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function longestBlocks(stats: ScriptStats, locale: Locale): string {
  const scenes = [...stats.scenes].sort((a, b) => b.eighths - a.eighths || a.index - b.index).slice(0, 5);
  const sceneRows = scenes
    .map((s) => `<tr><td class="num">${escapeHtml(sceneLabel(stats, s.index, locale))}</td><td><a href="#" data-line="${s.line}">${escapeHtml(s.heading)}</a></td><td class="num">${escapeHtml(formatEighths(s.eighths))}</td></tr>`)
    .join('');
  const speechRows = stats.longestSpeeches
    .map(
      (s) =>
        `<tr><td><a href="#" data-line="${s.line}">${escapeHtml(s.name)}</a></td><td class="num">${formatNumber(s.words, locale)}</td><td class="num">${escapeHtml(sceneLabel(stats, s.scene, locale))}</td></tr>`,
    )
    .join('');
  const scenesCard = scenes.length
    ? `<section class="card"><h2>${escapeHtml(t('longestScenes', locale))}</h2><table class="data"><thead><tr><th class="num">${escapeHtml(t('scene', locale))}</th><th>${escapeHtml(t('heading', locale))}</th><th class="num">${escapeHtml(t('length', locale))}</th></tr></thead><tbody>${sceneRows}</tbody></table></section>`
    : '';
  const speechesCard = stats.longestSpeeches.length
    ? `<section class="card"><h2>${escapeHtml(t('longestSpeeches', locale))}</h2><table class="data"><thead><tr><th>${escapeHtml(t('character', locale))}</th><th class="num">${escapeHtml(t('words', locale))}</th><th class="num">${escapeHtml(t('scene', locale))}</th></tr></thead><tbody>${speechRows}</tbody></table></section>`
    : '';
  return scenesCard || speechesCard ? `<div class="two">${scenesCard}${speechesCard}</div>` : '';
}

function tile(label: string, value: string, extra = ''): string {
  return `<div class="tile"><div class="tile-label">${escapeHtml(label)}</div><div class="tile-value">${escapeHtml(value)}</div>${extra ? `<div class="tile-extra">${escapeHtml(extra)}</div>` : ''}</div>`;
}

function toggleButton(group: string, value: string, label: string, pressed: boolean): string {
  return `<button class="seg-btn" data-${group}="${value}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
}

/** The whole page; the map is filled in by the script once it knows the width (`#map`). */
export function renderPage(stats: ScriptStats, title: string, locale: Locale, view: MapView, sort: TableSort): string {
  const legend = ([1, 2, 3, 4] as const)
    .filter((l) => l > 1 || view.mentions)
    .map((l) => `<li><svg class="swatch" width="14" height="10" aria-hidden="true"><rect class="cell l${l}" width="14" height="10" rx="2"/></svg>${escapeHtml(t(`level${l}`, locale))}</li>`)
    .join('');
  const settings = settingsBlock(stats, locale);
  const times = timesBlock(stats, locale);
  return `<header class="page-head"><h1>${escapeHtml(t('title', locale))}</h1><p class="subtitle">${escapeHtml(title)}</p></header>
<section class="tiles">
${tile(t('pages', locale), formatNumber(stats.pages, locale))}
${tile(t('duration', locale), stats.minutes < 0.5 ? formatDuration(stats.minutes) : `≈ ${formatDuration(stats.minutes)}`)}
${tile(t('scenes', locale), formatNumber(stats.scenes.length, locale))}
${tile(t('characters', locale), formatNumber(stats.characters.length, locale))}
${tile(t('places', locale), formatNumber(stats.locations.length, locale))}
${tile(t('speeches', locale), formatNumber(stats.speeches, locale))}
${tile(t('words', locale), formatNumber(stats.words.total, locale), stats.words.total ? t('inDialogue', locale, formatPercent(stats.words.dialogue / stats.words.total, locale)) : '')}
</section>
<p class="method">${escapeHtml(t('method', locale, stats.wordsPerMinute))}</p>
<section class="card">
<div class="card-head"><h2>${escapeHtml(t('presence', locale))}</h2>
<div class="controls">
<span class="control-label">${escapeHtml(t('order', locale))}</span><span class="seg-group">${toggleButton('order', 'appearance', t('byAppearance', locale), view.order === 'appearance')}${toggleButton('order', 'speeches', t('bySpeeches', locale), view.order === 'speeches')}</span>
<span class="control-label">${escapeHtml(t('width', locale))}</span><span class="seg-group">${toggleButton('scale', 'scenes', t('perScene', locale), view.scale === 'scenes')}${toggleButton('scale', 'pages', t('perLength', locale), view.scale === 'pages')}</span>
<label class="check"><input type="checkbox" data-mentions ${view.mentions ? 'checked' : ''}>${escapeHtml(t('showMentions', locale))}</label>
</div></div>
<ul class="legend">${legend}</ul>
<div id="map" tabindex="0"></div>
<p class="note">${escapeHtml(t('mapNote', locale))}</p>
${stats.scenes.length ? `<details><summary>${escapeHtml(t('allScenes', locale))}</summary>${allScenesTable(stats, locale)}</details>` : ''}
</section>
<section class="card"><h2>${escapeHtml(t('cast', locale))}</h2><div id="characters">${renderCharacterTable(stats, sort, locale)}</div></section>
${settings || times ? `<div class="two">${settings ? `<section class="card"><h2>${escapeHtml(t('setting', locale))}</h2>${settings}</section>` : ''}${times ? `<section class="card"><h2>${escapeHtml(t('times', locale))}</h2>${times}</section>` : ''}</div>` : ''}
${stats.locations.length ? `<section class="card"><h2>${escapeHtml(t('places', locale))}</h2>${placesTable(stats, locale)}</section>` : ''}
${structureBlock(stats, locale)}
${longestBlocks(stats, locale)}
<div id="tooltip" role="tooltip" hidden></div>`;
}
