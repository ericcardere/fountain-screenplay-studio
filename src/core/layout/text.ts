/**
 * Styled text and word wrapping on a monospace grid.
 */

import type { Inline } from '../ast';
import type { TextRun } from './types';

export const BOLD = 1;
export const ITALIC = 2;
const UNDERLINE = 4;

/** One source line of styled text, with per-character source information. */
export interface StyledLine {
  text: string;
  style: number[];
  src: number[];
  line: number[];
  /** Notes anchored at a character index (zero-width). */
  notes: { index: number; text: string; line: number }[];
}

export interface FlattenOptions {
  uppercase?: boolean;
  italic?: boolean;
  bold?: boolean;
  /**
   * Italic markup switches italics instead of adding them: inside text that is in italics
   * as a whole (a translation), a stressed word comes out upright, as \emph does in LaTeX.
   */
  emphasisInverts?: boolean;
}

function emptyLine(): StyledLine {
  return { text: '', style: [], src: [], line: [], notes: [] };
}

/** Splits inline content at line breaks into styled lines. Tabs become four spaces. */
export function flatten(nodes: readonly Inline[], options: FlattenOptions = {}): StyledLine[] {
  const lines: StyledLine[] = [emptyLine()];
  const base = (options.italic ? ITALIC : 0) | (options.bold ? BOLD : 0);
  const visit = (list: readonly Inline[], style: number): void => {
    for (const n of list) {
      const cur = lines[lines.length - 1] ?? emptyLine();
      switch (n.kind) {
        case 'lineBreak':
          lines.push(emptyLine());
          break;
        case 'note':
          cur.notes.push({ index: cur.text.length, text: n.text, line: n.range.start.line });
          break;
        case 'emphasis':
          if (n.style === 'italic' && options.emphasisInverts) visit(n.children, style ^ ITALIC);
          else visit(n.children, style | (n.style === 'bold' ? BOLD : n.style === 'italic' ? ITALIC : UNDERLINE));
          break;
        case 'text': {
          const start = n.range.start.offset;
          const line = n.range.start.line;
          for (let i = 0; i < n.value.length; i++) {
            let ch = n.value[i] ?? '';
            if (ch === '\t') ch = '    ';
            else if (options.uppercase) {
              const up = ch.toUpperCase();
              if (up.length === 1) ch = up;
            }
            for (const c of ch) {
              cur.text += c;
              cur.style.push(style);
              cur.src.push(start + i);
              cur.line.push(line);
            }
          }
          break;
        }
      }
    }
  };
  visit(nodes, base);
  return lines;
}

/**
 * Styled lines followed by others, the first of these going on with the last line (pieces of
 * one paragraph flattened apart, each with its own style).
 */
export function appendStyled(lines: readonly StyledLine[], more: readonly StyledLine[]): StyledLine[] {
  const last = lines[lines.length - 1];
  const first = more[0];
  if (!last || !first) return [...lines, ...more];
  const joined: StyledLine = {
    text: last.text + first.text,
    style: [...last.style, ...first.style],
    src: [...last.src, ...first.src],
    line: [...last.line, ...first.line],
    notes: [...last.notes, ...first.notes.map((n) => ({ ...n, index: n.index + last.text.length }))],
  };
  return [...lines.slice(0, -1), joined, ...more.slice(1)];
}

/** A styled line without its first `n` characters. */
export function dropStart(t: StyledLine, n: number): StyledLine {
  if (n <= 0) return t;
  return {
    text: t.text.slice(n),
    style: t.style.slice(n),
    src: t.src.slice(n),
    line: t.line.slice(n),
    notes: t.notes.map((note) => ({ ...note, index: Math.max(0, note.index - n) })),
  };
}

/** A line of plain text in one style; `src` is the place of its first character in the source, or -1 for text the layout adds. */
export function plainStyled(text: string, src: number, line: number, style = 0): StyledLine {
  return {
    text,
    style: Array.from({ length: text.length }, () => style),
    src: Array.from({ length: text.length }, (_, i) => (src < 0 ? -1 : src + i)),
    line: Array.from({ length: text.length }, () => line),
    notes: [],
  };
}

function charWidth(text: string, i: number): number {
  const c = text.charCodeAt(i);
  return c >= 0xdc00 && c <= 0xdfff ? 0 : 1; // low surrogate: part of the previous character
}

export function textWidth(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) w += charWidth(text, i);
  return w;
}

export interface Slice {
  start: number;
  end: number;
}

/**
 * Punctuation that never starts a line, and that never ends one: French typography
 * puts a space before ! ? : ; and inside guillemets, and a line starting with "!"
 * or ending with "«" looks broken.
 */
const NO_BREAK_BEFORE = new Set(['!', '?', ':', ';', '\u00bb']);
const NO_BREAK_AFTER = new Set(['\u00ab']);

/** Whether a line may break at the space at `i` (a run of spaces counts as one). */
function canBreakAt(text: string, i: number): boolean {
  let j = i;
  while (text[j] === ' ') j++;
  let k = i - 1;
  while (k >= 0 && text[k] === ' ') k--;
  return !NO_BREAK_BEFORE.has(text[j] ?? '') && !NO_BREAK_AFTER.has(text[k] ?? '');
}

/**
 * Greedy word wrap. Breaks at spaces (never just before ! ? : ; or a closing
 * guillemet, nor after an opening one), or after a hyphen or dash; a word longer
 * than the line is cut. Leading spaces are kept only on the first line when
 * `keepIndent` is set (indented action). Always returns at least one slice.
 */
export function wrap(text: string, width: number, keepIndent = false, firstWidth = width, measure: (text: string, i: number) => number = charWidth): Slice[] {
  const out: Slice[] = [];
  const n = text.length;
  let pos = 0;
  if (!keepIndent) while (pos < n && text[pos] === ' ') pos++;
  let limit = Math.max(1, firstWidth);
  while (pos < n) {
    const start = pos;
    let col = 0;
    let i = pos;
    let lastBreak = -1;
    while (i < n) {
      const w = measure(text, i);
      if (col + w > limit + 1e-9) break;
      const c = text[i];
      if (c === ' ' && i > start && canBreakAt(text, i)) lastBreak = i;
      col += w;
      i++;
      if ((c === '-' || c === '\u2013' || c === '\u2014') && i < n && text[i] !== ' ') lastBreak = i;
    }
    let end: number;
    if (i >= n) end = n;
    else if (text[i] === ' ' && canBreakAt(text, i)) end = i;
    else if (lastBreak > start) end = lastBreak;
    else end = Math.max(i, start + 1);
    let e = end;
    while (e > start && text[e - 1] === ' ') e--;
    out.push({ start, end: e });
    pos = end;
    while (pos < n && text[pos] === ' ') pos++;
    limit = Math.max(1, width);
  }
  if (out.length === 0) out.push({ start: pos, end: pos });
  return out;
}

/** Builds text runs for a slice, inserting the notes anchored in [start, next). */
export function runsFor(t: StyledLine, slice: Slice, nextStart: number): TextRun[] {
  const runs: TextRun[] = [];
  const notes = t.notes.filter((n) => n.index >= slice.start && n.index < nextStart);
  let i = slice.start;
  const pushNotesAt = (index: number): void => {
    for (const n of notes) {
      if (n.index === index || (index === slice.end && n.index > slice.end)) {
        runs.push({ text: '', src: t.src[Math.min(index, t.src.length - 1)] ?? -1, note: n.text });
      }
    }
  };
  while (i < slice.end) {
    pushNotesAt(i);
    const style = t.style[i] ?? 0;
    let j = i + 1;
    // Text the layout added (the symbol before lyrics) never shares a run with the writer's:
    // a run points to one place in the source, or to none.
    const added = (t.src[i] ?? -1) < 0;
    while (j < slice.end && (t.style[j] ?? 0) === style && (t.src[j] ?? -1) < 0 === added && !notes.some((n) => n.index === j)) j++;
    const run: { text: string; src: number; bold?: true; italic?: true; underline?: true } = {
      text: t.text.slice(i, j),
      src: t.src[i] ?? -1,
    };
    if (style & BOLD) run.bold = true;
    if (style & ITALIC) run.italic = true;
    if (style & UNDERLINE) run.underline = true;
    runs.push(run);
    i = j;
  }
  pushNotesAt(slice.end);
  return runs;
}

/** Source line range covered by a slice. */
export function linesFor(t: StyledLine, slice: Slice, fallback: number): { line: number; endLine: number } {
  if (slice.end <= slice.start) return { line: t.line[slice.start] ?? fallback, endLine: t.line[slice.start] ?? fallback };
  return { line: t.line[slice.start] ?? fallback, endLine: t.line[slice.end - 1] ?? fallback };
}
