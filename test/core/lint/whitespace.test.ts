import { describe, expect, it } from 'vitest';
import { at, fixed, messages } from './helpers';

describe('trailing-whitespace', () => {
  const ON = { config: { rules: { 'trailing-whitespace': 'info' as const } } };
  it('is off by default', () => {
    expect(at('He runs.  \nThen stops.', 'trailing-whitespace')).toEqual([]);
  });
  it('when turned on, flags spaces at the end of a line and removes them', () => {
    expect(at('He runs.  \nThen stops.', 'trailing-whitespace', ON)).toEqual(['0:8-10']);
    expect(fixed('He runs.  \nThen stops.', 'trailing-whitespace', 0, 0, ON)).toBe('He runs.\nThen stops.');
  });
  it('leaves blank lines and transitions to other rules', () => {
    expect(at('BOB\nHi.\n  \nBye.', 'trailing-whitespace', ON)).toEqual([]);
    expect(at('x\n\nCUT TO:  \n\ny', 'trailing-whitespace', ON)).toEqual([]);
  });
});

describe('leading-whitespace', () => {
  it('flags spaces at the start, with a message depending on the element', () => {
    expect(at('    Indented action.', 'leading-whitespace')).toEqual(['0:0-4']);
    expect(messages('    Indented action.', 'leading-whitespace')[0]).toContain('keeps it');
    expect(at('  BOB\nHi.', 'leading-whitespace')).toEqual(['0:0-2']);
    expect(messages('  BOB\nHi.', 'leading-whitespace')[0]).toContain('ignores them');
    expect(fixed('\tBOB\nHi.', 'leading-whitespace')).toBe('BOB\nHi.');
  });
  it('accepts indented title page values', () => {
    expect(at('Title:\n    My Film\n\nx', 'leading-whitespace')).toEqual([]);
  });
});

describe('whitespace-only-line', () => {
  it('flags lines of spaces that act as blank lines', () => {
    expect(at('One.\n   \nTwo.', 'whitespace-only-line')).toEqual(['1:0-3']);
    expect(at('One.\n  \nTwo.', 'whitespace-only-line')).toEqual(['1:0-2']);
    expect(messages('One.\n  \nTwo.', 'whitespace-only-line')[0]).toContain('only inside a speech');
    expect(fixed('One.\n   \nTwo.', 'whitespace-only-line')).toBe('One.\n\nTwo.');
  });
  it('accepts two spaces that keep a speech or a note together', () => {
    expect(at('BOB\nHi.\n  \nBye.', 'whitespace-only-line')).toEqual([]);
    expect(at('A note[[one\n  \ntwo]] here.', 'whitespace-only-line')).toEqual([]);
  });
});

describe('consecutive-blank-lines', () => {
  it('flags two blank lines in a row and keeps one', () => {
    const src = 'One.\n\n\nTwo.';
    expect(at(src, 'consecutive-blank-lines')).toEqual(['2:0-0']);
    expect(messages(src, 'consecutive-blank-lines', 'fr')[0]).toBe("2 lignes vides à la suite. Entre deux paragraphes d'action, chaque ligne vide en plus est imprimée.");
    expect(fixed(src, 'consecutive-blank-lines')).toBe('One.\n\nTwo.');
    expect(fixed('One.\n\n \n\t\nTwo.', 'consecutive-blank-lines')).toBe('One.\n\nTwo.');
  });
  it('accepts single blank lines and the final line break', () => {
    expect(at('One.\n\nTwo.\n', 'consecutive-blank-lines')).toEqual([]);
    expect(at('BOB\nHi.\n  \nBye.', 'consecutive-blank-lines')).toEqual([]);
  });
});

describe('tab-character', () => {
  it('flags tabs inside a line', () => {
    expect(at('Name\tAge', 'tab-character')).toEqual(['0:4-5']);
    expect(fixed('Name\tAge', 'tab-character')).toBe('Name    Age');
    expect(at('\tIndented', 'tab-character')).toEqual([]);
  });
});

describe('mixed-line-endings', () => {
  it('flags the first line ending that differs from most', () => {
    expect(at('a\nb\nc\r\nd', 'mixed-line-endings')).toEqual(['2:1-3:0']);
    expect(at('a\r\nb\r\nc', 'mixed-line-endings')).toEqual([]);
  });
});
