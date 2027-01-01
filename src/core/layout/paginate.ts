/**
 * Pagination: places blocks on pages of a fixed number of rows.
 *
 * Rules (see docs/layout.md):
 * - no blank rows at the top of a page;
 * - a scene heading stays with the beginning of what follows it: it moves to the
 *   next page unless what follows really starts on this one (whole, or split where
 *   the rules below allow);
 * - action, centered text and lyrics split between rows, keeping at least two
 *   rows on each page, only after a row that ends a sentence (as Final Draft does
 *   with "break dialogue and action at sentences"); otherwise the block moves to
 *   the next page;
 * - a speech splits the same way, between dialogue rows, keeping the cue and at
 *   least two rows on the first page and two on the next, with (MORE) and
 *   "NAME (CONT'D)";
 * - a speech in two columns (its translation beside it) splits by the same rules, both
 *   columns at the same row: between two passages when one ends near enough the bottom of
 *   the page, else where both columns end a sentence, else where the spoken one does;
 * - dual dialogue, transitions and headings never split;
 * - a block taller than a whole page is cut where the page ends.
 */

import { FORMAT, PAGE_NUMBER_RIGHT } from './geometry';
import { textWidth } from './text';
import type { Block, BlockLine } from './blocks';
import type { Annotation, LayoutItem, LayoutOptions, Page, PageEntry } from './types';

interface PageBuilder {
  entries: PageEntry[];
  rows: number;
}

const MIN_ROWS_EACH_SIDE = 2;
/**
 * A speech in two columns: rows a better break may leave empty at the bottom of the page.
 * Between two passages (nothing is cut) is worth up to four rows; both columns at the end of
 * a sentence, rather than the spoken one alone, up to two.
 */
const PASSAGE_SLACK = 4;
const BOTH_SENTENCES_SLACK = 2;

function generated(kind: LayoutItem['kind'], text: string, col: number): LayoutItem {
  return { kind, col, runs: [{ text, src: -1 }], width: textWidth(text), line: -1, endLine: -1 };
}

/**
 * Number of rows of `b` to keep on a page that has `available` rows left
 * (MORE included for dialogue), or 0 if the block should not be split there.
 */
function splitPoint(b: Block, available: number): number {
  const n = b.lines.length;
  const candidates: number[] = [];
  if (b.split === 'lines') {
    for (let k = MIN_ROWS_EACH_SIDE; k <= n - MIN_ROWS_EACH_SIDE && k <= available; k++) candidates.push(k);
  } else if (b.split === 'dialogue') {
    for (let k = 1 + MIN_ROWS_EACH_SIDE; k <= n - MIN_ROWS_EACH_SIDE && k + 1 <= available; k++) {
      // The last row before (MORE) must be dialogue, not a cue or a parenthetical.
      const role = b.lines[k - 1]?.role;
      if (role === 'dialogue' || role === 'lyrics') candidates.push(k);
    }
  }
  // Only after a sentence: a paragraph or a speech without one moves whole to the next page.
  const atSentence = candidates.filter((k) => b.lines[k - 1]?.sentenceEnd);
  const last = atSentence[atSentence.length - 1] ?? 0;
  // Two columns: a better break a little higher is preferred to the lowest one.
  const best = (rank: number): number => atSentence.filter((k) => (b.lines[k - 1]?.cutRank ?? 4) <= rank).pop() ?? 0;
  const passage = best(1);
  if (passage && last - passage <= PASSAGE_SLACK) return passage;
  const both = best(2);
  if (both && last - both <= BOTH_SENTENCES_SLACK) return both;
  return last;
}

/**
 * Whether block `i` starts in `rows` rows: it fits whole, or splits there by the rules of
 * `splitPoint`. A block kept with the next (a heading) starts only if it fits whole and the
 * next starts after it.
 */
function startsIn(blocks: readonly Block[], i: number, rows: number): boolean {
  const b = blocks[i];
  if (!b) return true;
  if (b.keepWithNext) {
    if (b.lines.length > rows) return false;
    const next = blocks[i + 1];
    return !next || next.pageBreakBefore || startsIn(blocks, i + 1, rows - b.lines.length - next.spaceBefore);
  }
  return b.lines.length <= rows || splitPoint(b, rows) > 0;
}

export function paginate(blocks: readonly Block[], trailing: readonly Annotation[], linesPerPage: number, options: LayoutOptions): Page[] {
  const pages: PageBuilder[] = [];
  let page: PageBuilder = { entries: [], rows: 0 };
  const hasContent = (p: PageBuilder): boolean => p.entries.length > 0;
  const newPage = (): void => {
    pages.push(page);
    page = { entries: [], rows: 0 };
  };
  const pushRow = (line: BlockLine | { items: LayoutItem[] }): void => {
    page.entries.push({ type: 'row', row: { items: line.items } });
    page.rows++;
  };
  const pushBlank = (n: number): void => {
    for (let i = 0; i < n; i++) pushRow({ items: [] });
  };
  const pushAnnotations = (list: readonly Annotation[]): void => {
    for (const a of list) page.entries.push({ type: 'annotation', annotation: a });
  };

  for (let index = 0; index < blocks.length; index++) {
    const original = blocks[index];
    if (!original) continue;
    if (original.pageBreakBefore && hasContent(page)) newPage();
    // Annotations before the block go with its first row, wherever it lands.
    let before: readonly Annotation[] | null = original.annotationsBefore;
    const start = (): void => {
      if (before) pushAnnotations(before);
      before = null;
    };

    let lines = original.lines;
    let continued = false;
    for (let guard = 0; lines.length > 0 && guard < 10_000; guard++) {
      const space = page.rows === 0 || continued ? 0 : original.spaceBefore;
      const available = linesPerPage - page.rows - space;
      // A heading goes only where what follows it starts too (see startsIn).
      const fits = original.keepWithNext ? startsIn(blocks, index, available) : lines.length <= available;

      if (fits) {
        start();
        pushBlank(space);
        for (const l of lines) pushRow(l);
        break;
      }

      const block: Block = { ...original, lines };
      let keep = original.keepWithNext ? 0 : splitPoint(block, available);
      if (keep === 0 && page.rows > 0) {
        newPage();
        continued = false;
        continue;
      }
      if (keep === 0) {
        // Taller than a whole page: cut where the page ends.
        keep = Math.max(1, Math.min(lines.length, available - (original.split === 'dialogue' ? 1 : 0)));
        if (keep >= lines.length) {
          start();
          for (const l of lines) pushRow(l);
          break;
        }
      }
      start();
      pushBlank(space);
      for (const l of lines.slice(0, keep)) pushRow(l);
      let rest = lines.slice(keep);
      if (original.split === 'dialogue') {
        const cueCol = original.cueCol ?? FORMAT.character.left;
        pushRow({ items: [generated('more', options.moreLabel, cueCol)] });
        const cue = original.continuedCue ?? '';
        const cueItem = generated('continued', cue, cueCol);
        rest = [{ items: [cueItem], role: 'cue', sentenceEnd: false }, ...rest];
      }
      newPage();
      lines = rest;
      continued = true;
    }
    start();
    pushAnnotations(original.annotationsAfter);
  }
  pushAnnotations(trailing);
  if (hasContent(page) || pages.length === 0) pages.push(page);

  return pages.map((p, i) => {
    const n = i + 1;
    return { kind: 'body', number: n > 1 ? `${n}.` : null, entries: p.entries };
  });
}

/** Column where a page number starts so that it ends at the right margin. */
export function pageNumberColumn(text: string): number {
  return PAGE_NUMBER_RIGHT - textWidth(text);
}
