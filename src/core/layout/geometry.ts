/**
 * Page and element geometry.
 *
 * Element indents and spacing come from the reference file exported by FadeIn
 * (test/fixtures/fdx/fadein-reference.fdx, <ElementSettings>), shifted right by
 * 0.25 in so that action starts at the usual 1.5 in left margin. Widths are
 * unchanged. Values are in columns (1/10 in) from the left edge of the paper.
 * See docs/layout.md.
 */

import type { PageGeometry, PaperSize } from './types';

const PAPER: Record<PaperSize, { width: number; height: number }> = {
  letter: { width: 8.5, height: 11 },
  a4: { width: 8.27, height: 11.69 },
};

/** Top and bottom margins: 1 inch each; page number 0.5 inch from the top, footer 0.5 inch from the bottom. */
export function pageGeometry(paper: PaperSize): PageGeometry {
  const p = PAPER[paper];
  return {
    width: p.width,
    height: p.height,
    topRows: 6,
    numberRow: 3,
    footerRow: Math.floor(p.height * 6) - 4,
    // 6 rows per inch: 54 rows on US Letter, 58 on A4.
    linesPerPage: Math.floor((p.height - 2) * 6),
  };
}

export interface ElementFormat {
  /** Column where text starts. */
  readonly left: number;
  /** Column where text must end (exclusive). */
  readonly right: number;
  /** Blank rows before the element (unless at the top of a page). */
  readonly spaceBefore: number;
}

export const FORMAT = {
  sceneHeading: { left: 15, right: 75, spaceBefore: 2 },
  action: { left: 15, right: 75, spaceBefore: 1 },
  centered: { left: 15, right: 75, spaceBefore: 1 },
  character: { left: 40, right: 75, spaceBefore: 1 },
  /** First line hangs one column to the left (the opening parenthesis). */
  parenthetical: { left: 35, right: 55, spaceBefore: 0 },
  dialogue: { left: 28, right: 65, spaceBefore: 0 },
  lyrics: { left: 28, right: 65, spaceBefore: 0 },
  /** Right-aligned: text ends at `right`. */
  transition: { left: 55, right: 70, spaceBefore: 1 },
} as const satisfies Record<string, ElementFormat>;

/** Dual dialogue: two columns side by side, offsets relative to each column's start. */
export const DUAL = {
  columns: [15, 46] as const,
  width: 29,
  characterOffset: 8,
  parentheticalOffset: 4,
  parentheticalWidth: 20,
} as const;

/** Scene numbers in the margins: left one ends at this column, right one starts here. */
export const SCENE_NUMBER_LEFT_END = 13;
export const SCENE_NUMBER_RIGHT = 77;
/** Page numbers end at this column. */
export const PAGE_NUMBER_RIGHT = 75;
/** Centre column for centered text and the title page. */
export const CENTER = 45;
