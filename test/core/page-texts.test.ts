/**
 * What is printed on every page: the header, the footer and the watermark that a script has on its
 * title page, and that none of them changes anything else.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyToText, fillPlaces, layout, lint, pageTextOf, pageTexts, parse, placesOf, titlePageEdit } from '../../src/core';
import { watermarkCss, watermarkPlace } from '../../src/core/pageTexts';

const DOT = String.fromCharCode(0xb7);

describe('the places in braces', () => {
  it('fills the places from the title page', () => {
    const script = parse('Title:\n    _**THE LAST**_\n    TRAIN\nAuthors: Ana Silva\n    Bob Stone\nDraft date: March 3, 2026\nRevision: Blue\nMy key: mine\n\nGo.\n');
    expect(fillPlaces(`{title} ${DOT} {draft date} ${DOT} {revision}`, script)).toBe(`THE LAST TRAIN ${DOT} March 3, 2026 ${DOT} Blue`);
    expect(fillPlaces('{Title} / {AUTHOR} / {My Key}', script)).toBe('THE LAST TRAIN / Ana Silva, Bob Stone / mine');
    expect(fillPlaces('{title} - {date} - {file}', script, { date: '12 Dec 2026', file: 'train.fountain' })).toBe('THE LAST TRAIN - 12 Dec 2026 - train.fountain');
    expect(fillPlaces('Confidential', script)).toBe('Confidential');
  });

  it('leaves out a place the script has nothing for, with its separator', () => {
    const script = parse('Title: Train\n\nGo.\n');
    expect(fillPlaces(`{title} ${DOT} {draft date}`, script)).toBe('Train');
    expect(fillPlaces(`{draft date} ${DOT} {title}`, script)).toBe('Train');
    expect(fillPlaces(`{title} ${DOT} {draft date} ${DOT} {revision} ${DOT} v2`, script)).toBe(`Train ${DOT} v2`);
    expect(fillPlaces('{title} - {date}', script)).toBe('Train');
    expect(fillPlaces('{draft date}', script)).toBe('');
    expect(fillPlaces('{title}', parse('Go.\n'))).toBe('');
    // Nothing is tidied when every place has a value.
    expect(fillPlaces('- {title} -', script)).toBe('- Train -');
  });

  it('lists the places a script can fill', () => {
    expect(placesOf(parse('Title: The Last Train\nDraft date: March 3, 2026\nRevision: Blue\nHeader: {title}\nFooter: F\nWatermark: W\nTitle Font: Arial 72\n\nGo.\n'))).toEqual([
      { place: '{title}', value: 'The Last Train' },
      { place: '{draft date}', value: 'March 3, 2026' },
      { place: '{revision}', value: 'Blue' },
    ]);
    expect(placesOf(parse('Go.\n'))).toEqual([]);
  });

  it('never fills a text with itself, nor with another of the three', () => {
    const script = parse('Title: T\nHeader: {header} {footer} {title}\nFooter: F\n\nGo.\n');
    expect(pageTexts(script).header).toBe('T');
  });
});

describe('the header, the footer and the watermark of a script', () => {
  const texts = (src: string, settings?: string) => pageTexts(parse(src), { date: '3 May 2027', file: 'train.fountain' }, settings);

  it('are read from its title page, in English and in French', () => {
    expect(texts(`Title: Train\nDraft date: Today\nHeader: {title} ${DOT} {draft date}\nFooter: **Confidential** {file}\nWatermark: DRAFT {date}\n\nGo.\n`)).toEqual({
      header: `Train ${DOT} Today`,
      footer: 'Confidential train.fountain',
      watermark: 'DRAFT 3 May 2027',
    });
    expect(texts('Titre: Train\nEn-tête : {titre}\nPied de page: P\nFiligrane: F\n\nGo.\n')).toEqual({ header: 'Train', footer: 'P', watermark: 'F' });
    expect(texts('En-tête de page: E\n\nGo.\n').header).toBe('E');
    expect(texts('Go.\n')).toEqual({ header: '', footer: '', watermark: '' });
  });

  it('are one line each, whatever the lines on the title page', () => {
    expect(texts('Title: T\nFooter:\n    One\n    two [[a note]]\nFooter: three\n\nGo.\n').footer).toBe('One two three');
  });

  it('take the place of the header of the settings; an empty line says that there is none', () => {
    expect(texts('Title: T\n\nGo.\n', '{title} everywhere').header).toBe('T everywhere');
    expect(texts('Title: T\nHeader: mine\n\nGo.\n', '{title} everywhere').header).toBe('mine');
    expect(texts('Title: T\nHeader:\n\nGo.\n', '{title} everywhere').header).toBe('');
    // The settings have a header only.
    expect(texts('Title: T\n\nGo.\n', 'H')).toEqual({ header: 'H', footer: '', watermark: '' });
    expect([pageTextOf(parse('Title: T\nHeader:\n\nGo.\n'), 'header'), pageTextOf(parse('Title: T\n\nGo.\n'), 'header')]).toEqual(['', null]);
  });

  it('print no title page when they are all there is at the top of the script', () => {
    const kinds = (src: string): string[] => layout(parse(src)).pages.map((p) => p.kind);
    expect(kinds('Header: H\nFooter: F\nWatermark: W\nTitle Font: Arial 72\nEpisode: 3\n\nGo.\n')).toEqual(['body']);
    expect(kinds('Header: H\nRevision: Blue\n\nGo.\n')).toEqual(['title', 'body']);
  });

  it('are fields that the checks know', () => {
    const problems = (src: string): string[] => lint(parse(src), src).map((d) => `${d.ruleId} ${d.range.start.line}`);
    expect(problems('Title: T\nHeader: H\nFooter: F\nWatermark: W\n\nGo.\n')).toEqual([]);
    expect(problems('Title: T\nHeader:\nFooter:\nWatermark:\n\nGo.\n')).toEqual(['title-page-empty-key 2', 'title-page-empty-key 3']);
  });
});

describe('the place of the watermark', () => {
  it('is the same on a web page as in the PDF: along the diagonal, as large as fits', () => {
    const letter = { width: 612, height: 792 };
    expect(watermarkPlace('DRAFT', letter).size).toBe(110);
    expect(watermarkPlace('x'.repeat(40), letter).width).toBeCloseTo(Math.hypot(612, 792) * 0.72, 6);
    const { geometry } = layout(parse('Go.\n'), { paper: 'letter' });
    expect(watermarkCss('DRAFT', geometry)).toEqual({ em: 9.1667, transform: 'rotate(-52.3058deg) translateY(0.0803em)' });
  });
});

/** The examples, the fountain.io samples and the private scripts, when they are there. */
function corpus(): { name: string; text: string }[] {
  const out = ['demo', 'bilingual'].map((n) => ({ name: n, text: readFileSync(`examples/${n}.fountain`, 'utf8') }));
  for (const dir of ['test/fixtures/samples', 'test/core/__snapshots__/private']) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.fountain')) out.push({ name: dir.includes('private') ? `private script ${out.length}` : f, text: readFileSync(join(dir, f), 'utf8') });
  }
  return out;
}

describe('on every script', () => {
  // Compared as a yes or no: a failure must not print a private script.
  it.each(corpus())('$name: they move no line', ({ text }) => {
    const script = parse(text);
    const { edit } = titlePageEdit(text, script, { fields: { header: `{title} ${DOT} {date}`, footer: 'Confidential', watermark: 'DRAFT' } });
    const after = parse(applyToText(text, [edit!]));
    expect(pageTexts(after).watermark).toBe('DRAFT');
    const words = (s: typeof script): string => JSON.stringify(layout(s).pages.map((p) => [p.kind, p.number, p.entries.map((e) => (e.type === 'row' ? e.row.items.map((i) => [i.col, i.runs.map((r) => r.text)]) : e.annotation.text))]));
    expect(words(after) === words(script)).toBe(true);
  });
});
