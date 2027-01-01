import { describe, expect, it } from 'vitest';
import { at, fixed, messages } from './helpers';

const speeches = (name: string, n: number): string => Array.from({ length: n }, () => `${name}\nHello.`).join('\n\n');

describe('character-name-typo', () => {
  it('flags a rare name very close to a frequent one', () => {
    const src = `${speeches('MARCEL', 3)}\n\nMARCLE\nHi.`;
    expect(at(src, 'character-name-typo')).toEqual(['9:0-6']);
    expect(messages(src, 'character-name-typo')[0]).toBe('"MARCLE" is very close to "MARCEL" (3 speeches). Typo?');
    expect(fixed(src, 'character-name-typo').endsWith('MARCEL\nHi.')).toBe(true);
  });
  it('flags a missing accent', () => {
    expect(at(`${speeches('AURÈLE', 2)}\n\nAURELE\nHi.`, 'character-name-typo')).toEqual(['6:0-6']);
  });
  it('accepts numbered extras and distinct names', () => {
    expect(at(`${speeches('GUARD 1', 3)}\n\nGUARD 2\nHi.`, 'character-name-typo')).toEqual([]);
    expect(at(`${speeches('BOB', 3)}\n\nROB\nHi.`, 'character-name-typo')).toEqual([]);
    expect(at(`${speeches('MARIE', 3)}\n\n${speeches('MARIO', 3)}`, 'character-name-typo')).toEqual([]);
  });
});

describe('character-introduction', () => {
  const R = 'character-introduction';
  it('flags the first appearance in the action when it is not in capitals', () => {
    const src = 'INT. ROOM - DAY\n\nAnna enters. Anna sits.\n\nANNA\nHello.';
    expect(at(src, R)).toEqual(['2:0-4']);
    expect(messages(src, R)[0]).toBe('"Anna" appears here for the first time in the action. The convention is to write a character\'s name in capitals the first time: "ANNA".');
    expect(messages(src, R, 'fr')[0]).toBe("« Anna » apparaît ici pour la première fois dans l'action. L'usage est d'écrire le nom d'un personnage en majuscules la première fois : « ANNA ».");
    expect(fixed(src, R)).toBe('INT. ROOM - DAY\n\nANNA enters. Anna sits.\n\nANNA\nHello.');
  });
  it('accepts a first appearance in capitals, whatever comes after', () => {
    expect(at('ANNA (30) enters.\n\nANNA\nHi.\n\nAnna sits.', R)).toEqual([]);
    expect(at('**ANNA** enters.\n\nANNA\nHi.', R)).toEqual([]);
  });
  it('says when the name is in capitals only later', () => {
    const src = 'Anna enters.\n\nThen ANNA (30) sits.\n\nANNA\nHi.';
    expect(at(src, R)).toEqual(['0:0-4']);
    expect(messages(src, R)[0]).toContain('only later (line 3)');
  });
  it('counts the appearance even after the first speech, and with a possessive or an elision', () => {
    expect(at('ANNA (V.O.)\nWhere am I?\n\nAnna\u2019s bag falls.', R)).toEqual(['3:0-4']);
    expect(at("AURÈLE\nOui.\n\nLe sac d'Aurèle tombe.", R)).toEqual(['3:9-15']);
    expect(fixed("AURÈLE\nOui.\n\nLe sac d'Aurèle tombe.", R)).toBe("AURÈLE\nOui.\n\nLe sac d'AURÈLE tombe.");
  });
  it('ignores lowercase words, group cues, dialogue, notes and boneyard', () => {
    expect(at('JEAN\nSalut.\n\nIl porte un jean.', R)).toEqual([]);
    // "Petit" starts a sentence and the script uses "petit" as a word: not the character.
    expect(at('PETIT\nOui.\n\nUn petit temps. Petit portail rouillé. Petit entre.', R)).toEqual([]);
    expect(at('PETIT\nOui.\n\nUn petit temps. Martin regarde Petit.', R)).toEqual(['3:31-36']);
    expect(at('PETIT\nOui.\n\nPetit entre.', R)).toEqual(['3:0-5']);
    expect(at('ALL\nYes!\n\nAll laugh.\n\nTOUS\nOui !\n\nTous rient.', R)).toEqual([]);
    expect(at('BOB\nWhere is Anna?\n\nANNA\nHere.', R)).toEqual([]);
    expect(at('He waits. [[Anna is late]] /* Anna */\n\nANNA enters.\n\nANNA\nHi.', R)).toEqual([]);
  });
  it('keeps the lowercase letters of a forced name', () => {
    expect(at('@McCLANE\nYippee.\n\nMcCLANE runs.', R)).toEqual([]);
    expect(fixed('@McCLANE\nYippee.\n\nMcClane runs.', R)).toBe('@McCLANE\nYippee.\n\nMcCLANE runs.');
  });
  it('matches the longest name first', () => {
    const src = 'ANNA MARIA\nHi.\n\nANNA\nYo.\n\nAnna Maria waves. ANNA nods.';
    expect(at(src, R)).toEqual(['6:0-10']);
    expect(fixed(src, R)).toBe('ANNA MARIA\nHi.\n\nANNA\nYo.\n\nANNA MARIA waves. ANNA nods.');
  });
});

describe('character-extension-unknown', () => {
  it('flags an unknown uppercase extension and suggests a close one', () => {
    expect(at('BOB (V.0.)\nHi.', 'character-extension-unknown')).toEqual(['0:4-10']);
    expect(fixed('BOB (V.0.)\nHi.', 'character-extension-unknown')).toBe('BOB (V.O.)\nHi.');
    expect(at('BOB (WHISPERING)\nHi.', 'character-extension-unknown')).toEqual(['0:4-16']);
  });
  it('accepts known extensions in any spacing, lowercase ones and configured ones', () => {
    for (const e of ['(V.O.)', '(O. S.)', "(CONT'D)", '(CONT\u2019D)', '(OFF)', '(HC)', '(SUITE)', '(on the radio)']) {
      expect(at(`BOB ${e}\nHi.`, 'character-extension-unknown'), e).toEqual([]);
    }
    expect(at('BOB (WHISPERING)\nHi.', 'character-extension-unknown', { config: { characterExtensions: ['WHISPERING'] } })).toEqual([]);
  });
  it('accepts where the voice comes from: phone, video call, radio, recording…', () => {
    const ok = ['(AU TÉLÉPHONE)', '(AU TELEPHONE)', '(EN VISIO)', '(À LA RADIO)', '(SUR LE RÉPONDEUR)', '(PENSÉES)', '(EN ANGLAIS)',
      '(ON THE PHONE)', '(ON SCREEN)', '(VOICEMAIL)', '(OVER RADIO)', '(IN FRENCH)'];
    for (const e of ok) expect(at(`BOB ${e}\nHi.`, 'character-extension-unknown'), e).toEqual([]);
    expect(fixed('BOB (AU TELEPHNE)\nHi.', 'character-extension-unknown')).toBe('BOB (AU TÉLÉPHONE)\nHi.');
  });
});

describe('unintended-character', () => {
  it('flags a one-off "name" ending like a sentence', () => {
    const src = 'BOOM!\nThe wall collapses.';
    expect(at(src, 'unintended-character')).toEqual(['0:0-5']);
    expect(fixed(src, 'unintended-character')).toBe('!BOOM!\nThe wall collapses.');
  });
  it('ignores real characters', () => {
    expect(at('BOB\nHi.\n\nBOB\nBye.', 'unintended-character')).toEqual([]);
    expect(at('BOB\nHi.', 'unintended-character')).toEqual([]);
  });
});

describe('character-blank-after', () => {
  it('flags a known name followed by a blank line', () => {
    const src = 'BOB\nHi.\n\nBOB\n\nBye.';
    expect(at(src, 'character-blank-after')).toEqual(['3:0-3']);
    expect(fixed(src, 'character-blank-after')).toBe('BOB\nHi.\n\nBOB\nBye.');
  });
  it('ignores unknown names (shouting in action)', () => {
    expect(at('BOB\nHi.\n\nSILENCE\n\nThen a noise.', 'character-blank-after')).toEqual([]);
  });
});

describe('parentheticals', () => {
  it('flags an unclosed parenthesis in dialogue and closes it', () => {
    expect(at('BOB\n(quietly\nHi.', 'parenthetical-unclosed')).toEqual(['1:0-8']);
    expect(fixed('BOB\n(quietly\nHi.', 'parenthetical-unclosed')).toBe('BOB\n(quietly)\nHi.');
    expect(at('BOB\n(quietly)\nHi.', 'parenthetical-unclosed')).toEqual([]);
  });
  it('flags a parenthetical separated from its speech', () => {
    const src = 'BOB\nHi.\n\n(beat)\n\nHe leaves.';
    expect(at(src, 'parenthetical-outside-dialogue')).toEqual(['3:0-6']);
    expect(fixed(src, 'parenthetical-outside-dialogue')).toBe('BOB\nHi.\n(beat)\n\nHe leaves.');
    expect(at('BOB\n(beat)\nHi.', 'parenthetical-outside-dialogue')).toEqual([]);
  });
});

describe('dual-dialogue-caret', () => {
  it('flags a caret on the first speaker and moves it', () => {
    const src = 'He waits.\n\nALICE ^\nOne.\n\nBOB\nTwo.';
    expect(at(src, 'dual-dialogue-caret')).toEqual(['2:6-7']);
    expect(fixed(src, 'dual-dialogue-caret')).toBe('He waits.\n\nALICE\nOne.\n\nBOB ^\nTwo.');
  });
  it('removes a caret with no speaker around', () => {
    expect(fixed('He waits.\n\nBOB ^\nHi.', 'dual-dialogue-caret')).toBe('He waits.\n\nBOB\nHi.');
  });
  it('accepts a correct dual dialogue', () => {
    expect(at('ALICE\nOne.\n\nBOB ^\nTwo.', 'dual-dialogue-caret')).toEqual([]);
  });
});
