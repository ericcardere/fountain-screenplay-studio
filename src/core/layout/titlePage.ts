/**
 * Title page (spec): Title, Credit, Author and Source centered; Contact and
 * Draft date at the lower left. Copyright, Notes and Revision go to the lower
 * right. Header, Footer and Watermark are printed around the pages of the script
 * (see pageTexts.ts). Other keys are not printed.
 */

import type { KnownTitleKey, TitlePage } from '../ast';
import type { FontSpec } from '../fonts';
import { fontLineRows } from './fontLines';
import { CENTER, FORMAT } from './geometry';
import { flatten, linesFor, runsFor, textWidth, wrap, type StyledLine } from './text';
import type { LayoutItem, Page, PageEntry } from './types';

const CENTERED: KnownTitleKey[] = ['title', 'credit', 'author', 'source'];
const LOWER_LEFT: KnownTitleKey[] = ['draftDate', 'contact'];
const LOWER_RIGHT: KnownTitleKey[] = ['copyright', 'revision', 'notes'];

const ON_THE_PAGE: ReadonlySet<KnownTitleKey | null> = new Set([...CENTERED, ...LOWER_LEFT, ...LOWER_RIGHT]);

/** Whether there is a page to print: not when the title page only says what goes around the others. */
export function printsTitlePage(tp: TitlePage | null): tp is TitlePage {
  return !!tp && tp.entries.some((e) => ON_THE_PAGE.has(e.knownKey));
}

type Align = 'center' | 'left' | 'right';

function linesOf(tp: TitlePage, keys: KnownTitleKey[], align: Align, blankBetween: boolean, titleFont: FontSpec | null = null): LayoutItem[][] {
  const out: LayoutItem[][] = [];
  const width = FORMAT.action.right - FORMAT.action.left;
  const half = align === 'center' ? width : Math.floor(width / 2);
  for (const key of keys) {
    for (const entry of tp.entries.filter((e) => e.knownKey === key)) {
      if (blankBetween && out.length > 0) out.push([]);
      for (const value of entry.values) {
        const styled: StyledLine[] = flatten(value);
        if (key === 'title' && titleFont) {
          out.push(...fontLineRows('title', styled, titleFont, entry.range.start.line));
          continue;
        }
        for (const t of styled) {
          const slices = wrap(t.text, half);
          slices.forEach((slice, k) => {
            const runs = runsFor(t, slice, slices[k + 1]?.start ?? Infinity);
            const w = runs.reduce((acc, r) => acc + textWidth(r.text), 0);
            const col =
              align === 'center' ? CENTER - Math.floor(w / 2) : align === 'left' ? FORMAT.action.left : FORMAT.action.right - w;
            const { line, endLine } = linesFor(t, slice, entry.range.start.line);
            out.push([{ kind: 'title', col, runs, width: w, line, endLine }]);
          });
        }
      }
    }
  }
  return out;
}

/** The title page; the title in `titleFont` when the writer chose one. */
export function layoutTitlePage(tp: TitlePage, linesPerPage: number, titleFont: FontSpec | null = null): Page {
  const center = linesOf(tp, CENTERED, 'center', true, titleFont);
  const left = linesOf(tp, LOWER_LEFT, 'left', false);
  const right = linesOf(tp, LOWER_RIGHT, 'right', false);
  const rows: LayoutItem[][] = Array.from({ length: linesPerPage }, () => []);
  // The centered block starts about a third of the way down the page.
  const centerStart = Math.max(0, Math.min(Math.round(linesPerPage / 3), linesPerPage - center.length));
  center.forEach((items, i) => rows[centerStart + i]?.push(...items));
  const leftStart = Math.max(0, linesPerPage - left.length);
  left.forEach((items, i) => rows[leftStart + i]?.push(...items));
  const rightStart = Math.max(0, linesPerPage - right.length);
  right.forEach((items, i) => rows[rightStart + i]?.push(...items));
  while (rows.length > 0 && (rows[rows.length - 1]?.length ?? 0) === 0) rows.pop();
  const entries: PageEntry[] = rows.map((items) => ({ type: 'row', row: { items } }));
  return { kind: 'title', number: null, entries };
}
