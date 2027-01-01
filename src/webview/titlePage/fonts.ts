/** The list of fonts of the form: what is in it, and what can be chosen (pure). */

import { sameFamily, styleKey, type FontFamily } from '../../core/export/pdf/fontFaces';
import { FONT_SIZE_RANGE } from '../../core/fonts';

/** The size a title gets when a font is first chosen for it, in points. */
export const FIRST_SIZE = 36;

/** Fonts whose letters are pictures: their name would not be readable in themselves. */
const PICTURES = /dingbats|wingdings|webdings|ornaments|symbol|emoji|marlett|braille|bookshelf|mt extra/i;
export const readableInItself = (family: string): boolean => !PICTURES.test(family);

export const familyNamed = (fonts: readonly FontFamily[], family: string): FontFamily | undefined => fonts.find((f) => sameFamily(f.family, family));

const plain = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();

/** Every word typed is in the name, whatever the order, the case and the accents. */
export function nameMatches(family: string, typed: string): boolean {
  const name = plain(family);
  return plain(typed)
    .split(/\s+/)
    .every((word) => name.includes(word));
}

/** Whether the font comes in a style; one that is not known here is given the benefit of the doubt. */
export const hasStyle = (font: FontFamily | undefined, bold: boolean, italic: boolean): boolean => !font || font.styles.includes(styleKey(bold, italic));

/** The style kept when another font is chosen: the same when it has it, else the nearest. */
export function styleFor(font: FontFamily, bold: boolean, italic: boolean): { bold: boolean; italic: boolean } {
  const tries = [
    [bold, italic],
    [bold, false],
    [false, italic],
    [false, false],
    [true, false],
    [false, true],
  ] as const;
  const [b, i] = tries.find(([x, y]) => hasStyle(font, x, y)) ?? [true, true];
  return { bold: b, italic: i };
}

/** The size typed, in points; null when it is not one a title can have. */
export function sizeTyped(text: string): number | null {
  const n = text.trim() ? Number(text.trim().replace(',', '.')) : NaN;
  return n >= FONT_SIZE_RANGE.min && n <= FONT_SIZE_RANGE.max ? Math.round(n * 100) / 100 : null;
}
