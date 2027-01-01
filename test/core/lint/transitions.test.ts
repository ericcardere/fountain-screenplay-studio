import { describe, expect, it } from 'vitest';
import { at, fixed, messages } from './helpers';

describe('transition-spacing', () => {
  it('flags a transition read as action or character', () => {
    expect(at('He leaves.\nCUT TO:\n\nINT. A - DAY', 'transition-spacing')).toEqual(['1:0-7']);
    expect(at('CUT TO:\nINT. A - DAY', 'transition-spacing')).toEqual(['0:0-7']);
    expect(messages('CUT TO:\nINT. A - DAY', 'transition-spacing', 'fr')[0]).toContain('nom de personnage');
  });
  it('offers blank lines first, then forcing', () => {
    expect(fixed('He leaves.\nCUT TO:\nINT. A - DAY', 'transition-spacing')).toBe('He leaves.\n\nCUT TO:\n\nINT. A - DAY');
    expect(fixed('He leaves.\nCUT TO:\nINT. A - DAY', 'transition-spacing', 0, 1)).toBe('He leaves.\n> CUT TO:\nINT. A - DAY');
  });
  it('accepts a proper transition', () => {
    expect(at('He leaves.\n\nCUT TO:\n\nINT. A - DAY', 'transition-spacing')).toEqual([]);
  });
});

describe('transition-trailing-space', () => {
  it('flags spaces after TO:', () => {
    expect(at('x\n\nCUT TO:  \n\ny', 'transition-trailing-space')).toEqual(['2:7-9']);
    expect(fixed('x\n\nCUT TO:  \n\ny', 'transition-trailing-space')).toBe('x\n\nCUT TO:\n\ny');
    expect(at('x\n\n> SMASH CUT TO:\u00a0\n\ny', 'transition-trailing-space')).toEqual(['2:15-16']);
  });
  it('ignores lowercase text and lines without trailing spaces', () => {
    expect(at('x\n\nCUT TO:\n\ny', 'transition-trailing-space')).toEqual([]);
    expect(at('BOB\nI want to:  \n', 'transition-trailing-space')).toEqual([]);
  });
});

describe('transition-space-before-colon', () => {
  it('flags "TO :" with a normal or no-break space', () => {
    expect(at('x\n\nCUT TO :\n\ny', 'transition-space-before-colon')).toEqual(['2:6-7']);
    expect(at('x\n\nCUT TO\u202f:\n\ny', 'transition-space-before-colon')).toEqual(['2:6-7']);
    expect(fixed('x\n\nCUT TO :\n\ny', 'transition-space-before-colon')).toBe('x\n\nCUT TO:\n\ny');
  });
  it('ignores correct transitions and lowercase text', () => {
    expect(at('x\n\nCUT TO:\n\ny', 'transition-space-before-colon')).toEqual([]);
    expect(at('He goes to : the end', 'transition-space-before-colon')).toEqual([]);
  });
});

describe('likely-transition', () => {
  it('flags known transitions read as action and forces them', () => {
    expect(at('x\n\nFONDU AU NOIR.\n\ny', 'likely-transition')).toEqual(['2:0-14']);
    expect(at('x\n\nFade out.\n\ny', 'likely-transition')).toEqual(['2:0-9']);
    expect(at('x\n\nFONDU ENCHAINE :\n\ny', 'likely-transition')).toEqual(['2:0-16']);
    expect(fixed('x\n\nFONDU AU NOIR.\n\ny', 'likely-transition')).toBe('x\n\n> FONDU AU NOIR.\n\ny');
  });
  it('ignores forced transitions, longer paragraphs and other lines', () => {
    expect(at('x\n\n> FONDU AU NOIR.\n\ny', 'likely-transition')).toEqual([]);
    expect(at('x\n\nFADE OUT.\nThen silence.\n\ny', 'likely-transition')).toEqual([]);
    expect(at('x\n\nTHE NOISE STOPS.\n\ny', 'likely-transition')).toEqual([]);
  });
});

describe('centered-unbalanced', () => {
  it('flags a line ending with "<" without ">"', () => {
    expect(at('x\n\nTHE END <\n\ny', 'centered-unbalanced')).toEqual(['2:0-9']);
    expect(fixed('x\n\nTHE END <\n\ny', 'centered-unbalanced')).toBe('x\n\n> THE END <\n\ny');
  });
  it('accepts centered text and comparisons inside sentences', () => {
    expect(at('> THE END <', 'centered-unbalanced')).toEqual([]);
    expect(at('He counts: 3 < 5', 'centered-unbalanced')).toEqual([]);
  });
});
