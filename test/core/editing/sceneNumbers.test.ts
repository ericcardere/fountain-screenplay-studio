import { describe, expect, it } from 'vitest';
import {
  compareSceneNumbers,
  isValidSceneNumber,
  parse,
  sceneAt,
  sceneNumbers,
  sceneNumberState,
  scenesNumbered,
  setSceneNumber,
  type SceneNumbering,
} from '../../../src/core';

function applyEdits(src: string, edits: readonly { start: number; end: number; newText: string }[]): string {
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

const numbered = (src: string, mode: SceneNumbering): string => applyEdits(src, sceneNumbers(src, parse(src), mode).edits);
const numbers = (src: string): (string | null)[] => parse(src).elements.flatMap((e) => (e.kind === 'sceneHeading' ? [e.sceneNumber?.text ?? null] : []));
const script = (...headings: string[]): string => headings.map((h) => `${h}\n\nAction.\n`).join('\n');
/** Scenes with these numbers (null: none), named A, B, C… */
const withNumbers = (...ns: (string | null)[]): string => script(...ns.map((n, i) => `INT. ${String.fromCharCode(65 + i)}${n === null ? '' : ` #${n}#`}`));
const completed = (...ns: (string | null)[]): (string | null)[] => numbers(numbered(withNumbers(...ns), 'number'));

describe('scene numbers: the whole script', () => {
  it('numbers every scene 1, 2, 3… when none has a number', () => {
    const src = script('INT. A - DAY', 'EXT. B - NIGHT', '.FLASHBACK');
    expect(numbered(src, 'number')).toBe(script('INT. A - DAY #1#', 'EXT. B - NIGHT #2#', '.FLASHBACK #3#'));
    expect(sceneNumbers(src, parse(src), 'number')).toMatchObject({ count: 3, scenes: 3 });
  });

  it('keeps the numbers given and fits new scenes around them, as Final Draft does', () => {
    expect(completed('1', null, null, '2')).toEqual(['1', '1A', '1B', '2']);
    expect(completed(null, null, '1')).toEqual(['A1', 'B1', '1']);
    expect(completed('7', null, null)).toEqual(['7', '8', '9']);
    expect(completed('12A', null)).toEqual(['12A', '13']);
    expect(completed('3A', null, '4')).toEqual(['3A', '3B', '4']);
    expect(completed('12A', null, null, '12B')).toEqual(['12A', '12AA', '12AB', '12B']);
    expect(completed('12a', null, '13')).toEqual(['12a', '12b', '13']);
  });

  it('skips the numbers other scenes already have', () => {
    expect(completed('1', null, '2', '1A')).toEqual(['1', '1B', '2', '1A']);
  });

  it('gives a free number, out of order, when there is no room (between 1 and 1A)', () => {
    expect(completed('1', null, '1A')).toEqual(['1', '1B', '1A']);
  });

  it('gives a new number to scenes whose number an earlier scene has, after the scene before them', () => {
    // A rewritten sequence pasted after the old one: 42, 43, 44 twice.
    expect(completed('42', '43', '44', '42', '43', '44', '53')).toEqual(['42', '43', '44', '44A', '44B', '44C', '53']);
    expect(completed('5', '5', null)).toEqual(['5', '6', '7']);
    expect(completed('2', '2A', '2a')).toEqual(['2', '2A', '3']);
  });

  it('tells which scenes change, from what to what', () => {
    const src = withNumbers('4', null, '2A', '4');
    const r = sceneNumbers(src, parse(src), 'renumber');
    expect(numbers(applyEdits(src, r.edits))).toEqual(['1', '2', '3', '4']);
    expect(r.changes.map((c) => [c.index, c.line, c.heading, c.from, c.to])).toEqual([
      [0, 0, 'INT. A', '4', '1'],
      [1, 4, 'INT. B', null, '2'],
      [2, 8, 'INT. C', '2A', '3'],
    ]);
    expect(r.count).toBe(3);
  });

  it('removes scene numbers with the spaces before them', () => {
    expect(numbered(script('INT. A - DAY #1#', 'EXT. B - NIGHT  #2A#  ', 'INT. C'), 'remove')).toBe(script('INT. A - DAY', 'EXT. B - NIGHT', 'INT. C'));
  });

  it('leaves scenes in boneyard alone', () => {
    const src = 'INT. A\n\nAction.\n\n/*\nINT. HIDDEN\n\nGone.\n*/\n\nINT. B\n\nMore.\n';
    expect(numbered(src, 'number')).toBe('INT. A #1#\n\nAction.\n\n/*\nINT. HIDDEN\n\nGone.\n*/\n\nINT. B #2#\n\nMore.\n');
  });

  it('changes nothing when there is nothing to do', () => {
    const src = withNumbers('1', '1A', '2');
    expect(sceneNumbers(src, parse(src), 'number').count).toBe(0);
    expect(sceneNumbers(withNumbers(null), parse(withNumbers(null)), 'remove').count).toBe(0);
  });
});

describe('scene numbers: order', () => {
  it('puts lettered scenes where Final Draft puts them', () => {
    const order = ['A1', 'B1', '1', '1A', '1AA', '1B', '2', '2a', '10', '10A'];
    expect([...order].reverse().sort(compareSceneNumbers)).toEqual(order);
  });
  it('compares other forms in natural order', () => {
    expect(compareSceneNumbers('I-1-A', 'I-1-B')).toBeLessThan(0);
    expect(compareSceneNumbers('I-2', 'I-10')).toBeLessThan(0);
  });
});

describe('scene numbers: state of the script', () => {
  it('counts numbered, missing, repeated and backwards numbers', () => {
    expect(sceneNumberState(parse(withNumbers('1', null, '3', '2', '3', null)))).toEqual({ scenes: 6, numbered: 4, missing: 2, repeats: 1, backwards: 1 });
    expect(sceneNumberState(parse(withNumbers('A1', '1', '1A')))).toMatchObject({ backwards: 0, repeats: 0 });
    expect(sceneNumberState(parse('Just action.\n'))).toEqual({ scenes: 0, numbered: 0, missing: 0, repeats: 0, backwards: 0 });
  });
});

describe('scene numbers: one scene', () => {
  const src = withNumbers('1', null, '2', '2');

  it('finds the scene a line belongs to, with the number it would get', () => {
    expect(sceneAt(parse('Before.\n\n' + src), 0)).toBeUndefined();
    expect(sceneAt(parse(src), 6)).toMatchObject({ index: 1, text: 'INT. B', suggested: '1A', repeat: false });
    expect(sceneAt(parse(src), 12)).toMatchObject({ index: 3, suggested: '3', repeat: true });
    expect(sceneAt(parse(src), 8)).toMatchObject({ index: 2, suggested: '2', repeat: false });
  });

  it('gives a scene a number, changes it, or takes it out', () => {
    const set = (index: number, to: string | null): (string | null)[] => numbers(applyEdits(src, setSceneNumber(src, parse(src), index, to).edits));
    expect(set(1, '1A')).toEqual(['1', '1A', '2', '2']);
    expect(set(3, '2B')).toEqual(['1', null, '2', '2B']);
    expect(set(0, null)).toEqual([null, null, '2', '2']);
    expect(set(0, '  ')).toEqual([null, null, '2', '2']);
    expect(setSceneNumber(src, parse(src), 0, '1 bis').count).toBe(0);
    expect(setSceneNumber(src, parse(src), 0, '1').count).toBe(0);
  });

  it('lists the other scenes with a number, case aside', () => {
    expect(scenesNumbered(parse(src), '2', 2).map((s) => s.index)).toEqual([3]);
    expect(scenesNumbered(parse(withNumbers('4a', '4A')), '4A').map((s) => s.line)).toEqual([0, 4]);
  });

  it('accepts what Fountain reads as a scene number', () => {
    expect(['12', '12A', 'A1', '12bis', 'I-1-A', '1.'].every(isValidSceneNumber)).toBe(true);
    expect(['', '12 A', '#12', '12#'].some(isValidSceneNumber)).toBe(false);
  });
});
