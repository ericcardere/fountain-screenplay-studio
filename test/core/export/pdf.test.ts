import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { layout, parse, toPdf, type LayoutResult, type PdfOptions } from '../../../src/core';
import { TrueTypeFont } from '../../../src/core/export/pdf/truetype';
import { name, num, textString } from '../../../src/core/export/pdf/writer';
import { generateScript } from '../../bench/generate';
import { PdfReader, type ReadPage } from './pdfReader';
import { allowed } from '../../bench/allowed';

const font = (style: string): Uint8Array => new Uint8Array(readFileSync(`media/fonts/CourierPrime-${style}.ttf`));
const FONTS = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
const compress = (d: Uint8Array): Uint8Array => new Uint8Array(deflateSync(d));
const DEMO = readFileSync('examples/demo.fountain', 'utf8');
const DATE = new Date(Date.UTC(2026, 10, 7, 12, 0, 0));
const EIGHTH_NOTE = String.fromCharCode(0x266a);
const BEAMED_NOTES = String.fromCharCode(0x266b);
const CLAPPER = String.fromCodePoint(0x1f3ac);

function exportPdf(src: string, options: Partial<PdfOptions> = {}, compressed = true): { reader: PdfReader; missing: readonly string[]; bytes: Uint8Array } {
  const r = toPdf(parse(src), { fonts: FONTS, ...(compressed ? { compress } : {}), date: DATE }, options);
  return { reader: new PdfReader(r.bytes), missing: r.missing, bytes: r.bytes };
}

/** What the preview prints on each page: rows as text (no annotations, no note markers). */
function layoutPages(result: LayoutResult, sceneNumbers = true): { number: string | null; rows: string[] }[] {
  return result.pages.map((p) => {
    const rows = p.entries.flatMap((e) => {
      if (e.type !== 'row') return [];
      const cells: string[] = [];
      for (const it of e.row.items) {
        if (it.kind === 'sceneNumber' && !sceneNumbers) continue;
        const chars = Array.from(it.runs.map((r) => (r.note !== undefined ? '' : r.text)).join(''));
        chars.forEach((c, i) => (cells[Math.max(0, it.col) + i] = c));
      }
      return [Array.from(cells, (c) => c ?? ' ').join('').trimEnd()];
    });
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    return { number: p.number, rows };
  });
}

// Courier Prime metrics: the baseline sits 8.64 pt below the top of a 12 pt row.
const BASELINE = (12 - (1600 + 700) / 2048 * 12) / 2 + (1600 / 2048) * 12;

/** The same, rebuilt from the positions of the text in the PDF. */
function pdfPage(page: ReadPage): { number: string | null; rows: string[] } {
  const grid: string[][] = [];
  let number: string | null = null;
  for (const t of page.texts) {
    const col = Math.round(t.x / 7.2);
    const rowFromTop = (page.height - t.y - BASELINE) / 12;
    expect(Math.abs(rowFromTop - Math.round(rowFromTop))).toBeLessThan(0.01);
    expect(Math.abs(t.x / 7.2 - col)).toBeLessThan(0.01);
    const row = Math.round(rowFromTop) - 6;
    if (row === -3) {
      number = t.text;
      continue;
    }
    const cells = (grid[row] ??= []);
    Array.from(t.text).forEach((c, i) => (cells[col + i] = c));
  }
  const rows = Array.from(grid, (cells) => Array.from(cells ?? [], (c) => c ?? ' ').join('').trimEnd());
  while (rows.length && rows[rows.length - 1] === '') rows.pop();
  return { number, rows };
}

/** The resources shared by the pages (fonts). */
function resourcesOf(reader: PdfReader): string {
  const kids = /\/Kids \[(\d+) 0 R/.exec(reader.object(reader.ref(reader.catalog, 'Pages')))!;
  return reader.object(reader.ref(reader.object(Number(kids[1])), 'Resources'));
}

interface OutlineItem {
  title: string;
  children: OutlineItem[];
}

function decodeText(s: string): string {
  if (s.startsWith('<FEFF')) return String.fromCharCode(...(s.slice(5, -1).match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)));
  return s.slice(1, -1).replace(/\\([\\()])/g, '$1');
}

function outline(reader: PdfReader): OutlineItem[] {
  const m = /\/Outlines (\d+) 0 R/.exec(reader.catalog);
  if (!m) return [];
  const level = (first: number | undefined): OutlineItem[] => {
    const items: OutlineItem[] = [];
    for (let n = first; n !== undefined; ) {
      const body = reader.object(n);
      const title = decodeText(/\/Title (\([^)]*\)|<[0-9A-F]+>)/.exec(body)![1]!);
      const kid = /\/First (\d+) 0 R/.exec(body);
      items.push({ title, children: level(kid ? Number(kid[1]) : undefined) });
      const next = /\/Next (\d+) 0 R/.exec(body);
      n = next ? Number(next[1]) : undefined;
    }
    return items;
  };
  return level(Number(/\/First (\d+) 0 R/.exec(reader.object(Number(m[1])))![1]));
}

const SAMPLE = `Title: Sample
Author: Ana & Bob

# ACT ONE

= The setup.

INT. HOUSE - DAY #1#

Bob waits. [[A note.]]

/* Hidden text. */

BOB
Hello.

EXT. GARDEN - NIGHT #2#

> THE END <
`;

describe('PDF export', () => {
  it('prints every character exactly where the preview shows it, page by page', () => {
    const { reader } = exportPdf(DEMO);
    const expected = layoutPages(layout(parse(DEMO)));
    const pages = reader.pages().map(pdfPage);
    expect(pages.length).toBe(expected.length);
    pages.forEach((p, i) => expect(p, `page ${i + 1}`).toEqual(expected[i]));
  });

  it('leaves scene numbers out when asked', () => {
    const { reader } = exportPdf(SAMPLE, { sceneNumbers: false });
    expect(reader.pages().map(pdfPage)).toEqual(layoutPages(layout(parse(SAMPLE)), false));
    const withNumbers = exportPdf(SAMPLE).reader.pages().map(pdfPage);
    expect(withNumbers[1]?.rows.some((r) => /^ {12}1 {2}INT\. HOUSE - DAY +1$/.test(r))).toBe(true);
  });

  it('prints scene headings in bold, unless asked not to', () => {
    const headingFont = (options: Partial<PdfOptions> = {}): string[] => {
      const { reader } = exportPdf('INT. HOUSE - DAY #1#\n\nBob enters.\n', options);
      const fonts = Object.fromEntries([...resourcesOf(reader).matchAll(/\/(F\d) (\d+) 0 R/g)].map((m) => [m[1], /CourierPrime-(\w+)/.exec(reader.object(Number(m[2])))![1]]));
      return reader.pages()[0]!.texts.map((t) => `${fonts[t.font]}:${t.text}`);
    };
    expect(headingFont()).toEqual(['Bold:1', 'Bold:INT. HOUSE - DAY', 'Bold:1', 'Regular:Bob enters.']);
    expect(headingFont({ boldSceneHeadings: false })).toEqual(['Regular:1', 'Regular:INT. HOUSE - DAY', 'Regular:1', 'Regular:Bob enters.']);
  });

  it('prints a bilingual script with its translations on the side, in italics, where the preview shows them', () => {
    const src = readFileSync('examples/bilingual.fountain', 'utf8');
    const { reader } = exportPdf(src, { translations: 'side' });
    expect(reader.pages().map(pdfPage)).toEqual(layoutPages(layout(parse(src), { translations: 'side' })));
    const fonts = Object.fromEntries([...resourcesOf(reader).matchAll(/\/(F\d) (\d+) 0 R/g)].map((m) => [m[1], /CourierPrime-(\w+)/.exec(reader.object(Number(m[2])))![1]]));
    const texts = reader.pages()[1]!.texts.map((t) => `${fonts[t.font]}@${Math.round(t.x / 7.2)}:${t.text}`);
    expect(texts).toContain('Regular@15:Lyon. Der Zug.');
    expect(texts).toContain('Italic@46:Lyon. The train.');
    // A stressed word of the translation is upright inside the italics.
    expect(texts).toContain('Regular@46:time');
    // Without translations (the default), none of it is in the file.
    const plain = exportPdf(src).reader.pages()[1]!.texts.map((t) => t.text).join('|');
    expect(plain).toContain('Lyon. Der Zug.');
    expect(plain).not.toContain('The train');
  });

  it('prints the translation alone, in italics in the place of the dialogue, what has no translation upright', () => {
    const src = readFileSync('examples/bilingual.fountain', 'utf8');
    const { reader } = exportPdf(src, { translations: 'only' });
    expect(reader.pages().map(pdfPage)).toEqual(layoutPages(layout(parse(src), { translations: 'only' })));
    const fonts = Object.fromEntries([...resourcesOf(reader).matchAll(/\/(F\d) (\d+) 0 R/g)].map((m) => [m[1], /CourierPrime-(\w+)/.exec(reader.object(Number(m[2])))![1]]));
    const texts = reader.pages()[1]!.texts.map((t) => `${fonts[t.font]}@${Math.round(t.x / 7.2)}:${t.text}`);
    expect(texts).toContain('Italic@28:Lyon. The train.');
    expect(texts).toContain('Regular@28:Lyon? Yes. Platform two.');
    expect(texts.join('|')).not.toContain('Der Zug');
  });

  it('prints the notes in grey italics when asked, for drafts', () => {
    const { reader } = exportPdf(SAMPLE, { printNotes: true });
    const page = reader.pages()[1]!;
    expect(page.texts.map((t) => t.text)).toContain('A note.');
    expect(page.content).toMatch(/0\.4 g\n\/F\d 12 Tf\n1 0 0 1 108 \S+ Tm <[0-9A-F]+> Tj\n0 g/);
    const plain = exportPdf(SAMPLE).reader.pages().flatMap((p) => p.texts.map((t) => t.text));
    expect(plain).not.toContain('A note.');
  });

  it('prints only what is printed: no notes, synopses, sections or boneyard', () => {
    const all = exportPdf(SAMPLE).reader.pages().flatMap((p) => p.texts.map((t) => t.text)).join('\n');
    expect(all).toContain('Bob waits.');
    for (const hidden of ['A note', 'The setup', 'ACT ONE', 'Hidden text']) expect(all).not.toContain(hidden);
  });

  it('uses the paper size of the settings', () => {
    const letter = exportPdf(DEMO, { paper: 'letter' }).reader.pages();
    expect([letter[0]?.width, letter[0]?.height]).toEqual([612, 792]);
    expect(letter.map(pdfPage)).toEqual(layoutPages(layout(parse(DEMO), { paper: 'letter' })));
    const a4 = exportPdf(DEMO).reader.pages();
    expect([a4[0]?.width, a4[0]?.height]).toEqual([595.28, 841.89]);
  });

  it('embeds subsets of the styles actually used, with a Unicode map', () => {
    const { reader } = exportPdf(DEMO);
    const fonts = [...resourcesOf(reader).matchAll(/\/(F\d) (\d+) 0 R/g)];
    expect(fonts.map((f) => f[1])).toEqual(['F1', 'F2', 'F3', 'F4']);
    for (const [, , ref] of fonts) {
      const type0 = reader.object(Number(ref));
      expect(type0).toMatch(/\/Subtype \/Type0 \/BaseFont \/[A-Z]{6}\+CourierPrime-(Regular|Bold|Italic|BoldItalic) \/Encoding \/Identity-H/);
      expect(type0).toContain('/ToUnicode');
      const cid = reader.object(Number(/\/DescendantFonts \[(\d+) 0 R\]/.exec(type0)![1]));
      const descriptor = reader.object(reader.ref(cid, 'FontDescriptor'));
      const file = reader.stream(reader.ref(descriptor, 'FontFile2'));
      expect(file.length).toBeLessThan(FONTS.regular.length / 2);
      expect(() => new TrueTypeFont(file)).not.toThrow();
    }
    const plain = exportPdf('Just action.\n').reader;
    expect([...resourcesOf(plain).matchAll(/\/(F\d) /g)].map((f) => f[1])).toEqual(['F1']);
  });

  it('draws musical notes, which Courier Prime lacks, and keeps them in the text', () => {
    const { reader, missing } = exportPdf(`${BEAMED_NOTES} La comédie ${EIGHTH_NOTE}\n`);
    expect(missing).toEqual([]);
    const [page] = reader.pages();
    expect(page!.texts.filter((t) => t.invisible).map((t) => t.text)).toEqual([BEAMED_NOTES, EIGHTH_NOTE]);
    expect(pdfPage(page!).rows).toEqual([`               ${BEAMED_NOTES} La comédie ${EIGHTH_NOTE}`]);
    expect(page!.content).toMatch(/ re f/);
  });

  it('draws the note before lyrics, which is not in the script, and keeps it in the text', () => {
    const { reader, missing } = exportPdf('HANS\n~La la la\n');
    expect(missing).toEqual([]);
    const [page] = reader.pages();
    expect(page!.texts.filter((t) => t.invisible).map((t) => t.text)).toEqual([BEAMED_NOTES]);
    expect(pdfPage(page!).rows).toEqual(['                                        HANS', `                            ${BEAMED_NOTES} La la la`]);
    // The shapes of the note: two heads, two stems, a beam.
    expect(page!.content.match(/ re f/g)?.length).toBe(2);
    // Without the symbol, nothing is drawn.
    const plain = exportPdf('HANS\n~La la la\n', { lyricsSymbol: '' }).reader.pages()[0]!;
    expect(plain.texts.some((t) => t.invisible)).toBe(false);
    expect(plain.content).not.toMatch(/ re f/);
  });

  it('reports the characters it cannot print, and keeps them in the text', () => {
    const { reader, missing } = exportPdf(`Action ${CLAPPER} and ${String.fromCharCode(0x4e2d)}.\n`);
    expect(missing).toEqual([CLAPPER, String.fromCharCode(0x4e2d)]);
    expect(pdfPage(reader.pages()[0]!).rows[0]?.trim()).toBe(`Action ${CLAPPER} and ${String.fromCharCode(0x4e2d)}.`);
  });

  /** The fonts of a PDF: the text of each character code, and the glyph each code draws. */
  function fontMaps(reader: PdfReader): { resource: string; identity: boolean; glyphOf: (code: number) => number; unicode: Map<number, string> }[] {
    return [...resourcesOf(reader).matchAll(/\/(F\d) (\d+) 0 R/g)].map(([, resource, ref]) => {
      const type0 = reader.object(Number(ref));
      const cidFont = reader.object(Number(/\/DescendantFonts \[(\d+) 0 R\]/.exec(type0)![1]));
      const identity = cidFont.includes('/CIDToGIDMap /Identity');
      const table = identity ? null : reader.stream(reader.ref(cidFont, 'CIDToGIDMap'));
      const unicode = new Map<number, string>();
      const cmap = Buffer.from(reader.stream(reader.ref(type0, 'ToUnicode'))).toString('latin1');
      for (const e of cmap.slice(cmap.indexOf('endcodespacerange')).matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/g)) {
        unicode.set(parseInt(e[1]!, 16), String.fromCharCode(...e[2]!.match(/.{4}/g)!.map((h) => parseInt(h, 16))));
      }
      return { resource: resource!, identity, glyphOf: (code) => (table ? (table[2 * code]! << 8) | table[2 * code + 1]! : code), unicode };
    });
  }

  /** The character codes of the text of a page, font by font. */
  function codesOf(page: ReadPage): { font: string; code: number }[] {
    const out: { font: string; code: number }[] = [];
    let current = '';
    for (const t of page.content.matchAll(/\/(F\d+) \S+ Tf|<([0-9A-F]*)> Tj/g)) {
      if (t[1]) current = t[1];
      else for (const h of t[2]!.match(/.{4}/g) ?? []) out.push({ font: current, code: parseInt(h, 16) });
    }
    return out;
  }

  /**
   * What a program that rewrites the file by glyph makes of the text (macOS does, when Preview
   * saves a PDF again): each code becomes its glyph's number, and the text map is read with it.
   */
  function textByGlyph(reader: PdfReader): string {
    const maps = new Map(fontMaps(reader).map((f) => [f.resource, f]));
    return reader
      .pages()
      .flatMap(codesOf)
      .map(({ font, code }) => maps.get(font)!.unicode.get(maps.get(font)!.glyphOf(code)) ?? '')
      .join('');
  }

  it('numbers each character by its glyph, so that the text survives a program that rewrites the file', () => {
    const { reader } = exportPdf(DEMO);
    const files = { F1: FONTS.regular, F2: FONTS.bold, F3: FONTS.italic, F4: FONTS.boldItalic };
    const fonts = fontMaps(reader);
    expect(fonts.map((f) => f.resource)).toEqual(['F1', 'F2', 'F3', 'F4']);
    for (const f of fonts) {
      const font = new TrueTypeFont(files[f.resource as keyof typeof files]);
      expect(f.unicode.size).toBeGreaterThan(0);
      for (const [code, char] of f.unicode) {
        if (code >= font.numGlyphs) continue; // a character drawn with another's glyph
        expect([f.resource, char, code]).toEqual([f.resource, char, font.glyphFor(char.codePointAt(0)!)]);
        expect(f.glyphOf(code)).toBe(code);
      }
    }
    // Nothing shares a glyph in plain text: codes are glyphs, with no table in between.
    const plain = exportPdf('Just action, said twice. Just action.\n').reader;
    expect(fontMaps(plain).map((f) => f.identity)).toEqual([true]);
    expect(textByGlyph(plain)).toBe('Just action, said twice. Just action.');
    // The note before lyrics is drawn, with no glyph of the font: rewritten by glyph it is gone, the rest unchanged.
    expect(textByGlyph(reader)).toBe(
      reader
        .pages()
        .flatMap((p) => p.texts.map((t) => t.text))
        .join('')
        .split(BEAMED_NOTES)
        .join(''),
    );
  });

  it('gives a character drawn with another glyph a code past the glyphs, the glyph keeping its own', () => {
    const narrow = String.fromCharCode(0x202f);
    const chinese = String.fromCharCode(0x4e2d);
    const src = `Quoi${narrow}? Rien ${chinese} ${EIGHTH_NOTE}.\n`;
    for (const text of [src, `${narrow}${src}`]) {
      const { reader } = exportPdf(text);
      const [f] = fontMaps(reader);
      const font = new TrueTypeFont(FONTS.regular);
      const space = font.glyphFor(0x20);
      const codeOf = (char: string): number => [...f!.unicode].find(([, c]) => c === char)![0];
      expect(f!.identity).toBe(false);
      // The space stays the space, whichever comes first in the script.
      expect(codeOf(' ')).toBe(space);
      for (const char of [narrow, chinese, EIGHTH_NOTE]) expect(codeOf(char)).toBeGreaterThanOrEqual(font.numGlyphs);
      expect(f!.glyphOf(codeOf(narrow))).toBe(space);
      expect(f!.glyphOf(codeOf(chinese))).toBe(0);
      expect(f!.glyphOf(codeOf(EIGHTH_NOTE))).toBe(0);
      for (let g = 0; g < font.numGlyphs; g++) expect(f!.glyphOf(g)).toBe(g);
      // A reader has every character; rewritten by glyph, the narrow space is a space and
      // what the font lacks is gone, the rest unchanged.
      expect(reader.pages()[0]!.texts.map((t) => t.text).join('')).toContain(`Quoi${narrow}? Rien ${chinese} `);
      expect(textByGlyph(reader)).toContain('Quoi ? Rien  .');
    }
  });

  it('turns sections and scenes into bookmarks, with scene numbers', () => {
    expect(outline(exportPdf(SAMPLE).reader)).toEqual([
      { title: 'ACT ONE', children: [{ title: '1. INT. HOUSE - DAY', children: [] }, { title: '2. EXT. GARDEN - NIGHT', children: [] }] },
    ]);
    const demo = outline(exportPdf(DEMO).reader);
    expect(demo[0]?.title).toBe('ACT ONE');
    expect(demo[0]?.children[0]?.title).toBe('The station');
    expect(demo[0]?.children[0]?.children[0]?.title).toBe('1. EXT. GARE DE LYON - NIGHT');
    const noBookmarks = exportPdf('Just action.\n').reader;
    expect(noBookmarks.catalog).not.toContain('/Outlines');
  });

  it('fills the document properties and asks printers not to resize the pages', () => {
    const { reader } = exportPdf(SAMPLE);
    expect(reader.info).toContain('/Title (Sample)');
    expect(reader.info).toContain('/Author (Ana & Bob)');
    expect(reader.info).toContain('/Creator (Fountain Screenplay Studio)');
    expect(reader.info).toContain('/CreationDate (D:20261107120000Z)');
    expect(reader.catalog).toContain('/ViewerPreferences << /PrintScaling /None /DisplayDocTitle true >>');
    expect(exportPdf('Titre: Comédie\n\nAction.\n').reader.info).toContain(`/Title ${textString('Comédie')}`);
  });

  it('writes the same file when the fonts come as VS Code reads them (Node Buffers inside larger ones)', () => {
    const asVsCode = (style: string): Uint8Array => Buffer.concat([Buffer.alloc(8), readFileSync(`media/fonts/CourierPrime-${style}.ttf`)]).subarray(8);
    const fonts = { regular: asVsCode('Regular'), bold: asVsCode('Bold'), italic: asVsCode('Italic'), boldItalic: asVsCode('BoldItalic') };
    // Twice: the extension keeps the fonts it read for the next export.
    for (let i = 0; i < 2; i++) expect(toPdf(parse(DEMO), { fonts, compress, date: DATE }).bytes).toEqual(exportPdf(DEMO).bytes);
  });

  it('writes the same file every time, compressed or not', () => {
    expect(exportPdf(DEMO).bytes).toEqual(exportPdf(DEMO).bytes);
    const plain = exportPdf(DEMO, {}, false);
    expect(plain.bytes.length).toBeGreaterThan(exportPdf(DEMO).bytes.length);
    expect(plain.reader.pages().map(pdfPage)).toEqual(layoutPages(layout(parse(DEMO))));
  });

  it('exports an empty script as one blank page', () => {
    const pages = exportPdf('').reader.pages();
    expect(pages.length).toBe(1);
    expect(pages[0]?.texts).toEqual([]);
  });

  it('reads back random documents exactly as laid out', () => {
    let seed = 5;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY', 'BOB', 'BOB ^', '(beat)', 'Hi', '**b**', '*i*', '_u_', '[[n]]', '/*', '*/', '>', '<', '~', '@', '!', '.',
      '#1#', '===', 'CUT TO:', 'Title:', 'é', CLAPPER, EIGHTH_NOTE, '\t', '  ', ' ', 'Some longer action text that wraps around the line', ''];
    for (let d = 0; d < 150; d++) {
      let src = '';
      const n = Math.floor(next() * 30);
      for (let i = 0; i < n; i++) {
        const k = Math.floor(next() * 4);
        for (let j = 0; j < k; j++) src += pieces[Math.floor(next() * pieces.length)];
        src += ['\n', '\n', '\r\n', '\n\n'][Math.floor(next() * 4)];
      }
      const { reader } = exportPdf(src);
      expect(reader.pages().map(pdfPage), JSON.stringify(src)).toEqual(layoutPages(layout(parse(src))));
    }
  });

  it('exports a 120-page script quickly', { retry: 3 }, () => {
    const script = parse(generateScript());
    const t0 = performance.now();
    const r = toPdf(script, { fonts: FONTS, compress });
    const ms = performance.now() - t0;
    expect(r.pageCount).toBeGreaterThan(100);
    expect(ms).toBeLessThan(allowed(500));
  });
});

describe('TrueType fonts', () => {
  const regular = new TrueTypeFont(FONTS.regular);

  it('reads Courier Prime: every glyph one column wide, no musical notes', () => {
    expect(regular.metrics.postScriptName).toBe('CourierPrime-Regular');
    expect(regular.glyphFor(0x41)).toBeGreaterThan(0);
    expect(regular.glyphFor(0xe9)).toBeGreaterThan(0);
    expect(regular.glyphFor(0x266a)).toBe(0);
    for (const c of [0x41, 0xe9, 0x2019, 0x20ac]) expect(regular.advance(regular.glyphFor(c)) / regular.metrics.unitsPerEm).toBeCloseTo(0.6, 2);
    expect(new TrueTypeFont(FONTS.boldItalic).metrics).toMatchObject({ bold: true, italic: true });
  });

  it('subsets keep glyph numbers, the outlines used and the parts of composite glyphs', () => {
    const e = regular.glyphFor(0xe9); // é: a composite glyph (e + accent)
    const a = regular.glyphFor(0x41);
    const sub = new TrueTypeFont(regular.subset([e, a]));
    expect(sub.numGlyphs).toBe(regular.numGlyphs);
    expect(sub.glyphData(a)).toEqual(regular.glyphData(a));
    expect(sub.glyphData(e)).toEqual(regular.glyphData(e));
    const data = regular.glyphData(e);
    const firstPart = new DataView(data.buffer, data.byteOffset).getUint16(12);
    expect(sub.glyphData(firstPart).length).toBeGreaterThan(0);
    expect(sub.glyphData(regular.glyphFor(0x5a)).length).toBe(0); // Z: not used
    expect(sub.glyphData(0).length).toBe(regular.glyphData(0).length); // the missing-glyph box is always kept
  });

  it('subsets keep the name of the font, for the programs that read it in the file', () => {
    // macOS calls a font without one "font000…" when it saves the PDF again.
    expect(new TrueTypeFont(regular.subset([regular.glyphFor(0x41)])).metrics.postScriptName).toBe('CourierPrime-Regular');
  });

  it('says which character a glyph is for: the lowest of those the font gives it to', () => {
    for (const c of [0x20, 0x41, 0xe9, 0x2019]) expect(regular.characterOf(regular.glyphFor(c))).toBe(c);
    expect(regular.characterOf(0)).toBeUndefined();
    // Whatever the font shares, the plain space and hyphen keep their glyphs.
    expect(regular.characterOf(regular.glyphFor(0xa0))).toBeLessThanOrEqual(0xa0);
    expect(regular.characterOf(regular.glyphFor(0x2d))).toBe(0x2d);
  });

  it('works on a font read as VS Code reads files (a Node Buffer inside a larger one), and leaves it unchanged', () => {
    // Buffer.slice() gives a view, not a copy, and the bytes do not start the ArrayBuffer.
    const shared = Buffer.concat([Buffer.alloc(8, 0xff), readFileSync('media/fonts/CourierPrime-Regular.ttf')]).subarray(8);
    const before = Buffer.from(shared);
    const glyphs = [0x41, 0xe9].map((c) => regular.glyphFor(c));
    const sub = new TrueTypeFont(shared).subset(glyphs);
    expect(sub).toEqual(regular.subset(glyphs));
    const read = new TrueTypeFont(sub);
    for (const g of glyphs) expect(read.glyphData(g)).toEqual(regular.glyphData(g));
    expect(Buffer.compare(shared, before)).toBe(0);
  });

  it('subsets have valid checksums', () => {
    const file = regular.subset([regular.glyphFor(0x41)]);
    const view = new DataView(file.buffer);
    const sum = (from: number, length: number): number => {
      let s = 0;
      for (let i = from; i < from + length; i += 4) s = (s + ((file[i] ?? 0) << 24 | (file[i + 1] ?? 0) << 16 | (file[i + 2] ?? 0) << 8 | (file[i + 3] ?? 0))) >>> 0;
      return s;
    };
    expect(sum(0, file.length)).toBe(0xb1b0afba);
    for (let t = 0; t < view.getUint16(4); t++) {
      const rec = 12 + 16 * t;
      const tag = String.fromCharCode(...file.subarray(rec, rec + 4));
      if (tag === 'head') continue; // its checksum is computed with checkSumAdjustment at 0
      expect(sum(view.getUint32(rec + 8), view.getUint32(rec + 12)), tag).toBe(view.getUint32(rec + 4));
    }
  });
});

describe('PDF syntax', () => {
  it('writes numbers, names and text strings', () => {
    expect([num(1), num(-0.0001), num(7.2 * 15), num(841.89 - 8.636), num(1 / 3)]).toEqual(['1', '0', '108', '833.254', '0.333']);
    expect(name('F1')).toBe('/F1');
    expect(name('ABCDEF+Courier Prime#1')).toBe('/ABCDEF+Courier#20Prime#231');
    expect(textString('Ana (and) Bob \\')).toBe('(Ana \\(and\\) Bob \\\\)');
    expect(textString('Été')).toBe('<FEFF00C9007400E9>');
  });
});

const poppler = ((): boolean => {
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!poppler)('PDF export, checked by another program (poppler)', () => {
  // Also kept as test/core/__snapshots__/demo.pdf, to open in any PDF viewer.
  const file = 'test/core/__snapshots__/demo.pdf';
  mkdirSync('test/core/__snapshots__', { recursive: true });
  writeFileSync(file, exportPdf(DEMO).bytes);

  it('reads the file without complaint', () => {
    const info = execFileSync('pdfinfo', [file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    expect(info).toMatch(/Pages:\s+4/);
    expect(info).toMatch(/Page size:\s+595\.28 x 841\.89 pts \(A4\)/);
    expect(info).toMatch(/Title:\s+THE LAST TRAIN to Lyon/);
  });

  it('sees embedded subset fonts with Unicode maps', () => {
    const fonts = execFileSync('pdffonts', [file], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean);
    expect(fonts.length).toBe(4);
    for (const f of fonts) expect(f).toMatch(/CID TrueType\s+Identity-H\s+yes yes yes/);
  });

  it('extracts the text', () => {
    const text = execFileSync('pdftotext', ['-f', '2', '-l', '2', file, '-'], { encoding: 'utf8' });
    expect(text).toContain('EXT. GARE DE LYON - NIGHT');
    expect(text).toContain('Of course. Of course.');
  });
});
