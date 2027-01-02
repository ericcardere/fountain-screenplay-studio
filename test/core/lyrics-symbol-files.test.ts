/**
 * The note before lyrics in Final Draft and Fade In files: the export writes it at the start
 * of each line of lyrics and of their translation, as on the page; the import takes it out
 * again, and reads a sung line inside a speech as lyrics.
 */

import { describe, expect, it } from 'vitest';
import { BEAMED_NOTES, EIGHTH_NOTE, fromFadeIn, fromFdx, layout, layoutToText, parse, toFadeIn, toFdx, type FdxOptions } from '../../src/core';
import { DEFAULT_PARAGRAPH_OPTIONS, paragraphsOf, type Para, type ParagraphOptions } from '../../src/core/export/paragraphs';

const script = (...lines: string[]): string => lines.join('\n') + '\n';

/** A paragraph as text: its type, then its runs, those in italics between slashes, line breaks as ⏎. */
const shown = (p: Para, indent = ''): string => `${indent}${p.type}: ${p.runs.map((r) => (r.style.includes('Italic') ? `/${r.text}/` : r.text)).join('').replace(/\n/g, '⏎')}`;

function paragraphs(src: string, options: Partial<ParagraphOptions> = {}): string[] {
  return paragraphsOf(parse(src), { ...DEFAULT_PARAGRAPH_OPTIONS, notes: 'omit', ...options }).flatMap((p) => (p.dual ? p.dual.map((d) => shown(d, '  ')) : [shown(p)]));
}

/** The script after an export and an import, by both programs' formats. */
function back(src: string, options: Partial<FdxOptions> = {}, importSymbol: string | undefined = options.lyricsSymbol): string[] {
  const importOptions = importSymbol === undefined ? {} : { lyricsSymbol: importSymbol };
  return [fromFdx(toFdx(parse(src), options), importOptions).fountain, fromFadeIn(toFadeIn(parse(src), options), importOptions).fountain];
}

const pages = (src: string, translations: 'none' | 'side' | 'only' = 'none'): string => layoutToText(layout(parse(src), { translations }));

describe('the note before lyrics: Final Draft and Fade In export', () => {
  it('writes the note before each line of lyrics, in the style of the line', () => {
    expect(paragraphs(script('A radio.', '', '~La la la', '~Lo lo'))).toEqual(['Action: A radio.', 'Dialogue: /♫ La la la⏎♫ Lo lo/']);
    expect(paragraphs(script('HANS', '(singing)', '~La la la', 'Enough.'))).toEqual(['Character: HANS', 'Parenthetical: (singing)', 'Dialogue: /♫ La la la/', 'Dialogue: Enough.']);
    expect(paragraphs(script('~La la'), { lyrics: 'action' })).toEqual(['Action: /♫ La la/']);
    // In a dual dialogue too.
    expect(paragraphs(script('HANS', '~La la', '', 'GRETA ^', '~Lo lo'))).toEqual(['  Character: HANS', '  Dialogue: /♫ La la/', '  Character: GRETA', '  Dialogue: /♫ Lo lo/']);
  });

  it('follows the symbol chosen, and writes lyrics as before without one', () => {
    expect(paragraphs(script('~La la'), { lyricsSymbol: EIGHTH_NOTE })).toEqual([`Dialogue: /${EIGHTH_NOTE} La la/`]);
    expect(paragraphs(script('~La la', '~Lo lo'), { lyricsSymbol: '' })).toEqual(['Dialogue: /La la⏎Lo lo/']);
    expect(toFdx(parse(script('HANS', '~La la')), { lyricsSymbol: '' })).not.toContain(BEAMED_NOTES);
    expect(toFdx(parse(script('HANS', '~La la')))).toMatch(new RegExp(`<Text Font="Courier New" Style="Italic">${BEAMED_NOTES}</Text>\\s*<Text Style="Italic"> La la</Text>`));
    expect(toFadeIn(parse(script('HANS', '~La la')))).toContain(`<text italic="1">${BEAMED_NOTES} La la</text>`);
  });

  it('gives no second note to a line that starts with one, leaves an empty line empty, and drops the spaces before the words', () => {
    expect(paragraphs(script(`~${EIGHTH_NOTE} La la`, `~${BEAMED_NOTES}Lo lo`, '~   Li li'))).toEqual([`Dialogue: /${EIGHTH_NOTE} La la⏎♫Lo lo⏎♫ Li li/`]);
    // Never bold or underlined, whatever the first word is.
    const bold = paragraphsOf(parse(script('~**La** la', '~_Lo_ lo')), { ...DEFAULT_PARAGRAPH_OPTIONS })[0]!;
    expect(bold.runs).toEqual([
      { text: '♫ ', style: 'Italic' },
      { text: 'La', style: 'Bold+Italic' },
      { text: ' la\n♫ ', style: 'Italic' },
      { text: 'Lo', style: 'Italic+Underline' },
      { text: ' lo', style: 'Italic' },
    ]);
  });

  it('writes the note before each line of the translation of lyrics, in every form', () => {
    const speech = script('HANS', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]', 'Ja.', '[[tr: Yes.]]');
    expect(paragraphs(speech, { translationsAs: 'dual' })).toEqual([
      '  Character: HANS',
      '  Dialogue: /♫ La la⏎♫ Lo lo/',
      '  Dialogue: Ja.',
      '  Character: HANS',
      '  Dialogue: /♫ La la⏎♫ Lo lo, in English/',
      '  Dialogue: /Yes./',
    ]);
    // Under the lyrics the translation is upright, and so is its note.
    expect(paragraphs(speech, { translationsAs: 'under' })).toEqual(['Character: HANS', 'Dialogue: /♫ La la⏎♫ Lo lo/', 'Dialogue: ♫ La la⏎♫ Lo lo, in English', 'Dialogue: Ja.', 'Dialogue: /Yes./']);
    expect(paragraphs(speech, { translationsAs: 'only' })).toEqual(['Character: HANS', 'Dialogue: /♫ La la⏎♫ Lo lo, in English/', 'Dialogue: /Yes./']);
    expect(paragraphs(speech, { translationsAs: 'none' })).toEqual(['Character: HANS', 'Dialogue: /♫ La la/', 'Dialogue: /♫ Lo lo/', 'Dialogue: Ja.']);
  });

  it('gives no note to a translation that covers a spoken line and a sung one', () => {
    const src = script('HANS', 'Ja, ich singe.', '~La la', '[[tr: Yes, I sing. La la]]');
    expect(paragraphs(src, { translationsAs: 'dual' })).toEqual(['  Character: HANS', '  Dialogue: Ja, ich singe./⏎♫ La la/', '  Character: HANS', '  Dialogue: /Yes, I sing. La la/']);
  });

  it('outside a speech, writes what follows a mark typed inside a line without a second note', () => {
    const src = script('~Kein [[tr]]Mensch[[tr: human]] kann sie wissen', '~kein Jäger');
    expect(paragraphs(src, { translationsAs: 'under' })).toEqual(['Dialogue: /♫ Kein Mensch/⏎♫ human/⏎kann sie wissen⏎♫ kein Jäger/']);
    expect(paragraphs(src, { translationsAs: 'only' })).toEqual(['Dialogue: /♫ Kein human kann sie wissen⏎♫ kein Jäger/']);
    expect(paragraphs(src, { translationsAs: 'none' })).toEqual(['Dialogue: /♫ Kein Mensch kann sie wissen⏎♫ kein Jäger/']);
  });
});

describe('the note before lyrics: Final Draft and Fade In import', () => {
  it('takes the note out, and gives lyrics back as lyrics: outside a speech, and inside one', () => {
    for (const src of [script('A radio.', '', '~La la la', '~Lo lo'), script('HANS', '(singing)', '~La la la', '~Lo **lo**', '~**Li** _li_', 'Enough.'), script('HANS', '~La la', '', 'GRETA ^', '~Lo lo')]) {
      for (const result of back(src)) expect(result).toBe(src);
    }
  });

  it('gives a translated song back with its marks, the note taken out of the translation too', () => {
    const src = script('HANS', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]', 'Ja.', '[[tr: Yes.]]');
    for (const result of back(src)) expect(result).toBe(src);
  });

  it('reads the translation written in place of lyrics as lyrics: the page is the same', () => {
    const src = script('HANS', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]');
    for (const result of back(src, { translationsAs: 'only' })) {
      expect(result).toBe(script('HANS', '~La la', '~Lo lo, in English'));
      expect(pages(result)).toBe(pages(src, 'only'));
    }
  });

  it('keeps a note the writer typed, unless it is the symbol the page prints anyway', () => {
    // Another note than the symbol: the line comes back as typed.
    const typed = script('HANS', `~${EIGHTH_NOTE} La la`, `~${BEAMED_NOTES}Lo lo`, `~${BEAMED_NOTES}`);
    for (const result of back(typed)) expect(result).toBe(typed);
    // The symbol itself, typed with a space: taken out, and printed by the page as before.
    const same = script('HANS', `~${BEAMED_NOTES} La la`);
    for (const result of back(same)) {
      expect(result).toBe(script('HANS', '~La la'));
      expect(pages(result)).toBe(pages(same));
    }
  });

  it('takes out the symbol of the setting, and no other', () => {
    const src = script('HANS', '~La la');
    // Written with one note, read where the page prints the same one.
    for (const result of back(src, { lyricsSymbol: EIGHTH_NOTE })) expect(result).toBe(src);
    // Read where the page prints another, or none: the note stays, typed, and the page is as it was.
    for (const result of back(src, { lyricsSymbol: EIGHTH_NOTE }, BEAMED_NOTES)) expect(result).toBe(script('HANS', `~${EIGHTH_NOTE} La la`));
    for (const result of back(src, {}, '')) expect(result).toBe(script('HANS', `~${BEAMED_NOTES} La la`));
    // By default the symbol is the two beamed notes, as on the page.
    expect(fromFdx(toFdx(parse(src))).fountain).toBe(src);
  });

  it('without a symbol, lyrics inside a speech come back as dialogue in italics, as they always did', () => {
    for (const result of back(script('HANS', '~La la'), { lyricsSymbol: '' })) expect(result).toBe(script('HANS', '*La la*'));
    for (const result of back(script('~La la'), { lyricsSymbol: '' })) expect(result).toBe(script('~La la'));
  });

  it('leaves dialogue in italics that does not start with a note as dialogue', () => {
    const src = script('HANS', '*La la*', `Not sung ${BEAMED_NOTES}`, `${BEAMED_NOTES} Not in italics.`);
    for (const result of back(src)) expect(result).toBe(src);
  });

  it('reads a sung line written by another program: italics, a note first', () => {
    const fdx = (text: string): string =>
      `<?xml version="1.0" encoding="UTF-8"?><FinalDraft DocumentType="Script" Version="5"><Content><Paragraph Type="Character"><Text>HANS</Text></Paragraph><Paragraph Type="Dialogue">${text}</Paragraph></Content></FinalDraft>`;
    expect(fromFdx(fdx(`<Text Style="Italic">${EIGHTH_NOTE} La la la ${EIGHTH_NOTE}</Text>`)).fountain).toBe(script('HANS', `~${EIGHTH_NOTE} La la la ${EIGHTH_NOTE}`));
    expect(fromFdx(fdx(`<Text Style="Italic">${BEAMED_NOTES} La la</Text><Text> (he stops)</Text>`)).fountain).toBe(script('HANS', `*${BEAMED_NOTES} La la* (he stops)`));
    // Two lines in one paragraph, one sung and one spoken.
    expect(fromFdx(fdx(`<Text Style="Italic">${BEAMED_NOTES} La la\n</Text><Text>Enough.</Text>`)).fountain).toBe(script('HANS', '~La la', 'Enough.'));
  });
});
