/**
 * The title page as a form: what it reads, and what it writes back. On every script there is,
 * changing one field changes that field and nothing else.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyToText, formatFontSpec, parse, parseFontSpec, readTitlePage, TITLE_FIELDS, titlePageEdit, titlePageSource, type TitlePageChanges, type TitlePageForm } from '../../../src/core';

const read = (text: string): TitlePageForm => readTitlePage(text, parse(text));

/** The text once the changes are written; the problem when they are not. */
function change(text: string, changes: TitlePageChanges, script = parse(text)): string {
  const r = titlePageEdit(text, script, changes);
  if (r.problem) return r.problem;
  return r.edit ? applyToText(text, [r.edit]) : text;
}

const PAGE = [
  'Title: THE LAST TRAIN',
  'Title Font: Arial 72 bold',
  'Credit : Written by',
  'Authors:',
  '\tMarie Martin',
  '\tHans Weber',
  'Episode: 3',
  'Draft date:  7 November 2026',
  'Contact: Marie Martin',
  '    marie@example.com',
  '',
  'INT. STATION - NIGHT',
  '',
  'Rain.',
  '',
].join('\n');

describe('the title page read for the form', () => {
  it('gives each field as typed, lines and marks included', () => {
    expect(read(PAGE)).toEqual({
      fields: {
        title: 'THE LAST TRAIN',
        credit: 'Written by',
        author: 'Marie Martin\nHans Weber',
        source: '',
        draftDate: '7 November 2026',
        contact: 'Marie Martin\nmarie@example.com',
        copyright: '',
        revision: '',
        notes: '',
        header: '',
        footer: '',
        watermark: '',
      },
      font: { family: 'Arial', size: 72, bold: true, italic: false },
      unreadFont: null,
      noHeader: false,
      others: ['Episode'],
    });
    expect(read('Titre: _**LE FILM**_ [[a note]]\nAuteur: A\nAuteur: B\n').fields).toMatchObject({ title: '_**LE FILM**_ [[a note]]', author: 'A\nB' });
  });

  it('is empty on a script without a title page, and says a font it cannot read', () => {
    expect(read('INT. STATION - NIGHT\n\nRain.\n')).toMatchObject({ fields: { title: '', author: '' }, font: null, unreadFont: null, others: [] });
    expect(read('Title: A\nTitle Font: Arial 900\n')).toMatchObject({ font: null, unreadFont: 'Arial 900' });
  });

  it('shows hidden text, so that emptying a field never deletes something unseen', () => {
    const text = 'Title: THE FILM /* or\nTHE MOVIE */\nAuthor: A\n\nRain.\n';
    expect(read(text).fields.title).toBe('THE FILM /* or\nTHE MOVIE */');
    expect(change(text, { fields: { author: 'B' } })).toBe(text.replace('Author: A', 'Author: B'));
  });
});

describe('the title page written from the form', () => {
  it('changes one field and leaves every other character', () => {
    expect(change(PAGE, { fields: { title: 'THE FIRST TRAIN' } })).toBe(PAGE.replace('THE LAST TRAIN', 'THE FIRST TRAIN'));
    expect(change(PAGE, { fields: { credit: 'By' } })).toBe(PAGE.replace('Credit : Written by', 'Credit : By'));
    expect(change(PAGE, { fields: { draftDate: '1 January 2027' } })).toBe(PAGE.replace('7 November 2026', '1 January 2027'));
  });

  it('keeps the way a field has several lines, and gives lines to one that had one', () => {
    expect(change(PAGE, { fields: { author: 'Marie Martin\nHans Weber\nEve Stone' } })).toBe(PAGE.replace('\tHans Weber', '\tHans Weber\n\tEve Stone'));
    expect(change(PAGE, { fields: { contact: 'Marie Martin\nParis\nmarie@example.com' } })).toBe(PAGE.replace('Contact: Marie Martin\n', 'Contact: Marie Martin\n    Paris\n'));
    expect(change(PAGE, { fields: { title: 'THE LAST\nTRAIN' } })).toBe(PAGE.replace('Title: THE LAST TRAIN', 'Title:\n    THE LAST\n    TRAIN'));
    expect(change(PAGE, { fields: { author: 'Marie Martin' } })).toBe(PAGE.replace('\n\tHans Weber', ''));
  });

  it('writes nothing when nothing changes, whatever the spaces and empty lines typed in the form', () => {
    for (const changes of [{}, { fields: {} }, { fields: { title: ' THE LAST TRAIN \n\n' } }, { fields: { author: 'Marie Martin\n\n Hans Weber' } }, { font: parseFontSpec('arial 72 bold') }]) {
      expect(titlePageEdit(PAGE, parse(PAGE), changes)).toEqual({ edit: null });
    }
  });

  it('takes out a field that is emptied, and puts a new one in its place on the page', () => {
    expect(change(PAGE, { fields: { draftDate: '' } })).toBe(PAGE.replace('Draft date:  7 November 2026\n', ''));
    expect(change(PAGE, { fields: { source: 'Based on a true story' } })).toBe(PAGE.replace('\tHans Weber\n', '\tHans Weber\nSource: Based on a true story\n'));
    expect(change(PAGE, { fields: { title: '' } })).toBe(PAGE.replace('Title: THE LAST TRAIN\n', ''));
    expect(change('Author: A\n\nRain.\n', { fields: { title: 'T' } })).toBe('Title: T\nAuthor: A\n\nRain.\n');
    // A key of the writer's own cannot come first: the title page would not be one any more.
    expect(change('Title: T\nEpisode: 3\n\nRain.\n', { fields: { title: '' } })).toBe('Title:\nEpisode: 3\n\nRain.\n');
    // One field for two keys that say the same: the first one holds it.
    expect(change('Author: A\nAuthor: B\n\nRain.\n', { fields: { author: 'A\nC' } })).toBe('Author:\n    A\n    C\n\nRain.\n');
  });

  it('gives a title page to a script that has none, and takes it away whole', () => {
    const fields = { title: 'THE FILM', author: 'A' };
    expect(change('INT. STATION - NIGHT\n', { fields })).toBe('Title: THE FILM\nAuthor: A\n\nINT. STATION - NIGHT\n');
    expect(change('\nINT. STATION - NIGHT\n', { fields })).toBe('Title: THE FILM\nAuthor: A\n\nINT. STATION - NIGHT\n');
    expect(change('', { fields })).toBe('Title: THE FILM\nAuthor: A\n\n');
    expect(change('Title: THE FILM\nAuthor: A\n\nINT. STATION - NIGHT\n', { fields: { title: '', author: '' } })).toBe('INT. STATION - NIGHT\n');
    expect(change('Title: THE FILM', { fields: { title: '' } })).toBe('');
  });

  it('writes the font, in the words the writer used', () => {
    expect(change(PAGE, { font: { family: 'Bodoni 72', size: 28, bold: false, italic: true } })).toBe(PAGE.replace('Arial 72 bold', '"Bodoni 72" 28 italic'));
    expect(change(PAGE, { font: null })).toBe(PAGE.replace('Title Font: Arial 72 bold\n', ''));
    expect(change('Title: T\n\nRain.\n', { font: { family: 'Futura', size: 40, bold: true, italic: false } })).toBe('Title: T\nTitle Font: Futura 40 bold\n\nRain.\n');
    expect(change('Titre: T\nPolice du titre: Arial 72 gras\n', { font: { family: 'Arial', size: 40, bold: true, italic: true } })).toBe('Titre: T\nPolice du titre: Arial 40 gras italique\n');
    // A family with the word of a style in its name.
    const rockwell = { family: 'Rockwell Extra Bold', size: 40, bold: false, italic: false };
    expect(formatFontSpec(rockwell)).toBe('"Rockwell Extra Bold" 40');
    expect(read(change('Title: T\n', { font: rockwell })).font).toEqual(rockwell);
  });

  it('writes what goes on every page after the rest, and an empty header only when asked', () => {
    const texts = { header: '{title} · {date}', footer: 'Confidential', watermark: 'DRAFT' };
    const lines = 'Header: {title} · {date}\nFooter: Confidential\nWatermark: DRAFT\n';
    expect(change(PAGE, { fields: texts })).toBe(PAGE.replace('    marie@example.com\n', `    marie@example.com\n${lines}`));
    expect(change('INT. PIER - DAY\n', { fields: texts })).toBe(`${lines}\nINT. PIER - DAY\n`);
    expect(read(`Title: T\n${lines}`).fields).toMatchObject(texts);
    const none = 'Title: T\nHeader:\n\nRain.\n';
    expect([read(none).noHeader, read('Title: T\nHeader: H\n').noHeader, read('Title: T\n').noHeader]).toEqual([true, false, false]);
    expect(change('Title: T\n\nRain.\n', { noHeader: true })).toBe(none);
    expect(change('Title: T\nHeader: H\n\nRain.\n', { noHeader: true })).toBe(none);
    expect(change('Title: T\nEn-tête: H\n\nRain.\n', { noHeader: true })).toBe('Title: T\nEn-tête:\n\nRain.\n');
    expect(change(none, { noHeader: true })).toBe(none);
    expect(change(none, { fields: { footer: 'F' } })).toBe('Title: T\nHeader:\nFooter: F\n\nRain.\n');
    expect(change(none, { fields: { header: 'H' } })).toBe('Title: T\nHeader: H\n\nRain.\n');
    for (const header of ['Header: H', 'Header:']) expect(change(`Title: T\n${header}\n\nRain.\n`, { fields: { header: '' } })).toBe('Title: T\n\nRain.\n');
  });

  it('refuses what would change how the rest is read', () => {
    // The hidden text would run up to the end of the note in the action.
    expect(change('Title: T\n\nRain. /* a */ Wind.\n', { fields: { title: 'T /*' } })).toBe('unsafe');
    // Without its title page, the first line of the action would be one.
    expect(change('Title: T\n\nDate: a word on a wall.\n', { fields: { title: '' } })).toBe('unsafe');
    // What only looks like something else is fine inside a field.
    for (const title of ['===', 'INT. HOUSE - DAY', 'Author: me', '> a <', '# 1', '[[note]]', '😀 T']) {
      expect(read(change('Title: T\n\nRain.\n', { fields: { title: `${title}\nand more` } })).fields.title).toBe(`${title}\nand more`);
    }
  });

  it('keeps the line endings of the file, and never cuts one, nor a character, in two', () => {
    const text = 'Title: 😀\r\nAuthor: A\r\n\r\nRain.\r\n';
    expect(change(text, { fields: { author: 'A\nB' } })).toBe('Title: 😀\r\nAuthor:\r\n    A\r\n    B\r\n\r\nRain.\r\n');
    const { edit } = titlePageEdit(text, parse(text), { fields: { title: '😁' } });
    expect(edit).toEqual({ start: 7, end: 9, newText: '😁' });
  });

  it('gives the part of the script that holds the title page', () => {
    expect(titlePageSource(PAGE, parse(PAGE))).toBe(PAGE.slice(0, PAGE.indexOf('\n\nINT.')));
    expect(titlePageSource('Rain.\n', parse('Rain.\n'))).toBe('');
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
  it.each(corpus())('$name: one change at a time, and nothing else moves', ({ text }) => {
    const script = parse(text);
    const before = readTitlePage(text, script);
    const head = titlePageSource(text, script);
    const body = text.slice(head.length);
    // The body is found again word for word, and each other line of the title page too. (Compared
    // as a yes or no: a failure must not print a private script.)
    const check = (changes: TitlePageChanges, wanted: TitlePageForm): void => {
      const after = change(text, changes, script);
      expect(after === 'unsafe').toBe(false);
      expect(after.endsWith(body.trimStart())).toBe(true);
      expect(JSON.stringify(read(after)) === JSON.stringify(wanted)).toBe(true);
    };
    expect(change(text, { fields: before.fields, font: before.unreadFont ? undefined : before.font } as TitlePageChanges, script) === text).toBe(true);
    for (const f of TITLE_FIELDS) {
      for (const value of ['Something new', 'One line\nand another', '']) check({ fields: { [f]: value } }, { ...before, fields: { ...before.fields, [f]: value } });
    }
    const font = { family: 'Times New Roman', size: 40, bold: false, italic: true };
    check({ font }, { ...before, font, unreadFont: null });
    check({ font: null }, { ...before, font: null, unreadFont: null });
    // There and back again.
    const there = change(text, { fields: { notes: 'A line for a moment' } }, script);
    if (before.fields.notes === '' && head) expect(change(there, { fields: { notes: '' } }) === text).toBe(true);
  }, 20000);
});
