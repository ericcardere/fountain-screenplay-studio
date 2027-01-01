/**
 * Export to Fade In (.fadein).
 *
 * A Fade In file is a ZIP archive holding one XML document, "document.xml", in the Open
 * Screenplay Format. The structure follows the format's own sample
 * (https://github.com/OpenScreenplayFormat/osf-sdk, version 4.0) and files saved by
 * Fade In 5, whose version the document says: only elements and attributes found there
 * are written. See docs/fadein.md
 * for every mapping decision.
 */

import type { Script } from '../ast';
import { titleFont, type FontSpec } from '../fonts';
import { FORMAT, pageGeometry } from '../layout/geometry';
import { layout } from '../layout';
import { textWidth } from '../layout/text';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutOptions } from '../layout/types';
import { utf8Encode } from '../utf8';
import { zip, type Deflate } from '../zip';
import type { PageTexts } from '../pageTexts';
import { completionLists, DEFAULT_PARAGRAPH_OPTIONS, paragraphsOf, titlePageRows, type Para, type ParagraphOptions, type ParagraphType, type Run } from './paragraphs';
import { XmlWriter, type Attributes } from './xml';

/**
 * Page settings (paper, labels, bold scene headings) shared with the preview, plus export
 * choices, and the header and the footer as printed (see pageTexts.ts).
 */
export interface FadeInOptions extends LayoutOptions, ParagraphOptions, Partial<Pick<PageTexts, 'header' | 'footer'>> {}

export const DEFAULT_FADEIN_OPTIONS: FadeInOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...DEFAULT_PARAGRAPH_OPTIONS };

/** The name of the script inside the archive. */
const DOCUMENT = 'document.xml';

/**
 * The version of the document: that of Fade In 5, which saves 50. A document saying 40 (the
 * version of the format's published sample) opens with a warning that it comes from an
 * older version of Fade In.
 */
const FORMAT_VERSION = 50;

const FONT = 'Courier Prime';

/** Lengths are in tenths of a millimetre. */
const PER_INCH = 254;
const PAPER = {
  letter: { width: 2159, height: 2794 },
  a4: { width: 2100, height: 2970 },
} as const;

/** Columns (tenths of an inch) to tenths of a millimetre. */
const length = (columns: number): number => Math.round(columns * 25.4);

const STYLE_OF: Readonly<Record<ParagraphType, string>> = {
  'Scene Heading': 'Scene Heading',
  Action: 'Action',
  Character: 'Character',
  Parenthetical: 'Parenthetical',
  Dialogue: 'Dialogue',
  Transition: 'Transition',
  General: 'Normal Text',
};

// ---------------------------------------------------------------------------
// Identity

/** FNV-1a over the UTF-16 units of a text, from a given start. */
function hash(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * An identifier in the form of a random UUID, derived from the text: the same script
 * gives the same file, whenever it is exported.
 */
function uuid(text: string, salt: number): string {
  const hex = [0, 1, 2, 3].map((k) => hash(text, salt * 4 + k).toString(16).padStart(8, '0')).join('');
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`.toUpperCase();
}

// ---------------------------------------------------------------------------
// Writing

/** Runs, in a font the writer chose when there is one (its style added to that of each run). */
function writeRuns(w: XmlWriter, runs: readonly Run[] | null, font?: FontSpec): void {
  if (!runs || runs.length === 0) {
    w.text('text', '');
    return;
  }
  for (const run of runs) {
    w.text('text', run.text, [
      ['font', font?.family],
      ['size', font ? String(font.size) : undefined],
      ['bold', run.style.includes('Bold') || font?.bold ? 1 : undefined],
      ['italic', run.style.includes('Italic') || font?.italic ? 1 : undefined],
      ['underline', run.style.includes('Underline') ? 1 : undefined],
    ]);
  }
}

/**
 * The text of a parenthetical without its parentheses: Fade In keeps the words only and
 * prints the parentheses itself.
 */
function withoutParentheses(runs: readonly Run[]): Run[] {
  const out = runs.map((r) => ({ ...r }));
  const first = out[0];
  const last = out[out.length - 1];
  if (!first || !last || !first.text.startsWith('(') || !last.text.endsWith(')')) return out;
  first.text = first.text.slice(1);
  last.text = last.text.slice(0, -1);
  return out.filter((r) => r.text.length > 0);
}

/**
 * One paragraph. `numbered`: the script has scene numbers, and every heading says its own
 * (an empty one for a scene without). `dual`: the character that opens a dual dialogue.
 */
function writePara(w: XmlWriter, p: Para, numbered: boolean, dual = false): void {
  w.open('para', [
    ['number', p.type === 'Scene Heading' && numbered ? (p.number ?? '') : undefined],
    // Fade In keeps one note for a paragraph: several are set apart by an empty line.
    ['note', p.notes.length ? p.notes.join('\n\n') : undefined],
    ['synopsis', p.summary?.length ? p.summary.join('\n') : undefined],
  ]);
  w.empty('style', [
    ['basestyle', STYLE_OF[p.type]],
    ['align', p.center ? 'center' : undefined],
    ['pagebreakbefore', p.startsNewPage ? 1 : undefined],
    ['dualdialogue', dual ? 1 : undefined],
  ]);
  writeRuns(w, p.type === 'Parenthetical' ? withoutParentheses(p.runs) : p.runs, p.font);
  w.close('para');
}

function writeParagraphs(w: XmlWriter, paras: readonly Para[], numbered: boolean): void {
  w.open('paragraphs');
  for (const p of paras) {
    if (!p.dual) {
      writePara(w, p, numbered);
      continue;
    }
    // The two speeches follow each other; the first character says they print side by side.
    // What the pair carries (notes, a page break) goes on that first paragraph.
    p.dual.forEach((d, i) => {
      const first = i === 0;
      writePara(w, first ? { ...d, notes: [...p.notes, ...d.notes], startsNewPage: p.startsNewPage || d.startsNewPage } : d, numbered, first);
    });
  }
  w.close('paragraphs');
}

/**
 * A text for a header or a footer of Fade In, where some characters stand for something: "#" is
 * the page number, "*" the colour of the page, "@" the date, "{Title}" the title. A backslash
 * before one of them makes it itself.
 */
const literal = (text: string): string => text.replace(/[#*@{]|\\(?=[#*@{?\\]|$)/g, (c) => `\\${c}`);

/** How Fade In writes the alignment of a header or a footer (2 is centred). */
const ALIGN = { left: 1, right: 3 } as const;

/**
 * The header line. It is one text with one alignment, and our pages have the header at the left
 * and the page number at the right: spaces between them put the number there, as the line is in
 * the font of the script. They leave room for the number of the last page, so that the header
 * starts at the margin on every page. A header too long for that stands just before the number.
 */
function headerLine(header: string, pages: number): { readonly text: string; readonly align: number } {
  if (!header) return { text: '#.', align: ALIGN.right };
  const gap = FORMAT.action.right - FORMAT.action.left - textWidth(header) - `${pages}.`.length;
  return { text: `${literal(header)}${' '.repeat(Math.max(2, gap))}#.`, align: gap >= 2 ? ALIGN.left : ALIGN.right };
}

function writeSettings(w: XmlWriter, o: FadeInOptions, pages: number): void {
  const header = headerLine(o.header ?? '', pages);
  const paper = PAPER[o.paper];
  const geometry = pageGeometry(o.paper);
  const marginTop = Math.round((geometry.topRows / 6) * PER_INCH);
  // The text column is the layout's: 60 characters wide from 1.5 in, and as many rows as the layout prints.
  const marginLeft = length(FORMAT.action.left);
  const marginRight = paper.width - marginLeft - length(FORMAT.action.right - FORMAT.action.left);
  const marginBottom = Math.floor(paper.height - marginTop - (geometry.linesPerPage / 6) * PER_INCH);
  w.empty('settings', [
    ['page_width', paper.width],
    ['page_height', paper.height],
    ['margin_top', marginTop],
    ['margin_bottom', marginBottom],
    ['margin_left', marginLeft],
    ['margin_right', marginRight],
    ['normal_linesperinch', '6.0'],
    ['element_spacing', '1.00'],
    ['break_on_sentences', 'true'],
    ['dialogue_continues', 'false'],
    ['dialogue_pagebreaks', 'true'],
    ['cont_text', o.continuedLabel],
    ['more_text', o.moreLabel],
    ['scenes_continue', 'false'],
    ['continued_text', 'CONTINUED'],
    ['number_continued', 'true'],
    ['scene_time_separator', ' - '],
    ['page_header', header.text],
    ['page_footer', literal(o.footer ?? '')],
    ['header_alignment', header.align],
    ['footer_alignment', o.footer ? ALIGN.left : ALIGN.right],
    ['header_first_page', 'false'],
    ['footer_first_page', o.footer ? 'true' : 'false'],
    ['pages_locked', 'false'],
    ['pages_combine', 'true'],
    ['pagenumber_start', 1],
    ['pagenumber_mode', '1AB'],
    // As Fade In 5 writes them: no revision is current, all are shown.
    ['revision', 0],
    ['document_revision', -1],
    ['revision_mode', 'false'],
    ['show_revisions', 'all'],
    ['selected_revisions', ''],
  ]);
}

/** The eight built-in styles, set where the layout prints each element. */
function writeStyles(w: XmlWriter, o: FadeInOptions, numbered: boolean): void {
  const font: Attributes = [['font', FONT], ['size', 12]];
  /** Indents count from the margins, which are those of action. */
  const indents = (f: { readonly left: number; readonly right: number }): Attributes => [
    ['leftindent', f.left > FORMAT.action.left ? length(f.left - FORMAT.action.left) : undefined],
    ['rightindent', f.right < FORMAT.action.right ? length(FORMAT.action.right - f.right) : undefined],
  ];
  const builtin = (name: string, index: number): Attributes => [['name', name], ['builtin', 1], ['builtin_index', index], ...(index ? ([['basestyle', 'Normal Text']] as Attributes) : [])];
  w.open('styles');
  w.empty('style', [...builtin('Normal Text', 0), ...font]);
  w.empty('style', [
    ...builtin('Scene Heading', 1),
    ['style_enter', 'Action'],
    ['style_tab_after', 'Action'],
    ...font,
    ['bold', o.boldSceneHeadings ? 1 : undefined],
    ['spacebefore', FORMAT.sceneHeading.spaceBefore.toFixed(1)],
    ['keepwithnext', 1],
    ['numbering', numbered ? 'true' : 'false'],
    // Locked: Fade In prints the numbers the script gives, not a count of its own.
    ['number_locked', numbered ? 'true' : 'false'],
    ['use_base_numbering', 'false'],
    ['autoomit', 'false'],
    ['number_skip_io', 'false'],
    ['number_mode', '1AB'],
    ['omitted_text', 'OMITTED'],
    ['number_start', 1],
    ['number_format', '#'],
    ['number_reset_after', 0],
    ['number_position', 3],
    ['allcaps', 1],
  ]);
  w.empty('style', [...builtin('Action', 2), ['style_tab_before', 'Character'], ['style_tab_after', 'Character'], ...font, ['spacebefore', FORMAT.action.spaceBefore.toFixed(1)]]);
  w.empty('style', [
    ...builtin('Character', 3),
    ['style_enter', 'Dialogue'],
    ['style_tab_before', 'Action'],
    ['style_tab_after', 'Action'],
    ...font,
    ['spacebefore', FORMAT.character.spaceBefore.toFixed(1)],
    ['keepwithnext', 1],
    ...indents(FORMAT.character),
  ]);
  w.empty('style', [...builtin('Parenthetical', 4), ['style_enter', 'Dialogue'], ['style_tab_before', 'Dialogue'], ['style_tab_after', 'Dialogue'], ...font, ['keepwithnext', 1], ...indents(FORMAT.parenthetical)]);
  w.empty('style', [...builtin('Dialogue', 5), ['style_enter', 'Action'], ['style_tab_before', 'Parenthetical'], ['style_tab_after', 'Parenthetical'], ...font, ...indents(FORMAT.dialogue)]);
  w.empty('style', [
    ...builtin('Transition', 6),
    ['style_enter', 'Scene Heading'],
    ['style_tab_after', 'Action'],
    ...font,
    ['spacebefore', FORMAT.transition.spaceBefore.toFixed(1)],
    ['align', 'right'],
    ...indents(FORMAT.transition),
  ]);
  w.empty('style', [...builtin('Shot', 7), ['style_enter', 'Action'], ['style_tab_after', 'Action'], ...font, ['spacebefore', '1.0'], ['keepwithnext', 1], ['allcaps', 1]]);
  w.empty('header_style', [['basestyle', 'Normal Text']]);
  w.empty('footer_style', [['basestyle', 'Normal Text']]);
  w.close('styles');
}

function writeTitlePage(w: XmlWriter, script: Script): void {
  const rows = titlePageRows(script.titlePage, titleFont(script));
  if (!rows.length) {
    w.empty('titlepage');
    return;
  }
  w.open('titlepage');
  for (const row of rows) {
    w.open('para');
    w.empty('style', [['basestyle', 'Normal Text'], ['align', row.align === 'Left' ? undefined : row.align.toLowerCase()]]);
    writeRuns(w, row.runs, row.font);
    w.close('para');
  }
  w.close('titlepage');
}

/** Fade In's auto-completion lists, filled from the script. */
function writeLists(w: XmlWriter, script: Script): void {
  const lists = completionLists(script);
  const list = (container: string, item: string, values: readonly string[]): void => {
    if (!values.length) {
      w.empty(container);
      return;
    }
    w.open(container);
    for (const v of values) w.empty(item, [['name', v]]);
    w.close(container);
  };
  w.open('lists');
  list('characters', 'character', lists.characters);
  list('locations', 'location', lists.locations);
  list('scene_intros', 'scene_intro', lists.sceneIntros.map((s) => `${s}.`));
  list('scene_times', 'scene_time', lists.timesOfDay);
  list('extensions', 'extension', lists.extensions);
  list('transitions', 'transition', lists.transitions);
  w.close('lists');
}

/** The XML document of a Fade In file (see `fadeInFile` to make the file itself). */
export function toFadeIn(script: Script, options: Partial<FadeInOptions> = {}): string {
  const o: FadeInOptions = { ...DEFAULT_FADEIN_OPTIONS, ...options };
  const paras = paragraphsOf(script, o);
  const all = paras.flatMap((p) => p.dual ?? [p]);
  const numbered = all.some((p) => p.type === 'Scene Heading' && p.number !== undefined);
  const pages = layout(script, { paper: o.paper, moreLabel: o.moreLabel, continuedLabel: o.continuedLabel, boldSceneHeadings: o.boldSceneHeadings, lyricsSymbol: o.lyricsSymbol }).pages.filter((p) => p.kind === 'body').length;
  const identity = all.map((p) => `${p.type}\t${p.runs.map((r) => r.text).join('')}`).join('\n');

  const w = new XmlWriter();
  w.open('document', [['type', 'Open Screenplay Format document'], ['version', FORMAT_VERSION]]);
  w.empty('info', [['uuid', uuid(identity, 0)], ['draft_uuid', uuid(identity, 1)], ['pagecount', Math.max(1, pages)]]);
  writeSettings(w, o, pages);
  writeStyles(w, o, numbered);
  writeParagraphs(w, paras, numbered);
  writeTitlePage(w, script);
  writeLists(w, script);
  w.close('document');
  return w.toString();
}

/**
 * The Fade In file holding a document: a ZIP archive with the one entry. The core has no
 * compression of its own: the caller passes raw deflate (node:zlib's deflateRawSync).
 */
export function fadeInFile(xml: string, deflateRaw: Deflate, date?: Date): Uint8Array {
  return zip([{ name: DOCUMENT, data: utf8Encode(xml) }], deflateRaw, date);
}
