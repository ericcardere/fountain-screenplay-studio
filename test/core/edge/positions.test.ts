import { describe, expect, it } from 'vitest';
import { parse, type Element } from '../../../src/core';
import { expectedPos, slice } from '../helpers';

describe('positions', () => {
  it('covers each element exactly', () => {
    const src = 'INT. HOUSE - DAY #4#\n\nBob enters.\n\nBOB (V.O.) ^\n(beat)\nHi.';
    const s = parse(src);
    expect(s.elements.map((e) => slice(src, e.range))).toEqual([
      'INT. HOUSE - DAY #4#',
      'Bob enters.',
      'BOB (V.O.) ^\n(beat)\nHi.',
    ]);
    const h = s.elements[0];
    if (h?.kind !== 'sceneHeading') throw new Error('heading expected');
    expect(slice(src, h.sceneNumber!.range)).toBe('4');
    expect(h.sceneNumber!.range.start).toEqual({ line: 0, character: 18, offset: 18 });
    const d = s.elements[2];
    if (d?.kind !== 'dialogueBlock') throw new Error('dialogue expected');
    expect(slice(src, d.character.name.range)).toBe('BOB');
    expect(slice(src, d.character.extensions[0]!.range)).toBe('(V.O.)');
    expect(slice(src, d.character.dualMarker!)).toBe('^');
  });

  it('maps positions after boneyard back to the original text', () => {
    const src = '/* a\nb\nc */\nBOB /* x */(V.O.)\nHi.';
    const s = parse(src);
    const d = s.elements[0] as Element;
    if (d.kind !== 'dialogueBlock') throw new Error('dialogue expected');
    expect(slice(src, d.character.extensions[0]!.range)).toBe('(V.O.)');
    expect(d.character.extensions[0]!.range.start).toEqual({ line: 3, character: 11, offset: 23 });
    expect(slice(src, s.boneyards[0]!.range)).toBe('/* a\nb\nc */');
    expect(s.boneyards[1]!.text).toBe(' x ');
  });

  it('handles CRLF line endings', () => {
    const src = 'INT. HOUSE - DAY\r\n\r\nBOB\r\nHi there.\r\n';
    const s = parse(src);
    const d = s.elements[1];
    if (d?.kind !== 'dialogueBlock') throw new Error('dialogue expected');
    expect(d.range.start).toEqual({ line: 2, character: 0, offset: 20 });
    expect(slice(src, d.range)).toBe('BOB\r\nHi there.');
    expect(d.range.end).toEqual(expectedPos(src, d.range.end.offset));
  });

  it('handles old Mac line endings (CR only)', () => {
    const s = parse('BOB\rHi.');
    expect(s.elements[0]?.kind).toBe('dialogueBlock');
    expect(s.elements[0]?.range.end).toEqual({ line: 1, character: 3, offset: 7 });
  });

  it('counts characters in UTF-16 units, like VS Code', () => {
    const src = '🎬 ÉLODIE\nSalut.\n\nx';
    const s = parse(src);
    // "🎬 ÉLODIE" has uppercase letters and no lowercase ones, so it is a cue; 🎬 is 2 UTF-16 units.
    const d = s.elements[0];
    if (d?.kind !== 'dialogueBlock') throw new Error('dialogue expected');
    expect(d.character.name.range.end).toEqual({ line: 0, character: 9, offset: 9 });
  });

  it('places the script range over the whole source', () => {
    const src = 'a\nb\n';
    expect(parse(src).range).toEqual({ start: { line: 0, character: 0, offset: 0 }, end: { line: 2, character: 0, offset: 4 } });
  });
});
