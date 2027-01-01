/**
 * Where scene headings and sections fall in a layout, counted in body rows from the
 * top of the first body page (page index × rows per page + row on the page). Scene
 * lengths and section lengths are differences between these positions.
 */

import type { LayoutResult } from './types';

export interface LayoutPositions {
  readonly linesPerPage: number;
  /** Source line of each scene heading → its row. */
  readonly headings: ReadonlyMap<number, number>;
  /** Source line of each section → the row it comes before. */
  readonly sections: ReadonlyMap<number, number>;
  /** Row just after the last printed row. */
  readonly totalRows: number;
}

export function layoutPositions(result: LayoutResult): LayoutPositions {
  const lpp = result.geometry.linesPerPage;
  const headings = new Map<number, number>();
  const sections = new Map<number, number>();
  let totalRows = 0;
  result.pages
    .filter((p) => p.kind === 'body')
    .forEach((page, pageIndex) => {
      let row = 0;
      for (const e of page.entries) {
        if (e.type === 'annotation') {
          if (e.annotation.kind === 'section' && !sections.has(e.annotation.line)) sections.set(e.annotation.line, pageIndex * lpp + row);
          continue;
        }
        for (const it of e.row.items) if (it.kind === 'sceneHeading' && !headings.has(it.line)) headings.set(it.line, pageIndex * lpp + row);
        row++;
      }
      totalRows = pageIndex * lpp + row;
    });
  return { linesPerPage: lpp, headings, sections, totalRows };
}

/** A length in rows as eighths of a page (at least one eighth). */
export function eighthsOf(rows: number, linesPerPage: number): number {
  return Math.max(1, Math.round((rows * 8) / linesPerPage));
}

/** Eighths written like Final Draft: "1/8", "6/8", "1 1/8", "2". */
export function formatEighths(e: number): string {
  const whole = Math.floor(e / 8);
  const rest = e % 8;
  if (whole === 0) return `${rest}/8`;
  return rest === 0 ? `${whole}` : `${whole} ${rest}/8`;
}
