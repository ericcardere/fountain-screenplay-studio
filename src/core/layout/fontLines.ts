/**
 * Lines in a font the writer chose (see fonts.ts): wrapped by estimated widths, centred on
 * the page, each followed by the empty rows its height takes on the 12 pt grid.
 */

import { estimatedWidth, fontRows, isFontMarker, type FontSpec } from '../fonts';
import { CENTER, FORMAT } from './geometry';
import { BOLD, linesFor, runsFor, wrap, type Slice, type StyledLine } from './text';
import type { ItemKind, LayoutItem } from './types';

/** Points in one column of the grid (1/10 inch). */
const COLUMN = 7.2;

/** The line without its font markers: they choose the font, they are not notes. */
export function withoutFontMarkers(t: StyledLine): StyledLine {
  return t.notes.some((n) => isFontMarker(n.text)) ? { ...t, notes: t.notes.filter((n) => !isFontMarker(n.text)) } : t;
}

/** Estimated width of the character at `i`, in columns (the second half of a surrogate pair: 0). */
function columnsOf(t: StyledLine, spec: FontSpec, i: number): number {
  const c = t.text.charCodeAt(i);
  if (c >= 0xdc00 && c <= 0xdfff) return 0;
  return estimatedWidth(String.fromCodePoint(t.text.codePointAt(i) ?? 32), spec, ((t.style[i] ?? 0) & BOLD) !== 0) / COLUMN;
}

/** A line in a font wrapped no wider (by estimate) than a line of action. */
export function wrapInFont(t: StyledLine, spec: FontSpec): Slice[] {
  return wrap(t.text, FORMAT.centered.right - FORMAT.centered.left, false, undefined, (_text, i) => columnsOf(t, spec, i));
}

/**
 * Rows of styled lines in a font: one row with the text, then empty rows. The text is no
 * wider (by estimate) than a line of action.
 */
export function fontLineRows(kind: ItemKind, lines: readonly StyledLine[], spec: FontSpec, fallbackLine: number): LayoutItem[][] {
  const out: LayoutItem[][] = [];
  const height = fontRows(spec);
  for (const line of lines) {
    const t = withoutFontMarkers(line);
    const slices = wrapInFont(t, spec);
    slices.forEach((slice, k) => {
      const runs = runsFor(t, slice, slices[k + 1]?.start ?? Number.POSITIVE_INFINITY);
      let width = 0;
      for (let i = slice.start; i < slice.end; i++) width += columnsOf(t, spec, i);
      const { line: first, endLine } = linesFor(t, slice, fallbackLine);
      out.push([{ kind, col: Math.max(0, Math.round(CENTER - width / 2)), runs, width: Math.ceil(width), line: first, endLine, font: spec }]);
      for (let r = 1; r < height; r++) out.push([]);
    });
  }
  return out;
}
