import { describe, expect, it } from 'vitest';
import { characterAt, characterList, cueRanges, parse, renameCharacter, speechesDocument, speechesOf } from '../../src/core';

const SCRIPT = `INT. MAISON MÉROZE - JOUR #1#

GILLES MÉROZE, la cinquantaine, entre. Adèle le regarde.

MÉROZE
Bonjour Adèle.

ADÈLE (V.O.)
(sèche)
Méroze, enfin.

*MÉROZE (CONT'D)*
*Oui, moi.*

EXT. JARDIN - NUIT

JOSÉ/MÉROZE
Ensemble !

MÉROZE ^
Seul.

[[Méroze doit-il partir ?]]
`;

function apply(src: string, edits: readonly { start: number; end: number; newText: string }[]): string {
  let out = src;
  // As VS Code does: against the original text, by start then end, ties in the order given.
  const sorted = edits.map((e, i) => ({ e, i })).sort((a, b) => a.e.start - b.e.start || a.e.end - b.e.end || a.i - b.i);
  let last = 0;
  out = '';
  for (const { e } of sorted) {
    if (e.start < last) throw new Error('overlapping edits');
    out += src.slice(last, e.start) + e.newText;
    last = e.end;
  }
  out += src.slice(last);
  return out;
}

const script = parse(SCRIPT);
const at = (needle: string, shift = 1): ReturnType<typeof characterAt> => characterAt(script, SCRIPT, SCRIPT.indexOf(needle) + shift);

describe('characters', () => {
  it('lists the characters who speak, most speeches first', () => {
    expect(characterList(script).map((c) => [c.name, c.speeches])).toEqual([
      ['MÉROZE', 3],
      ['ADÈLE', 1],
      ['JOSÉ/MÉROZE', 1],
    ]);
  });

  it('finds the character under the cursor, on a cue or written in the text', () => {
    expect(at('MÉROZE\nBonjour')).toMatchObject({ name: 'MÉROZE' });
    expect(at("*MÉROZE (CONT'D)*", 2)).toMatchObject({ name: 'MÉROZE' });
    expect(at('Adèle le regarde')).toMatchObject({ name: 'ADÈLE' });
    expect(at('Méroze, enfin')).toMatchObject({ name: 'MÉROZE' });
    expect(at('la cinquantaine')).toBeNull();
  });

  it('finds every cue of a character, without the emphasis marks', () => {
    const ranges = cueRanges(script, 'méroze');
    expect(ranges.map((r) => SCRIPT.slice(r.start, r.end))).toEqual(['MÉROZE', 'MÉROZE', 'MÉROZE']);
  });

  it('renames every cue for sure, and offers the other places where the name is written', () => {
    const r = renameCharacter(script, SCRIPT, 'MÉROZE', 'Dupont');
    if (typeof r === 'string') throw new Error(r);
    expect(r.cues).toHaveLength(3);
    expect(r.mentions.map((m) => [m.place, SCRIPT.slice(m.edit.start, m.edit.end), m.edit.newText])).toEqual([
      ['heading', 'MÉROZE', 'DUPONT'],
      ['action', 'MÉROZE', 'DUPONT'],
      ['dialogue', 'Méroze', 'Dupont'],
      ['otherCue', 'MÉROZE', 'DUPONT'],
      ['note', 'Méroze', 'Dupont'],
    ]);
    const renamed = apply(SCRIPT, r.cues);
    expect(renamed).toContain('DUPONT\nBonjour Adèle.');
    expect(renamed).toContain("*DUPONT (CONT'D)*");
    expect(renamed).toContain('DUPONT ^\nSeul.');
    expect(renamed).toContain('GILLES MÉROZE'); // mentions only with confirmation
    // The renamed script reads the same: same speeches, new name.
    expect(characterList(parse(renamed)).map((c) => [c.name, c.speeches])).toEqual([
      ['DUPONT', 3],
      ['ADÈLE', 1],
      ['JOSÉ/MÉROZE', 1],
    ]);
  });

  it('writes the new name in the case of what it replaces', () => {
    const r = renameCharacter(parse('BOB\nHi.\n\nBob waits. BOB runs. bob.\n'), 'BOB\nHi.\n\nBob waits. BOB runs. bob.\n', 'BOB', 'JEAN-PIERRE');
    if (typeof r === 'string') throw new Error(r);
    expect(r.mentions.map((m) => m.edit.newText)).toEqual(['Jean-Pierre', 'JEAN-PIERRE', 'jean-pierre']);
    const mixed = renameCharacter(parse('BOB\nHi.\n\nBob waits.\n'), 'BOB\nHi.\n\nBob waits.\n', 'BOB', 'McClane');
    if (typeof mixed === 'string') throw new Error(mixed);
    expect([mixed.cues[0]?.newText, mixed.mentions[0]?.edit.newText]).toEqual(['MCCLANE', 'McClane']);
  });

  it('keeps a forced cue as typed', () => {
    const src = '@McCLANE\nYippee.\n';
    const r = renameCharacter(parse(src), src, 'MCCLANE', 'McKenzie');
    if (typeof r === 'string') throw new Error(r);
    expect(apply(src, r.cues)).toBe('@McKenzie\nYippee.\n');
  });

  it('refuses a name Fountain could not read as a character', () => {
    for (const bad of ['', '  ', '123', 'BOB (V.O.)', 'BOB ^', '@BOB', '!BOB', 'A\nB']) expect(renameCharacter(script, SCRIPT, 'MÉROZE', bad), JSON.stringify(bad)).toMatch(/empty|invalid/);
  });

  it('lists the speeches of a character with their scene', () => {
    const list = speechesOf(script, SCRIPT, 'MÉROZE');
    expect(list.map((s) => [s.scene, s.heading, s.sceneNumber, s.text])).toEqual([
      [0, 'INT. MAISON MÉROZE - JOUR', '1', 'Bonjour Adèle.'],
      [0, 'INT. MAISON MÉROZE - JOUR', '1', 'Oui, moi.'],
      [1, 'EXT. JARDIN - NUIT', null, 'Seul.'],
    ]);
    expect(speechesOf(script, SCRIPT, 'ADÈLE')[0]?.text).toBe('(sèche) Méroze, enfin.');
  });

  it('writes the speeches as a Fountain document, under their scene headings, each after its cue', () => {
    const speeches = speechesOf(script, SCRIPT, 'MÉROZE');
    expect(speeches.map((s) => s.cue?.name ?? null)).toEqual([null, 'ADÈLE', 'JOSÉ/MÉROZE']);
    const doc = speechesDocument(speeches);
    expect(doc).toBe(
      "INT. MAISON MÉROZE - JOUR #1#\n\nMÉROZE\nBonjour Adèle.\n\nADÈLE (V.O.)\n(sèche)\nMéroze, enfin.\n\n*MÉROZE (CONT'D)*\n*Oui, moi.*\n\nEXT. JARDIN - NUIT\n\nJOSÉ/MÉROZE\nEnsemble !\n\nMÉROZE\nSeul.\n",
    );
    // The dual dialogue marker is dropped: each speech reads on its own.
    expect(characterList(parse(doc)).find((c) => c.name === 'MÉROZE')?.speeches).toBe(3);
    expect(speechesDocument(speeches, { cues: false })).toBe("INT. MAISON MÉROZE - JOUR #1#\n\nMÉROZE\nBonjour Adèle.\n\n*MÉROZE (CONT'D)*\n*Oui, moi.*\n\nEXT. JARDIN - NUIT\n\nMÉROZE\nSeul.\n");
  });
});
