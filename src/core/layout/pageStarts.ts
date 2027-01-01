/**
 * Where each page of a layout begins in the source text. The editor marks the page breaks
 * there and tells the writer which page the cursor is on.
 */

import type { LayoutResult, Page } from './types';

export interface PageStart {
  /** Body page, counted from 1 (the title page is not counted). */
  readonly page: number;
  /** Offset in the source of the first thing on the page. */
  readonly offset: number;
  /** The same place as a line (zero-based) and a column in it. */
  readonly line: number;
  readonly character: number;
  /** Only white space comes before it on its line: the page begins with that line. */
  readonly atLineStart: boolean;
  /** The line above is blank: the break falls between two paragraphs. */
  readonly afterBlankLine: boolean;
}

/** One list per layout: a layout never changes. */
const known = new WeakMap<LayoutResult, readonly PageStart[]>();

/** Offset of the first character of each line. */
function lineOffsets(source: string): number[] {
  const starts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

/** Index of the last value of `sorted` that is at most `value`, or -1. */
function lastAtMost(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if ((sorted[mid] ?? 0) <= value) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/**
 * The first thing of a page in the source: the sections, synopses and notes shown above its
 * first row, or the first printed character that comes from the text ("NAME (CONT'D)" does not).
 */
function firstOffset(page: Page, lines: readonly number[]): number | undefined {
  let first: number | undefined;
  const take = (offset: number | undefined): void => {
    if (offset !== undefined && (first === undefined || offset < first)) first = offset;
  };
  for (const entry of page.entries) {
    if (entry.type === 'annotation') {
      take(lines[entry.annotation.line]);
      continue;
    }
    let found = false;
    for (const item of entry.row.items) {
      for (const run of item.runs) {
        if (run.src < 0) continue;
        take(run.src);
        found = true;
      }
    }
    if (found) break;
  }
  return first;
}

/**
 * The place in `source` where each body page of its layout begins, in page order. A page with
 * nothing from the text on it is left out.
 */
export function pageStarts(result: LayoutResult, source: string): readonly PageStart[] {
  const done = known.get(result);
  if (done) return done;
  const lines = lineOffsets(source);
  const blank = (line: number): boolean => line >= 0 && line < lines.length && source.slice(lines[line], lines[line + 1] ?? source.length).trim() === '';
  const starts: PageStart[] = [];
  result.pages
    .filter((p) => p.kind === 'body')
    .forEach((page, index) => {
      const offset = firstOffset(page, lines);
      if (offset === undefined) return;
      const line = Math.max(0, lastAtMost(lines, offset));
      const lineStart = lines[line] ?? 0;
      starts.push({
        page: index + 1,
        offset,
        line,
        character: offset - lineStart,
        atLineStart: source.slice(lineStart, offset).trim() === '',
        afterBlankLine: blank(line - 1),
      });
    });
  known.set(result, starts);
  return starts;
}

/**
 * The page a place of the source is on: the last page that begins at or before it. 0 before
 * the first page (the title page, or blank lines at the top).
 */
export function pageAt(starts: readonly PageStart[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  let page = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = starts[mid];
    if (start && start.offset <= offset) {
      page = start.page;
      low = mid + 1;
    } else high = mid - 1;
  }
  return page;
}
