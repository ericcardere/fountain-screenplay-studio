/**
 * Line-level recognisers shared by the parser and, later, by the linter.
 * They look at one line only; context (blank lines around) is handled by the parser.
 */

import type { KnownTitleKey } from '../ast';

/** Whitespace-only line (spaces, tabs, or nothing). */
export function isWhitespaceOnly(text: string): boolean {
  return /^[ \t\u00a0\u2000-\u200b\u202f\u3000]*$/.test(text);
}

/** Exactly two spaces: keeps an "empty" line inside dialogue or a note. */
export function isTwoSpaceLine(text: string): boolean {
  return text === '  ';
}

export function isPageBreak(trimmed: string): boolean {
  return /^={3,}$/.test(trimmed);
}

/** `# Title` → depth and title start offset within `trimmed`. */
export function matchSection(trimmed: string): { depth: number; titleOffset: number } | null {
  const m = /^(#+)[ \t]*/.exec(trimmed);
  if (!m || m[1] === undefined) return null;
  return { depth: m[1].length, titleOffset: m[0].length };
}

/** `= Synopsis` (a single "=", so that "===" stays a page break). */
export function matchSynopsis(trimmed: string): { contentOffset: number } | null {
  const m = /^=(?!=)[ \t]*/.exec(trimmed);
  return m ? { contentOffset: m[0].length } : null;
}

/** `> centered <` → offsets of the content inside the brackets (not trimmed). */
export function matchCentered(trimmed: string): { contentStart: number; contentEnd: number } | null {
  if (trimmed.length < 2 || trimmed[0] !== '>' || trimmed[trimmed.length - 1] !== '<') return null;
  return { contentStart: 1, contentEnd: trimmed.length - 1 };
}

export function isForcedTransition(trimmed: string): boolean {
  return trimmed.startsWith('>') && matchCentered(trimmed) === null;
}

export function isLyrics(trimmed: string): boolean {
  return trimmed.startsWith('~');
}

export function isForcedAction(trimmed: string): boolean {
  return trimmed.startsWith('!');
}

/** A single leading "." followed by a letter or digit (so "..." is not a heading). */
export function isForcedSceneHeading(trimmed: string): boolean {
  return /^\.[\p{L}\p{N}]/u.test(trimmed);
}

export function isForcedCharacter(trimmed: string): boolean {
  return trimmed.startsWith('@');
}

const HEADING_PREFIX = /^(?:INT\.?\/EXT|INT|EXT|EST|I\/E)[. ]/i;

/** Starts with INT, EXT, EST, INT./EXT, INT/EXT or I/E followed by a dot or a space. */
export function hasSceneHeadingPrefix(trimmed: string): boolean {
  return HEADING_PREFIX.test(trimmed);
}

/** Broader prefix used only to split a heading into parts (accepts "EXT./INT." etc.). */
export const HEADING_PARTS_PREFIX =
  /^(?:INT\.?\s?\/\s?EXT\.?|EXT\.?\s?\/\s?INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)(?=[\s.]|$)/i;

/** `#1A#` at the end of a heading line. */
export const SCENE_NUMBER = /[ \t]*#([\p{L}\p{N}.-]+)#[ \t]*$/u;

/** Separator between heading parts: a dash surrounded by whitespace. */
export const HEADING_SEPARATOR = /\s+(?:-{1,2}|\u2013|\u2014)\s+/g;

const HAS_UPPER = /\p{Lu}/u;
const HAS_LOWER = /\p{Ll}/u;

/** Entirely uppercase with at least one uppercase letter (accented letters included). */
export function isUppercaseText(text: string): boolean {
  return HAS_UPPER.test(text) && !HAS_LOWER.test(text);
}

/** Uppercase line ending in "TO:". */
export function isNaturalTransition(trimmed: string): boolean {
  return trimmed.endsWith('TO:') && isUppercaseText(trimmed);
}

export interface CueParts {
  /** Offsets within the analysed text. */
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly extensions: readonly { start: number; end: number }[];
  /** Offset of the "^", if any. */
  readonly dual: number | null;
}

/**
 * Splits a character cue (without the "@" marker): NAME (EXT) (EXT) ^
 * Extensions are parenthesised groups; an unclosed group runs to the end.
 */
export function splitCue(text: string): CueParts {
  let end = text.length;
  while (end > 0 && /\s/.test(text[end - 1] ?? '')) end--;
  let dual: number | null = null;
  if (end > 0 && text[end - 1] === '^') {
    dual = end - 1;
    end--;
    while (end > 0 && /\s/.test(text[end - 1] ?? '')) end--;
  }
  const paren = text.indexOf('(');
  let nameEnd = paren >= 0 && paren < end ? paren : end;
  const extensions: { start: number; end: number }[] = [];
  if (paren >= 0 && paren < end) {
    let i = paren;
    while (i < end) {
      if (/\s/.test(text[i] ?? '')) {
        i++;
        continue;
      }
      let j: number;
      if (text[i] === '(') {
        const close = text.indexOf(')', i + 1);
        j = close >= 0 && close < end ? close + 1 : end;
      } else {
        // Text outside parentheses after an extension: keep it as its own piece.
        j = i;
        while (j < end && text[j] !== '(') j++;
        while (j > i && /\s/.test(text[j - 1] ?? '')) j--;
      }
      extensions.push({ start: i, end: j });
      i = j;
    }
  }
  while (nameEnd > 0 && /\s/.test(text[nameEnd - 1] ?? '')) nameEnd--;
  let nameStart = 0;
  while (nameStart < nameEnd && /\s/.test(text[nameStart] ?? '')) nameStart++;
  return { nameStart, nameEnd, extensions, dual };
}

/**
 * Natural character cue: the name is uppercase (with at least one letter);
 * extensions in parentheses may be lowercase. Text outside parentheses must be uppercase too.
 */
export function isNaturalCharacterCue(trimmed: string): boolean {
  const parts = splitCue(trimmed);
  const name = trimmed.slice(parts.nameStart, parts.nameEnd);
  if (!isUppercaseText(name)) return false;
  for (const ext of parts.extensions) {
    const piece = trimmed.slice(ext.start, ext.end);
    if (!piece.startsWith('(') && HAS_LOWER.test(piece)) return false;
  }
  return true;
}

/** `(…)` on its own line. */
export function isParenthetical(trimmed: string): boolean {
  return trimmed.length >= 2 && trimmed.startsWith('(') && trimmed.endsWith(')');
}

// ---------------------------------------------------------------------------
// Title page

const TITLE_KEY_ALIASES: Readonly<Record<string, KnownTitleKey>> = {
  title: 'title',
  titre: 'title',
  credit: 'credit',
  'crédit': 'credit',
  author: 'author',
  authors: 'author',
  auteur: 'author',
  auteurs: 'author',
  autrice: 'author',
  autrices: 'author',
  auteure: 'author',
  auteures: 'author',
  source: 'source',
  'draft date': 'draftDate',
  date: 'draftDate',
  contact: 'contact',
  'contact info': 'contact',
  copyright: 'copyright',
  notes: 'notes',
  revision: 'revision',
  'révision': 'revision',
  header: 'header',
  'en-tête': 'header',
  'en-tête de page': 'header',
  footer: 'footer',
  'pied de page': 'footer',
  watermark: 'watermark',
  filigrane: 'watermark',
  'title font': 'titleFont',
  'police du titre': 'titleFont',
};

/** Recognised title page key (English keys from the spec, plus French aliases). */
export function knownTitleKey(key: string): KnownTitleKey | null {
  return TITLE_KEY_ALIASES[key.trim().toLowerCase()] ?? null;
}

/** `Key: value` at the start of a line (not indented). */
export function matchTitleKey(
  text: string,
): { keyEnd: number; valueStart: number } | null {
  const m = /^([^\s:][^:]*?)[ \t\u00a0\u202f]*:[ \t]*/.exec(text);
  if (!m || m[1] === undefined) return null;
  return { keyEnd: m[1].length, valueStart: m[0].length };
}

/** Indented title page value: three or more spaces, or a tab. */
export function isTitleContinuation(text: string): boolean {
  return /^(?: {3,}|\t)/.test(text) && !isWhitespaceOnly(text);
}
