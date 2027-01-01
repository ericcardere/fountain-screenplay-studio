import type { Inline, ParseIssue, Range, Span } from '../ast';
import { parseInline, type Segment } from './inline';
import type { PreparedSource } from './source';

/** Shared helpers for the parser stages. All offsets are clean-text offsets. */
export class ParseContext {
  readonly issues: ParseIssue[];

  constructor(readonly src: PreparedSource) {
    this.issues = src.issues;
  }

  get lines(): PreparedSource['lines'] {
    return this.src.lines;
  }

  range = (start: number, end: number): Range => this.src.range(start, end);

  span(start: number, end: number): Span {
    return { text: this.src.clean.slice(start, end), range: this.range(start, end) };
  }

  inline(segments: readonly Segment[]): Inline[] {
    return parseInline(segments, this.src.clean, this.range, this.issues);
  }
}

/** Index of the first non-whitespace character. */
export function leadingWhitespace(text: string): number {
  let i = 0;
  while (i < text.length && /\s/.test(text[i] ?? '')) i++;
  return i;
}

/** Length of `text` without trailing whitespace. */
export function trimmedEnd(text: string): number {
  let e = text.length;
  while (e > 0 && /\s/.test(text[e - 1] ?? '')) e--;
  return e;
}

/** A segment of `text` (located at `base`) from `from` to `to`, whitespace trimmed on both ends. */
export function trimmedSegment(text: string, base: number, from = 0, to = text.length): Segment {
  let s = from;
  let e = to;
  while (s < e && /\s/.test(text[s] ?? '')) s++;
  while (e > s && /\s/.test(text[e - 1] ?? '')) e--;
  return { text: text.slice(s, e), start: base + s };
}
