import { describe, expect, it } from 'vitest';
import { pageGeometry } from '../../../src/core';
import { textWidth, wrap } from '../../../src/core/layout/text';

const lines = (text: string, width: number, keepIndent = false): string[] =>
  wrap(text, width, keepIndent).map((s) => text.slice(s.start, s.end));

describe('wrap', () => {
  it('breaks at spaces without exceeding the width', () => {
    expect(lines('the quick brown fox jumps over the lazy dog', 10)).toEqual(['the quick', 'brown fox', 'jumps over', 'the lazy', 'dog']);
  });

  it('cuts a word longer than the line', () => {
    expect(lines('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
  });

  it('breaks after a hyphen', () => {
    expect(lines('well-known story', 8)).toEqual(['well-', 'known', 'story']);
  });

  it('keeps leading spaces on the first line only when asked', () => {
    expect(lines('    indented text here', 12, true)).toEqual(['    indented', 'text here']);
    expect(lines('    indented', 12)).toEqual(['indented']);
  });

  it('never leaves ! ? : ; or a closing guillemet at the start of a line', () => {
    expect(lines('Tu viens avec moi ?', 17)).toEqual(['Tu viens avec', 'moi ?']);
    expect(lines('EAU VOLEUR ! EAU', 11)).toEqual(['EAU', 'VOLEUR !', 'EAU']);
    expect(lines('Il dit : non', 6)).toEqual(['Il', 'dit :', 'non']);
    expect(lines('Oui, bon ; bref', 9)).toEqual(['Oui,', 'bon ;', 'bref']);
    expect(lines('un \u00ab mot \u00bb ici', 9)).toEqual(['un', '\u00ab mot \u00bb', 'ici']);
  });

  it('cuts as before when the punctuation has nowhere else to go', () => {
    expect(lines('abcdefgh !', 8)).toEqual(['abcdefgh', '!']);
  });

  it('returns one empty slice for empty text', () => {
    expect(lines('', 10)).toEqual(['']);
  });

  it('counts a character outside the BMP as one column', () => {
    expect(textWidth('🎬ab')).toBe(3);
    expect(lines('🎬🎬🎬 x', 3)).toEqual(['🎬🎬🎬', 'x']);
  });
});

describe('page geometry', () => {
  it('fits 54 rows on US Letter and 58 on A4', () => {
    expect(pageGeometry('letter').linesPerPage).toBe(54);
    expect(pageGeometry('a4').linesPerPage).toBe(58);
  });
});
