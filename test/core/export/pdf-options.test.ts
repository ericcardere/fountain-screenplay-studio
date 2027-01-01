import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { layout, parse, sidesOf, toPdf, type PdfOptions } from '../../../src/core';
import { PdfReader, type ReadPage } from './pdfReader';

const font = (style: string): Uint8Array => new Uint8Array(readFileSync(`media/fonts/CourierPrime-${style}.ttf`));
const FONTS = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
const compress = (d: Uint8Array): Uint8Array => new Uint8Array(deflateSync(d));
const ELLIPSIS = String.fromCharCode(0x2026);

function pagesOf(src: string, options: Partial<PdfOptions> = {}, script = parse(src)): { pages: ReadPage[]; missing: readonly string[] } {
  const r = toPdf(script, { fonts: FONTS, compress }, options);
  return { pages: new PdfReader(r.bytes).pages(), missing: r.missing };
}

// Courier Prime metrics: the baseline sits 8.64 pt below the top of a 12 pt row.
const BASELINE = (12 - ((1600 + 700) / 2048) * 12) / 2 + (1600 / 2048) * 12;
/** The texts of the row where the page number is printed, with their column. */
function numberRow(page: ReadPage): [number, string][] {
  return page.texts
    .filter((t) => Math.round((page.height - t.y - BASELINE) / 12) === 3)
    .map((t): [number, string] => [Math.round(t.x / 7.2), t.text])
    .sort((a, b) => a[0] - b[0]);
}

const THREE_PAGES = 'Title: The Last Train\nDraft date: March 3, 2026\nRevision: Blue\n\nINT. A - DAY\n\nOne.\n\n===\n\nTwo.\n\n===\n\nThree.\n';

describe('PDF header and footer', () => {
  it('prints the header at the left margin beside the page number, from the second page on', () => {
    const { pages } = pagesOf(THREE_PAGES, { header: 'The Last Train - Blue' });
    expect(pages.map(numberRow)).toEqual([
      [],
      [],
      [
        [15, 'The Last Train - Blue'],
        [73, '2.'],
      ],
      [
        [15, 'The Last Train - Blue'],
        [73, '3.'],
      ],
    ]);
  });

  it('prints it on the first page too when asked', () => {
    const { pages } = pagesOf('One.\n\n===\n\nTwo.\n', { header: 'Sides', headerOnFirstPage: true });
    expect(pages.map(numberRow)).toEqual([
      [[15, 'Sides']],
      [
        [15, 'Sides'],
        [73, '2.'],
      ],
    ]);
  });

  it('is not printed on a first page alone, and has the footer under every page but the title page', () => {
    const bottom = (page: ReadPage): [number, string, number][] =>
      page.texts.filter((t) => t.y < 50).map((t) => [Math.round(t.x / 7.2), t.text, Math.round((page.height - t.y - BASELINE) / 12)]);
    for (const [paper, row] of [['letter', 62], ['a4', 66]] as const) {
      const { pages } = pagesOf(THREE_PAGES, { header: 'H', footer: '  Confidential\n copy ', paper });
      expect(pages.map(bottom)).toEqual([[], ...Array(3).fill([[15, 'Confidential copy', row]])]);
      // Half an inch under it, as much as above the page number.
      const { y } = pages[1]!.texts.find((t) => t.text === 'Confidential copy')!;
      expect(Math.abs(y + BASELINE - 12 - 36)).toBeLessThan(3);
    }
    // As wide as the action, and cut there.
    const long = pagesOf('Go.\n', { footer: 'y'.repeat(80) }).pages[0]!;
    expect(bottom(long).map((t) => t[1])).toEqual([`${'y'.repeat(59)}${ELLIPSIS}`]);
  });

  it('cuts a header that would reach the page number', () => {
    const { pages } = pagesOf('One.\n\n===\n\nTwo.\n', { header: 'x'.repeat(80) });
    const [[col, text]] = numberRow(pages[1]!) as [[number, string]];
    expect(col).toBe(15);
    // 73 is where "2." starts; two columns are left free before it.
    expect(text).toBe(`${'x'.repeat(55)}${ELLIPSIS}`);
    expect(col + Array.from(text).length).toBe(71);
  });

  it('changes nothing else on the pages', () => {
    const src = THREE_PAGES;
    const plain = pagesOf(src).pages.map((p) => p.texts);
    const withHeader = pagesOf(src, { header: 'H', footer: 'F', watermark: 'DRAFT' }).pages.map((p) => p.texts.filter((t) => !(/^[HF]$/.test(t.text) && Math.round(t.x / 7.2) === 15)));
    expect(withHeader).toEqual(plain);
  });
});

describe('PDF watermark', () => {
  const WATERMARK = /^q 0\.9 g BT \/F2 (\S+) Tf (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) Tm <([0-9A-F]+)> Tj ET Q\n/;

  it('is drawn first on every page, the title page included, along the diagonal', () => {
    const { pages } = pagesOf(THREE_PAGES, { watermark: 'CONFIDENTIAL' });
    expect(pages).toHaveLength(4);
    for (const page of pages) {
      const m = WATERMARK.exec(page.content);
      expect(m, page.content.slice(0, 120)).not.toBeNull();
      const [size, a, b, c, d, x, y] = m!.slice(1, 8).map(Number) as [number, number, number, number, number, number, number];
      // A rotation by the angle of the diagonal.
      expect(a).toBeCloseTo(page.width / Math.hypot(page.width, page.height), 4);
      expect(b).toBeCloseTo(page.height / Math.hypot(page.width, page.height), 4);
      expect([c, d]).toEqual([-b, a]);
      // Centred: the middle of the text, a third of its size above the baseline, is the middle of the page.
      const width = 12 * 0.6 * size;
      expect(x + (width / 2) * a - 0.3 * size * b).toBeCloseTo(page.width / 2, 1);
      expect(y + (width / 2) * b + 0.3 * size * a).toBeCloseTo(page.height / 2, 1);
      // It stays on the page.
      expect(width).toBeLessThan(Math.hypot(page.width, page.height) * 0.75);
      expect(m![8]).toHaveLength(12 * 4);
    }
  });

  it('is smaller when longer, and never huge', () => {
    const size = (text: string): number => Number(WATERMARK.exec(pagesOf('Go.\n', { watermark: text }).pages[0]!.content)![1]);
    expect(size('A')).toBe(110);
    expect(size('DRAFT')).toBe(110);
    expect(size('COPY FOR THE PRODUCERS')).toBeLessThan(size('CONFIDENTIAL'));
    expect(size('x'.repeat(100)) * 0.6 * 100).toBeLessThan(1031 * 0.75);
  });

  it('is absent when empty, and reports characters the font lacks', () => {
    expect(pagesOf('Go.\n', { watermark: '   ' }).pages[0]!.content).not.toMatch(/0\.9 g/);
    expect(pagesOf('Go.\n').pages[0]!.content).toMatch(/^0 g 0 G\n/);
    expect(pagesOf('Go.\n', { watermark: `DRAFT ${String.fromCodePoint(0x1f3ac)}` }).missing).toEqual([String.fromCodePoint(0x1f3ac)]);
  });
});

const SIDES_SCRIPT = `Title: Sides

INT. KITCHEN - DAY #1#

Anna cooks.

ANNA
Hello.

MARC
Hi.

===

EXT. GARDEN - DAY #2#

Marc digs. He thinks of Anna.

MARC
(to himself)
Alone at last.

INT. CAR - NIGHT #3#

BOB
Drive.

INT. HALL - NIGHT #4#

ANNA
Now!

BOB ^
Wait!
`;

describe('sides', () => {
  const script = parse(SIDES_SCRIPT);

  it('keeps the scenes where the character speaks or is named in the action', () => {
    const anna = sidesOf(script, ['Anna']);
    expect(anna.scenes).toEqual([0, 1, 3]);
    expect(anna.script.titlePage).toBeNull();
    expect(anna.script.elements.filter((e) => e.kind === 'sceneHeading').map((e) => e.range.start.line)).toEqual([2, 14, 27]);
    expect(anna.script.elements.some((e) => e.kind === 'pageBreak')).toBe(false);
    expect(sidesOf(script, ['BOB']).scenes).toEqual([2, 3]);
    expect(sidesOf(script, ['BOB', 'MARC']).scenes).toEqual([0, 1, 2, 3]);
    expect(sidesOf(script, ['NOBODY']).scenes).toEqual([]);
  });

  it('knows the lines of their speeches, one side of a dual dialogue included', () => {
    expect([...sidesOf(script, ['ANNA']).speechLines]).toEqual([6, 7, 29, 30]);
    expect([...sidesOf(script, ['MARC']).speechLines]).toEqual([9, 10, 18, 19, 20]);
  });

  it('prints them as a script of its own: pages from 1, scene numbers kept, speeches highlighted', () => {
    const sides = sidesOf(script, ['MARC']);
    const { pages } = pagesOf(SIDES_SCRIPT, { header: 'MARC', headerOnFirstPage: true, highlightLines: sides.speechLines }, sides.script);
    expect(pages).toHaveLength(1);
    const page = pages[0]!;
    const text = page.texts.map((t) => t.text).join('\n');
    expect(text).toContain('INT. KITCHEN - DAY');
    expect(text).toContain('EXT. GARDEN - DAY');
    expect(text).not.toContain('INT. CAR - NIGHT');
    expect(page.texts.filter((t) => t.text === '1' || t.text === '2').length).toBe(4);
    expect(numberRow(page)).toEqual([[15, 'MARC']]);
    // One rectangle per row of Marc's speeches (two cues, a parenthetical, two lines), under the text.
    const m = /^q 1 0\.94 0\.55 rg ((?:\S+ \S+ \S+ 12 re ?)+)f Q\n0 g 0 G\n/.exec(page.content);
    expect(m, page.content.slice(0, 200)).not.toBeNull();
    const rects = [...m![1]!.matchAll(/(\S+) (\S+) (\S+) 12 re/g)].map((r) => [Number(r[1]), Number(r[2]), Number(r[3])]);
    expect(rects).toHaveLength(5);
    // The first is his name in the first scene: four letters at the cue column, two points wider on each side.
    const cue = page.texts.find((t) => t.text === 'MARC' && Math.round(t.x / 7.2) !== 15)!;
    expect(rects[0]![0]).toBeCloseTo(cue.x - 2, 2);
    expect(rects[0]![2]).toBeCloseTo(4 * 7.2 + 4, 2);
    expect(cue.y).toBeGreaterThan(rects[0]![1]!);
    expect(cue.y).toBeLessThan(rects[0]![1]! + 12);
  });

  it('highlights nothing and keeps the layout when no line is given', () => {
    const { pages } = pagesOf(SIDES_SCRIPT);
    expect(pages.every((p) => !/ rg /.test(p.content))).toBe(true);
    expect(layout(sidesOf(script, ['ANNA']).script).pages.every((p) => p.kind === 'body')).toBe(true);
  });
});
