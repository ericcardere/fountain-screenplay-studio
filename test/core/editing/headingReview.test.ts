import { describe, expect, it } from 'vitest';
import { canFixEverywhere, fixEverywhere, fixHeading, reviewHeadings, type HeadingStop, type OffsetEdit } from '../../../src/core';

function applyEdits(src: string, edits: readonly OffsetEdit[]): string {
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

/** Scenes with these headings, each followed by a line of action. */
const script = (...headings: string[]): string => headings.map((h) => `${h}\n\nAction.\n`).join('\n');
const kinds = (stop: HeadingStop | undefined): string[] => (stop?.problems ?? []).map((p) => p.kind);

describe('review of scene headings: the stops', () => {
  it('stops at every heading, in order, with its problems', () => {
    const src = script('INT. HOUSE - DAY', 'EXT GARDEN - NIGHT', 'INT. HOUSE - NIGHT', 'EXT. STREET - DAY');
    const stops = reviewHeadings(src);
    expect(stops.map((s) => [s.ordinal, s.line, s.scene, s.text])).toEqual([
      [0, 0, 1, 'INT. HOUSE - DAY'],
      [1, 4, 2, 'EXT GARDEN - NIGHT'],
      [2, 8, 3, 'INT. HOUSE - NIGHT'],
      [3, 12, 4, 'EXT. STREET - DAY'],
    ]);
    expect(stops.map(kinds)).toEqual([[], ['prefix'], [], []]);
    expect(stops[1]?.problems[0]?.fixes[0]).toMatchObject({ title: 'Write "EXT."', preferred: true, result: 'EXT. GARDEN - NIGHT' });
  });

  it('stops at a line that looks like a heading but is not read as one', () => {
    const src = 'INT. HOUSE - DAY\n\nBob waits.\nINT. GARDEN - NIGHT\nhe runs.\n';
    const stops = reviewHeadings(src);
    expect(stops.map((s) => [s.line, s.scene, s.text, kinds(s)])).toEqual([
      [0, 1, 'INT. HOUSE - DAY', []],
      [3, null, 'INT. GARDEN - NIGHT', ['blankLines']],
    ]);
  });

  it('stops at a line not read as a heading because of a typo, and fixes it only when the writer picks the fix', () => {
    const src = script('INT. HOUSE - DAY', 'ITN. KITCHEN - NIGHT', 'EXT. STREET - DAY');
    const stops = reviewHeadings(src);
    expect(stops.map((s) => [s.line, s.scene, s.text, kinds(s)])).toEqual([
      [0, 1, 'INT. HOUSE - DAY', []],
      [4, null, 'ITN. KITCHEN - NIGHT', ['typo']],
      [8, 2, 'EXT. STREET - DAY', []],
    ]);
    const typo = stops[1]!.problems[0]!;
    expect(typo.certain).toBe(false);
    expect(canFixEverywhere(typo.ruleId)).toBe(false);
    expect(typo.fixes.map((f) => [f.title, f.preferred, f.result])).toEqual([
      ['Write "INT. KITCHEN - NIGHT"', true, 'INT. KITCHEN - NIGHT'],
      ['Keep it as written, read as a scene heading (a period at the start)', false, '.ITN. KITCHEN - NIGHT'],
    ]);
    expect(fixHeading(src, 1).count).toBe(0);
    const after = reviewHeadings(applyEdits(src, typo.fixes[0]!.edits));
    expect(after.map((s) => [s.scene, s.text])).toEqual([
      [1, 'INT. HOUSE - DAY'],
      [2, 'INT. KITCHEN - NIGHT'],
      [3, 'EXT. STREET - DAY'],
    ]);
  });

  it('runs the checks even when the settings turn them off', () => {
    const src = script('INT. HOUSE - DAY', 'EXT GARDEN - NIGHT', 'EXT. STREET - DAY');
    expect(kinds(reviewHeadings(src, { config: { rules: { 'scene-heading-prefix': 'off' } } })[1])).toEqual(['prefix']);
  });

  it('offers every time of day for a heading without one, the nearest scenes first', () => {
    const src = script('INT. HOUSE - NIGHT', 'INT. KITCHEN', 'EXT. STREET - DAY', 'EXT. PARK - DAY');
    const time = reviewHeadings(src, { offeredTimes: ['DAY', 'NIGHT', 'DUSK'] })[1]?.problems[0];
    expect(time?.kind).toBe('time');
    expect(time?.fixes.map((f) => [f.title, f.suggestion?.reason, f.result])).toEqual([
      ['NIGHT', 'previous', 'INT. KITCHEN - NIGHT'],
      ['DAY', 'next', 'INT. KITCHEN - DAY'],
      ['DUSK', 'list', 'INT. KITCHEN - DUSK'],
    ]);
    expect(time?.certain).toBe(false);
  });

  it('sees a time after a comma as a separator problem, not a missing time', () => {
    const src = script('INT. HOUSE - DAY', 'EXT. GARDEN, NIGHT');
    const stop = reviewHeadings(src)[1];
    expect(kinds(stop)).toEqual(['separator']);
    expect(stop?.problems[0]?.fixes[0]?.result).toBe('EXT. GARDEN - NIGHT');
  });

  it('gives a scene without a number, or with a number already used, the number Final Draft would give', () => {
    const src = script('INT. A - DAY #1#', 'INT. B - DAY', 'INT. C - DAY #2#', 'INT. D - DAY #2#');
    const stops = reviewHeadings(src);
    expect(stops[1]?.problems[0]?.fixes[0]?.result).toBe('INT. B - DAY #1A#');
    expect(stops[3]?.problems[0]?.fixes[0]?.result).toBe('INT. D - DAY #3#');
  });

  it('puts the problems of a heading in the order of the heading', () => {
    const src = script('INT. A - DAY #1#', 'INT. B - DAY #2#', 'ext garden, night');
    expect(kinds(reviewHeadings(src)[2])).toEqual(['prefix', 'capitals', 'separator', 'number']);
  });

  it('respects /* lint-ignore */', () => {
    const src = script('INT. HOUSE - DAY', 'EXT GARDEN - NIGHT/* lint-ignore scene-heading-prefix */', 'EXT. STREET - DAY');
    expect(kinds(reviewHeadings(src)[1])).toEqual([]);
  });

  it('writes its texts in the language asked for', () => {
    const src = script('INT. MAISON - JOUR', 'EXT JARDIN - NUIT', 'EXT. RUE - JOUR');
    expect(reviewHeadings(src, { locale: 'fr' })[1]?.problems[0]?.fixes[0]?.title).toBe('Écrire « EXT. »');
  });
});

describe('review of scene headings: fixes', () => {
  it('fixes everything certain in one heading, a fix at a time, and tells the result', () => {
    const src = script('INT. A - DAY #1#', 'INT. B - DAY #2#', 'ext garden, night');
    const r = fixHeading(src, 2);
    expect(r.heading).toBe('EXT. GARDEN - NIGHT #3#');
    expect(r.count).toBe(4);
    expect(applyEdits(src, r.edits)).toBe(r.text);
    expect(r.text).toBe(script('INT. A - DAY #1#', 'INT. B - DAY #2#', 'EXT. GARDEN - NIGHT #3#'));
  });

  it('turns a line that looks like a heading into one, then fixes it', () => {
    const src = 'INT. HOUSE - DAY\n\nBob waits.\nINT. GARDEN, NIGHT\nhe runs.\n';
    expect(fixHeading(src, 1).text).toBe('INT. HOUSE - DAY\n\nBob waits.\n\nINT. GARDEN - NIGHT\n\nhe runs.\n');
  });

  it('leaves the time of day and the place to the writer', () => {
    const src = script('INT. HOUSE - NIGHT', 'INT. KITCHEN', 'INT. KITCHEN - DAY', 'INT. KITCHN - DAY');
    expect(fixHeading(src, 1).count).toBe(0);
    expect(fixHeading(src, 3).count).toBe(0);
  });

  it('touches only the heading reviewed', () => {
    const src = script('INT. A - DAY', 'EXT B - DAY', 'EXT C - DAY', 'INT. D - DAY', 'INT. E - DAY');
    expect(fixHeading(src, 1).text).toBe(script('INT. A - DAY', 'EXT. B - DAY', 'EXT C - DAY', 'INT. D - DAY', 'INT. E - DAY'));
  });

  it('makes one fix in every heading that needs it', () => {
    const src = script('INT. A - DAY', 'EXT B, DAY', 'EXT C - DAY', 'INT. D - DAY', 'INT. E - DAY');
    const r = fixEverywhere(src, 'scene-heading-prefix');
    expect(r.count).toBe(2);
    expect(r.text).toBe(script('INT. A - DAY', 'EXT. B, DAY', 'EXT. C - DAY', 'INT. D - DAY', 'INT. E - DAY'));
    expect(applyEdits(src, r.edits)).toBe(r.text);
  });

  it('does not make a guess everywhere', () => {
    expect(canFixEverywhere('scene-heading-prefix')).toBe(true);
    expect(canFixEverywhere('scene-heading-time')).toBe(false);
    expect(canFixEverywhere('scene-heading-place-variant')).toBe(false);
    expect(fixEverywhere(script('INT. A - DAY', 'INT. B'), 'scene-heading-time').count).toBe(0);
  });
});
