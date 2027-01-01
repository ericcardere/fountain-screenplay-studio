/**
 * Export to PDF, from the same layout as the preview: same pages, same line breaks.
 *
 * The layout is a grid of 1/10 inch columns and 1/6 inch rows, and Courier Prime
 * at 12 pt advances exactly one column per character, so every character is placed
 * where the preview shows it. Fonts are embedded (subsets of the four Courier Prime
 * files the extension ships), with a ToUnicode map so the text can be searched and
 * copied. Only what is printed goes in: no notes, synopses or sections, which
 * become bookmarks instead, with the scenes.
 *
 * Options that leave the pages as they are: a header beside the page number, a footer, a
 * watermark under the text (see pageTexts.ts), and highlighted speeches (sides).
 *
 * The core has no file or compression access: the caller passes the font files
 * and, optionally, a deflate function.
 */

import type { Script } from '../../ast';
import { layout } from '../../layout';
import { CENTER, FORMAT } from '../../layout/geometry';
import { fontRows } from '../../fonts';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutItem, type LayoutOptions, type PaperSize, type TextRun } from '../../layout/types';
import { textsAround, WATERMARK_MIDDLE, watermarkPlace, type PageTexts } from '../../pageTexts';
import { inlineToPlainText } from '../../parser/inline';
import { drawSymbol, DRAWN_SYMBOLS } from './symbols';
import { TrueTypeFont } from './truetype';
import { name, num, PdfWriter, textString, type Compress } from './writer';

export interface PdfFonts {
  readonly regular: Uint8Array;
  readonly bold: Uint8Array;
  readonly italic: Uint8Array;
  readonly boldItalic: Uint8Array;
}

export interface PdfOptions extends LayoutOptions, Partial<PageTexts> {
  /** Print the scene numbers written in the script (#12#) in both margins. */
  readonly sceneNumbers: boolean;
  /** Print the header on the first page too (sides have no title page to say what they are). */
  readonly headerOnFirstPage?: boolean;
  /** Source lines whose speeches are highlighted (sides: the speeches of the chosen characters). */
  readonly highlightLines?: ReadonlySet<number>;
}

export const DEFAULT_PDF_OPTIONS: PdfOptions = { ...DEFAULT_LAYOUT_OPTIONS, sceneNumbers: true };

/** A font the writer chose, read from the system: its file, and where the face starts in a collection (.ttc). */
export interface PdfFontFile {
  readonly data: Uint8Array;
  readonly directory?: number;
}

/** A family in one style, as the PDF needs it. */
export interface FontVariant {
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** The key of a variant in `PdfInput.chosenFonts`: "arial|bold|italic", case and spaces aside. */
export function fontVariantKey(v: FontVariant): string {
  return [v.family.toLowerCase().replace(/\s+/g, ' ').trim(), v.bold ? 'bold' : '', v.italic ? 'italic' : ''].join('|');
}

export interface PdfInput {
  readonly fonts: PdfFonts;
  /**
   * The fonts the writer chose (see fonts.ts), by `fontVariantKey`. A variant not given prints
   * in the nearest style of its family given, else in Courier Prime, and is listed in
   * `missingFonts`.
   */
  readonly chosenFonts?: ReadonlyMap<string, PdfFontFile>;
  /** zlib deflate; without it, streams are stored uncompressed. */
  readonly compress?: Compress;
  /** Creation date written in the document properties; none when absent. */
  readonly date?: Date;
}

export interface PdfResult {
  readonly bytes: Uint8Array;
  readonly pageCount: number;
  /** Characters Courier Prime has no glyph for: they print as empty boxes. */
  readonly missing: readonly string[];
  /** Fonts the writer chose that were not given: Courier Prime (or another style) printed instead ("Arial bold"). */
  readonly missingFonts: readonly string[];
}

/** Paper size in points (exact ISO A4, US Letter). */
const PAPER_POINTS: Record<PaperSize, { width: number; height: number }> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
};

const FONT_SIZE = 12;
const COLUMN = 7.2; // 1/10 inch
const ROW = 12; // 1/6 inch
/** The watermark: pale enough to read the script over it, in print as on screen. */
const WATERMARK_GREY = 0.9;
/** Highlighter yellow; a pale grey on a black-and-white printer. */
const HIGHLIGHT_COLOUR = '1 0.94 0.55';
const HIGHLIGHTED: ReadonlySet<string> = new Set(['character', 'parenthetical', 'dialogue', 'lyrics', 'translation']);

type Style = 'regular' | 'bold' | 'italic' | 'boldItalic';
const STYLES: readonly Style[] = ['regular', 'bold', 'italic', 'boldItalic'];

function styleOf(run: TextRun): Style {
  return run.bold ? (run.italic ? 'boldItalic' : 'bold') : run.italic ? 'italic' : 'regular';
}

/**
 * One embedded font and the characters used from it.
 *
 * A character's code (CID) is the number of its glyph, so that the codes, the glyphs and the
 * text they stand for (ToUnicode) all go by the same number. Programs that rewrite a PDF
 * rely on it: Preview and the rest of macOS renumber text by glyph when they save a file
 * again, and read the text map with those numbers; with codes of our own, every letter
 * copied from the saved file came out as another one.
 *
 * A glyph can only stand for one character that way. The others drawn with it (a narrow
 * no-break space drawn with the space, a character the font lacks, a symbol we draw
 * ourselves) take codes past the font's last glyph, mapped back to the glyph by a table.
 */
class UsedFont {
  readonly resource: string;
  readonly ref: number;
  private readonly cids = new Map<string, number>();
  /** The glyph of every code in use; the missing glyph is always there. */
  readonly glyphs = new Map<number, number>([[0, 0]]);
  /** The character each code stands for. */
  readonly unicode = new Map<number, string>();
  /** The next code past the font's glyphs. */
  private extra: number;

  constructor(
    readonly font: TrueTypeFont,
    index: number,
    writer: PdfWriter,
    /** Every glyph one column wide (Courier Prime). */
    readonly fixed = true,
  ) {
    this.resource = `F${index + 1}`;
    this.ref = writer.reserve();
    this.extra = font.numGlyphs;
  }

  /** True when a code past the font's glyphs is in use: codes and glyphs then differ. */
  get mapped(): boolean {
    return this.extra > this.font.numGlyphs;
  }

  /** The character code (CID) for a character drawn with a glyph. */
  cid(char: string, glyph: number): number {
    let cid = this.cids.get(char);
    if (cid === undefined) {
      // The glyph's own number for the character the font gives it to (the first one, when
      // it gives it to several: the space before the no-break space). Two-byte codes: a font
      // with no number left past its glyphs shares the glyph's, and the first character stays.
      const own = glyph !== 0 && this.font.characterOf(glyph) === char.codePointAt(0);
      cid = own || this.extra > 0xffff ? glyph : this.extra++;
      this.cids.set(char, cid);
      this.glyphs.set(cid, glyph);
      if (own || !this.unicode.has(cid)) this.unicode.set(cid, char);
    }
    return cid;
  }

  /** The codes in use, in order. */
  codes(): number[] {
    return [...this.glyphs.keys()].sort((a, b) => a - b);
  }
}

const hex4 = (n: number): string => n.toString(16).padStart(4, '0').toUpperCase();

function utf16Hex(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) out += hex4(s.charCodeAt(i));
  return out;
}

/** Glyph for a character: spaces stand in for invisible ones; 0 when there is none. */
function glyphFor(font: TrueTypeFont, char: string): number {
  const c = char.codePointAt(0) ?? 32;
  if (c < 0x20 || c === 0x202f || c === 0x2007 || c === 0x2009) return font.glyphFor(0x20);
  return font.glyphFor(c);
}

interface Bookmark {
  title: string;
  readonly page: number;
  /** Distance from the top of the paper, in points. */
  readonly top: number;
  /** Section depth; scenes are leaves (Infinity). */
  readonly depth: number;
  readonly children: Bookmark[];
}

function plainRuns(runs: readonly TextRun[]): string {
  return runs
    .filter((r) => r.note === undefined)
    .map((r) => r.text)
    .join('');
}

export function titlePageValue(script: Script, key: 'title' | 'author'): string | undefined {
  const values = (script.titlePage?.entries ?? [])
    .filter((e) => e.knownKey === key)
    .flatMap((e) => e.values.map((v) => inlineToPlainText(v).trim()))
    .filter(Boolean);
  return values.length ? values.join(key === 'author' ? ', ' : ' ') : undefined;
}

function pdfDate(d: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `D:${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

export function toPdf(script: Script, input: PdfInput, options: Partial<PdfOptions> = {}): PdfResult {
  const opts: PdfOptions = { ...DEFAULT_PDF_OPTIONS, ...options };
  const { geometry, pages } = layout(script, opts);
  const paper = PAPER_POINTS[opts.paper];
  const writer = new PdfWriter(input.compress);
  const catalogRef = writer.reserve();
  const pagesRef = writer.reserve();
  const resourcesRef = writer.reserve();

  const parsed = new Map<Style, TrueTypeFont>();
  const used = new Map<Style, UsedFont>();
  const fontFor = (style: Style): UsedFont => {
    let u = used.get(style);
    if (!u) {
      let f = parsed.get(style);
      if (!f) parsed.set(style, (f = new TrueTypeFont(input.fonts[style])));
      u = new UsedFont(f, STYLES.indexOf(style), writer);
      used.set(style, u);
    }
    return u;
  };

  // The baseline sits where a browser puts it in a 12 pt line: the font's ascent
  // and descent centred in the row (as in the preview).
  const m = fontFor('regular').font.metrics;
  const ascent = (m.ascender / m.unitsPerEm) * FONT_SIZE;
  const descent = (-m.descender / m.unitsPerEm) * FONT_SIZE;
  const baselineFromTop = (ROW - ascent - descent) / 2 + ascent;
  const underlineOffset = (m.underlinePosition / m.unitsPerEm) * FONT_SIZE;
  const underlineWidth = Math.max(0.5, (m.underlineThickness / m.unitsPerEm) * FONT_SIZE);

  // The fonts the writer chose, opened on first use; resources after the four of Courier Prime.
  const chosen = new Map<string, UsedFont | null>();
  const missingFonts: string[] = [];
  const noteMissing = (v: FontVariant): void => {
    const label = [v.family, v.bold ? 'bold' : '', v.italic ? 'italic' : ''].filter(Boolean).join(' ');
    if (!missingFonts.includes(label)) missingFonts.push(label);
  };
  const chosenFont = (v: FontVariant): UsedFont | null => {
    const key = fontVariantKey(v);
    if (chosen.has(key)) return chosen.get(key)!;
    const file = input.chosenFonts?.get(key);
    let u: UsedFont | null = null;
    if (file) {
      try {
        u = new UsedFont(new TrueTypeFont(file.data, file.directory ?? 0), STYLES.length + chosen.size, writer, false);
      } catch {
        u = null;
      }
    }
    chosen.set(key, u);
    return u;
  };
  /** The font for a run in a chosen font: the style asked for, else the nearest of the family, else Courier Prime. */
  const fontForVariant = (v: FontVariant): UsedFont => {
    const tries: FontVariant[] = [v, { ...v, italic: false }, { ...v, bold: false }, { ...v, bold: false, italic: false }];
    for (const t of tries) {
      const u = chosenFont(t);
      if (u) {
        if (t !== v) noteMissing(v);
        return u;
      }
    }
    noteMissing(v);
    return fontFor(v.bold ? (v.italic ? 'boldItalic' : 'bold') : v.italic ? 'italic' : 'regular');
  };

  const missing: string[] = [];
  const bookmarks: Bookmark[] = [];
  const pageRefs: number[] = [];
  const watermark = watermarkOperators((opts.watermark ?? '').replace(/\s+/g, ' ').trim(), paper, () => fontFor('bold'), missing);
  const highlight = opts.highlightLines;

  pages.forEach((page, pageIndex) => {
    const text: string[] = [];
    const graphics: string[] = [];
    let currentFont = '';
    let invisible = false;

    /** Draws runs starting at a column, on a row counted from the top of the paper (in grey for printed notes). */
    const drawRuns = (startCol: number, runs: readonly TextRun[], topRow: number, grey = false): void => {
      if (grey) text.push('0.4 g');
      const baseline = paper.height - topRow * ROW - baselineFromTop;
      let col = Math.max(0, startCol);
      for (const run of runs) {
        if (run.note !== undefined || run.text === '') continue;
        const f = fontFor(styleOf(run));
        const chars = Array.from(run.text);
        // Characters drawn as shapes are written as invisible text (still searchable).
        let i = 0;
        while (i < chars.length) {
          const drawn = DRAWN_SYMBOLS.has(chars[i]!);
          let j = i;
          let hex = '';
          while (j < chars.length && DRAWN_SYMBOLS.has(chars[j]!) === drawn) {
            const ch = chars[j]!;
            const glyph = glyphFor(f.font, ch);
            if (glyph === 0 && !drawn && !missing.includes(ch)) missing.push(ch);
            hex += hex4(f.cid(ch, drawn ? 0 : glyph));
            if (drawn) graphics.push(drawSymbol(ch, (col + j - i) * COLUMN, baseline));
            j++;
          }
          if (currentFont !== f.resource) {
            text.push(`${name(f.resource)} ${FONT_SIZE} Tf`);
            currentFont = f.resource;
          }
          if (drawn !== invisible) {
            text.push(drawn ? '3 Tr' : '0 Tr');
            invisible = drawn;
          }
          text.push(`1 0 0 1 ${num(col * COLUMN)} ${num(baseline)} Tm <${hex}> Tj`);
          if (run.underline) {
            const y = baseline + underlineOffset;
            graphics.push(`${num(col * COLUMN)} ${num(y)} m ${num((col + j - i) * COLUMN)} ${num(y)} l S`);
          }
          col += j - i;
          i = j;
        }
      }
      if (grey) text.push('0 g');
    };

    /**
     * A line in a font the writer chose: centred on the page with the real widths, made
     * smaller if wider than a line of action, set in the middle of the rows its height takes.
     */
    const drawFontItem = (it: LayoutItem, topRow: number): void => {
      const spec = it.font!;
      const pieces = it.runs
        .filter((r) => r.note === undefined && r.text !== '')
        .map((r) => {
          const f = fontForVariant({ family: spec.family, bold: spec.bold || !!r.bold, italic: spec.italic || !!r.italic });
          const chars = Array.from(r.text);
          const glyphs = chars.map((ch) => glyphFor(f.font, ch));
          chars.forEach((ch, k) => {
            if (glyphs[k] === 0 && !missing.includes(ch)) missing.push(ch);
          });
          const em = glyphs.reduce((w, g) => w + f.font.advance(g), 0) / f.font.metrics.unitsPerEm;
          return { run: r, f, chars, glyphs, em };
        });
      if (!pieces.length) return;
      const totalEm = pieces.reduce((w, p) => w + p.em, 0);
      const room = (FORMAT.action.right - FORMAT.action.left) * COLUMN;
      const size = totalEm * spec.size > room ? room / totalEm : spec.size;
      const first = pieces[0]!.f.font.metrics;
      const asc = (first.ascender / first.unitsPerEm) * size;
      const desc = (-first.descender / first.unitsPerEm) * size;
      const boxHeight = fontRows(spec) * ROW;
      const baseline = paper.height - topRow * ROW - ((boxHeight - asc - desc) / 2 + asc);
      let x = CENTER * COLUMN - (totalEm * size) / 2;
      if (invisible) {
        text.push('0 Tr');
        invisible = false;
      }
      for (const p of pieces) {
        const hex = p.chars.map((ch, k) => hex4(p.f.cid(ch, p.glyphs[k]!))).join('');
        text.push(`${name(p.f.resource)} ${num(size)} Tf`, `1 0 0 1 ${num(x)} ${num(baseline)} Tm <${hex}> Tj`);
        const width = p.em * size;
        if (p.run.underline) {
          const m = p.f.font.metrics;
          const y = baseline + (m.underlinePosition / m.unitsPerEm) * size;
          graphics.push(`q ${num(Math.max(0.5, (m.underlineThickness / m.unitsPerEm) * size))} w ${num(x)} ${num(y)} m ${num(x + width)} ${num(y)} l S Q`);
        }
        x += width;
      }
      currentFont = ''; // the size changed: the next text sets its font again
    };

    for (const t of textsAround(page, geometry, opts, opts.headerOnFirstPage)) drawRuns(t.col, [{ text: t.text, src: -1 }], t.row);
    const highlights: string[] = [];
    let row = 0;
    let lastHeading: { line: number; bookmark: Bookmark } | null = null;
    for (const entry of page.entries) {
      const top = (geometry.topRows + row) * ROW;
      if (entry.type === 'annotation') {
        const a = entry.annotation;
        if (a.kind === 'section') bookmarks.push({ title: a.text, page: pageIndex, top, depth: a.depth, children: [] });
        continue;
      }
      for (const it of entry.row.items) {
        if (it.kind === 'sceneNumber' && !opts.sceneNumbers) continue;
        if (highlight?.has(it.line) && HIGHLIGHTED.has(it.kind) && it.width > 0) {
          // The whole row of each line of the speech, a little wider than the text, like a highlighter.
          const bottom = paper.height - (geometry.topRows + row + 1) * ROW;
          highlights.push(`${num(it.col * COLUMN - 2)} ${num(bottom)} ${num(it.width * COLUMN + 4)} ${ROW} re`);
        }
        if (it.font) drawFontItem(it, geometry.topRows + row);
        else drawRuns(it.col, it.runs, geometry.topRows + row, it.kind === 'note');
        if (it.kind !== 'sceneHeading') continue;
        const heading = plainRuns(it.runs).trim();
        if (lastHeading && lastHeading.line === it.line) {
          lastHeading.bookmark.title += ` ${heading}`; // a heading wrapped over several rows
          continue;
        }
        const number = entry.row.items.find((x) => x.kind === 'sceneNumber' && x.line === it.line);
        const label = number ? `${plainRuns(number.runs).trim()}. ${heading}` : heading;
        const bookmark: Bookmark = { title: label, page: pageIndex, top, depth: Infinity, children: [] };
        bookmarks.push(bookmark);
        lastHeading = { line: it.line, bookmark };
      }
      row++;
    }

    // Under the text: the watermark, then the highlighter.
    const content: string[] = [];
    if (watermark) content.push(watermark);
    if (highlights.length) content.push(`q ${HIGHLIGHT_COLOUR} rg ${highlights.join(' ')} f Q`);
    content.push('0 g 0 G', `${num(underlineWidth)} w`);
    if (text.length) content.push('BT', ...text, 'ET');
    content.push(...graphics);
    const contentRef = writer.addStream(bytesOf(content.join('\n')));
    const pageRef = writer.add(
      `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${num(paper.width)} ${num(paper.height)}] /Resources ${resourcesRef} 0 R /Contents ${contentRef} 0 R >>`,
    );
    pageRefs.push(pageRef);
  });

  // Fonts, now that every character is known.
  const fontEntries: string[] = [];
  for (const u of [...STYLES.map((st) => used.get(st)), ...chosen.values()]) {
    if (!u) continue;
    writeFont(writer, u);
    fontEntries.push(`${name(u.resource)} ${u.ref} 0 R`);
  }
  writer.set(resourcesRef, `<< /Font << ${fontEntries.join(' ')} >> /ProcSet [/PDF /Text] >>`);
  writer.set(pagesRef, `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`);

  const outlineRef = writeOutline(writer, nest(bookmarks), pageRefs, paper.height);
  const title = titlePageValue(script, 'title');
  const author = titlePageValue(script, 'author');
  const info = ['/Creator (Fountain Screenplay Studio)', '/Producer (Fountain Screenplay Studio)'];
  if (title) info.push(`/Title ${textString(title)}`);
  if (author) info.push(`/Author ${textString(author)}`);
  if (input.date) info.push(`/CreationDate ${textString(pdfDate(input.date))}`);
  const infoRef = writer.add(`<< ${info.join(' ')} >>`);
  const viewer = `/ViewerPreferences << /PrintScaling /None${title ? ' /DisplayDocTitle true' : ''} >>`;
  const outline = outlineRef ? ` /Outlines ${outlineRef} 0 R /PageMode /UseOutlines` : '';
  writer.set(catalogRef, `<< /Type /Catalog /Pages ${pagesRef} 0 R ${viewer}${outline} >>`);

  return { bytes: writer.finish(catalogRef, infoRef), pageCount: pageRefs.length, missing, missingFonts };
}

/**
 * The watermark of every page: the text in bold along the diagonal, from the bottom left to
 * the top right, centred on the page and as large as fits. Empty when there is none.
 */
function watermarkOperators(text: string, paper: { width: number; height: number }, bold: () => UsedFont, missing: string[]): string {
  const chars = Array.from(text);
  if (chars.length === 0) return '';
  const font = bold();
  let hex = '';
  for (const ch of chars) {
    const glyph = glyphFor(font.font, ch);
    if (glyph === 0 && !missing.includes(ch)) missing.push(ch);
    hex += hex4(font.cid(ch, glyph));
  }
  const { size, angle, width } = watermarkPlace(text, paper);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Half the text back along the baseline from the centre, and the baseline a third of the size under it.
  const x = paper.width / 2 - (width / 2) * cos + WATERMARK_MIDDLE * size * sin;
  const y = paper.height / 2 - (width / 2) * sin - WATERMARK_MIDDLE * size * cos;
  const matrix = [cos, sin, -sin, cos].map((v) => v.toFixed(5)).join(' ');
  return `q ${WATERMARK_GREY} g BT ${name(font.resource)} ${num(size)} Tf ${matrix} ${num(x)} ${num(y)} Tm <${hex}> Tj ET Q`;
}

function bytesOf(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Subset tag: six capital letters derived from the glyphs kept (PDF 1.7, 9.6.4). */
function subsetTag(glyphs: readonly string[], resource: string): string {
  let h = 0x811c9dc5;
  for (const c of `${resource}:${glyphs.join(',')}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (h % 26));
    h = Math.floor(h / 26) + i * 7919;
  }
  return tag;
}

/** Type 0 font with a CIDFontType2 descendant, its subset file and ToUnicode map. */
function writeFont(writer: PdfWriter, u: UsedFont): void {
  const m = u.font.metrics;
  const scale = (v: number): string => num((v * 1000) / m.unitsPerEm);
  const codes = u.codes();
  const baseName = `${subsetTag(codes.map((c) => `${c}:${u.glyphs.get(c)}`), u.resource)}+${m.postScriptName}`;
  const file = u.font.subset(u.glyphs.values());
  const fontFile = writer.addStream(file, `/Length1 ${file.length}`);
  const flags = (u.fixed ? 1 /* fixed pitch */ + 2 /* serif */ : 0) + 32 /* non-symbolic */ + (m.italic ? 64 : 0);
  const descriptor = writer.add(
    `<< /Type /FontDescriptor /FontName ${name(baseName)} /Flags ${flags} /FontBBox [${m.bbox.map(scale).join(' ')}] /ItalicAngle ${num(m.italicAngle)} ` +
      `/Ascent ${scale(m.ascender)} /Descent ${scale(m.descender)} /CapHeight ${scale(m.capHeight)} /StemV ${m.bold ? 120 : 80} /FontFile2 ${fontFile} 0 R >>`,
  );
  // Codes are glyph numbers. Only the codes past the font's glyphs need a table, which then
  // has to list every code up to the last one.
  let cidToGid = '/Identity';
  if (u.mapped) {
    const last = codes[codes.length - 1]!;
    const map = new Uint8Array(2 * (last + 1));
    for (let cid = 0; cid <= last; cid++) {
      const g = u.glyphs.get(cid) ?? (cid < u.font.numGlyphs ? cid : 0);
      map[2 * cid] = g >> 8;
      map[2 * cid + 1] = g & 0xff;
    }
    cidToGid = `${writer.addStream(map)} 0 R`;
  }
  // Courier Prime: every character advances one column, whatever the glyph (600/1000 em at
  // 12 pt = 1/10 inch). A font the writer chose: the width of each of its glyphs, by runs of
  // codes that follow one another.
  let widths = '';
  if (!u.fixed) {
    const runs: string[] = [];
    let from = -1;
    let run: number[] = [];
    const close = (): void => {
      if (run.length) runs.push(`${from} [${run.join(' ')}]`);
    };
    for (const cid of codes) {
      if (cid === 0) continue;
      if (cid !== from + run.length) {
        close();
        from = cid;
        run = [];
      }
      run.push(Math.round((u.font.advance(u.glyphs.get(cid)!) * 1000) / m.unitsPerEm));
    }
    close();
    widths = ` /W [${runs.join(' ')}]`;
  }
  const cidFont = writer.add(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name(baseName)} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/FontDescriptor ${descriptor} 0 R /DW 600${widths} /CIDToGIDMap ${cidToGid} >>`,
  );
  const named = codes.filter((c) => u.unicode.has(c));
  const lines: string[] = [];
  for (let start = 0; start < named.length; start += 100) {
    const chunk = named.slice(start, start + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const c of chunk) lines.push(`<${hex4(c)}> <${utf16Hex(u.unicode.get(c)!)}>`);
    lines.push('endbfchar');
  }
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...lines,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
  const toUnicode = writer.addStream(bytesOf(cmap));
  writer.set(
    u.ref,
    `<< /Type /Font /Subtype /Type0 /BaseFont ${name(baseName)} /Encoding /Identity-H /DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`,
  );
}

/** Sections hold the sections and scenes that follow them, by depth. */
function nest(flat: readonly Bookmark[]): Bookmark[] {
  const roots: Bookmark[] = [];
  const stack: Bookmark[] = [];
  for (const b of flat) {
    while (stack.length && stack[stack.length - 1]!.depth >= b.depth) stack.pop();
    (stack.length ? stack[stack.length - 1]!.children : roots).push(b);
    if (b.depth !== Infinity) stack.push(b);
  }
  return roots;
}

function countAll(items: readonly Bookmark[]): number {
  return items.reduce((n, b) => n + 1 + countAll(b.children), 0);
}

/** Writes the bookmarks (all open); returns the outline dictionary, or null when there are none. */
function writeOutline(writer: PdfWriter, roots: readonly Bookmark[], pageRefs: readonly number[], pageHeight: number): number | null {
  if (roots.length === 0) return null;
  const outlineRef = writer.reserve();
  const writeLevel = (items: readonly Bookmark[], parent: number): number[] => {
    const refs = items.map(() => writer.reserve());
    items.forEach((b, i) => {
      const kids = writeLevel(b.children, refs[i]!);
      const parts = [
        `/Title ${textString(b.title)}`,
        `/Parent ${parent} 0 R`,
        `/Dest [${pageRefs[b.page]} 0 R /XYZ null ${num(pageHeight - b.top + ROW)} null]`,
      ];
      if (i > 0) parts.push(`/Prev ${refs[i - 1]} 0 R`);
      if (i < refs.length - 1) parts.push(`/Next ${refs[i + 1]} 0 R`);
      if (kids.length) parts.push(`/First ${kids[0]} 0 R /Last ${kids[kids.length - 1]} 0 R /Count ${countAll(b.children)}`);
      writer.set(refs[i]!, `<< ${parts.join(' ')} >>`);
    });
    return refs;
  };
  const top = writeLevel(roots, outlineRef);
  writer.set(outlineRef, `<< /Type /Outlines /First ${top[0]} 0 R /Last ${top[top.length - 1]} 0 R /Count ${countAll(roots)} >>`);
  return outlineRef;
}
