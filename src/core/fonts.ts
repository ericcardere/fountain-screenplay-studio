/**
 * Fonts chosen by the writer for the title: on the title page (`Title Font: Arial 72 bold`)
 * and on centred lines that carry a marker (`> THE TITLE [[font: title]] <` or
 * `[[font: Arial 72]]`). Other Fountain programs ignore both: an unknown title page key and
 * a note are part of the format.
 *
 * The layout never sees the font itself: so that the preview, the PDF and the page marks of
 * the editor break pages in the same places whatever is installed, the width of a line is
 * estimated from standard metrics (those of Helvetica, which Arial shares; 0.6 em per
 * character for a monospace font). The PDF places the text with the real font and makes a
 * line smaller if it is wider than the estimate allowed.
 */

import type { Element, Inline, Script } from './ast';

export interface FontSpec {
  /** Family as the writer named it ("Arial", "Times New Roman"). */
  readonly family: string;
  /** In points. */
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** Sizes a marker may ask for, in points. */
export const FONT_SIZE_RANGE = { min: 6, max: 200 } as const;

const BOLD_WORDS = new Set(['bold', 'gras']);
const ITALIC_WORDS = new Set(['italic', 'italics', 'italique', 'oblique']);

/**
 * Reads "Arial 72 bold", "Times New Roman 40pt italic", "Futura 40", "Bodoni 72 28": the
 * size is the last number (a family may have one in its name; "\"Bodoni 72\"" in quotes
 * says so without a size), the words that are not a size or a style name the family.
 * Without a size, 12 pt. Null when there is no family, or the size is out of range.
 */
export function parseFontSpec(text: string): FontSpec | null {
  const quoted = /^\s*["“«]\s*([^"”»]+?)\s*["”»](.*)$/.exec(text);
  const words = (quoted ? quoted[2]! : text).trim().split(/\s+/).filter(Boolean);
  const isSize = (w: string): RegExpExecArray | null => /^(\d+(?:[.,]\d+)?)\s*(?:pt|pts|points?)?,?$/i.exec(w);
  let sizeAt = -1;
  for (let i = words.length - 1; i >= 0; i--) {
    if (isSize(words[i]!) && (quoted || words.slice(0, i).some((w) => !isStyle(w)))) {
      sizeAt = i;
      break;
    }
  }
  let bold = false;
  let italic = false;
  const family: string[] = quoted ? [quoted[1]!] : [];
  words.forEach((word, i) => {
    const lower = word.toLowerCase().replace(/,$/, '');
    if (i === sizeAt) return;
    if (BOLD_WORDS.has(lower)) bold = true;
    else if (ITALIC_WORDS.has(lower)) italic = true;
    else if (!quoted) family.push(word.replace(/,$/, ''));
  });
  if (!family.length || (!quoted && family.every((w) => isSize(w)))) return null;
  const size = sizeAt >= 0 ? Number(isSize(words[sizeAt]!)![1]!.replace(',', '.')) : 12;
  if (!(size >= FONT_SIZE_RANGE.min && size <= FONT_SIZE_RANGE.max)) return null;
  return { family: family.join(' '), size, bold, italic };
}

function isStyle(word: string): boolean {
  const lower = word.toLowerCase().replace(/,$/, '');
  return BOLD_WORDS.has(lower) || ITALIC_WORDS.has(lower);
}

/**
 * The family as a marker writes it: in quotes when it ends with a number ("Bodoni 72"), so the
 * number is not read as the size, or holds the word of a style ("Rockwell Extra Bold").
 */
function familyText(family: string): string {
  return /\d$/.test(family) || family.split(/\s+/).some(isStyle) ? `"${family}"` : family;
}

/** The spec as written in a marker: "Arial 72 bold". */
export function formatFontSpec(spec: FontSpec): string {
  return [familyText(spec.family), String(Math.round(spec.size * 100) / 100), spec.bold ? 'bold' : '', spec.italic ? 'italic' : ''].filter(Boolean).join(' ');
}

const MARKER = /^\s*(?:font|police)\s*:\s*(.*?)\s*$/i;
const TITLE_REFERENCE = /^(?:title|titre)$/i;

/** The value of a font marker note ("font: Arial 72" → "Arial 72"), or null for any other note. */
export function fontMarkerValue(note: string): string | null {
  return MARKER.exec(note)?.[1] ?? null;
}

/** The font of the title page, from its `Title Font` field. Null when there is none or it cannot be read. */
export function titleFont(script: Script): FontSpec | null {
  const entry = script.titlePage?.entries.find((e) => e.knownKey === 'titleFont');
  const value = entry?.values.map(inlineText).join(' ') ?? '';
  return value.trim() ? parseFontSpec(value) : null;
}

/** What a marker says: "title" is the font of the title page. */
export function resolveFontMarker(value: string, script: Script): FontSpec | null {
  return TITLE_REFERENCE.test(value.trim()) ? titleFont(script) : parseFontSpec(value);
}

function inlineText(nodes: readonly Inline[]): string {
  return nodes.map((n) => (n.kind === 'text' ? n.value : n.kind === 'emphasis' ? inlineText(n.children) : n.kind === 'lineBreak' ? ' ' : '')).join('');
}

/** The font markers of inline content, in order. */
export function fontMarkers(nodes: readonly Inline[]): string[] {
  const out: string[] = [];
  const visit = (list: readonly Inline[]): void => {
    for (const n of list) {
      if (n.kind === 'note') {
        const value = fontMarkerValue(n.text);
        if (value !== null) out.push(value);
      } else if (n.kind === 'emphasis') visit(n.children);
    }
  };
  visit(nodes);
  return out;
}

/** The font of a centred element: that of its first marker that can be read. */
export function centeredFont(el: Element, script: Script): FontSpec | null {
  if (el.kind !== 'centered') return null;
  for (const value of fontMarkers(el.content)) {
    const spec = resolveFontMarker(value, script);
    if (spec) return spec;
  }
  return null;
}

/**
 * The families a print of the script needs, each once (first spelling kept): that of the
 * title page when it has a title, and those of the centred lines with a marker.
 */
export function chosenFontFamilies(script: Script): string[] {
  const specs: FontSpec[] = [];
  const title = titleFont(script);
  if (title && script.titlePage?.entries.some((e) => e.knownKey === 'title')) specs.push(title);
  for (const el of script.elements) {
    const spec = centeredFont(el, script);
    if (spec) specs.push(spec);
  }
  const out = new Map<string, string>();
  for (const s of specs) {
    const key = s.family.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!out.has(key)) out.set(key, s.family.replace(/\s+/g, ' ').trim());
  }
  return [...out.values()];
}

/** A note that is a font marker: it chooses a font, it is not a note to print or to export. */
export const isFontMarker = (note: string): boolean => fontMarkerValue(note) !== null;

/** The same font: family (case and spaces aside), size and style. */
export function sameFont(a: FontSpec, b: FontSpec): boolean {
  return a.family.replace(/\s+/g, ' ').toLowerCase() === b.family.replace(/\s+/g, ' ').toLowerCase() && a.size === b.size && a.bold === b.bold && a.italic === b.italic;
}

// ---------------------------------------------------------------------------
// Estimated widths

/** Advance widths of Helvetica (Adobe's standard metrics, which Arial shares), in 1/1000 em, from space to tilde. */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667,
  722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556,
  278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722,
  722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556,
  333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
/** Characters beyond ASCII that titles use: [regular, bold]. */
const OTHERS: Readonly<Record<string, readonly [number, number]>> = {
  '…': [1000, 1000],
  '’': [222, 278],
  '‘': [222, 278],
  '“': [333, 500],
  '”': [333, 500],
  '«': [556, 556],
  '»': [556, 556],
  '–': [556, 556],
  '—': [1000, 1000],
  œ: [944, 944],
  Œ: [1000, 1000],
  æ: [889, 889],
  Æ: [1000, 1000],
  ß: [611, 611],
};

const MONOSPACE = /courier|mono|consol|menlo|monaco|typewriter|fixed/i;

/** Estimated advance of one character, in em. */
function charEm(ch: string, spec: FontSpec, bold: boolean): number {
  if (MONOSPACE.test(spec.family)) return 0.6;
  const heavy = spec.bold || bold;
  const code = ch.codePointAt(0) ?? 32;
  if (code < 0x20) return 0.278;
  const table = heavy ? BOLD : REGULAR;
  if (code <= 0x7e) return table[code - 0x20]! / 1000;
  const other = OTHERS[ch];
  if (other) return other[heavy ? 1 : 0] / 1000;
  if (code === 0xa0 || code === 0x202f || code === 0x2009) return 0.278;
  // A letter with an accent is as wide as the letter.
  const base = ch.normalize('NFD').charAt(0);
  if (base !== ch && base.charCodeAt(0) <= 0x7e) return table[base.charCodeAt(0) - 0x20]! / 1000;
  // Wide scripts (CJK) take a full em; anything else, an average letter.
  return code >= 0x2e80 ? 1 : 0.556;
}

/** Estimated width of a text in the font, in points. */
export function estimatedWidth(text: string, spec: FontSpec, bold = false): number {
  let em = 0;
  for (const ch of text) em += charEm(ch, spec, bold);
  return em * spec.size;
}

/** The rows of the 12 pt grid a line in this font takes: its height with ordinary leading (1.15 em). */
export function fontRows(spec: FontSpec): number {
  return spec.size <= 12 ? 1 : Math.ceil((spec.size * 1.15) / 12 - 1e-9);
}
