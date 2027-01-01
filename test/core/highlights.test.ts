import { describe, expect, it } from 'vitest';
import { highlights, parse } from '../../src/core';
import { slice } from './helpers';

const hl = (src: string): string[] => highlights(parse(src)).map((h) => `${h.kind}:${slice(src, h.range)}`);

describe('highlights', () => {
  it('marks context-dependent elements', () => {
    const src = 'Title: Hello\n\nINT. HOUSE - DAY #2#\n\nBOB (V.O.)\n(beat)\nHi.\nBye.\n\nCUT TO:';
    expect(hl(src)).toEqual([
      'titleKey:Title',
      'titleValue:Hello',
      'sceneHeading:INT. HOUSE - DAY',
      'sceneNumber:2',
      'character:BOB',
      'characterExtension:(V.O.)',
      'parenthetical:(beat)',
      'dialogue:Hi.',
      'dialogue:Bye.',
      'transition:CUT TO:',
    ]);
  });

  it('marks both sides of a dual dialogue', () => {
    expect(hl('A\nOne.\n\nB ^\nTwo.')).toEqual(['character:A', 'dialogue:One.', 'character:B', 'dialogue:Two.']);
  });

  it('does not mark an uppercase line that is only action', () => {
    expect(hl('BOB\n\nHi.')).toEqual([]);
  });

  it('leaves boneyard out of highlighted text', () => {
    expect(hl('INT. HOUSE /* old */ - DAY\n\nx')).toEqual(['sceneHeading:INT. HOUSE ', 'sceneHeading: - DAY']);
  });
});
