import { describe, expect, it } from 'vitest';
import { parse } from '../../../src/core';
import { at, diagnostics, fixed, messages } from './helpers';

describe('scene-heading-spacing', () => {
  it('flags a heading read as action or as a character', () => {
    expect(at('Bob waits.\nINT. HOUSE - DAY\n\nBob enters.', 'scene-heading-spacing')).toEqual(['1:0-16']);
    expect(at('INT. HOUSE - DAY\nBob enters.', 'scene-heading-spacing')).toEqual(['0:0-16']);
    expect(messages('INT. HOUSE - DAY\nBob enters.', 'scene-heading-spacing')[0]).toContain('character name');
  });
  it('adds the missing blank lines', () => {
    expect(fixed('Bob waits.\nINT. HOUSE - DAY\nBob enters.', 'scene-heading-spacing')).toBe('Bob waits.\n\nINT. HOUSE - DAY\n\nBob enters.');
  });
  it('accepts a proper heading', () => {
    expect(at('Bob waits.\n\nINT. HOUSE - DAY\n\nBob enters.', 'scene-heading-spacing')).toEqual([]);
  });
});

describe('scene-heading-prefix', () => {
  const src = 'INT. A - DAY\n\nx\n\nEXT. B - DAY\n\ny\n\nINT C - NIGHT\n\nz';
  it('flags the minority style', () => {
    expect(at(src, 'scene-heading-prefix')).toEqual(['8:0-3']);
    expect(fixed(src, 'scene-heading-prefix')).toContain('INT. C - NIGHT');
  });
  it('removes the period when most headings have none', () => {
    const s = 'INT A - DAY\n\nx\n\nEXT B - DAY\n\ny\n\nINT.C - NIGHT\n\nz';
    expect(fixed(s, 'scene-heading-prefix')).toContain('\nINT C - NIGHT');
  });
  it('stays quiet when styles are balanced or consistent', () => {
    expect(at('INT. A - DAY\n\nx\n\nINT B - DAY', 'scene-heading-prefix')).toEqual([]);
    expect(at('INT. A - DAY\n\nx\n\nEXT. B - DAY', 'scene-heading-prefix')).toEqual([]);
  });
});

describe('scene-heading-separator', () => {
  it('flags a separator different from the majority', () => {
    const src = 'INT. A - DAY\n\nx\n\nINT. B - DAY\n\ny\n\nINT. C – DAY';
    expect(at(src, 'scene-heading-separator')).toEqual(['8:6-9']);
    expect(fixed(src, 'scene-heading-separator')).toContain('INT. C - DAY');
  });
  it('flags a dash without spaces before a time of day', () => {
    expect(at('INT. HOUSE-DAY\n\nx', 'scene-heading-separator')).toEqual(['0:10-11']);
    expect(fixed('INT. HOUSE-DAY\n\nx', 'scene-heading-separator')).toBe('INT. HOUSE - DAY\n\nx');
  });
  it('flags a time of day after a comma, a period or a slash, and puts the separator instead', () => {
    expect(at('EXT. GARDEN, NIGHT\n\nx', 'scene-heading-separator')).toEqual(['0:11-13']);
    expect(messages('EXT. GARDEN, NIGHT\n\nx', 'scene-heading-separator')[0]).toContain('comes after a ","');
    expect(fixed('EXT. GARDEN, NIGHT\n\nx', 'scene-heading-separator')).toBe('EXT. GARDEN - NIGHT\n\nx');
    expect(fixed('INT. CUISINE , APRÈS-MIDI\n\nx', 'scene-heading-separator')).toBe('INT. CUISINE - APRÈS-MIDI\n\nx');
    expect(fixed('INT. ROOM. NIGHT.\n\nx', 'scene-heading-separator')).toBe('INT. ROOM - NIGHT.\n\nx');
    expect(fixed('INT. CAR/DAY\n\nx', 'scene-heading-separator')).toBe('INT. CAR - DAY\n\nx');
  });
  it('uses the separator most headings use', () => {
    const src = 'INT. A – DAY\n\nx\n\nINT. B – NIGHT\n\ny\n\nINT. C, DAY\n\nz';
    expect(fixed(src, 'scene-heading-separator')).toContain('INT. C – DAY');
  });
  it('accepts hyphenated names and commas inside the place', () => {
    expect(at("INT. JEAN-PIERRE'S HOUSE - DAY\n\nx", 'scene-heading-separator')).toEqual([]);
    expect(at("INT. JOHN'S HOUSE, KITCHEN\n\nx", 'scene-heading-separator')).toEqual([]);
    expect(at('INT. HOUSE, KITCHEN - DAY\n\nx', 'scene-heading-separator')).toEqual([]);
  });
});

describe('scene-heading-case', () => {
  it('flags a lowercase heading among uppercase ones and upper-cases it', () => {
    const src = 'INT. A - DAY\n\nx\n\nEXT. B - DAY\n\ny\n\nint. c - night\n\nz';
    expect(at(src, 'scene-heading-case')).toEqual(['8:0-14']);
    expect(fixed(src, 'scene-heading-case')).toContain('INT. C - NIGHT');
  });
  it('stays quiet when most headings are lowercase', () => {
    expect(at('int. a - day\n\nx\n\nINT. B - DAY', 'scene-heading-case')).toEqual([]);
  });
});

describe('scene-heading-time', () => {
  const ON = { config: { rules: { 'scene-heading-time': 'info' as const } } };
  it('is off by default ("Review Scene Headings" offers the times instead)', () => {
    expect(at('INT. HOUSE\n\nx', 'scene-heading-time')).toEqual([]);
  });
  it('leaves a time after a comma to the separator check', () => {
    expect(at('EXT. GARDEN, NIGHT\n\nx', 'scene-heading-time', ON)).toEqual([]);
  });
  it('flags a missing time of day, not one outside the list (it may be a sub-place)', () => {
    expect(at('INT. HOUSE\n\nx', 'scene-heading-time', ON)).toEqual(['0:0-10']);
    expect(at('INT. HOUSE - TEATIME\n\nx', 'scene-heading-time', ON)).toEqual([]);
    expect(at('INT. SIÈGE - BUREAU DIRECTEUR DES CONTENUS\n\nx', 'scene-heading-time', ON)).toEqual([]);
  });
  it('accepts French and English times, extra segments and parentheses', () => {
    for (const h of ['INT. MAISON - JOUR', 'EXT. RUE - NUIT', 'INT. CAR - MOVING - NIGHT', 'INT. HOUSE - DAY (FLASHBACK)', 'INT. CUISINE - APRES-MIDI', 'INT. HOUSE - DAY - FLASHBACK (1944)']) {
      expect(at(`${h}\n\nx`, 'scene-heading-time', ON), h).toEqual([]);
    }
  });
  it('ignores forced headings without prefix and honours the configured list', () => {
    expect(at('.FLASHBACK\n\nx', 'scene-heading-time', ON)).toEqual([]);
    expect(at('INT. HOUSE - TEATIME\n\nx', 'scene-heading-time', { config: { timesOfDay: ['TEATIME'], rules: { 'scene-heading-time': 'info' } } })).toEqual([]);
  });
  describe('fix: the time of the previous scene', () => {
    const R = 'scene-heading-time';
    const scenes = (...headings: string[]): string => headings.map((h) => `${h}\n\nBob waits.`).join('\n\n');
    const titles = (src: string, locale: 'en' | 'fr' = 'en'): string[] => diagnostics(src, R, { locale, ...ON }).flatMap((d) => d.fixes.map((f) => f.title));
    it('copies the time and its separator from the previous scene', () => {
      const src = scenes('EXT. PISCINE – JOUR #1#', 'INT. PARC AQUATIQUE #2#');
      expect(fixed(src, R, 0, 0, ON)).toBe(scenes('EXT. PISCINE – JOUR #1#', 'INT. PARC AQUATIQUE – JOUR #2#'));
      expect(titles(src)).toEqual(['Add "JOUR" as in the previous scene']);
      expect(titles(src, 'fr')).toEqual(['Ajouter « JOUR » comme dans la scène précédente']);
    });
    it('goes back to the latest scene with a time, and inserts before the spaces and the number', () => {
      const src = scenes('INT. HOUSE - NIGHT (FLASHBACK)', 'INT. TOBOGGAN  #4#', 'EXT. TOBOGGAN');
      expect(fixed(src, R, 1, 0, ON)).toBe(scenes('INT. HOUSE - NIGHT (FLASHBACK)', 'INT. TOBOGGAN  #4#', 'EXT. TOBOGGAN - NIGHT'));
      expect(fixed(src, R, 0, 0, ON)).toBe(scenes('INT. HOUSE - NIGHT (FLASHBACK)', 'INT. TOBOGGAN - NIGHT  #4#', 'EXT. TOBOGGAN'));
      expect(titles(src)[1]).toBe('Add "NIGHT" as in the scene at line 1');
      expect(titles(src, 'fr')[1]).toBe('Ajouter « NIGHT » comme dans la scène de la ligne 1');
    });
    it('skips relative times and unknown ones', () => {
      const src = scenes('EXT. RUE - NUIT', 'INT. BAR - SUITE', 'INT. CAVE - TEATIME', 'INT. CUISINE');
      expect(fixed(src, R, 0, 0, ON)).toBe(scenes('EXT. RUE - NUIT', 'INT. BAR - SUITE', 'INT. CAVE - TEATIME', 'INT. CUISINE - NUIT'));
    });
    it('offers nothing without an earlier time, nor for an unknown time', () => {
      expect(titles(scenes('INT. CUISINE', 'INT. SALON - JOUR'))).toEqual([]);
      expect(titles(scenes('INT. SALON - JOUR', 'INT. CAVE - TEATIME'))).toEqual([]);
    });
  });
});

describe('scene-heading-place-variant', () => {
  const R = 'scene-heading-place-variant';
  const scenes = (...headings: string[]): string => headings.map((h) => `${h}\n\nBob waits.`).join('\n\n');
  it('flags a place written with an article', () => {
    const src = scenes('INT. CUISINE - JOUR', 'INT. CUISINE - NUIT', 'INT. LA CUISINE - NUIT', 'INT. CUISINE - SOIR');
    expect(at(src, R)).toEqual(['8:5-15']);
    expect(messages(src, R)[0]).toBe('This place is written "CUISINE" in 3 other scenes.');
    expect(messages(src, R, 'fr')[0]).toBe('Ce lieu est écrit « CUISINE » dans 3 autres scènes.');
    expect(fixed(src, R)).toBe(scenes('INT. CUISINE - JOUR', 'INT. CUISINE - NUIT', 'INT. CUISINE - NUIT', 'INT. CUISINE - SOIR'));
    expect(fixed(src, R, 0, 1)).toBe(scenes('INT. LA CUISINE - JOUR', 'INT. LA CUISINE - NUIT', 'INT. LA CUISINE - NUIT', 'INT. LA CUISINE - SOIR'));
  });
  it('flags accents, elisions and English articles; the first form wins a tie', () => {
    expect(at(scenes('EXT. CAFÉ - DAY', 'EXT. CAFÉ - NIGHT', 'EXT. CAFE - NIGHT'), R)).toEqual(['8:5-9']);
    expect(at(scenes("INT. ENTREPÔT - NUIT", "INT. L'ENTREPÔT - JOUR"), R)).toEqual(['4:5-15']);
    const tie = scenes('INT. KITCHEN - DAY', 'INT. THE KITCHEN - NIGHT');
    expect(messages(tie, R)).toEqual(['This place is written "KITCHEN" in another scene.']);
  });
  it('flags a rare place very close to a frequent one', () => {
    const src = scenes('INT. APPARTEMENT - JOUR', 'INT. APPARTEMENT - NUIT', 'INT. APARTEMENT - NUIT');
    expect(at(src, R)).toEqual(['8:5-15']);
    expect(messages(src, R)[0]).toBe('"APARTEMENT" is very close to "APPARTEMENT" (2 scenes). The same place?');
    expect(fixed(src, R)).toBe(scenes('INT. APPARTEMENT - JOUR', 'INT. APPARTEMENT - NUIT', 'INT. APPARTEMENT - NUIT'));
  });
  it('reports a typo once, even when it is also written two ways', () => {
    const src = scenes('INT. APPARTEMENT - JOUR', 'INT. APPARTEMENT - NUIT', 'INT. APPARTEMENT - SOIR', "INT. APARTEMENT - NUIT", "INT. L'APARTEMENT - NUIT");
    expect(messages(src, R)).toEqual([
      '"APARTEMENT" is very close to "APPARTEMENT" (3 scenes). The same place?',
      '"L\'APARTEMENT" is very close to "APPARTEMENT" (3 scenes). The same place?',
    ]);
  });
  it('accepts case, numbered rooms, short names and forced headings', () => {
    expect(at(scenes('INT. Cuisine - JOUR', 'INT. CUISINE - JOUR'), R)).toEqual([]);
    expect(at(scenes('INT. CHAMBRE 1 - JOUR', 'INT. CHAMBRE 1 - NUIT', 'INT. CHAMBRE 2 - JOUR'), R)).toEqual([]);
    expect(at(scenes('INT. SALLE A - JOUR', 'INT. SALLE A - NUIT', 'INT. SALLE B - JOUR'), R)).toEqual([]);
    expect(at(scenes('INT. BAR - DAY', 'INT. BAR - NIGHT', 'INT. CAR - DAY'), R)).toEqual([]);
    expect(at(scenes('.LA CUISINE', 'INT. CUISINE - JOUR'), R)).toEqual([]);
  });
});

describe('empty-scene', () => {
  it('flags a heading with nothing before the next heading or section', () => {
    expect(at('INT. A - DAY\n\nINT. B - DAY\n\nx\n\nINT. C - DAY\n\n# Act\n\nINT. D - DAY', 'empty-scene')).toEqual(['0:0-12', '6:0-12', '10:0-12']);
  });
  it('does not count synopses and notes as content but counts dialogue', () => {
    expect(at('INT. A - DAY\n\n= syn\n\n[[note]]\n\nINT. B - DAY\n\nBOB\nHi.', 'empty-scene')).toEqual(['0:0-12']);
  });
});

describe('scene numbers', () => {
  const src = 'INT. A - DAY #1#\n\nx\n\nINT. B - DAY #3#\n\ny\n\nINT. C - DAY #2#\n\nz\n\nINT. D - DAY #3#\n\nw\n\nINT. E - DAY\n\nv';
  const scenes = (...ns: string[]): string => ns.map((n, i) => `INT. ${String.fromCharCode(65 + i)} - DAY #${n}#`).join('\n\nx\n\n');
  it('flags duplicates', () => {
    expect(at(src, 'scene-number-duplicate')).toEqual(['12:14-15']);
    expect(messages(src, 'scene-number-duplicate')[0]).toContain('line 5');
  });
  it('gives the later scene a new number, after the scene before it', () => {
    expect(fixed(src, 'scene-number-duplicate')).toContain('INT. D - DAY #4#');
    expect(diagnostics(src, 'scene-number-duplicate')[0]?.fixes[0]?.title).toBe('Give this scene the number 4');
    expect(fixed(scenes('42', '43', '44', '42', '43', '53'), 'scene-number-duplicate', 1)).toContain('INT. E - DAY #44B#');
  });
  it('flags numbers going backwards, in Final Draft order, as information', () => {
    expect(at(src, 'scene-number-order')).toEqual(['8:14-15']);
    expect(diagnostics(src, 'scene-number-order')[0]?.severity).toBe('info');
    expect(at(scenes('2', '2A', '10'), 'scene-number-order')).toEqual([]);
    expect(at(scenes('A1', 'B1', '1', '1A', '1AA', '1B'), 'scene-number-order')).toEqual([]);
  });
  it('reports a number used twice once, as a duplicate, not as going backwards', () => {
    const pasted = scenes('42', '43', '44', '42', '43', '44', '53');
    expect(at(pasted, 'scene-number-order')).toEqual([]);
    expect(at(pasted, 'scene-number-duplicate')).toHaveLength(3);
  });
  it('flags unnumbered scenes when others are numbered', () => {
    expect(at(src, 'scene-number-partial')).toEqual(['16:0-12']);
    expect(at('INT. A - DAY\n\nx\n\nINT. B - DAY', 'scene-number-partial')).toEqual([]);
  });
  it('numbers the scene as "Complete and Fix" would', () => {
    expect(fixed(src, 'scene-number-partial')).toContain('INT. E - DAY #5#');
    const between = 'INT. A - DAY #1#\n\nx\n\nINT. B - DAY\n\ny\n\nINT. C - DAY\n\nz\n\nINT. D - DAY #2#';
    expect(fixed(between, 'scene-number-partial', 1)).toContain('INT. C - DAY #1B#');
    expect(diagnostics(between, 'scene-number-partial', { locale: 'fr' })[0]?.fixes[0]?.title).toBe('Numéroter cette scène 1A');
  });
});

describe('scene-heading-typo', () => {
  const NBSP = String.fromCharCode(0xa0);
  const scene = (heading: string): string => `Bob waits.\n\n${heading}\n\nBob enters.\n`;
  const titles = (src: string): string[] => diagnostics(src, 'scene-heading-typo').flatMap((d) => d.fixes.map((f) => `${f.preferred ? '*' : ''}${f.title}`));

  it('finds a misspelled INT, EXT or EST, and offers the likeliest spelling first', () => {
    expect(at(scene('ITN. HOUSE - DAY'), 'scene-heading-typo')).toEqual(['2:0-16']);
    expect(fixed(scene('ITN. HOUSE - DAY'), 'scene-heading-typo')).toBe(scene('INT. HOUSE - DAY'));
    expect(fixed(scene('EXR. GARDEN - NIGHT'), 'scene-heading-typo')).toBe(scene('EXT. GARDEN - NIGHT'));
    expect(fixed(scene('INTT. HOUSE'), 'scene-heading-typo')).toBe(scene('INT. HOUSE'));
    expect(fixed(scene('ITN.HOUSE - DAY'), 'scene-heading-typo')).toBe(scene('INT.HOUSE - DAY'));
    expect(fixed(scene('ETX HOUSE - DAY'), 'scene-heading-typo')).toBe(scene('EXT HOUSE - DAY'));
    expect(messages(scene('ITN. HOUSE - DAY'), 'scene-heading-typo')).toEqual(['"ITN." is probably "INT": as written, Fountain does not read this line as a scene heading.'.replace('"ITN."', '"ITN"')]);
    // "IXT" is one letter from INT and from EXT: both are offered, then forcing.
    expect(titles(scene('IXT. HOUSE - DAY'))).toEqual(['*Write "INT. HOUSE - DAY"', 'Write "EXT. HOUSE - DAY"', 'Keep it as written, read as a scene heading (a period at the start)']);
  });

  it('finds a mark after the prefix that is neither a period nor a space', () => {
    expect(fixed(scene('INT, HOUSE - DAY'), 'scene-heading-typo')).toBe(scene('INT. HOUSE - DAY'));
    expect(fixed(scene('EXT: GARDEN - NIGHT'), 'scene-heading-typo')).toBe(scene('EXT. GARDEN - NIGHT'));
    expect(fixed(scene('INT-HOUSE - DAY'), 'scene-heading-typo')).toBe(scene('INT. HOUSE - DAY'));
    expect(fixed(scene('INT\tHOUSE - DAY'), 'scene-heading-typo')).toBe(scene('INT. HOUSE - DAY'));
    expect(fixed(scene(`INT${NBSP}HOUSE - DAY`), 'scene-heading-typo')).toBe(scene('INT. HOUSE - DAY'));
    expect(fixed(scene('INT/EXT, CAR - DAY'), 'scene-heading-typo')).toBe(scene('INT/EXT. CAR - DAY'));
    expect(messages(scene('INT, HOUSE - DAY'), 'scene-heading-typo', 'fr')[0]).toContain('Après « INT »');
  });

  it('finds EXT/INT without the period that makes it readable, and E/I, which only forcing makes a heading', () => {
    expect(fixed(scene('EXT/INT CAR - DAY'), 'scene-heading-typo')).toBe(scene('EXT./INT. CAR - DAY'));
    expect(fixed(scene('E/I CAR - DAY'), 'scene-heading-typo')).toBe(scene('.E/I CAR - DAY'));
    expect(titles(scene('E/I CAR - DAY'))).toEqual(['*Keep it as written, read as a scene heading (a period at the start)']);
  });

  it('every fix makes a scene heading, with its blank lines', () => {
    for (const heading of ['ITN. HOUSE - DAY', 'INT, HOUSE - DAY', 'EXT/INT CAR - DAY', 'E/I CAR - DAY']) {
      for (const glued of [scene(heading), `Bob waits.\n${heading}\nBob enters.\n`, `Bob waits.\n  ${heading}\nBob enters.\n`, `${heading}\nBob enters.\n`]) {
        const count = diagnostics(glued, 'scene-heading-typo')[0]?.fixes.length ?? 0;
        expect(count, glued).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
          const after = fixed(glued, 'scene-heading-typo', 0, i);
          expect(at(after, 'scene-heading-typo'), after).toEqual([]);
          expect(at(after, 'scene-heading-spacing'), after).toEqual([]);
          expect(parse(after).elements.map((e) => e.kind).filter((k) => k !== 'action'), after).toEqual(['sceneHeading']);
          // Nothing lost: the place and time, and the lines around, are all there.
          for (const kept of [heading.replace(/^\S+/, '').trim(), 'Bob enters.', ...(glued.startsWith('Bob waits.') ? ['Bob waits.'] : [])]) expect(after, kept).toContain(kept);
        }
      }
    }
  });

  it('also when the line is read as a character name', () => {
    expect(at('ITN. HOUSE - DAY\nBob enters.\n', 'scene-heading-typo')).toEqual(['0:0-16']);
    expect(fixed('ITN. HOUSE - DAY\nBob enters.\n', 'scene-heading-typo')).toBe('INT. HOUSE - DAY\n\nBob enters.\n');
  });

  it('leaves alone the lines that are read as headings, and the lines not meant as headings', () => {
    for (const line of [
      'INT. HOUSE - DAY',
      'EXT HOUSE - DAY',
      'INT.HOUSE - DAY',
      'EXT./INT. CAR - DAY',
      'I/E CAR - DAY',
      '.ITN. HOUSE',
      'In the house, Bob waits.',
      'IN THE HOUSE, BOB WAITS.',
      'Int, he says.',
      'EXIT. BOB LEAVES.',
      'INTO THE WOODS',
      'IT. IS. LATE.',
      'NEXT - DAY',
      'Est-ce que tu viens ?',
      'EST-CE QUE TU VIENS ?',
      'ITN. lowercase after',
      '!ITN. HOUSE - DAY',
    ]) {
      expect(at(scene(line), 'scene-heading-typo'), line).toEqual([]);
    }
    // Two letters only with a period and a time of day; three without a period only with a time of day.
    expect(at(scene('IN. HOUSE - DAY'), 'scene-heading-typo')).toEqual(['2:0-15']);
    expect(at(scene('IN. HOUSE'), 'scene-heading-typo')).toEqual([]);
    expect(at(scene('ITN HOUSE'), 'scene-heading-typo')).toEqual([]);
    expect(at(scene('ITN HOUSE - NUIT'), 'scene-heading-typo')).toEqual(['2:0-16']);
  });
});
