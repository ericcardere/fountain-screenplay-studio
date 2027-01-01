/**
 * The note before lyrics: "~La la la" prints as "♫ La la la". The symbol is added on the page
 * (it is never in the Fountain file), before each line of lyrics and of their translation.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BEAMED_NOTES, EIGHTH_NOTE, layout, layoutToText, pageStarts, pagesSignature, parse, scriptStats, type LayoutItem, type LayoutOptions } from '../../src/core';
import { generateScript } from '../bench/generate';

const script = (...lines: string[]): string => lines.join('\n') + '\n';

/** The rows of the body as text, one character per column, empty rows and page banners left out. */
function rows(src: string, options: Partial<LayoutOptions> = {}): string[] {
  return layoutToText(layout(parse(src), options))
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.startsWith('────'));
}

function items(src: string, options: Partial<LayoutOptions> = {}): LayoutItem[] {
  return layout(parse(src), options).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items : [])));
}

/** An item as text: its column, then its runs, those in italics between slashes. */
const shown = (it: LayoutItem): string => `${it.col}:${it.runs.map((r) => (r.italic ? `/${r.text}/` : r.text)).join('')}`;

const LONG = 'Die Gedanken sind frei, wer kann sie erraten, sie fliegen vorbei wie Schatten';

describe('the note before lyrics', () => {
  it('prints the note, a space, then the words in italics', () => {
    expect(BEAMED_NOTES).toBe(String.fromCharCode(0x266b));
    const src = script('A radio.', '', '~La la la');
    expect(rows(src)).toEqual(['               A radio.', '                            ♫ La la la']);
    const [song] = items(src).filter((it) => it.kind === 'lyrics');
    expect(shown(song!)).toBe('28:♫ /La la la/');
    expect(song!.width).toBe(10);
  });

  it('is text the page adds: it points to no place in the script, and the words still point to theirs', () => {
    const src = script('~La la la');
    const [song] = items(src);
    expect(song!.runs.map((r) => [r.text, r.src])).toEqual([
      ['♫ ', -1],
      ['La la la', 1],
    ]);
    expect([song!.line, song!.endLine]).toEqual([0, 0]);
  });

  it('is there once for a line that wraps, which goes on under its words, two columns narrower', () => {
    const src = script(`~${LONG}`, '~Kein Mensch');
    expect(rows(src)).toEqual([
      '                            ♫ Die Gedanken sind frei, wer kann',
      '                              sie erraten, sie fliegen vorbei wie',
      '                              Schatten',
      '                            ♫ Kein Mensch',
    ]);
    // No row goes past the right edge of the lyrics (column 65).
    for (const it of items(src)) expect(it.col + it.width).toBeLessThanOrEqual(65);
  });

  it('stands before every line of lyrics in a speech, and not before what is spoken', () => {
    const src = script('HANS', '(singing)', '~La la', `~${LONG}`, 'Enough.');
    expect(rows(src)).toEqual([
      '                                        HANS',
      '                                  (singing)',
      '                            ♫ La la',
      '                            ♫ Die Gedanken sind frei, wer kann',
      '                              sie erraten, sie fliegen vorbei wie',
      '                              Schatten',
      '                            Enough.',
    ]);
  });

  it('stands at the left of each column of a dual dialogue', () => {
    const src = script('HANS', `~${LONG}`, '', 'GRETA ^', '~Lo lo');
    expect(rows(src)).toEqual([
      '                       HANS                           GRETA',
      '               ♫ Die Gedanken sind frei, wer  ♫ Lo lo',
      '                 kann sie erraten, sie',
      '                 fliegen vorbei wie Schatten',
    ]);
    for (const it of items(src).filter((i) => i.kind === 'lyrics')) expect(it.col + it.width).toBeLessThanOrEqual(it.col < 46 ? 44 : 75);
  });

  it('is not printed twice: a line that starts with a note the writer typed keeps that one', () => {
    const src = script(`~${EIGHTH_NOTE} ${LONG}`, `~${BEAMED_NOTES}La la`, `~${EIGHTH_NOTE}`, '~La la');
    expect(rows(src)).toEqual([
      // Its rows go on under its words all the same.
      `                            ${EIGHTH_NOTE} Die Gedanken sind frei, wer kann`,
      '                              sie erraten, sie fliegen vorbei wie',
      '                              Schatten',
      '                            ♫La la',
      `                            ${EIGHTH_NOTE}`,
      '                            ♫ La la',
    ]);
    // A note typed is the writer's text, in italics like the rest of the line.
    expect(shown(items(src)[0]!)).toBe(`28:/${EIGHTH_NOTE} Die Gedanken sind frei, wer kann/`);
  });

  it('leaves an empty line of lyrics empty, and takes the spaces typed before the words', () => {
    expect(rows(script('~', '~   La la'))).toEqual(['                            ♫ La la']);
  });

  it('follows the option: another note, or none, which prints lyrics as before', () => {
    const src = script('HANS', `~${LONG}`, '', `~${LONG}`);
    expect(rows(src, { lyricsSymbol: EIGHTH_NOTE })[1]).toBe(`                            ${EIGHTH_NOTE} Die Gedanken sind frei, wer kann`);
    expect(rows(src, { lyricsSymbol: '' })).toEqual([
      '                                        HANS',
      '                            Die Gedanken sind frei, wer kann sie',
      '                            erraten, sie fliegen vorbei wie',
      '                            Schatten',
      '                            Die Gedanken sind frei, wer kann sie',
      '                            erraten, sie fliegen vorbei wie',
      '                            Schatten',
    ]);
    // Without a symbol, lyrics in a speech are the same rows as dialogue in italics, as ever.
    expect(rows(script('HANS', `~${LONG}`), { lyricsSymbol: '' })).toEqual(rows(script('HANS', `*${LONG}*`)));
    // A note typed is then a character like another: the line wraps to its left edge.
    expect(rows(script(`~${EIGHTH_NOTE} ${LONG}`), { lyricsSymbol: '' })[1]).toBe('                            sie erraten, sie fliegen vorbei wie');
  });
});

describe('the note before lyrics: translated songs', () => {
  const SONG = script('~Die Gedanken sind frei,', '~wer kann sie erraten?', '[[tr: Thoughts are free,', 'who can guess them?]]');

  it('outside a speech, stands before every printed line of the song, in the three versions', () => {
    expect(rows(SONG, { translations: 'none' })).toEqual(['                            ♫ Die Gedanken sind frei,', '                            ♫ wer kann sie erraten?']);
    expect(rows(SONG, { translations: 'side' })).toEqual([
      '                            ♫ Die Gedanken sind frei,',
      '                            ♫ wer kann sie erraten?',
      '                            ♫ Thoughts are free,',
      '                            ♫ who can guess them?',
    ]);
    expect(rows(SONG, { translations: 'only' })).toEqual(['                            ♫ Thoughts are free,', '                            ♫ who can guess them?']);
    // Under the lyrics the translation is upright; in their place it is in italics.
    expect(items(SONG, { translations: 'side' }).map(shown)).toEqual(['28:♫ /Die Gedanken sind frei,/', '28:♫ /wer kann sie erraten?/', '28:♫ Thoughts are free,', '28:♫ who can guess them?']);
    expect(items(SONG, { translations: 'only' }).map(shown)).toEqual(['28:♫ /Thoughts are free,/', '28:♫ /who can guess them?/']);
  });

  it('gives no second note to what goes on after a mark typed inside a line', () => {
    const src = script('~Kein [[tr]]Mensch[[tr: human]] kann sie wissen', '~kein Jäger');
    expect(rows(src, { translations: 'side' })).toEqual([
      '                            ♫ Kein Mensch',
      '                            ♫ human',
      // The end of the line, under its words.
      '                              kann sie wissen',
      '                            ♫ kein Jäger',
    ]);
    expect(rows(src, { translations: 'only' })).toEqual(['                            ♫ Kein human kann sie wissen', '                            ♫ kein Jäger']);
    expect(rows(src, { translations: 'none' })).toEqual(['                            ♫ Kein Mensch kann sie wissen', '                            ♫ kein Jäger']);
  });

  it('in a speech, stands before the translation of sung lines: beside them, and in their place', () => {
    const src = script('HANS', 'Ja.', '[[tr: Yes.]]', '~La la la,', `~${LONG}`, '[[tr: La la la,', 'thoughts are free, who can guess them, they fly past like shadows]]');
    expect(rows(src, { translations: 'side' })).toEqual([
      '                       HANS',
      '               Ja.                            Yes.',
      '               ♫ La la la,                    ♫ La la la,',
      '               ♫ Die Gedanken sind frei, wer  ♫ thoughts are free, who can',
      '                 kann sie erraten, sie          guess them, they fly past',
      '                 fliegen vorbei wie Schatten    like shadows',
    ]);
    // Beside the lyrics the translation is in italics, like them.
    expect(items(src, { translations: 'side' }).filter((it) => it.kind === 'translation').map(shown)[1]).toBe('46:♫ /La la la,/');
    expect(rows(src, { translations: 'only' })).toEqual([
      '                                        HANS',
      '                            Yes.',
      '                            ♫ La la la,',
      '                            ♫ thoughts are free, who can guess',
      '                              them, they fly past like shadows',
    ]);
    // No row of either column goes past its right edge.
    for (const it of items(src, { translations: 'side' })) if (it.kind !== 'character') expect(it.col + it.width).toBeLessThanOrEqual(it.col < 46 ? 44 : 75);
  });

  it('gives no note to a translation that covers a spoken line and a sung one', () => {
    const src = script('HANS', 'Ja, ich singe.', '~La la', '[[tr: Yes, I sing. La la]]');
    expect(rows(src, { translations: 'side' })).toEqual(['                       HANS', '               Ja, ich singe.                 Yes, I sing. La la', '               ♫ La la']);
    expect(rows(src, { translations: 'only' })).toEqual(['                                        HANS', '                            Yes, I sing. La la']);
  });

  it('in a dual dialogue, stands before the translation printed under the lyrics, which is upright', () => {
    const src = script('HANS', '~La la', '[[tr: La la, sung]]', '', 'GRETA ^', 'Drei.');
    expect(rows(src, { translations: 'side' })).toEqual(['                       HANS                           GRETA', '               ♫ La la                        Drei.', '               ♫ La la, sung']);
    expect(items(src, { translations: 'side' }).filter((it) => it.kind === 'translation').map(shown)).toEqual(['15:♫ La la, sung']);
  });
});

describe('the note before lyrics: pages', () => {
  /** A song long enough for several pages: every third line wraps. */
  const song = (lines: number): string => Array.from({ length: lines }, (_, i) => (i % 3 === 2 ? `~Line ${i}, ${LONG}` : `~Line ${i}`)).join('\n');

  it('cuts a song between two pages without losing or adding a note', () => {
    for (const src of [script('A radio.', '', song(90)), script('HANS', song(90))]) {
      for (const paper of ['a4', 'letter'] as const) {
        const result = layout(parse(src), { paper });
        expect(result.pages.length).toBeGreaterThan(1);
        const sung = result.pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items.filter((it) => it.kind === 'lyrics') : [])));
        // One note per line typed; every other row of lyrics is the rest of a line, under its words.
        const first = sung.filter((it) => it.runs[0]!.text === '♫ ');
        expect(first.length).toBe(90);
        expect(first.every((it) => it.col === 28 && it.runs[1]!.text.startsWith('Line '))).toBe(true);
        const rest = sung.filter((it) => it.runs[0]!.text !== '♫ ');
        expect(rest.length).toBeGreaterThan(0);
        expect(rest.every((it) => it.col === 30 && it.runs[0]!.src >= 0)).toBe(true);
        // Every word of the song is printed once, in order.
        const words = sung.map((it) => it.runs.filter((r) => r.src >= 0).map((r) => r.text).join('')).join(' ');
        expect(words.replace(/\s+/g, ' ')).toBe(song(90).replace(/~/g, '').replace(/\s+/g, ' '));
      }
    }
  });

  it('starts a page at the first word of a line of lyrics, not at the note', () => {
    const src = script('A radio.', '', song(90));
    const starts = pageStarts(layout(parse(src)), src);
    expect(starts.length).toBeGreaterThan(1);
    for (const start of starts.slice(1)) expect(src.slice(start.offset, start.offset + 5)).toMatch(/^(Line |[a-zA-Z])/);
    expect(src[starts[1]!.offset - 1]).toMatch(/[~ ]/);
  });

  it('makes lyrics two columns narrower, so that a script with long lines of lyrics may be longer', () => {
    const src = script('HANS', song(300));
    const withNote = scriptStats(parse(src), { layout: {} }).pages;
    const without = scriptStats(parse(src), { layout: { lyricsSymbol: '' } }).pages;
    expect(withNote).toBeGreaterThanOrEqual(without);
  });

  function corpus(): { name: string; text: string }[] {
    const files: string[] = [];
    for (const dir of ['test/fixtures/samples', 'test/core/__snapshots__/private']) {
      if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => f.endsWith('.fountain'))) files.push(join(dir, f));
    }
    return [
      { name: 'generated 1', text: generateScript(60_000, 1) },
      { name: 'generated 7', text: generateScript(120_000, 7) },
      ...files.map((f, i) => ({ name: f.includes('private') ? `private script ${i}` : f, text: readFileSync(f, 'utf8') })),
    ];
  }

  for (const { name, text } of corpus()) {
    it(`${name}: without lyrics, the pages are the same to the letter; with lyrics, only their rows change`, () => {
      const parsed = parse(text);
      const sung = parsed.elements.some((el) => el.kind === 'lyrics' || (el.kind === 'dialogueBlock' ? [el] : el.kind === 'dualDialogue' ? [el.left, el.right] : []).some((b) => b.children.some((c) => c.kind === 'lyrics')));
      for (const translations of ['none', 'side', 'only'] as const) {
        const withNote = layout(parsed, { translations });
        const without = layout(parsed, { translations, lyricsSymbol: '' });
        if (!sung) {
          expect(pagesSignature(withNote)).toBe(pagesSignature(without));
          continue;
        }
        // Everything printed that is not the note is printed in both, in the same order.
        const words = (r: typeof withNote): string =>
          r.pages
            .flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items.filter((it) => it.kind !== 'more' && it.kind !== 'continued' && it.kind !== 'character') : [])))
            .map((it) => it.runs.filter((run) => run.src >= 0).map((run) => run.text).join(''))
            .join('')
            .replace(/\s+/g, '');
        expect(words(withNote)).toBe(words(without));
      }
    });
  }
});
