import { describe, expect, it } from 'vitest';
import { enterAction } from '../../../src/core';

const at = (text: string): ReturnType<typeof enterAction> => {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes('|'));
  const character = lines[line]!.indexOf('|');
  lines[line] = lines[line]!.replace('|', '');
  return enterAction(lines, line, character);
};

describe('smart Enter', () => {
  it('adds a blank line after a scene heading or a transition', () => {
    expect(at('Bob.\n\nINT. HOUSE - DAY|')).toBe('blankLine');
    expect(at('.FLASHBACK|')).toBe('blankLine');
    expect(at('Bob.\n\nCUT TO:|')).toBe('blankLine');
    expect(at('Bob.\n\n> FADE OUT.|')).toBe('blankLine');
  });

  it('goes straight to the next line after a character name or a parenthetical', () => {
    expect(at('Bob.\n\nBOB (V.O.)|')).toBe('newline');
    expect(at('@McCLANE|')).toBe('newline');
    expect(at('BOB\n(beat)|')).toBe('newline');
    expect(at('BOB\nHi.\n(beat)|')).toBe('newline');
  });

  it('does the same just before the closing bracket the editor typed', () => {
    expect(at('BOB\n(beat|)')).toBe('newline');
    expect(at('Bob.\n\nBOB (V.O.|)')).toBe('newline');
    expect(at('Bob.\n\nBOB (V.O.|) ')).toBe('newline');
    expect(at('INT. HOUSE - DAY (1987|)')).toBe('blankLine');
    // Not at the end of such a line, or not a bracket opened before the cursor.
    expect(at('BOB\n(be|at)')).toBe('default');
    expect(at('BOB\nHi there (you|)')).toBe('default');
    expect(at('Bob waits (a while|)')).toBe('default');
    expect(at('BOB\n(beat) no|)')).toBe('default');
  });

  it('keeps the usual Enter elsewhere', () => {
    expect(at('Bob walks in.|')).toBe('default');
    expect(at('BOB\nHi there.|')).toBe('default');
    expect(at('Bob.\nINT. HOUSE - DAY|')).toBe('default');
    expect(at('INT. HOUSE| - DAY')).toBe('default');
    expect(at('(beat)|')).toBe('default');
    expect(at('> THE END <|')).toBe('default');
    expect(at('|')).toBe('default');
  });
});
