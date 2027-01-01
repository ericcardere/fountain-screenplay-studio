import { describe, expect, it } from 'vitest';
import { parse } from '../../../src/core';
import { summarize } from '../helpers';

const read = (src: string): string[] => summarize(parse(src));
const issues = (src: string): string[] => parse(src).issues.map((i) => i.code);

describe('title page', () => {
  it('requires a recognised first key', () => {
    expect(read('EXT. BEACH: DAY\n\nWaves.')).toEqual(['sceneHeading: EXT. BEACH: DAY', 'action: Waves.']);
    expect(read('Note: this is action\n\nWaves.')[0]).toBe('action: Note: this is action');
  });

  it('accepts any key after the first one', () => {
    const s = parse('Title: Hello\nEpisode: 3\n\nINT. HOUSE - DAY');
    expect(s.titlePage?.entries.map((e) => [e.key.text, e.knownKey])).toEqual([
      ['Title', 'title'],
      ['Episode', null],
    ]);
    expect(summarize(s).at(-1)).toBe('sceneHeading: INT. HOUSE - DAY');
  });

  it('recognises French keys, with or without a space before the colon', () => {
    const s = parse('Titre : Le Grand Soir\nAuteur: Jane Doe\nDate : 7 novembre 2026\n\nINT. MAISON - JOUR');
    expect(s.titlePage?.entries.map((e) => [e.key.text, e.knownKey])).toEqual([
      ['Titre', 'title'],
      ['Auteur', 'author'],
      ['Date', 'draftDate'],
    ]);
  });

  it('allows blank lines before it', () => {
    expect(read('\n\nTitle: Hi\n\nAction.')).toEqual(['title: Title = Hi', 'action: Action.']);
  });

  it('accepts tab-indented values and both inline and indented values', () => {
    expect(read('Title: First\n\tSecond\n   Third\n\nx')[0]).toBe('title: Title = First | Second | Third');
  });

  it('keeps a key without value', () => {
    const s = parse('Title:\nCredit: by\n\nx');
    expect(s.titlePage?.entries[0]?.values).toEqual([]);
  });

  it('reports a line that is neither a key nor indented (often a missing blank line)', () => {
    const src = 'Title: Hello\nINT. HOUSE - DAY\n\nBob enters.';
    expect(read(src)).toEqual(['title: Title = Hello | INT. HOUSE - DAY', 'action: Bob enters.']);
    expect(issues(src)).toEqual(['title-page-stray-line']);
  });

  it('ends at a line of whitespace', () => {
    expect(read('Title: Hello\n   \nBOB\nHi.')).toEqual(['title: Title = Hello', 'character: BOB', '  dialogue: Hi.']);
  });

  it('has no body when the document is only a title page', () => {
    const s = parse('Title: Hello');
    expect(s.titlePage?.entries).toHaveLength(1);
    expect(s.elements).toEqual([]);
  });
});
