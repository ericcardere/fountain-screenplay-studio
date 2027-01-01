import { describe, expect, it } from 'vitest';
import { DEFAULT_LINT_CONFIG, missingTimesOfDay, parse } from '../../../src/core';

const KNOWN = DEFAULT_LINT_CONFIG.timesOfDay;
const scenes = (...headings: string[]): string => headings.map((h) => `${h}\n\nBob waits.`).join('\n\n');
const missing = (src: string, offered: readonly string[] = ['JOUR', 'NUIT', 'SOIR']) => missingTimesOfDay(parse(src), KNOWN, offered);
const times = (src: string): string[] => (missing(src)[0]?.suggestions ?? []).map((s) => `${s.time}:${s.reason}${s.count ? `×${s.count}` : ''}${s.line !== undefined ? `@${s.line}` : ''}`);

describe('missingTimesOfDay', () => {
  it('lists headings with a place and nothing after it', () => {
    const src = scenes('EXT. PISCINE - JOUR #1#', 'INT. PARC AQUATIQUE #2#', 'INT. MAISON - CUISINE', '.FLASHBACK', 'INT. TOBOGGAN  #4#');
    const m = missing(src);
    expect(m.map((x) => [x.line, x.scene, x.heading])).toEqual([
      [4, 2, 'INT. PARC AQUATIQUE'],
      [16, 5, 'INT. TOBOGGAN'],
    ]);
    // Right after the place, before the spaces and the scene number.
    expect(m[1]?.at).toMatchObject({ line: 16, character: 13 });
  });

  it('offers the previous scene, the next one, the times of the script by use, then the list', () => {
    const src = scenes('EXT. RUE – NUIT', 'INT. BAR - SUITE', 'INT. CUISINE', 'INT. SALON - JOUR', 'EXT. JARDIN - JOUR');
    expect(times(src)).toEqual(['NUIT:previous@0', 'JOUR:next@12', 'SUITE:used×1', 'SOIR:list']);
    expect(missing(src)[0]?.separator).toBe(' – ');
  });

  it('skips relative times when looking before and after', () => {
    const src = scenes('INT. CUISINE', 'INT. BAR - CONTINUOUS', 'EXT. RUE - NIGHT');
    expect(times(src).slice(0, 1)).toEqual(['NIGHT:next@8']);
  });

  it('keeps one suggestion per time, whatever the accents or case', () => {
    const src = scenes('INT. A - APRÈS-MIDI', 'INT. B', 'INT. C - apres-midi');
    // The next scene and the script's own use give the same time again: offered once.
    expect(times(src)).toEqual(['APRÈS-MIDI:previous@0', 'JOUR:list', 'NUIT:list', 'SOIR:list']);
  });

  it('has nothing to offer when no scene has a time and the list is empty', () => {
    expect(missing(scenes('INT. A'), [])[0]?.suggestions).toEqual([]);
    expect(missing(scenes('INT. A'), [])[0]?.separator).toBe(' - ');
  });
});
