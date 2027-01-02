import { describe, expect, it } from 'vitest';
import { countWords, layout, parse, scriptStats } from '../../src/core';
import { layoutPositions } from '../../src/core/layout/positions';
import { generateScript } from '../bench/generate';
import { allowed } from '../bench/allowed';

const SCRIPT = `Title: Stats

# ACT ONE

INT. KITCHEN - DAY #1#

MARC pours coffee. Anna is not here yet.

MARC
Good morning, world.

ANNA (O.S.)
(sleepy)
Not now.

## Breakfast

EXT. GARDEN - NIGHT

Anna walks in the garden. Marc watches.

ANNA
One two three four.

MARC ^
Five six.

# ACT TWO

INT./EXT. CAR - MOVING

They drive.

.FLASHBACK

MARC
Seven.
`;

describe('script statistics', () => {
  const s = scriptStats(parse(SCRIPT));

  it('counts words like a writer would', () => {
    expect(countWords("L'eau, c'est l’après-midi... 3 euros")).toBe(5);
    expect(countWords('  ')).toBe(0);
  });

  it('lists scenes with their number, place, time, length and cast', () => {
    expect(s.scenes.map((x) => [x.index, x.number, x.heading, x.setting, x.location, x.time])).toEqual([
      [0, '1', 'INT. KITCHEN - DAY', 'int', 'KITCHEN', 'DAY'],
      [1, null, 'EXT. GARDEN - NIGHT', 'ext', 'GARDEN', 'NIGHT'],
      [2, null, 'INT./EXT. CAR - MOVING', 'intExt', 'CAR', null],
      [3, null, 'FLASHBACK', 'other', null, null],
    ]);
    expect(s.scenes[0]!.cast).toEqual([
      { name: 'MARC', speeches: 1, words: 3, mentioned: false, line: 8 },
      { name: 'ANNA', speeches: 1, words: 2, mentioned: false, line: 11 },
    ]);
    // Speaking in dual dialogue counts for both; Anna is named in the action of scene 3? No: only "They".
    expect(s.scenes[1]!.cast.map((c) => c.name)).toEqual(['ANNA', 'MARC']);
    expect(s.scenes[3]!.cast).toMatchObject([{ name: 'MARC', speeches: 1, words: 1, mentioned: false }]);
    expect(s.scenes.every((x) => x.page === 1 && x.eighths >= 1)).toBe(true);
  });

  it('marks characters named in the action of a scene where they do not speak', () => {
    const t = scriptStats(parse('INT. A - DAY\n\nBOB\nHi.\n\nINT. B - DAY\n\nBob sleeps. Al waits.\n\nAL\nHey.\n\nINT. C - DAY\n\nNothing about him. Bobby leaves.\n'));
    expect(t.scenes[1]!.cast).toEqual([
      { name: 'AL', speeches: 1, words: 1, mentioned: false, line: 9 },
      { name: 'BOB', speeches: 0, words: 0, mentioned: true, line: 5 }, // named only: the scene heading
    ]);
    expect(t.scenes[2]!.cast).toEqual([]); // "Bobby" is not "Bob"; names under 3 letters are not looked for
    expect(t.characters.find((c) => c.name === 'BOB')).toMatchObject({ scenes: 1, mentions: 1 });
  });

  it('counts a cue written in italics as the same character', () => {
    const t = scriptStats(parse('INT. A - DAY\n\nANNA\nHi.\n\n*ANNA (V.O.)*\n*Still me.*\n'));
    expect(t.characters.map((c) => [c.name, c.speeches])).toEqual([['ANNA', 2]]);
  });

  it('sums up each character, in order of first appearance', () => {
    expect(s.characters.map((c) => [c.name, c.speeches, c.words, c.scenes, c.first, c.last])).toEqual([
      ['MARC', 3, 6, 3, 0, 3],
      ['ANNA', 2, 6, 2, 0, 1],
    ]);
    expect(s.characters[0]!.seconds).toBe(Math.round((6 / 150) * 60));
    expect(s.characters[0]!.dialogueShare).toBeCloseTo(0.5);
    expect(s.speeches).toBe(5);
    expect(s.longestSpeeches[0]).toMatchObject({ name: 'ANNA', words: 4, scene: 1 });
  });

  it('counts words in action and dialogue, not in parentheticals, names or headings', () => {
    expect(s.words).toEqual({ dialogue: 12, action: 17, total: 29 });
  });

  it('groups scenes by place, by interior/exterior and by time of day', () => {
    // Most scenes first, then the longest.
    expect(s.locations.map((l) => [l.name, l.scenes])).toEqual([['KITCHEN', 1], ['CAR', 1], ['GARDEN', 1]]); // then by name
    expect(s.locations[0]!.eighths).toBeGreaterThanOrEqual(s.locations[1]!.eighths);
    expect(s.settings).toEqual({ int: 1, ext: 1, intExt: 1, other: 1 });
    expect(s.times).toEqual([{ label: 'DAY', scenes: 1 }, { label: 'NIGHT', scenes: 1 }]);
    expect(s.scenesWithoutTime).toBe(2);
  });

  it('measures the sections of the first two levels', () => {
    expect(s.sections.map((x) => [x.title, x.depth, x.scenes])).toEqual([
      ['ACT ONE', 1, 2],
      ['Breakfast', 2, 1],
      ['ACT TWO', 1, 2],
    ]);
    const total = s.sections.filter((x) => x.depth === 1).reduce((n, x) => n + x.pages, 0);
    expect(total).toBeGreaterThan(0);
  });

  it('counts pages on the paper of the settings, and the duration on A4 pages (French convention)', () => {
    const src = generateScript(60_000);
    const script = parse(src);
    const a4 = scriptStats(script, { layout: { paper: 'a4' } });
    const letter = scriptStats(script, { layout: { paper: 'letter' } });
    expect(a4.pages).toBe(layout(script, { paper: 'a4' }).pages.filter((p) => p.kind === 'body').length);
    expect(letter.pages).toBeGreaterThan(a4.pages);
    expect(a4.minutes).toBeCloseTo(letter.minutes, 6);
    const p = layoutPositions(layout(script, { paper: 'a4' }));
    expect(letter.minutes).toBeCloseTo(p.totalRows / 58, 6);
  });

  it('recognises the times of day of the settings', () => {
    const t = scriptStats(parse('INT. A - CRÉPUSCULE\n\nX.\n\nINT. B - TEATIME\n\nY.\n'), { timesOfDay: ['TEATIME', 'crepuscule'] });
    expect(t.scenes.map((x) => x.time)).toEqual(['CRÉPUSCULE', 'TEATIME']);
  });

  it('handles a script without scenes', () => {
    const t = scriptStats(parse('Just action.\n\nBOB\nHi.\n'));
    expect([t.scenes.length, t.characters.length, t.characters[0]?.first, t.words.total]).toEqual([0, 1, -1, 3]);
  });

  it('works out a 120-page script quickly', { retry: 3 }, () => {
    const script = parse(generateScript());
    const t0 = performance.now();
    const r = scriptStats(script);
    expect(r.pages).toBeGreaterThan(100);
    expect(performance.now() - t0).toBeLessThan(allowed(400));
  });
});
