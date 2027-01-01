/**
 * Source preparation: boneyard removal, line splitting and position mapping.
 *
 * Boneyard (`/* … *\/`) is removed before anything else, the way other Fountain
 * tools do it: a line that contained only boneyard becomes an empty line.
 * The parser then works on this "clean" text, and every clean offset is mapped
 * back to the original text so that ranges always point at what the writer typed.
 */

import type { Boneyard, ParseIssue, Pos, Range } from '../ast';

/** Maps offsets of the original text to line/character positions. */
export class LineIndex {
  private readonly starts: number[];

  constructor(private readonly text: string) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 13 /* \r */) {
        if (text.charCodeAt(i + 1) === 10) i++;
        starts.push(i + 1);
      } else if (c === 10 /* \n */) {
        starts.push(i + 1);
      }
    }
    this.starts = starts;
  }

  get lineCount(): number {
    return this.starts.length;
  }

  pos(offset: number): Pos {
    const o = Math.max(0, Math.min(offset, this.text.length));
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.starts[mid] ?? 0) <= o) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo, character: o - (this.starts[lo] ?? 0), offset: o };
  }
}

/** Maps offsets of the clean text (boneyard removed) back to the original text. */
class OffsetMap {
  /** Kept segments: clean start, original start, length. Contiguous in clean space. */
  private readonly cleanStarts: number[] = [];
  private readonly origStarts: number[] = [];
  private readonly lengths: number[] = [];

  add(origStart: number, length: number, cleanStart: number): void {
    if (length <= 0) return;
    this.cleanStarts.push(cleanStart);
    this.origStarts.push(origStart);
    this.lengths.push(length);
  }

  /**
   * `bias` matters only at a point where boneyard was removed:
   * 'start' maps to the text after the boneyard, 'end' to the text before it.
   */
  toOriginal(clean: number, bias: 'start' | 'end'): number {
    const n = this.cleanStarts.length;
    if (n === 0) return clean;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.cleanStarts[mid] ?? 0) <= clean) lo = mid;
      else hi = mid - 1;
    }
    const cs = this.cleanStarts[lo] ?? 0;
    const os = this.origStarts[lo] ?? 0;
    const delta = clean - cs;
    if (delta === 0 && bias === 'end' && lo > 0) {
      return (this.origStarts[lo - 1] ?? 0) + (this.lengths[lo - 1] ?? 0);
    }
    return os + Math.max(0, delta);
  }
}

/** A line of the clean text. */
export interface CleanLine {
  /** Line text without its line ending. */
  readonly text: string;
  /** Offset of the first character in the clean text. */
  readonly start: number;
}

export interface PreparedSource {
  readonly original: string;
  readonly clean: string;
  readonly lines: readonly CleanLine[];
  readonly boneyards: Boneyard[];
  readonly issues: ParseIssue[];
  /** Range in the original text for a clean [start, end) interval. */
  range(cleanStart: number, cleanEnd: number): Range;
  /** Range in the original text for an original [start, end) interval. */
  originalRange(start: number, end: number): Range;
}

export function prepareSource(original: string): PreparedSource {
  const lineIndex = new LineIndex(original);
  const map = new OffsetMap();
  const boneyards: Boneyard[] = [];
  const issues: ParseIssue[] = [];
  const originalRange = (start: number, end: number): Range => ({
    start: lineIndex.pos(start),
    end: lineIndex.pos(end),
  });

  // 1. Remove boneyard regions.
  let clean = '';
  let cursor = 0;
  for (;;) {
    const open = original.indexOf('/*', cursor);
    if (open < 0) break;
    const close = original.indexOf('*/', open + 2);
    if (close < 0) {
      issues.push({ code: 'unclosed-boneyard', range: originalRange(open, open + 2) });
      break;
    }
    map.add(cursor, open - cursor, clean.length);
    clean += original.slice(cursor, open);
    boneyards.push({
      kind: 'boneyard',
      text: original.slice(open + 2, close),
      range: originalRange(open, close + 2),
    });
    cursor = close + 2;
  }
  map.add(cursor, original.length - cursor, clean.length);
  clean += original.slice(cursor);

  // A "*/" left in the clean text has no opening "/*".
  for (let i = clean.indexOf('*/'); i >= 0; i = clean.indexOf('*/', i + 2)) {
    const s = map.toOriginal(i, 'start');
    issues.push({ code: 'unopened-boneyard', range: originalRange(s, s + 2) });
  }

  // 2. Split the clean text into lines (\n, \r\n or \r).
  const lines: CleanLine[] = [];
  let lineStart = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (c === 10 || c === 13) {
      lines.push({ text: clean.slice(lineStart, i), start: lineStart });
      if (c === 13 && clean.charCodeAt(i + 1) === 10) i++;
      lineStart = i + 1;
    }
  }
  lines.push({ text: clean.slice(lineStart), start: lineStart });

  return {
    original,
    clean,
    lines,
    boneyards,
    issues,
    range(cleanStart: number, cleanEnd: number): Range {
      if (cleanEnd <= cleanStart) {
        // An empty range stays attached to the text before it (never jumps over boneyard).
        const p = map.toOriginal(cleanStart, 'end');
        return originalRange(p, p);
      }
      const s = map.toOriginal(cleanStart, 'start');
      const e = Math.max(s, map.toOriginal(cleanEnd, 'end'));
      return originalRange(s, e);
    },
    originalRange,
  };
}
