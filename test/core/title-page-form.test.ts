import { describe, expect, it } from 'vitest';
import { fontFamilies, TITLE_FIELDS, type FontFace, type FontFamily } from '../../src/core';
import { familyNamed, hasStyle, nameMatches, readableInItself, sizeTyped, styleFor } from '../../src/webview/titlePage/fonts';
import { MORE_FIELDS, PAGE_FIELDS, titlePageForm, type TitlePageTexts } from '../../src/webview/titlePage/form';

const TEXTS: TitlePageTexts = {
  heading: 'Title Page',
  about: 'film.fountain.',
  fields: Object.fromEntries(TITLE_FIELDS.map((f) => [f, `The ${f}`])) as TitlePageTexts['fields'],
  examples: { credit: 'Written by' },
  more: 'More',
  everyPage: 'Every page',
  places: 'Filled in: {title}.',
  font: 'Font',
  noFont: 'Courier',
  showFonts: 'Show',
  size: 'Size',
  bold: 'Bold',
  italic: 'Italic',
  noStyle: 'No such style.',
  badSize: 'Bad size.',
  noMatch: 'No match.',
  greyFonts: 'In grey.',
  searching: 'Searching.',
  greyFont: '{0} is grey.',
  missingFont: '{0} is missing.',
  unreadFont: '{0} cannot be read.',
  today: 'Today',
  others: 'Also: {0}.',
  problem: 'Problem.',
  cancel: 'Cancel',
  apply: 'Apply',
  page: 'The page',
};

describe('the form of the title page', () => {
  it('has every field with its name, in the order of the page, the rare ones folded', () => {
    const html = titlePageForm(TEXTS);
    expect([...html.matchAll(/<label for="(\w+)">([^<]*)<\/label>/g)].map((m) => [m[1], m[2]])).toEqual(TITLE_FIELDS.map((f) => [f, `The ${f}`]));
    for (const f of TITLE_FIELDS) expect(html).toContain(`<textarea id="${f}"`);
    const folded = [...html.matchAll(/<details id="([\w-]+)"><summary>([^<]*)<.*?<\/details>/gs)].map((m) => [m[1], m[2], TITLE_FIELDS.filter((f) => m[0].includes(`id="${f}"`))]);
    expect(folded).toEqual([
      ['more', 'More', [...MORE_FIELDS]],
      ['every-page', 'Every page', [...PAGE_FIELDS]],
    ]);
    expect([...MORE_FIELDS, ...PAGE_FIELDS]).toEqual(['copyright', 'revision', 'notes', 'header', 'footer', 'watermark']);
    expect(html.indexOf('id="font"')).toBeGreaterThan(html.indexOf('id="title"'));
    expect(html.indexOf('id="font"')).toBeLessThan(html.indexOf('id="credit"'));
  });

  it('gives every control a name and a role, and no button that sends the form by itself', () => {
    const html = titlePageForm(TEXTS);
    expect(html).toContain('role="combobox" aria-labelledby="font-label"');
    expect(html).toContain('role="listbox" aria-labelledby="font-label"');
    expect(html).toMatch(/id="bold"[^>]* aria-pressed="false" aria-label="Bold"/);
    expect(html).toMatch(/id="size"[^>]* aria-label="Size"/);
    expect(html.match(/<button /g)).toHaveLength(html.match(/<button type="button"/g)!.length);
  });

  it('keeps the words as text, and has no style or script of its own (the page forbids them)', () => {
    const html = titlePageForm({ ...TEXTS, about: '<b>"film" & co</b>', missingFont: '"{0}" <i>' });
    expect(html).toContain('&lt;b&gt;&quot;film&quot; &amp; co&lt;/b&gt;');
    expect(html).toContain('data-missing="&quot;{0}&quot; &lt;i&gt;"');
    expect(html).not.toMatch(/<b>|<i>| style=|onclick|<script/);
  });
});

const face = (family: string, style: string, trueType = true): FontFace => ({ directory: 0, family, style, trueType });

describe('the list of fonts', () => {
  const fonts: FontFamily[] = fontFamilies([
    face('Zebra', 'Regular'),
    face('Arial', 'Regular'),
    face('Arial', 'Bold'),
    face('Arial', 'Bold Italic'),
    face('Arial', 'Italic'),
    face('.Hidden', 'Regular'),
    face('Garamond Premier', 'Regular', false),
    face('Garamond Premier', 'Italic', false),
    face('Mixed', 'Regular', false),
    face('Mixed', 'Bold'),
    face('Élan', 'Italic'),
    face('Times New Roman', 'Regular'),
    face('TimesNewRoman', 'Bold'),
  ]);

  it('has each family once, in alphabetical order, those the system hides left out', () => {
    expect(fonts).toEqual([
      { family: 'Arial', usable: true, styles: ['', 'b', 'i', 'bi'] },
      { family: 'Élan', usable: true, styles: ['i'] },
      { family: 'Garamond Premier', usable: false, styles: ['', 'i'] },
      // One file can be put in the PDF: its style is the one there is.
      { family: 'Mixed', usable: true, styles: ['b'] },
      { family: 'Times New Roman', usable: true, styles: ['', 'b'] },
      { family: 'Zebra', usable: true, styles: [''] },
    ]);
  });

  it('is searched by the words of a name, in any order, without capitals or accents', () => {
    const found = (typed: string): string[] => fonts.filter((f) => nameMatches(f.family, typed)).map((f) => f.family);
    expect(found('')).toHaveLength(fonts.length);
    expect(found('elan')).toEqual(['Élan']);
    expect(found('roman times')).toEqual(['Times New Roman']);
    expect(found('ar')).toEqual(['Arial', 'Garamond Premier']);
    expect(found('nothing')).toEqual([]);
    expect(familyNamed(fonts, 'times  new roman')?.family).toBe('Times New Roman');
    expect(familyNamed(fonts, 'Times')).toBeUndefined();
  });

  it('keeps bold and italic when the new font has them, else the nearest style', () => {
    const named = (n: string): FontFamily => familyNamed(fonts, n)!;
    expect(styleFor(named('Arial'), true, true)).toEqual({ bold: true, italic: true });
    expect(styleFor(named('Times New Roman'), true, true)).toEqual({ bold: true, italic: false });
    expect(styleFor(named('Zebra'), true, true)).toEqual({ bold: false, italic: false });
    expect(styleFor(named('Mixed'), false, false)).toEqual({ bold: true, italic: false });
    expect(styleFor(named('Élan'), true, false)).toEqual({ bold: false, italic: true });
    expect(hasStyle(named('Zebra'), true, false)).toBe(false);
    expect(hasStyle(undefined, true, false)).toBe(true);
  });

  it('reads the size typed, and refuses one a title cannot have', () => {
    expect(['36', ' 10.5 ', '10,5', '6', '200'].map(sizeTyped)).toEqual([36, 10.5, 10.5, 6, 200]);
    expect(['', ' ', '5', '201', 'big', '-12'].map(sizeTyped)).toEqual([null, null, null, null, null, null]);
  });

  it('writes the names of picture fonts in ordinary letters', () => {
    expect(['Zapf Dingbats', 'Wingdings 2', 'Webdings', 'Bodoni Ornaments', 'Symbol'].some(readableInItself)).toBe(false);
    expect(readableInItself('Futura')).toBe(true);
  });
});
