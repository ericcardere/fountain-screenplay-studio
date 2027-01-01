import { existsSync, readFileSync } from 'node:fs';
import { deflateRawSync, deflateSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  bestFace,
  estimatedWidth,
  fadeInDocument,
  fadeInFile,
  fontFaces,
  fontRows,
  fontVariantKey,
  formatFontSpec,
  fromFadeIn,
  fromFdx,
  layout,
  parse,
  parseFontSpec,
  toFadeIn,
  toFdx,
  toPdf,
  type LayoutItem,
  type LayoutResult,
} from '../../src/core';
import { TrueTypeFont } from '../../src/core/export/pdf/truetype';
import { at, messages } from './lint/helpers';

const ELLIPSIS = String.fromCharCode(0x2026);
const TITLE = `THE LAST${ELLIPSIS} NIGHT TRAIN`;
const SCRIPT = `Title: ${TITLE}\nTitle Font: Arial 72 bold\nAuthor: A. Writer\n\n> ${TITLE} [[font: title]] <\n\n> small [[font: Times 24]] <\n\n> PLAIN <\n\nINT. HALL - DAY\n\nText [[font: Arial 40]].\n`;

const ARIAL = '/System/Library/Fonts/Supplemental/Arial.ttf';
const ARIAL_BOLD = '/System/Library/Fonts/Supplemental/Arial Bold.ttf';
const HELVETICA_TTC = '/System/Library/Fonts/Helvetica.ttc';

const courier = (style: string): Uint8Array => new Uint8Array(readFileSync(`media/fonts/CourierPrime-${style}.ttf`));
const COURIER = { regular: courier('Regular'), bold: courier('Bold'), italic: courier('Italic'), boldItalic: courier('BoldItalic') };

/** Items of every page, with the row they are on and the rows that follow them. */
function fontItems(r: LayoutResult): { page: number; item: LayoutItem; emptyAfter: number }[] {
  const out: { page: number; item: LayoutItem; emptyAfter: number }[] = [];
  r.pages.forEach((p, page) => {
    const rows = p.entries.flatMap((e) => (e.type === 'row' ? [e.row] : []));
    rows.forEach((row, i) => {
      for (const item of row.items) {
        if (!item.font) continue;
        let k = i + 1;
        while (k < rows.length && rows[k]!.items.length === 0) k++;
        out.push({ page, item, emptyAfter: k - i - 1 });
      }
    });
  });
  return out;
}

const text = (it: LayoutItem): string => it.runs.map((r) => (r.note !== undefined ? '' : r.text)).join('');

describe('font specs', () => {
  it('reads a family, a size and a style, in English or French', () => {
    expect(parseFontSpec('Arial 72 bold')).toEqual({ family: 'Arial', size: 72, bold: true, italic: false });
    expect(parseFontSpec('Times New Roman 40pt italic')).toEqual({ family: 'Times New Roman', size: 40, bold: false, italic: true });
    expect(parseFontSpec('Arial 13,5 gras italique')).toEqual({ family: 'Arial', size: 13.5, bold: true, italic: true });
    expect(parseFontSpec('Futura')).toEqual({ family: 'Futura', size: 12, bold: false, italic: false });
  });

  it('takes the last number as the size, so a family may have one in its name', () => {
    expect(parseFontSpec('Bodoni 72 28')).toEqual({ family: 'Bodoni 72', size: 28, bold: false, italic: false });
    expect(parseFontSpec('"Bodoni 72"')).toEqual({ family: 'Bodoni 72', size: 12, bold: false, italic: false });
    expect(formatFontSpec(parseFontSpec('Bodoni 72 28 bold')!)).toBe('"Bodoni 72" 28 bold');
  });

  it('refuses a spec without a family or with a size out of range', () => {
    expect(parseFontSpec('')).toBeNull();
    expect(parseFontSpec('bold 40')).toBeNull();
    expect(parseFontSpec('Arial 300')).toBeNull();
    expect(parseFontSpec('Arial 2')).toBeNull();
  });

  it('writes what it reads', () => {
    for (const s of ['Arial 72 bold', 'Times New Roman 40 italic', 'Futura 12', '"Bodoni 72" 28 bold italic']) expect(formatFontSpec(parseFontSpec(s)!)).toBe(s);
  });

  it('estimates widths from Helvetica metrics, 0.6 em for a monospace family', () => {
    expect(estimatedWidth('TRAIN', { family: 'Arial', size: 72, bold: true, italic: false })).toBeCloseTo((611 + 722 + 722 + 278 + 722) * 0.072, 6);
    expect(estimatedWidth('abc', { family: 'Courier New', size: 20, bold: false, italic: false })).toBeCloseTo(36, 6);
    expect(fontRows({ family: 'Arial', size: 72, bold: false, italic: false })).toBe(7);
    expect(fontRows({ family: 'Arial', size: 12, bold: false, italic: false })).toBe(1);
  });
});

describe('fonts in the layout', () => {
  const r = layout(parse(SCRIPT));
  const items = fontItems(r);

  it('sets the title of the title page in its font, each line followed by the rows its height takes', () => {
    const title = items.filter((i) => r.pages[i.page]!.kind === 'title');
    expect(title.map((i) => text(i.item))).toEqual([`THE LAST${ELLIPSIS}`, 'NIGHT', 'TRAIN']);
    expect(title.every((i) => i.item.font!.size === 72 && i.item.font!.bold && i.emptyAfter >= 6)).toBe(true);
  });

  it('sets a centred line with a marker in its font, "title" meaning the font of the title page', () => {
    const body = items.filter((i) => r.pages[i.page]!.kind !== 'title');
    expect(body.map((i) => [text(i.item), i.item.font!.family, i.item.font!.size])).toEqual([
      [`THE LAST${ELLIPSIS}`, 'Arial', 72],
      ['NIGHT', 'Arial', 72],
      ['TRAIN', 'Arial', 72],
      ['small', 'Times', 24],
    ]);
  });

  it('applies no font without a marker, nor outside a centred line', () => {
    const plain = r.pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items : []))).filter((it) => /PLAIN|Text/.test(text(it)));
    expect(plain.length).toBe(2);
    expect(plain.every((it) => !it.font)).toBe(true);
  });

  it('applies nothing for "title" when the title page has no font', () => {
    const none = layout(parse('Title: X\n\n> X [[font: title]] <\n\nText.\n'));
    expect(fontItems(none)).toEqual([]);
  });
});

describe('fonts in the PDF', () => {
  it.skipIf(!existsSync(ARIAL) || !existsSync(ARIAL_BOLD))('embeds the font given, with its widths, and says which were missing', () => {
    const chosenFonts = new Map([
      [fontVariantKey({ family: 'Arial', bold: true, italic: false }), { data: new Uint8Array(readFileSync(ARIAL_BOLD)) }],
      [fontVariantKey({ family: 'arial', bold: false, italic: false }), { data: new Uint8Array(readFileSync(ARIAL)) }],
    ]);
    const r = toPdf(parse(SCRIPT), { fonts: COURIER, chosenFonts, compress: (d) => new Uint8Array(deflateSync(d)) });
    const raw = Buffer.from(r.bytes).toString('latin1');
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Arial-BoldMT/);
    // Widths go by character code, which is the glyph's number: those of the font itself.
    const arial = new TrueTypeFont(new Uint8Array(readFileSync(ARIAL_BOLD)));
    const widths = /\/BaseFont \/[A-Z]{6}\+Arial-BoldMT [^>]*>> [^>]*\/W \[((?:\d+ \[[\d ]+\] ?)+)\]/.exec(raw)![1]!;
    const runs = [...widths.matchAll(/(\d+) \[([\d ]+)\]/g)];
    expect(runs.length).toBeGreaterThan(1);
    for (const [, first, list] of runs) {
      list!.split(' ').forEach((w, k) => expect(Number(w)).toBe(Math.round((arial.advance(Number(first) + k) * 1000) / arial.metrics.unitsPerEm)));
    }
    expect(Number(runs[0]![1])).toBe(arial.glyphFor(0x20));
    // Times was not given: Courier Prime prints it.
    expect(r.missingFonts).toEqual(['Times']);
  });

  it('prints in Courier Prime when no font is given, and says so', () => {
    const r = toPdf(parse(SCRIPT), { fonts: COURIER });
    expect(r.missingFonts).toEqual(['Arial bold', 'Times']);
    expect(r.pageCount).toBe(2);
  });
});

describe('font files', () => {
  it.skipIf(!existsSync(ARIAL))('reads the family and style of a TrueType file', () => {
    expect(fontFaces(new Uint8Array(readFileSync(ARIAL)))).toEqual([{ directory: 0, family: 'Arial', style: 'Regular', trueType: true }]);
  });

  it.skipIf(!existsSync(HELVETICA_TTC))('reads every face of a collection, and picks the style asked for', () => {
    const faces = fontFaces(new Uint8Array(readFileSync(HELVETICA_TTC)));
    expect(faces.length).toBeGreaterThan(4);
    expect(bestFace(faces, 'helvetica', true, true)?.style).toBe('Bold Oblique');
    expect(bestFace(faces, 'Helvetica', false, false)?.style).toBe('Regular');
    expect(bestFace(faces, 'Arial', false, false)).toBeNull();
  });

  it('finds nothing in a file that is not a font', () => {
    expect(fontFaces(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]))).toEqual([]);
  });
});

describe('fonts in Final Draft and Fade In files', () => {
  const back = (fountain: string): string[] => fountain.split('\n').filter((l) => /font/i.test(l));

  it('writes the font of the title and of the centred line, and reads them back as markers', () => {
    const fdx = toFdx(parse(SCRIPT));
    expect(fdx).toContain(`<Text Font="Arial" Size="72" Style="Bold">THE LAST${ELLIPSIS}</Text>`);
    expect(fdx).toContain('<Text Font="Times" Size="24" Style="">small</Text>');
    expect(fdx).not.toContain('font:');
    expect(back(fromFdx(fdx).fountain)).toEqual(['Title Font: Arial 72 bold', `> ${TITLE} [[font: title]] <`, '> small [[font: Times 24]] <']);
  });

  it('does the same through Fade In', () => {
    const file = fadeInFile(toFadeIn(parse(SCRIPT)), (d) => new Uint8Array(deflateRawSync(d)));
    const xml = fadeInDocument(file, (d) => new Uint8Array(inflateRawSync(d)));
    expect(xml).toContain('<text font="Arial" size="72" bold="1">TRAIN</text>');
    expect(back(fromFadeIn(xml).fountain)).toEqual(['Title Font: Arial 72 bold', `> ${TITLE} [[font: title]] <`, '> small [[font: Times 24]] <']);
  });

  it('ends the title with its font: the next centred lines are the author', () => {
    const src = 'Title: THE FILM\nTitle Font: Arial 40\nAuthor: A. Writer\n\nText.\n';
    expect(fromFdx(toFdx(parse(src))).fountain).toBe(src);
  });

  it('keeps the empty lines of a centred line in a font', () => {
    const src = '> <\n> THE END [[font: Arial 40]] <\n';
    expect(fromFdx(toFdx(parse(src))).fountain).toBe(src);
  });

  it('leaves the font of the script (Courier 12) out', () => {
    const fdx = '<?xml version="1.0"?><FinalDraft DocumentType="Script"><Content><Paragraph Type="Action" Alignment="Center"><Text Font="Courier Final Draft" Size="12">THE END</Text></Paragraph></Content></FinalDraft>';
    expect(fromFdx(fdx).fountain).toBe('> THE END <\n');
  });
});

describe('font-marker lint rule', () => {
  it('flags a marker outside a centred line, an unreadable one, and "title" without a title font', () => {
    const src = 'Title: X\n\nText [[font: Arial 40]].\n\n> A [[font: Arial 900]] <\n\n> B [[font: title]] <\n\n> C [[font: Arial 40]] <\n';
    expect(at(src, 'font-marker')).toEqual(['2:5-23', '4:4-23', '6:4-19']);
    expect(messages(src, 'font-marker', 'fr')[0]).toContain('ligne centrée');
  });

  it('flags an unreadable Title Font, and is quiet when all is right', () => {
    expect(at('Title: X\nTitle Font: bold\n\nx\n', 'font-marker')).toEqual(['1:0-16']);
    expect(at(SCRIPT.replace('Text [[font: Arial 40]].', 'Text.'), 'font-marker')).toEqual([]);
  });
});
