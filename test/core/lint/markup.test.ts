import { describe, expect, it } from 'vitest';
import { applyEdits, at, diagnostics, fixed, messages } from './helpers';

describe('notes', () => {
  it('detects a note cut by an empty line and repairs it with two spaces', () => {
    const src = 'He waits.[[First part\n\nsecond part]] Then he leaves.';
    expect(at(src, 'note-blank-line')).toEqual(['0:9-11']);
    expect(at(src, 'unclosed-note')).toEqual([]);
    expect(fixed(src, 'note-blank-line')).toBe('He waits.[[First part\n  \nsecond part]] Then he leaves.');
  });
  it('detects an unclosed note and closes it at the end of the paragraph', () => {
    const src = 'He waits.[[check this\nand that\n\nNext.';
    expect(at(src, 'unclosed-note')).toEqual(['0:9-11']);
    expect(fixed(src, 'unclosed-note')).toBe('He waits.[[check this\nand that]]\n\nNext.');
  });
  it('detects a stray closing mark', () => {
    expect(at('He waits.]] Then.', 'unclosed-note')).toEqual(['0:9-11']);
  });
});

describe('unclosed-boneyard', () => {
  it('detects unclosed and stray boneyard marks', () => {
    expect(at('Text /* not closed', 'unclosed-boneyard')).toEqual(['0:5-7']);
    expect(at('Text */ stray', 'unclosed-boneyard')).toEqual(['0:5-7']);
    expect(at('Text /* fine */ here', 'unclosed-boneyard')).toEqual([]);
  });
});

describe('emphasis', () => {
  it('reports unclosed emphasis and escapes it', () => {
    expect(at('He is **very tired.', 'unclosed-emphasis')).toEqual(['0:6-8']);
    expect(fixed('He is **very tired.', 'unclosed-emphasis')).toBe('He is \\*\\*very tired.');
  });
  it('reports lines with an odd number of markers, except escaped ones', () => {
    expect(at('5 * 3 = 15', 'odd-emphasis-markers')).toEqual(['0:0-10']);
    expect(at('5 \\* 3 = 15', 'odd-emphasis-markers')).toEqual([]);
    expect(at('A *b* c and _d_', 'odd-emphasis-markers')).toEqual([]);
    expect(at('He reads file_name.txt', 'odd-emphasis-markers')).toEqual(['0:0-22']);
  });
  it('does not repeat what unclosed-emphasis already says', () => {
    expect(at('He is **very tired.', 'odd-emphasis-markers')).toEqual([]);
  });
  it('ignores markers in notes and boneyard', () => {
    expect(at('Hello [[a * b]] /* c * d */ there', 'odd-emphasis-markers')).toEqual([]);
  });
});

describe('unnecessary-force', () => {
  const ON = { config: { rules: { 'unnecessary-force': 'info' as const } } };
  it('is off by default: forcing marks help other Fountain apps', () => {
    expect(at('x\n\n!He runs.', 'unnecessary-force')).toEqual([]);
  });
  it('flags forcing marks that change nothing', () => {
    expect(at('x\n\n.INT. HOUSE - DAY\n\ny', 'unnecessary-force', ON)).toEqual(['2:0-1']);
    expect(at('x\n\n@BOB\nHi.', 'unnecessary-force', ON)).toEqual(['2:0-1']);
    expect(at('x\n\n!He runs.', 'unnecessary-force', ON)).toEqual(['2:0-1']);
    expect(at('x\n\n>CUT TO:\n\ny', 'unnecessary-force', ON)).toEqual(['2:0-1']);
    expect(applyEdits('x\n\n!He runs.', diagnostics('x\n\n!He runs.', 'unnecessary-force', ON)[0]?.fixes[0]?.edits ?? [])).toBe('x\n\nHe runs.');
  });
  it('keeps marks that matter', () => {
    expect(at('x\n\n.FLASHBACK\n\ny', 'unnecessary-force', ON)).toEqual([]);
    expect(at('x\n\n@McCLANE\nHi.', 'unnecessary-force', ON)).toEqual([]);
    expect(at('x\n\n!LOUD NOISE\nThen silence.', 'unnecessary-force', ON)).toEqual([]);
    expect(at('x\n\n> FADE OUT.', 'unnecessary-force', ON)).toEqual([]);
    expect(at('x\n\n!INT. HOUSE - DAY\n\ny', 'unnecessary-force', ON)).toEqual([]);
  });
});

describe('emphasis-space-before-close', () => {
  const R = 'emphasis-space-before-close';
  it('flags a closing marker after a space and removes the space', () => {
    expect(at('*Attends. *', R)).toEqual(['0:9-11']);
    expect(fixed('*Attends. *', R)).toBe('*Attends.*');
    expect(messages('*Attends. *', R)).toEqual([
      'Space before the closing "*": this extension reads it as bold, italics or underline, but other Fountain apps will print the marks as they are.',
    ]);
    expect(messages('*Attends. *', R, 'fr')).toEqual([
      "Espace avant le « * » qui ferme : cette extension y voit bien du gras, de l'italique ou du souligné, mais d'autres logiciels Fountain imprimeront les marques telles quelles.",
    ]);
  });
  it('handles bold, underline, bold italics and several spaces', () => {
    expect(fixed('**Non ** dit-il.', R)).toBe('**Non** dit-il.');
    expect(fixed('_Dehors _, vite.', R)).toBe('_Dehors_, vite.');
    expect(at('***Tout ***', R)).toEqual(['0:7-9']);
    expect(fixed('***Tout ***', R)).toBe('***Tout***');
    expect(fixed('*Attends.   * Il part.', R)).toBe('*Attends.* Il part.');
  });
  it('looks at dialogue and the title page too', () => {
    expect(at('BOB\n*Attends. *', R)).toEqual(['1:9-11']);
    expect(at('Title: *Le film *\n\nINT. HOUSE - DAY\n\nBob waits.', R)).toEqual(['0:15-17']);
  });
  it('leaves strict emphasis and literal markers alone', () => {
    for (const src of ['*Attends.*', '*2 * 3 = 6*', '5 * 3 = 15 *', 'He dialed *69 and then *23.', '[[note *a *]] Bob waits.']) {
      expect(at(src, R), src).toEqual([]);
    }
  });
});
