/**
 * What is printed around the script, the same on every page: the header, the footer and the
 * watermark. Each script has its own on its title page (`Header:`, `Footer:`, `Watermark:`);
 * the header may also come from the settings, for the scripts that have none.
 *
 * Each is one line, with places the script fills in: "{title} · {draft date}" becomes
 * "THE LAST TRAIN · March 3, 2026". None of them moves a line of the script: the layout does
 * not know them. The PDF, the HTML export and the preview all ask here what goes where; the
 * Final Draft and Fade In exports take the header and the footer as they are filled in here.
 */

import type { KnownTitleKey, Script } from './ast';
import { FORMAT } from './layout/geometry';
import { pageNumberColumn } from './layout/paginate';
import type { Page, PageGeometry } from './layout/types';
import { inlineToPlainText } from './parser/inline';

/** As printed, places filled in; an empty text prints nothing. */
export interface PageTexts {
  readonly header: string;
  readonly footer: string;
  readonly watermark: string;
}

export const PAGE_TEXT_KEYS = ['header', 'footer', 'watermark'] as const satisfies readonly (keyof PageTexts & KnownTitleKey)[];
const isPageText = (key: KnownTitleKey | null): boolean => (PAGE_TEXT_KEYS as readonly (string | null)[]).includes(key);

/** Values that do not come from the script: {date} (today, as the caller writes dates) and {file}. */
export interface PlaceValues {
  readonly date?: string;
  readonly file?: string;
}

const PLACE = /\{([^{}]+)\}/g;
/** What writers put between two parts of a header. */
export const SEPARATOR = '[\\u00b7\\u2022\\u2013\\u2014|/,:;-]';
const key = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '');
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The value of a title page key, on one line: "{title}", "{Draft date}", or any key of the writer's own. */
function titlePageValue(script: Script, name: string): string {
  const wanted = key(name);
  const authors = wanted === 'author' || wanted === 'authors';
  const lines = (script.titlePage?.entries ?? [])
    .filter((e) => !isPageText(e.knownKey))
    .filter((e) => key(e.key.text) === wanted || (e.knownKey !== null && key(e.knownKey) === wanted) || (authors && e.knownKey === 'author'))
    .flatMap((e) => e.values.map((v) => oneLine(inlineToPlainText(v))))
    .filter(Boolean);
  return lines.join(authors ? ', ' : ' ');
}

/** A text in which something was left out, without the separator that stood next to it. */
export function closeGaps(text: string): string {
  const edge = `(?:\\s|${SEPARATOR})+`;
  return oneLine(text)
    .replace(new RegExp(`(\\s${SEPARATOR}+)(?:\\s+${SEPARATOR}+)+(?=\\s|$)`, 'g'), '$1')
    .replace(new RegExp(`^${edge}|${edge}$`, 'g'), '');
}

/**
 * A text as printed. A place the script has nothing for is left out with the separator next to
 * it: "{title} · {draft date}" without a draft date is the title alone.
 */
export function fillPlaces(template: string, script: Script, values: PlaceValues = {}): string {
  let emptied = false;
  const filled = template.replace(PLACE, (_, name: string) => {
    const wanted = key(name);
    const value = wanted === 'date' ? (values.date ?? '') : wanted === 'file' ? (values.file ?? '') : titlePageValue(script, name);
    if (!value) emptied = true;
    return value;
  });
  return emptied ? closeGaps(filled) : oneLine(filled);
}

/** The places this script can fill, with their values: the title page keys that have one. */
export function placesOf(script: Script): { place: string; value: string }[] {
  const seen = new Set<string>();
  const out: { place: string; value: string }[] = [];
  for (const e of script.titlePage?.entries ?? []) {
    const name = e.key.text.trim().toLowerCase();
    if (!name || e.knownKey === 'titleFont' || isPageText(e.knownKey) || seen.has(key(name))) continue;
    seen.add(key(name));
    const value = titlePageValue(script, name);
    if (value) out.push({ place: `{${name}}`, value });
  }
  return out;
}

/** What the title page says, with its places; null when it does not have the line, '' when the line is empty. */
export function pageTextOf(script: Script, which: keyof PageTexts): string | null {
  const entries = (script.titlePage?.entries ?? []).filter((e) => e.knownKey === which);
  return entries.length ? oneLine(entries.flatMap((e) => e.values.map(inlineToPlainText)).join(' ')) : null;
}

/**
 * The three texts of a script. `settingsHeader` is the header of the settings, for a script
 * that says nothing of its own: an empty `Header:` line means no header in this script.
 */
export function pageTexts(script: Script, values: PlaceValues = {}, settingsHeader = ''): PageTexts {
  const text = (which: keyof PageTexts, otherwise = ''): string => fillPlaces(pageTextOf(script, which) ?? otherwise, script, values);
  return { header: text('header', settingsHeader), footer: text('footer'), watermark: text('watermark') };
}

// ---------------------------------------------------------------------------
// Where they print

/** Columns between the end of the header and the page number. */
const HEADER_GAP = 2;

/** A text that fits in `width` columns: cut with an ellipsis when it does not. */
function fitted(text: string, width: number): string {
  const chars = Array.from(text);
  if (chars.length <= width) return text;
  return width <= 0 ? '' : `${chars.slice(0, width - 1).join('').trimEnd()}${String.fromCharCode(0x2026)}`;
}

export interface PlacedText {
  readonly kind: 'number' | 'header' | 'footer';
  readonly text: string;
  /** Column of the first character, from the left edge of the paper. */
  readonly col: number;
  /** Row, from the top edge of the paper. */
  readonly row: number;
}

/**
 * What stands above and below the script on one page: the page number; the header beside it, on
 * the pages that have a number (not the first, unless `headerOnFirstPage`); the footer, on every
 * page. Nothing on the title page.
 */
export function textsAround(page: Page, geometry: PageGeometry, texts: Partial<PageTexts>, headerOnFirstPage = false): PlacedText[] {
  const out: PlacedText[] = [];
  const { left, right } = FORMAT.action;
  const numberAt = page.number ? pageNumberColumn(page.number) : null;
  if (page.number && numberAt !== null) out.push({ kind: 'number', text: page.number, col: numberAt, row: geometry.numberRow });
  if (page.kind !== 'body') return out;
  const header = oneLine(texts.header ?? '');
  if (header && (numberAt !== null || headerOnFirstPage)) {
    const end = numberAt === null ? right : numberAt - HEADER_GAP;
    out.push({ kind: 'header', text: fitted(header, end - left), col: left, row: geometry.numberRow });
  }
  const footer = oneLine(texts.footer ?? '');
  if (footer) out.push({ kind: 'footer', text: fitted(footer, right - left), col: left, row: geometry.footerRow });
  return out;
}

const WATERMARK_MAX_SIZE = 110;
/** Share of the page's diagonal the watermark covers, at most. */
const WATERMARK_SPAN = 0.72;
/** Every character of Courier advances 0.6 em. */
const ADVANCE = 0.6;

/** The middle of the capitals, where the watermark is centred: this far above the baseline, in em. */
export const WATERMARK_MIDDLE = 0.3;
/** A browser centres a line on the metrics of Courier Prime: its middle is this far above the baseline. */
const LINE_MIDDLE = (1600 - 700) / 2048 / 2;

/**
 * The watermark of a page whose size is given in points: its size, as large as fits, and its
 * angle, that of the diagonal from the bottom left to the top right (in radians).
 */
export function watermarkPlace(text: string, paper: { readonly width: number; readonly height: number }): { size: number; angle: number; width: number } {
  const ems = Array.from(text).length * ADVANCE;
  const size = Math.min(WATERMARK_MAX_SIZE, (Math.hypot(paper.width, paper.height) * WATERMARK_SPAN) / Math.max(ems, ADVANCE));
  return { size, angle: Math.atan2(paper.height, paper.width), width: ems * size };
}

/** The same place for a web page: a line of one em, centred on the page, whose em is a row (12 pt). */
export function watermarkCss(text: string, geometry: PageGeometry): { readonly em: number; readonly transform: string } {
  const { size, angle } = watermarkPlace(text, { width: geometry.width * 72, height: geometry.height * 72 });
  const round = (n: number): number => Math.round(n * 10000) / 10000;
  return { em: round(size / 12), transform: `rotate(${round((-angle * 180) / Math.PI)}deg) translateY(${round(WATERMARK_MIDDLE - LINE_MIDDLE)}em)` };
}
