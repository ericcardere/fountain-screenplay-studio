import { describe, expect, it } from 'vitest';
import { at, fixed } from './helpers';

describe('title page rules', () => {
  it('flags an empty field and removes it', () => {
    expect(at('Title: A\nCredit:\nAuthor: B\n\nx', 'title-page-empty-key')).toEqual(['1:0-6']);
    expect(fixed('Title: A\nCredit:\nAuthor: B\n\nx', 'title-page-empty-key')).toBe('Title: A\nAuthor: B\n\nx');
    expect(at('Title:\n   My Film\n\nx', 'title-page-empty-key')).toEqual([]);
  });
  it('flags a missing blank line after the title page', () => {
    expect(at('Title: A\nINT. HOUSE - DAY\n\nx', 'title-page-missing-blank-line')).toEqual(['1:0-16']);
    expect(fixed('Title: A\nINT. HOUSE - DAY\n\nx', 'title-page-missing-blank-line')).toBe('Title: A\n\nINT. HOUSE - DAY\n\nx');
  });
  it('flags a title page that is not at the start', () => {
    expect(at('Some action.\n\nTitle: My Film\nAuthor: Me\n\nx', 'title-page-misplaced')).toEqual(['2:0-3:10']);
    expect(at('Note: this is action.\n\nx', 'title-page-misplaced')).toEqual([]);
  });
  it('flags unknown and French keys', () => {
    const src = 'Titre: Le Film\nAuteur: Moi\nEpisode: 3\n\nx';
    expect(at(src, 'title-page-unknown-key')).toEqual(['2:0-7']);
    expect(at(src, 'title-page-french-key')).toEqual(['0:0-5', '1:0-6']);
    expect(fixed(src, 'title-page-french-key')).toBe('Title: Le Film\nAuteur: Moi\nEpisode: 3\n\nx');
    const around = 'Title: A\nEn-tête: B\nPied de page: C\nFiligrane: D\n\nx';
    expect(at(around, 'title-page-unknown-key')).toEqual([]);
    expect(at(around, 'title-page-french-key')).toEqual(['1:0-7', '2:0-12', '3:0-9']);
    expect(fixed('Title: A\nFiligrane: D\n\nx', 'title-page-french-key')).toBe('Title: A\nWatermark: D\n\nx');
  });
});
