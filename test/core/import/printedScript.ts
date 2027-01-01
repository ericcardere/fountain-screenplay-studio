/**
 * What a script prints, as a list of comparable pieces: one per run of lines of the same
 * kind (action, character, dialogue, parenthetical, transition, centred, dual dialogue),
 * in reading order, with bold and italics marked and all spaces removed. Lines and pages
 * break differently from one program to another; the pieces do not depend on that.
 *
 * Two sources: our layout, and a PDF printed by Final Draft (read with Poppler's pdftohtml,
 * which gives each piece of text with its position and its bold or italic font). The kind
 * of a Final Draft line comes from its indent in the standard template.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LayoutResult } from '../../../src/core';
import { FORMAT } from '../../../src/core/layout/geometry';
import { elements, parseXml, textContent } from '../../../src/core/import/xml';

interface StyledChar {
  readonly c: string;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** A stretch of text on one row. */
interface Segment {
  readonly x: number;
  readonly xEnd: number;
  /** Height of the tallest text, in points: 12 for the script's Courier. */
  readonly height: number;
  readonly chars: StyledChar[];
}

interface Row {
  readonly y: number;
  readonly segments: Segment[];
}

/** Final Draft's (CONT'D) after a speech broken by action, and (MORE): left out (see the tests). */
const CONTINUED = /\s*\((?:CONT[’']D|MORE)\)\s*/gi;

const textOf = (chars: readonly StyledChar[]): string => chars.map((ch) => ch.c).join('');

/** Pieces of one kind as text without spaces, bold and italics marked as <b>…</b>, <i>…</i>. */
function piece(kind: string, chars: readonly StyledChar[]): string {
  let out = `${kind}: `;
  let bold = false;
  let italic = false;
  for (const ch of chars) {
    if (/\s/.test(ch.c)) continue;
    if (italic && !ch.italic) out += '</i>';
    if (bold && !ch.bold) out += '</b>';
    if (!bold && ch.bold) out += '<b>';
    if (!italic && ch.italic) out += '<i>';
    ({ bold, italic } = ch);
    out += ch.c;
  }
  return out + (italic ? '</i>' : '') + (bold ? '</b>' : '');
}

/** Removes (CONT'D) and (MORE) from styled text. */
function withoutContinued(chars: StyledChar[]): StyledChar[] {
  const text = textOf(chars);
  const keep = new Array<boolean>(chars.length).fill(true);
  for (const m of text.matchAll(CONTINUED)) for (let k = m.index; k < m.index + m[0].length; k++) keep[k] = false;
  return chars.filter((_, k) => keep[k]);
}

class Pieces {
  readonly list: { kind: string; chars: StyledChar[] }[] = [];
  private dual: { left: StyledChar[]; right: StyledChar[] } | null = null;

  add(kind: string, chars: readonly StyledChar[]): void {
    if (!textOf(chars).trim()) return;
    this.endDual();
    const last = this.list[this.list.length - 1];
    if (last && last.kind === kind) last.chars.push({ c: ' ', bold: false, italic: false }, ...chars);
    else this.list.push({ kind, chars: [...chars] });
  }

  /** Rows of a dual dialogue: each column is one piece, the left one first. */
  addDual(side: 'left' | 'right', chars: readonly StyledChar[]): void {
    this.dual ??= { left: [], right: [] };
    this.dual[side].push({ c: ' ', bold: false, italic: false }, ...chars);
  }

  get inDual(): boolean {
    return this.dual !== null;
  }

  endDual(): void {
    if (!this.dual) return;
    const { left, right } = this.dual;
    this.dual = null;
    this.list.push({ kind: 'dual', chars: left }, { kind: 'dual', chars: right });
  }

  strings(): string[] {
    this.endDual();
    return this.list.map((p) => piece(p.kind, p.chars));
  }
}

// ---------------------------------------------------------------------------
// Our layout

const KINDS: Readonly<Record<string, string>> = {
  sceneHeading: 'left',
  action: 'left',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  lyrics: 'dialogue',
  transition: 'transition',
  centered: 'centered',
};

/**
 * The printed pieces of our layout (body pages; scene numbers, notes, (MORE) and (CONT'D) left out).
 * With a Final Draft page, an action line indented with spaces takes the kind of the element
 * Final Draft prints at that indent from its action margin (a card's text set like dialogue).
 */
export function layoutPieces(result: LayoutResult, fd?: FinalDraftPage): string[] {
  const indentedKind = (kind: string, col: number, text: string): string => {
    // The layout may keep the spaces in the text or start the text further right.
    const spaces = col - FORMAT.action.left + /^ */.exec(text)![0].length;
    if (!fd || kind !== 'left' || spaces <= 0) return kind;
    const x = fd.actionIndent + spaces * 7.2;
    return kindAt({ x, xEnd: x + text.trim().length * 7.2, height: 12 }, result.geometry.width * 72, fd);
  };
  const pieces = new Pieces();
  const middle = (result.geometry.width * 10) / 2;
  for (const page of result.pages) {
    if (page.kind !== 'body') continue;
    // A dual dialogue never goes on to the next page.
    pieces.endDual();
    for (const entry of page.entries) {
      if (entry.type !== 'row') continue;
      const items = entry.row.items
        .filter((it) => KINDS[it.kind])
        .map((it) => ({
          col: it.col,
          kind: indentedKind(KINDS[it.kind]!, it.col, it.runs.map((r) => r.text).join('')),
          chars: withoutContinued(
            // A line in a font of its own is bold or italic as its font says, too.
            it.runs.flatMap((r) =>
              r.note !== undefined ? [] : [...r.text].map((c) => ({ c, bold: !!r.bold || !!it.font?.bold, italic: !!r.italic || !!it.font?.italic })),
            ),
          ),
        }))
        .filter((it) => textOf(it.chars).trim());
      if (!items.length) {
        pieces.endDual();
        continue;
      }
      if (items.length > 1 || pieces.inDual) {
        for (const it of items) pieces.addDual(it.col < middle ? 'left' : 'right', it.chars);
        continue;
      }
      pieces.add(items[0]!.kind, items[0]!.chars);
    }
  }
  return pieces.strings();
}

// ---------------------------------------------------------------------------
// Final Draft's PDF

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string): string =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e.startsWith('#x') || e.startsWith('#X') ? String.fromCodePoint(parseInt(e.slice(2), 16)) : e.startsWith('#') ? String.fromCodePoint(Number(e.slice(1))) : (ENTITIES[e] ?? m),
  );

/** Styled characters of pdftohtml's text content ("<b>", "<i>" around bold and italic text). */
function styledChars(content: string): StyledChar[] {
  const out: StyledChar[] = [];
  let bold = false;
  let italic = false;
  for (const m of content.matchAll(/<(\/?)([bi])>|<[^>]*>|([^<]+)/g)) {
    if (m[2]) {
      if (m[2] === 'b') bold = !m[1];
      else italic = !m[1];
    } else if (m[3]) for (const c of unescape(m[3])) out.push({ c, bold, italic });
  }
  return out;
}

export interface PdfPage {
  readonly width: number;
  readonly rows: Row[];
}

/**
 * The text of a PDF, page by page, in points from the top left corner. Null when
 * Poppler's pdftohtml is not installed.
 */
export function readPdf(file: string | Uint8Array): PdfPage[] | null {
  let xml: string;
  // pdftohtml reads files only: bytes go to a temporary one.
  const dir = typeof file === 'string' ? null : mkdtempSync(join(tmpdir(), 'pdf-'));
  const path = dir ? join(dir, 'file.pdf') : (file as string);
  try {
    if (dir) writeFileSync(path, file);
    xml = execFileSync('pdftohtml', ['-xml', '-i', '-zoom', '1', '-stdout', '-q', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
  return [...xml.matchAll(/<page [^>]*width="(\d+)"[^>]*>([\s\S]*?)<\/page>/g)].map(([, width, body]) => {
    const texts = [...body!.matchAll(/<text top="(\d+)" left="(\d+)" width="(\d+)" height="(\d+)" font="\d+">([\s\S]*?)<\/text>/g)]
      .map((m) => {
        const chars = styledChars(m[5]!);
        // Text drawn after spaces (an indented action line, in our PDF) starts where its first letter prints.
        const lead = chars.findIndex((ch) => ch.c !== ' ');
        const x = Number(m[2]) + (lead > 0 ? Math.round((lead * Number(m[3])) / chars.length) : 0);
        return { y: Number(m[1]), x, xEnd: Number(m[2]) + Number(m[3]), height: Number(m[4]), chars };
      })
      .sort((a, b) => a.y - b.y);
    // Texts of one line may sit a point or two apart (numbers, another font).
    const lines: (typeof texts)[] = [];
    for (const t of texts) {
      const line = lines.find((l) => Math.abs(l[0]!.y - t.y) <= 2);
      if (line) line.push(t);
      else lines.push([t]);
    }
    const rows = lines.map((line): Row => {
      const segments: Segment[] = [];
      for (const t of line.sort((a, b) => a.x - b.x)) {
        // Pieces in a different font on the same line touch: one segment. A wide gap starts another (dual dialogue).
        const last = segments[segments.length - 1];
        if (last && t.x - last.xEnd < 10) segments[segments.length - 1] = { x: last.x, xEnd: t.xEnd, height: Math.max(last.height, t.height), chars: [...last.chars, ...t.chars] };
        else segments.push({ x: t.x, xEnd: t.xEnd, height: t.height, chars: t.chars });
      }
      return { y: line[0]!.y, segments };
    });
    return { width: Number(width), rows };
  });
}

/** Where a Final Draft script prints its elements, in points from the edges of the paper. */
export interface FinalDraftPage {
  /** Left edge of each kind of line (first lines of parentheticals hang out a little). */
  readonly indents: readonly (readonly [number, string])[];
  /** Right edge of action lines: scene numbers end beyond it. */
  readonly right: number;
  /** Left edge of action lines. */
  readonly actionIndent: number;
  /** Page numbers and other headers print above it. */
  readonly top: number;
  /** The text of the title page, spaces removed: Final Draft may print it or not. */
  readonly titleText: string;
  readonly paper: 'a4' | 'letter';
  /** Scene headings are bold (style of the element). */
  readonly boldSceneHeadings: boolean;
}

const KIND_OF_TYPE: Readonly<Record<string, string>> = { Action: 'left', 'Scene Heading': 'left', General: 'left', Shot: 'left', Dialogue: 'dialogue', Parenthetical: 'parenthetical', Character: 'character' };

/**
 * Reads the page layout of a Final Draft file: indents of the elements (those of the
 * element settings, and those paragraphs give themselves), margins, paper, title page.
 */
export function finalDraftPage(fdx: string): FinalDraftPage {
  const root = parseXml(fdx);
  const indents: [number, string][] = [];
  const addIndents = (type: string | undefined, attrs: Readonly<Record<string, string>>): void => {
    const kind = KIND_OF_TYPE[type ?? ''];
    if (!kind || attrs['LeftIndent'] === undefined) return;
    const left = Number(attrs['LeftIndent']);
    for (const x of [left * 72, (left + Number(attrs['FirstIndent'] ?? 0)) * 72]) if (!indents.some(([y, k]) => y === x && k === kind)) indents.push([x, kind]);
  };
  let right = 0;
  let actionIndent = 108;
  let boldSceneHeadings = false;
  for (const e of elements(root, 'ElementSettings')) {
    if (e.attrs['Type'] === 'Scene Heading') boldSceneHeadings = /bold/i.test(elements(e, 'FontSpec')[0]?.attrs['Style'] ?? '');
    const spec = elements(e, 'ParagraphSpec')[0];
    if (!spec) continue;
    addIndents(e.attrs['Type'], spec.attrs);
    if (e.attrs['Type'] === 'Action') {
      right = Number(spec.attrs['RightIndent'] ?? 7.5) * 72;
      actionIndent = Number(spec.attrs['LeftIndent'] ?? 1.5) * 72;
    }
  }
  for (const p of elements(elements(root, 'Content')[0] ?? root, 'Paragraph')) addIndents(p.attrs['Type'], p.attrs);
  const pageLayout = elements(root, 'PageLayout')[0];
  const width = Number(elements(pageLayout ?? root, 'PageSize')[0]?.attrs['Width'] ?? 8.5);
  const titlePage = elements(elements(root, 'TitlePage')[0] ?? root, 'Content')[0];
  return {
    indents,
    right,
    actionIndent,
    top: Number(pageLayout?.attrs['TopMargin'] ?? 72) - 6,
    titleText: titlePage ? textContent(titlePage).replace(/\s+/g, '') : '',
    paper: width < 8.4 ? 'a4' : 'letter',
    boldSceneHeadings,
  };
}

/** Kinds of the built-in styles of a Fade In file. */
const KIND_OF_STYLE: Readonly<Record<string, string>> = { 'Normal Text': 'left', Action: 'left', 'Scene Heading': 'left', Shot: 'left', Dialogue: 'dialogue', Parenthetical: 'parenthetical', Character: 'character' };

/**
 * Reads the page layout of a Fade In document (the XML inside the file), in the same terms
 * as a Final Draft page: lengths there are tenths of a millimetre, indents count from the margins.
 */
export function fadeInPage(xml: string): FinalDraftPage {
  const root = parseXml(xml);
  const points = (v: string | undefined, otherwise: number): number => ((v === undefined ? otherwise : Number(v)) / 254) * 72;
  const settings = elements(root, 'settings')[0]?.attrs ?? {};
  const margin = points(settings['margin_left'], 381);
  const width = points(settings['page_width'], 2159);
  const styles = elements(elements(root, 'styles')[0] ?? root, 'style');
  const indents: [number, string][] = [];
  for (const s of styles) {
    const kind = KIND_OF_STYLE[s.attrs['name'] ?? ''];
    if (!kind) continue;
    const x = margin + points(s.attrs['leftindent'], 0);
    // The opening parenthesis hangs out one character.
    for (const at of kind === 'parenthetical' ? [x, x - 7.2] : [x]) if (!indents.some(([y, k]) => y === at && k === kind)) indents.push([at, kind]);
  }
  const heading = styles.find((s) => s.attrs['name'] === 'Scene Heading');
  const titlePage = elements(root, 'titlepage')[0];
  return {
    indents,
    right: width - points(settings['margin_right'], 254),
    actionIndent: margin,
    top: points(settings['margin_top'], 254) - 6,
    titleText: titlePage ? textContent(titlePage).replace(/\s+/g, '') : '',
    paper: width < 8.4 * 72 ? 'a4' : 'letter',
    boldSceneHeadings: heading?.attrs['bold'] === '1',
  };
}

/** The kind of a line printed from `x` to `xEnd` (points), by where it stands on the page. */
/**
 * Where our own layout prints its elements, in the same terms as a Final Draft page: to read
 * back a PDF we exported.
 */
export function layoutPage(result: LayoutResult): FinalDraftPage {
  const at = (col: number): number => col * 7.2;
  const titleText = result.pages
    .filter((p) => p.kind !== 'body')
    .flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items.flatMap((it) => it.runs.map((r) => r.text)) : [])))
    .join('')
    .replace(/\s+/g, '');
  return {
    indents: [
      [at(FORMAT.action.left), 'left'],
      [at(FORMAT.character.left), 'character'],
      [at(FORMAT.parenthetical.left), 'parenthetical'],
      [at(FORMAT.parenthetical.left - 1), 'parenthetical'],
      [at(FORMAT.dialogue.left), 'dialogue'],
    ],
    right: at(FORMAT.action.right),
    actionIndent: at(FORMAT.action.left),
    top: result.geometry.topRows * 12 - 6,
    titleText,
    paper: result.geometry.width < 8.4 ? 'a4' : 'letter',
    boldSceneHeadings: true,
  };
}

function kindAt(s: { readonly x: number; readonly xEnd: number; readonly height: number }, pageWidth: number, fd: FinalDraftPage): string {
  // Positions come rounded to the point, one off at times. Text in a larger font (a title) is placed by hand.
  const indent = s.height <= 14 ? fd.indents.find(([x]) => Math.abs(s.x - x) <= 1.5) : undefined;
  if (indent) return indent[1];
  const centre = (s.x + s.xEnd) / 2;
  if (Math.abs(centre - pageWidth / 2) <= 30) return 'centered';
  if (s.xEnd > pageWidth - 160 && s.x > pageWidth / 2) return 'transition';
  return `x=${Math.round(s.x)}`;
}

/** Scene numbers (beside headings, outside the text) and the rows above the top margin are not script text. */
function printedSegments(row: Row, fd: FinalDraftPage): Segment[] {
  if (row.y < fd.top) return [];
  const left = Math.min(...fd.indents.map(([x]) => x));
  return row.segments.filter((s) => !(/^\s*[A-Z]?\d+[A-Z]*\s*$/.test(textOf(s.chars)) && (s.xEnd < left || s.xEnd > fd.right)));
}

/**
 * The printed pieces of a Final Draft PDF. Page and scene numbers, (MORE) and (CONT'D)
 * are left out, and so is the character name Final Draft repeats at the top of a page
 * when a speech goes on from the previous one.
 */
export function pdfPieces(pages: readonly PdfPage[], fd: FinalDraftPage): string[] {
  const pieces = new Pieces();
  let speechGoesOn = false;
  for (const page of pages.slice(titlePages(pages, fd))) {
    const middle = page.width / 2;
    let lastY = -Infinity;
    let first = true;
    let more = false;
    for (const row of page.rows) {
      const segments = printedSegments(row, fd)
        .map((s) => {
          if (/^\s*\(MORE\)\s*$/.test(textOf(s.chars))) more = true;
          return { ...s, chars: withoutContinued(s.chars) };
        })
        .filter((s) => textOf(s.chars).trim());
      if (!segments.length) continue;
      if (pieces.inDual && row.y - lastY > 13) pieces.endDual();
      lastY = row.y;
      const repeatedName = first && speechGoesOn && segments.length === 1 && kindAt(segments[0]!, page.width, fd) === 'character';
      first = false;
      if (repeatedName) continue;
      const bothSides = segments.some((s) => s.x < middle - 20) && segments.some((s) => s.x > middle + 20);
      if (bothSides || pieces.inDual) {
        for (const s of segments) pieces.addDual(s.x < middle ? 'left' : 'right', s.chars);
        continue;
      }
      for (const s of segments) pieces.add(kindAt(s, page.width, fd), s.chars);
    }
    pieces.endDual();
    speechGoesOn = more;
  }
  return pieces.strings();
}

/**
 * How many pages the title page of the file takes at the start of the PDF (it may take two,
 * or none when it is not printed). Compared on letters and digits: a lone "." of the file
 * may not print.
 */
function titlePages(pages: readonly PdfPage[], fd: FinalDraftPage): number {
  const words = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, '');
  const title = words(fd.titleText);
  if (!title) return 0;
  let text = '';
  for (let i = 0; i < pages.length; i++) {
    text += words(pages[i]!.rows.flatMap((r) => r.segments.map((s) => textOf(s.chars))).join(''));
    if (text === title) return i + 1;
    if (!title.startsWith(text)) return 0;
  }
  return 0;
}

/** The first piece printed on each page of a Final Draft PDF (the title page left out), to compare forced page breaks. */
export function pdfPageStarts(pages: readonly PdfPage[], fd: FinalDraftPage): string[] {
  return pages.slice(titlePages(pages, fd)).flatMap((p) => {
    const s = p.rows.map((r) => printedSegments(r, fd)).find((segments) => segments.length)?.[0];
    return s ? [piece(kindAt(s, p.width, fd), s.chars)] : [];
  });
}

/** The first piece printed on each page of our layout. */
export function layoutPageStarts(result: LayoutResult): string[] {
  return result.pages.flatMap((p) => {
    if (p.kind !== 'body') return [];
    for (const e of p.entries) {
      if (e.type !== 'row') continue;
      const it = e.row.items.find((i) => KINDS[i.kind]);
      if (it) return [piece(KINDS[it.kind]!, it.runs.flatMap((r) => [...r.text].map((c) => ({ c, bold: !!r.bold, italic: !!r.italic }))))];
    }
    return [];
  });
}

/** Pieces with straight quotes: Final Draft curls them as they are typed (' becomes ’). */
export const straightQuotes = (pieces: readonly string[]): string[] => pieces.map((p) => p.replace(/[‘’]/g, "'").replace(/[“”]/g, '"'));

/**
 * What differs between two lists of pieces, in order: "- Final Draft: …" for a piece only
 * in `expected` (or the name given for the program that printed it), "+ here: …" for one
 * only in `actual` (longest common subsequence).
 */
export function differences(expected: readonly string[], actual: readonly string[], program = 'Final Draft'): string[] {
  const n = expected.length;
  const m = actual.length;
  const common = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) common[i]![j] = expected[i] === actual[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && expected[i] === actual[j]) {
      i++;
      j++;
    } else if (j < m && (i >= n || common[i]![j + 1]! >= common[i + 1]![j]!)) out.push(`+ here: ${actual[j++]}`);
    else out.push(`- ${program}: ${expected[i++]}`);
  }
  return out;
}
