import { describe, expect, it } from 'vitest';
import { at, fixed, messages } from './helpers';

describe('typography', () => {
  it('flags line and paragraph separators and replaces them with line breaks', () => {
    expect(at('One.\u2028Two.', 'line-separator')).toEqual(['0:4-5']);
    expect(messages('One.\u2029Two.', 'line-separator')[0]).toContain('paragraph separator');
    expect(fixed('One.\u2028Two.', 'line-separator')).toBe('One.\nTwo.');
  });

  it('flags narrow no-break spaces', () => {
    expect(at('Quoi\u202f?', 'narrow-no-break-space')).toEqual(['0:4-5']);
    expect(fixed('Quoi\u202f?', 'narrow-no-break-space')).toBe('Quoi ?');
  });

  it('flags no-break spaces next to * or _ only', () => {
    expect(at('Il dit *oui*\u00a0!', 'no-break-space-emphasis')).toEqual(['0:12-13']);
    expect(at('Il dit\u00a0_non_', 'no-break-space-emphasis')).toEqual(['0:6-7']);
    expect(at('Il dit\u00a0: oui', 'no-break-space-emphasis')).toEqual([]);
    expect(fixed('Il dit\u00a0_non_', 'no-break-space-emphasis')).toBe('Il dit _non_');
  });

  it('flags the single-character ellipsis and writes three periods', () => {
    expect(at('Wait… what?', 'ellipsis-character')).toEqual(['0:4-5']);
    expect(fixed('Wait… what?', 'ellipsis-character')).toBe('Wait... what?');
    expect(at('Wait... what?', 'ellipsis-character')).toEqual([]);
  });

  it('ignores typographic characters inside notes and boneyard', () => {
    expect(at('Text [[note…]] /* old\u202f */', 'ellipsis-character')).toEqual([]);
    expect(at('Text [[note…]] /* old\u202f */', 'narrow-no-break-space')).toEqual([]);
  });
});
