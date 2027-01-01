/**
 * The header and the footer of an imported file, as the `Header:` and `Footer:` lines of a
 * Fountain title page (see ../pageTexts.ts for what these print).
 *
 * In Final Draft and in Fade In, the line at the top of the page holds the page number too, and
 * may hold things the program fills in: the date, the colour of the revision. Our pages print
 * the number themselves, a date has its place in braces, and the rest has no equivalent: it is
 * left out, with the sign that set it apart from the words.
 */

import { closeGaps, SEPARATOR } from '../pageTexts';

/** In a text given to `pageText`: where the page number stands (or the number of pages)... */
export const NUMBER = '\x01';
/** ...and where something stands that a Fountain script cannot fill in. */
export const LEFT_OUT = '\x02';

/** Parts of a line set apart by a tab, a line break, a stretch of spaces, or two spaces beside the number. */
const PARTS = new RegExp(`\\t|\\n| {3,}| {2}(?=[(\\[-]? ?${NUMBER})|(?<=${NUMBER}[.)\\]-]?) {2}`);
const DASH = '\\u2013\\u2014-';
/** The number with what belongs to it: "3.", "- 3 -", "Page 3 of 90", "p. 3". */
const WITH_NUMBER = new RegExp(
  `(?:(?<=^|${SEPARATOR}|${LEFT_OUT}) *(?:page|pg|p)\\b\\.? ?)?[(\\[${DASH}]? ?${NUMBER}(?: ?(?:/|of|de|sur) ?${NUMBER})?(?: ?[.)\\]:${DASH}])*`,
  'gi',
);

/**
 * The words of a header or a footer, on one line. Its parts (at the left, in the middle, at the
 * right) are set apart by a dot: the header of our pages is one text, at the left.
 */
export function pageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split(PARTS)
    .map((part) => {
      const words = part.replace(WITH_NUMBER, LEFT_OUT);
      if (!words.includes(LEFT_OUT)) return words.replace(/\s+/g, ' ').trim();
      // What is left of "(Blue)" without its colour goes too.
      return closeGaps(words.split(LEFT_OUT).join('').replace(/\(\s*\)|\[\s*\]/g, ''));
    })
    .filter(Boolean)
    .join(' \u00b7 ');
}

/** Words of the file that stand in braces, in parentheses instead: in braces they would be a place to fill in. */
export function withoutBraces(words: string): string {
  let text = words;
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\{([^{}]+)\}/g, '($1)');
  }
  return text;
}
