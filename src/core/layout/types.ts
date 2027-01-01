/**
 * Output of the layout engine: pages made of rows on a character grid.
 *
 * Units follow Courier 12 pt: 1 column = 1/10 inch, 1 row = 1/6 inch (12 pt).
 * Columns are counted from the LEFT EDGE OF THE PAPER; rows from the top margin.
 */

import type { FontSpec } from '../fonts';
import { BEAMED_NOTES } from '../notes';

export type PaperSize = 'a4' | 'letter';

export interface LayoutOptions {
  readonly paper: PaperSize;
  /** Printed at the bottom of a page when a speech continues on the next one. */
  readonly moreLabel: string;
  /** Added to the character name when a speech continues from the previous page. */
  readonly continuedLabel: string;
  /** Scene headings, and their numbers, in bold. */
  readonly boldSceneHeadings: boolean;
  /**
   * Print the notes ([[…]]) in italics where they are (PDF drafts). They then take
   * room, so pages break differently. Off for the preview, which shows notes apart.
   */
  readonly printNotes?: boolean;
  /**
   * Bilingual scripts: what becomes of the translations of the speeches ([[tr: …]]).
   * - 'none' (default): not printed, the script as it is spoken;
   * - 'side': beside the lines they translate, in italics (two columns);
   * - 'only': in place of the lines they translate, in italics, so that the reader can tell
   *   the line is spoken in another language. Lines without translation stay as they are.
   */
  readonly translations?: TranslationVersion;
  /**
   * The symbol printed before each line of lyrics: a musical note, or an empty string for
   * none. A line that wraps has it once, and goes on under its words; a line that already
   * starts with a note the writer typed gets no second one. It is never in the Fountain file.
   */
  readonly lyricsSymbol?: string;
}

export type TranslationVersion = 'none' | 'side' | 'only';

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
  paper: 'a4',
  moreLabel: '(MORE)',
  continuedLabel: "(CONT'D)",
  boldSceneHeadings: true,
  // Two beamed notes, unless another symbol is chosen.
  lyricsSymbol: BEAMED_NOTES,
};

export interface TextRun {
  readonly text: string;
  readonly bold?: true;
  readonly italic?: true;
  readonly underline?: true;
  /** Offset in the source of the first character, or -1 for generated text. */
  readonly src: number;
  /** A note anchored here (zero-width marker, `text` is empty). */
  readonly note?: string;
}

export type ItemKind =
  | 'sceneHeading'
  | 'sceneNumber'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'
  | 'centered'
  | 'lyrics'
  /** The translation of lines of dialogue, in a bilingual script. */
  | 'translation'
  | 'more'
  | 'continued'
  | 'title'
  | 'note';

/** A piece of text on one row. */
export interface LayoutItem {
  readonly kind: ItemKind;
  /** Column of the first character, from the left edge of the paper. */
  readonly col: number;
  readonly runs: readonly TextRun[];
  /** Width in columns. */
  readonly width: number;
  /** Source lines covered (zero-based), or -1 for generated text. */
  readonly line: number;
  readonly endLine: number;
  /**
   * A font the writer chose (title page title, centred line with a marker). The item is then
   * centred on the page; `width` is an estimate, and the item stands on the first of the
   * `fontRows` rows its height takes, the others left empty.
   */
  readonly font?: FontSpec;
}

export interface LayoutRow {
  readonly items: readonly LayoutItem[];
}

/** Non-printing content shown in the preview only. It never affects pagination. */
export type Annotation =
  | { readonly kind: 'section'; readonly depth: number; readonly text: string; readonly line: number }
  | { readonly kind: 'synopsis'; readonly text: string; readonly line: number }
  | { readonly kind: 'note'; readonly text: string; readonly line: number };

export type PageEntry =
  | { readonly type: 'row'; readonly row: LayoutRow }
  | { readonly type: 'annotation'; readonly annotation: Annotation };

export interface Page {
  readonly kind: 'title' | 'body';
  /** Printed page number ("2."), or null when none is printed (title page, page 1). */
  readonly number: string | null;
  readonly entries: readonly PageEntry[];
}

export interface PageGeometry {
  /** Paper size in inches. */
  readonly width: number;
  readonly height: number;
  /** Rows from the top edge of the paper to the first body row. */
  readonly topRows: number;
  /** Row (from the top edge) where the page number is printed. */
  readonly numberRow: number;
  /** Row (from the top edge) where the footer is printed. */
  readonly footerRow: number;
  /** Body rows per page. */
  readonly linesPerPage: number;
}

export interface LayoutResult {
  readonly geometry: PageGeometry;
  readonly pages: readonly Page[];
}
