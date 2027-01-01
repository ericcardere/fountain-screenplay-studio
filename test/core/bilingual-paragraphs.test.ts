/**
 * Bilingual scripts outside speeches: a quote in an action paragraph, a title on the screen,
 * a song. A mark translates what stands before it, an opening mark says where that starts
 * (see translation.ts, "Outside speeches").
 */

import { deflateSync } from 'node:zlib';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT_OPTIONS, hasTranslations, layout, paragraphParts, parse, scriptStats, toHtml, toPdf, translatedWords, translationMarks, type Element, type LayoutResult, type TranslationVersion } from '../../src/core';
import { buildBlocks } from '../../src/core/layout/blocks';
import { marksUnder } from '../../src/core/translation';
import { DEFAULT_PARAGRAPH_OPTIONS, paragraphsOf, type TranslationForm } from '../../src/core/export/paragraphs';
import { inlineText } from './helpers';
import { diagnostics } from './lint/helpers';
import { PdfReader } from './export/pdfReader';

const script = (...lines: string[]): string => lines.join('\n') + '\n';

/** The rows of the body as text: the kinds of their items, then the text with /italics/. Notes as {text}. */
function rowsOf(result: LayoutResult): string[] {
  const out: string[] = [];
  for (const page of result.pages) {
    for (const e of page.entries) {
      if (e.type === 'annotation') {
        if (e.annotation.kind === 'note') out.push(`{${e.annotation.text}}`);
        continue;
      }
      if (e.row.items.length === 0) continue;
      const kinds = e.row.items.map((it) => it.kind).join('+');
      out.push(`${kinds}|${e.row.items.map((it) => it.runs.map((r) => (r.italic && r.text ? `/${r.text}/` : r.text)).join('')).join(' | ')}`);
    }
  }
  return out;
}

const printed = (src: string, translations: TranslationVersion): string[] => rowsOf(layout(parse(src), { translations }));

/** The parts of the first paragraph: its own text as it is, a passage as (words => translation). */
function parts(src: string): string {
  const els = parse(src).elements;
  const el = els[0] as Extract<Element, { kind: 'action' | 'centered' | 'lyrics' }>;
  const cut = paragraphParts(el.content, marksUnder(el, els[1]));
  if (!cut) return '(no mark)';
  return cut.parts.map((p) => (p.kind === 'text' ? inlineText(p.content) : `(${inlineText(p.content)} => ${p.translation ? inlineText(p.translation) : ''})`)).join('');
}

describe('translations outside speeches: what a mark translates', () => {
  it('translates the words between an opening mark and the mark, wherever they are in the line', () => {
    expect(parts('The minister: [[tr]]"Nein."[[tr: "No."]]')).toBe('The minister: ("Nein." => "No.")');
    expect(parts('The minister: [[tr]]"Nein."[[tr: "No."]] He leaves.')).toBe('The minister: ("Nein." => "No.") He leaves.');
    expect(parts('[[tr]]Nein[[tr: No]], he says.')).toBe('(Nein => No), he says.');
    expect(parts('One [[tr]]eins[[tr: one]] and [[tr]]zwei[[tr: two]].')).toBe('One (eins => one) and (zwei => two).');
  });

  it('translates, without an opening mark, everything back to the previous mark or to the start of the paragraph', () => {
    expect(parts('!"WIR SCHAFFEN DAS."\n[[tr: "WE CAN DO THIS."]]')).toBe('("WIR SCHAFFEN DAS." => "WE CAN DO THIS.")');
    expect(parts('Erste Zeile.\nZweite Zeile. [[tr: Two lines.]]')).toBe('(Erste Zeile.⏎Zweite Zeile. => Two lines.)');
    expect(parts('Eins. [[tr: One.]]\nZwei. [[tr: Two.]]')).toBe('(Eins. => One.)⏎(Zwei. => Two.)');
    expect(parts('Eins.[[tr: One.]] Zwei.[[tr: Two.]]')).toBe('(Eins. => One.) (Zwei. => Two.)');
  });

  it('takes the mark on the same line or on the line below, and leaves no trace of it', () => {
    const below = 'The minister: [[tr]]*"Nein."*\n[[tr: "No."]]\nHe leaves.';
    const same = 'The minister: [[tr]]*"Nein."* [[tr: "No."]]\nHe leaves.';
    expect(parts(below)).toBe('The minister: (<i>"Nein."</i> => "No.")⏎He leaves.');
    expect(parts(same)).toBe(parts(below));
    // A line that holds only marks leaves no gap; spaces typed around the marks are not doubled.
    expect(printed(below, 'none')).toEqual(['action|The minister: /"Nein."/', 'action|He leaves.']);
    expect(printed('The minister: [[tr]] "Nein." [[tr: "No."]] He leaves.', 'none')).toEqual(['action|The minister: "Nein." He leaves.']);
    expect(printed('The minister:[[tr]] "Nein."[[tr: "No."]]', 'none')).toEqual(['action|The minister: "Nein."']);
    expect(printed('Der Satz [[tr: The sentence]], and on.', 'none')).toEqual(['action|Der Satz, and on.']);
    // A mark that starts a line, with words after it: they start the line.
    const after = 'The minister: [[tr]]"Nein."\n[[tr: "No."]] He leaves.';
    expect(printed(after, 'none')).toEqual(['action|The minister: "Nein."', 'action|He leaves.']);
    expect(printed(after, 'side')).toEqual(['action|The minister: "Nein."', 'translation|/"No."/', 'action|He leaves.']);
  });

  it('continues a translation with a second mark right after the first', () => {
    expect(parts('Zwei Zeilen.\n[[tr: First]]\n[[tr: second.]]\nNext.')).toBe('(Zwei Zeilen. => First⏎second.)⏎Next.');
    expect(parts('Zwei Zeilen. [[tr: First]] [[tr: second.]]')).toBe('(Zwei Zeilen. => First⏎second.)');
    expect(printed('Zwei Zeilen.\n[[tr: First]]\n[[tr: second.]]\nNext.', 'none')).toEqual(['action|Zwei Zeilen.', 'action|Next.']);
  });

  it('reads a translation of several lines, with its emphasis', () => {
    expect(parts('Lang. [[tr: Long,\n  and **bold**.]]')).toBe('(Lang. => Long,⏎and <b>bold</b>.)');
  });

  it('cuts through emphasis: the words keep theirs on both sides', () => {
    expect(parts('Text *kursiv [[tr]]mehr* danach[[tr: more after]] end')).toBe('Text <i>kursiv </i>(<i>mehr</i> danach => more after) end');
    expect(printed('Text *kursiv [[tr]]mehr* danach[[tr: more after]] end', 'none')).toEqual(['action|Text /kursiv mehr/ danach end']);
  });

  it('keeps ordinary notes as notes, wherever they stand', () => {
    const src = 'The minister[[who?]]: [[tr]]"Nein." [[check]][[tr: "No."]] He leaves.[[end]]';
    for (const version of ['none', 'side', 'only'] as const) {
      expect(printed(src, version).filter((r) => r.startsWith('{'))).toEqual(['{who?}', '{check}', '{end}']);
    }
    expect(printed(src, 'none')[0]).toBe('action|The minister: "Nein." He leaves.');
  });

  it('leaves a paragraph without marks alone', () => {
    expect(parts('He walks. [[a note]]')).toBe('(no mark)');
    expect(printed('He walks. [[a note]]', 'side')).toEqual(['action|He walks.', '{a note}']);
  });

  it('gives centred lines and lyrics the marks on the line under them', () => {
    expect(parts('> TITEL <\n[[tr: TITLE]]')).toBe('(TITEL => TITLE)');
    expect(parts('> TITEL [[tr: TITLE]] <')).toBe('(TITEL => TITLE)');
    expect(parts('> EINS <\n> ZWEI <\n[[tr: ONE]]\n[[tr: TWO]]')).toBe('(EINS⏎ZWEI => ONE⏎TWO)');
    expect(parts('~Ein Lied\n[[tr: A song]]')).toBe('(Ein Lied => A song)');
    expect(parts('~Ein Lied [[tr: A song]]\n~Zwei\n[[tr: Two]]')).toBe('(Ein Lied => A song)⏎(Zwei => Two)');
    // Not after a blank line, and not an ordinary note.
    expect(parts('> TITEL <\n\n[[tr: TITLE]]')).toBe('(no mark)');
    expect(parts('> TITEL <\n[[a note]]')).toBe('(no mark)');
    expect(printed('> TITEL <\n[[tr: TITLE]]\n\nAfter.', 'none')).toEqual(['centered|TITEL', 'action|After.']);
  });
});

describe('translations outside speeches: the three versions on the page', () => {
  const quote = script('On the television, the minister is drowning: [[tr]]*"Das ist nicht mein Problem."*', '[[tr: "That is not my problem."]]', 'He turns away.');

  it('prints the paragraph as if the marks were not there, without translations', () => {
    expect(printed(quote, 'none')).toEqual(printed(script('On the television, the minister is drowning: *"Das ist nicht mein Problem."*', 'He turns away.'), 'none'));
  });

  it('prints each translation under the words it translates, in italics, on the side version', () => {
    expect(printed(quote, 'side')).toEqual([
      'action|On the television, the minister is drowning: /"Das ist nicht/',
      'action|/mein Problem."/',
      'translation|/"That is not my problem."/',
      'action|He turns away.',
    ]);
  });

  it('prints each translation in place of the words it translates, in italics, the rest as it is', () => {
    expect(printed(quote, 'only')).toEqual(['action|On the television, the minister is drowning: /"That is not my/', 'action|/problem."/', 'action|He turns away.']);
  });

  it('goes on under the translation when the paragraph goes on, the closing punctuation staying with the words', () => {
    const src = 'A [[tr]]eins[[tr: one]] and [[tr]]"zwei"[[tr: "two"]], then more.';
    expect(printed(src, 'side')).toEqual(['action|A eins', 'translation|/one/', 'action|and "zwei",', 'translation|/"two"/', 'action|then more.']);
    expect(printed(src, 'only')).toEqual(['action|A /one/ and /"two"/, then more.']);
    expect(printed(src, 'none')).toEqual(['action|A eins and "zwei", then more.']);
  });

  it('starts the line under a translation with its words, a note typed between the two aside', () => {
    const src = 'A [[tr]]eins[[tr: one]] [[why?]] and more.';
    expect(printed(src, 'side')).toEqual(['action|A eins', 'translation|/one/', 'action|and more.', '{why?}']);
    expect(printed(src, 'none')).toEqual(printed('A eins [[why?]] and more.', 'none'));
  });

  it('prints a title on the screen and its translation', () => {
    const src = script('!"WIR SCHAFFEN DAS."', '[[tr: "WE CAN DO THIS."]]');
    expect(printed(src, 'side')).toEqual(['action|"WIR SCHAFFEN DAS."', 'translation|/"WE CAN DO THIS."/']);
    expect(printed(src, 'only')).toEqual(['action|/"WE CAN DO THIS."/']);
  });

  it('makes a stressed word of a translation upright, and keeps bold and underline', () => {
    const src = 'He says [[tr]]nein[[tr: *no*, **never** and _again_]].';
    const [row] = layout(parse(src), { translations: 'only' }).pages[0]!.entries.flatMap((e) => (e.type === 'row' && e.row.items.length ? [e.row.items[0]!.runs] : []));
    expect(row!.map((r) => `${r.text}${r.italic ? ' i' : ''}${r.bold ? ' b' : ''}${r.underline ? ' u' : ''}`)).toEqual(['He says no', ',  i', 'never i b', ' and  i', 'again i u', '.']);
  });

  it('keeps the indent of an indented line, and the lines of a translation', () => {
    const src = '   Eingerückt.\n[[tr: First]]\n[[tr: second line.]]\nNext.';
    expect(printed(src, 'side')).toEqual(['action|   Eingerückt.', 'translation|/First/', 'translation|/second line./', 'action|Next.']);
    expect(printed(src, 'only')).toEqual(['action|   /First/', 'action|/second line./', 'action|Next.']);
  });

  it('centres a translation under centred lines, and sets it in lyrics under lyrics', () => {
    const centred = layout(parse('> TITEL <\n[[tr: A LONGER TITLE]]\n'), { translations: 'side' }).pages[0]!.entries.flatMap((e) => (e.type === 'row' ? e.row.items : []));
    expect(centred.map((it) => [it.kind, it.runs.map((r) => r.text).join('')])).toEqual([
      ['centered', 'TITEL'],
      ['translation', 'A LONGER TITLE'],
    ]);
    // Both about the same centre column.
    const centre = (i: number): number => centred[i]!.col + centred[i]!.width / 2;
    expect(Math.abs(centre(0) - centre(1))).toBeLessThanOrEqual(1);
    expect(printed('> TITEL <\n[[tr: TITLE]]', 'only')).toEqual(['centered|/TITLE/']);
    const lyrics = '~Ein Lied [[tr: A song]]\n~Zwei\n[[tr: Two]]';
    // Lyrics are in italics: under them the translation is upright, or the two could not be told apart.
    // Every printed line of a song has the note of lyrics before it, the translation too.
    expect(printed(lyrics, 'side')).toEqual(['lyrics|♫ /Ein Lied/', 'translation|♫ A song', 'lyrics|♫ /Zwei/', 'translation|♫ Two']);
    // In their place it is the lyric, and a translation: in italics.
    expect(printed(lyrics, 'only')).toEqual(['lyrics|♫ /A song/', 'lyrics|♫ /Two/']);
    // A stressed word then is in italics under lyrics, and upright in their place.
    const stressed = '~Ein Lied [[tr: A *sad* song]]';
    expect(printed(stressed, 'side')).toEqual(['lyrics|♫ /Ein Lied/', 'translation|♫ A /sad/ song']);
    expect(printed(stressed, 'only')).toEqual(['lyrics|♫ /A /sad/ song/']);
    expect(printed(lyrics, 'none')).toEqual(['lyrics|♫ /Ein Lied/', 'lyrics|♫ /Zwei/']);
    const cols = (v: TranslationVersion): number[] => layout(parse(lyrics), { translations: v }).pages[0]!.entries.flatMap((e) => (e.type === 'row' ? e.row.items.map((it) => it.col) : []));
    expect(new Set(cols('side')).size).toBe(1);
  });

  it('places a translation in the source: its rows are those of the mark', () => {
    const items = layout(parse(quote), { translations: 'side' }).pages[0]!.entries.flatMap((e) => (e.type === 'row' ? e.row.items : []));
    const translation = items.find((it) => it.kind === 'translation')!;
    expect([translation.line, translation.endLine]).toEqual([1, 1]);
    expect(quote.slice(translation.runs[0]!.src, translation.runs[0]!.src + 5)).toBe('"That');
    // In its place, the words of the row still point at the mark.
    const only = layout(parse(quote), { translations: 'only' }).pages[0]!.entries.flatMap((e) => (e.type === 'row' ? e.row.items : []));
    const run = only[0]!.runs.find((r) => r.italic)!;
    expect(quote.slice(run.src, run.src + 5)).toBe('"That');
  });

  it('leaves a paragraph with a translated speech and a translated quote each to its own rule', () => {
    const src = script('He hears: [[tr]]"Achtung!"[[tr: "Watch out!"]]', '', 'HANS', 'Wo ist er?', '[[tr: Where is he?]]');
    expect(printed(src, 'side')).toEqual(['action|He hears: "Achtung!"', 'translation|/"Watch out!"/', 'character|HANS', 'dialogue+translation|Wo ist er? | /Where is he?/']);
  });
});

describe('translations outside speeches: generated paragraphs', () => {
  // A small generator with a fixed seed: the same paragraphs on every run.
  let seed = 20261216;
  const random = (): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 0x100000000;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const words = (pool: readonly string[], n: number): string => Array.from({ length: n }, () => pick(pool)).join(' ');
  const GERMAN = ['nicht', 'mein', 'Problem', 'heute', 'wir', 'schaffen', 'das', 'Zug', 'spät', 'immer'];
  const ENGLISH = ['not', 'my', 'problem', 'today', 'we', 'manage', 'that', 'train', 'late', 'always'];
  const NARRATION = ['the', 'minister', 'turns', 'to', 'camera', 'and', 'says', 'slowly', 'again'];

  interface Segment {
    readonly narration: string;
    readonly opener: boolean;
    readonly quote: string;
    readonly translation: string;
    /** Between the quote and its mark. */
    readonly gap: '' | ' ' | '\n';
    readonly tail: string;
    /** Between this segment and the next. */
    readonly join: ' ' | '\n';
  }

  function paragraph(): Segment[] {
    const out: Segment[] = [];
    const n = 1 + Math.floor(random() * 3);
    for (let i = 0; i < n; i++) {
      const prev = out[i - 1];
      // Without an opening mark everything back to the previous mark is translated: kept to
      // where that is the narration and the quote of this segment.
      const opener = prev && prev.tail !== '' ? true : random() < 0.7;
      const narration = random() < 0.7 ? `The ${words(NARRATION, 2 + Math.floor(random() * 6))}: ` : '';
      const quote = `"${words(GERMAN, 1 + Math.floor(random() * 9))}."`;
      const gap = pick(['', ' ', '\n'] as const);
      const tail = gap === '\n' ? pick(['', '\nThen nothing.']) : pick(['', '.', `, and ${words(NARRATION, 3)}.`, ` Then ${words(NARRATION, 2)}.`, '\nThen nothing.']);
      out.push({ narration, opener, quote: random() < 0.5 ? `*${quote}*` : quote, translation: `"${words(ENGLISH, 1 + Math.floor(random() * 9))}."`, gap, tail, join: gap === '\n' && tail === '' ? '\n' : pick([' ', '\n'] as const) });
    }
    return out;
  }

  const joined = (segments: readonly Segment[], text: (s: Segment) => string): string => segments.map((s, i) => text(s) + (i < segments.length - 1 ? s.join : '')).join('') + '\n';
  const marked = (segments: readonly Segment[]): string => joined(segments, (s) => `${s.narration}${s.opener ? '[[tr]]' : ''}${s.quote}${s.gap}[[tr: ${s.translation}]]${s.tail}`);
  /** The paragraph typed without marks. */
  const spoken = (segments: readonly Segment[]): string => joined(segments, (s) => `${s.narration}${s.quote}${s.tail}`);
  /** The paragraph typed with each translation in place of what it translates. */
  const translated = (segments: readonly Segment[]): string => joined(segments, (s) => `${s.opener ? s.narration : ''}*${s.translation}*${s.tail}`);
  /** The paragraph typed with each translation on a line under what it translates. */
  function underneath(segments: readonly Segment[]): string {
    const NEW_LINE = '\u0001';
    const text = joined(segments, (s) => {
      const closing = /^[.,]/.exec(s.tail)?.[0] ?? '';
      return `${s.narration}${s.quote}${closing}\n*${s.translation}*\n${NEW_LINE}${s.tail.slice(closing.length)}`;
    });
    // What follows a translation starts a new line: its spaces go, or the line break typed there.
    return text.replace(new RegExp(`${NEW_LINE}[ ]*\\n?`, 'g'), '').replace(/\n+$/, '\n');
  }
  /** Rows as placed text: column, words and italics, whatever the kind of the item. */
  const placed = (src: string, translations: TranslationVersion): string[] =>
    layout(parse(src), { translations }).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' && e.row.items.length ? [e.row.items.map((it) => `${it.col}:${it.runs.map((r) => (r.italic && r.text ? `/${r.text}/` : r.text)).join('')}`).join(' ')] : [])));
  /** Runs of the same style side by side are one run. */
  const merged = (rows: string[]): string[] => rows.map((r) => r.replace(/\/\//g, ''));

  it('prints each version like the paragraph typed that way by hand', () => {
    for (let i = 0; i < 400; i++) {
      const segments = paragraph();
      const src = marked(segments);
      expect(merged(placed(src, 'none')), src).toEqual(merged(placed(spoken(segments), 'none')));
      expect(merged(placed(src, 'only')), src).toEqual(merged(placed(translated(segments), 'none')));
      expect(merged(placed(src, 'side')), src).toEqual(merged(placed(underneath(segments), 'none')));
    }
  });

  it('is written to Final Draft and Fade In like the paragraph typed that way by hand, in every form', () => {
    /** The paragraphs of the export: their words with /italics/, a line break as ⏎ (spaces have no style). */
    const exported = (src: string, translationsAs: TranslationForm): string[] =>
      paragraphsOf(parse(src), { ...DEFAULT_PARAGRAPH_OPTIONS, translationsAs }).map((p) => {
        let out = '';
        let italic = false;
        for (const r of p.runs) {
          for (const ch of r.text) {
            if (/\s/.test(ch)) {
              out += ch === '\n' ? '⏎' : ch;
              continue;
            }
            if (r.style.includes('Italic') !== italic) {
              italic = !italic;
              out += '/';
            }
            out += ch;
          }
        }
        return `${p.type}: ${out}${italic ? '/' : ''} {${p.notes.join('|')}}`;
      });
    for (let i = 0; i < 400; i++) {
      const segments = paragraph();
      const src = marked(segments);
      expect(exported(src, 'none'), src).toEqual(exported(spoken(segments), 'none'));
      expect(exported(src, 'only'), src).toEqual(exported(translated(segments), 'none'));
      // No second column outside a speech: both forms of "on the side" put the translation underneath.
      expect(exported(src, 'under'), src).toEqual(exported(underneath(segments), 'none'));
      expect(exported(src, 'dual'), src).toEqual(exported(src, 'under'));
    }
  });

  it('loses no letter of the paragraph, and prints every translation once', () => {
    const letters = (rows: string[]): string => rows.join('').replace(/^\d+:/gm, '').replace(/[\s/]|\d+:/g, '');
    for (let i = 0; i < 200; i++) {
      const segments = paragraph();
      const src = marked(segments);
      const own = segments.map((s) => `${s.narration}${s.quote}${s.tail}`).join('').replace(/[\s*]/g, '');
      const all = segments.map((s) => `${s.narration}${s.quote}${/^[.,]/.exec(s.tail)?.[0] ?? ''}${s.translation}${s.tail.replace(/^[.,]/, '')}`).join('').replace(/[\s*]/g, '');
      expect(letters(placed(src, 'none')), src).toBe(own);
      expect(letters(placed(src, 'side')), src).toBe(all);
    }
  });
});

/** The fountain.io samples (`npm run samples`) and the private scripts, when they are there. */
function corpus(): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const dir of ['test/fixtures/samples', 'test/core/__snapshots__/private']) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.fountain')) out.push({ name: dir.includes('private') ? `private script ${out.length}` : f, text: readFileSync(join(dir, f), 'utf8').replace(/\r\n?/g, '\n') });
  }
  return out;
}

describe.skipIf(!corpus().length)('translations outside speeches: real scripts', () => {
  /**
   * Every action paragraph of a script translated whole: a mark under it, and the same
   * script typed by hand with the translation under the paragraph, or in its place.
   */
  function translatedWhole(text: string): { marked: string; under: string; instead: string; count: number } {
    const lines = text.split('\n');
    const versions = { marked: [...lines], under: [...lines], instead: [...lines] };
    const actions = parse(text).elements.filter((el) => el.kind === 'action');
    let count = 0;
    // From the end, so that the lines above keep their numbers.
    for (const el of actions.reverse()) {
      const first = el.range.start.line;
      const last = el.range.end.line;
      const own = lines.slice(first, last + 1);
      // Paragraphs of plain words followed by a blank line: nothing else can be read otherwise.
      // (A line in capitals with a line under it is a name and its speech: it needs "!".)
      if (lines[last + 1]?.trim() || !own.every((l) => /^[A-Za-z][\w ,.'-]*$/.test(l) && /[a-z]/.test(l))) continue;
      count++;
      const translation = `Translated paragraph ${count}.`;
      versions.marked.splice(last + 1, 0, `[[tr: ${translation}]]`);
      versions.under.splice(last + 1, 0, `*${translation}*`);
      versions.instead.splice(first, last - first + 1, `*${translation}*`);
    }
    return { marked: versions.marked.join('\n'), under: versions.under.join('\n'), instead: versions.instead.join('\n'), count };
  }

  /** Pages as placed text: column, words and italics of each row, blank rows included. */
  const pagesOf = (src: string, translations: TranslationVersion): string[][] =>
    layout(parse(src), { translations }).pages.map((p) =>
      p.entries.flatMap((e) => (e.type === 'row' ? [e.row.items.map((it) => `${it.col}:${it.runs.map((r) => (r.italic && r.text ? `/${r.text}/` : r.text)).join('')}`).join(' ').replace(/\/\//g, '')] : [])),
    );

  for (const { name, text } of corpus()) {
    it(`${name}: every action paragraph translated prints like the script typed that way`, () => {
      const { marked, under, instead, count } = translatedWhole(text);
      expect(count).toBeGreaterThan(0);
      expect(pagesOf(marked, 'none')).toEqual(pagesOf(text, 'none'));
      expect(pagesOf(marked, 'only')).toEqual(pagesOf(instead, 'none'));
      // Under the paragraph the two differ only where a page ends: a translation is not
      // parted from its paragraph, a line typed by hand may be.
      expect(pagesOf(marked, 'side').flat().filter((r) => r)).toEqual(pagesOf(under, 'none').flat().filter((r) => r));
      // What is measured is the script as it is spoken.
      expect(scriptStats(parse(marked), {}).pages).toBe(scriptStats(parse(text), {}).pages);
    });
  }
});

describe('translations outside speeches: pages', () => {
  it('does not cut a page between the words and their translation, nor inside the translation', () => {
    const blocks = buildBlocks(parse('Narration one. Narration two: [[tr]]"Eins. Zwei. Drei."[[tr: "One. Two. Three. Four. Five. Six. Seven. Eight. Nine. Ten. Eleven. Twelve. Thirteen. Fourteen. Fifteen. Sixteen. Seventeen."]] And the rest.'), { ...DEFAULT_LAYOUT_OPTIONS, translations: 'side' }).blocks;
    const lines = blocks[0]!.lines;
    const kinds = lines.map((l) => l.items[0]!.kind);
    expect(kinds.join(' ')).toMatch(/^action( action)* translation translation( translation)* action$/);
    // After the words: no. Inside the translation: no, though it has sentences. After its last row: yes.
    lines.forEach((l, i) => {
      if (kinds[i + 1] === 'translation') expect(l.sentenceEnd, `row ${i}`).toBe(false);
      else if (kinds[i] === 'translation') expect(l.sentenceEnd, `row ${i}`).toBe(true);
    });
    expect(lines[0]!.sentenceEnd).toBe(kinds[1] !== 'translation');
  });

  it('moves the end of a paragraph to the next page with its translation', () => {
    const filler = Array.from({ length: 24 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
    const tail = 'First sentence of the paragraph, long enough to fill a whole row of the page here. Second one, and then the quote: [[tr]]"Das ist nicht mein Problem, sagt der Minister."[[tr: "That is not my problem, says the minister, and he says it twice over to be sure."]]';
    for (const lead of [0, 1, 2, 3, 4, 5, 6]) {
      const src = `${filler}\n\n${Array.from({ length: lead }, (_, i) => `Extra ${i}.`).join('\n\n')}\n\n${tail}\n`;
      const pages = layout(parse(src), { translations: 'side' }).pages.map((p) => p.entries.flatMap((e) => (e.type === 'row' && e.row.items.length ? [e.row.items[0]!] : [])));
      for (const page of pages) {
        const last = page[page.length - 1]!;
        const first = page[0]!;
        // No page starts with a translation, nor with the second row of one.
        expect(first.kind, `lead ${lead}`).not.toBe('translation');
        if (last.kind === 'translation') expect(last.runs.map((r) => r.text).join('').trimEnd().endsWith('."'), `lead ${lead}`).toBe(true);
      }
    }
  });

  it('counts the same pages, words and speeches with and without marks in action', () => {
    const body = (mark: boolean): string =>
      script('INT. BAHNHOF - NACHT', '', `He hears: ${mark ? '[[tr]]' : ''}"Achtung!"${mark ? '[[tr: "Watch out!"]]' : ''}`, '', 'HANS', 'Wo ist er?', '', '> ENDE <', ...(mark ? ['[[tr: THE END]]'] : []));
    const a = scriptStats(parse(body(true)), {});
    const b = scriptStats(parse(body(false)), {});
    expect(a.pages).toBe(b.pages);
    expect(a.scenes.map((s) => [s.dialogueWords, s.eighths])).toEqual(b.scenes.map((s) => [s.dialogueWords, s.eighths]));
  });
});

describe('translations outside speeches: the whole script', () => {
  const src = script('INT. BAHNHOF - NACHT', '', 'He hears: [[tr]]*"Achtung!"*', '[[tr: "Watch out!"]]', '', '> ENDE <', '[[tr: THE END]]', '', '~La la', '[[tr: La la]]', '', 'HANS', 'Wo ist er? [[tr]]', '[[tr: Where is he?]]');

  it('lists every mark, the opening ones and those under centred lines and lyrics included', () => {
    expect(translationMarks(parse(src)).map((n) => `${n.range.start.line}:${n.text}`)).toEqual(['2:tr', '3:tr: "Watch out!"', '6:tr: THE END', '9:tr: La la', '13:tr: Where is he?']);
  });

  it('says where the translated words stand, emphasis marks included, outside speeches', () => {
    expect(translatedWords(parse(src)).map((r) => src.slice(r.start.offset, r.end.offset))).toEqual(['*"Achtung!"*', 'ENDE', 'La la']);
    const cut = 'Text *kursiv [[tr]]mehr* danach[[tr: more after]] end';
    expect(translatedWords(parse(cut)).map((r) => cut.slice(r.start.offset, r.end.offset))).toEqual(['mehr* danach']);
    // Nothing for an empty mark: nothing is replaced.
    expect(translatedWords(parse('Eins. [[tr:]]'))).toEqual([]);
  });

  it('says a script has translations when only its action has', () => {
    expect(hasTranslations(parse('He hears: [[tr]]"Achtung!"[[tr: "Watch out!"]]\n'))).toBe(true);
    expect(hasTranslations(parse('> ENDE <\n[[tr: THE END]]\n'))).toBe(true);
    expect(hasTranslations(parse('He hears: [[tr]]"Achtung!"[[tr:]]\n'))).toBe(false);
    expect(hasTranslations(parse('He hears: [[tr]]"Achtung!"\n'))).toBe(false);
  });
});

describe('lint: translation-mark, outside speeches', () => {
  const messages = (source: string): string[] => diagnostics(source, 'translation-mark').map((d) => `${d.range.start.line}:${d.range.start.character} ${d.message.split(/[:(]/)[0]!.trim()}`);

  it('accepts marks that translate something in action, centred lines and lyrics', () => {
    expect(messages(script('He hears: [[tr]]"Achtung!"[[tr: "Watch out!"]]', '', '!"TITEL"', '[[tr: "TITLE"]]', '', '> ENDE <', '[[tr: THE END]]', '', '~La la [[tr: La la]]'))).toEqual([]);
  });

  it('reports an opening mark with no translation after it, or followed by another one', () => {
    expect(messages(script('He hears [[tr]]"Achtung!" and leaves.'))).toEqual(['0:9 This opening mark has no translation after it in its paragraph, or another opening mark comes first']);
    expect(messages(script('A [[tr]]b [[tr]]c[[tr: C]]'))).toEqual(['0:2 This opening mark has no translation after it in its paragraph, or another opening mark comes first']);
    // The paragraph ends at the blank line.
    expect(messages(script('He hears [[tr]]"Achtung!"', '', 'More. [[tr: "Watch out!"]]')).map((m) => m.slice(0, 4))).toEqual(['0:9 ']);
  });

  it('reports a translation with nothing before it', () => {
    expect(messages(script('[[tr: first]] thing.'))).toEqual(['0:0 This translation has nothing before it to translate']);
    expect(messages(script('Eins. [[tr]][[tr: nothing]] zwei.'))).toEqual(['0:12 This translation has nothing before it to translate']);
  });

  it('reports an empty mark, and an opening mark where it means nothing', () => {
    expect(messages(script('Eins. [[tr:]]'))).toEqual(['0:6 This translation mark is empty.']);
    expect(messages(script('HANS', 'Wo [[tr]]ist er?', '[[tr: Where is he?]]'))).toEqual(['1:3 An opening mark']);
    expect(messages(script('INT. ZUG - TAG [[tr]]', '', 'He sits.'))).toEqual(['0:15 An opening mark']);
  });

  it('prints nothing for a mark that does nothing, and leaves no gap for one alone on its line', () => {
    expect(printed(script('Eins.', '[[tr]]', 'Zwei.'), 'side')).toEqual(['action|Eins.', 'action|Zwei.']);
    expect(printed(script('Eins. [[tr]][[tr: nothing]]'), 'side')).toEqual(['action|Eins.']);
  });

  it('says it in French', () => {
    const [d] = diagnostics(script('[[tr: first]] thing.'), 'translation-mark', { locale: 'fr' });
    expect(d?.message).toBe("Cette traduction n'a rien à traduire avant elle : elle n'est jamais imprimée.");
  });
});

describe('translations outside speeches: PDF and HTML', () => {
  const font = (style: string): Uint8Array => new Uint8Array(readFileSync(`media/fonts/CourierPrime-${style}.ttf`));
  const fonts = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
  const src = script('He hears: [[tr]]"Achtung!"[[tr: "Watch out!"]]', '', '> ENDE <', '[[tr: THE END]]');
  const pdfText = (translations: TranslationVersion): string => {
    const r = toPdf(parse(src), { fonts, compress: (d) => new Uint8Array(deflateSync(d)) }, { translations });
    return new PdfReader(r.bytes).pages()[0]!.texts.map((t) => t.text).join('|');
  };

  it('writes the version asked for in the PDF', () => {
    expect(pdfText('none')).toBe('He hears: "Achtung!"|ENDE');
    expect(pdfText('side')).toBe('He hears: "Achtung!"|"Watch out!"|ENDE|THE END');
    expect(pdfText('only')).toBe('He hears: |"Watch out!"|THE END');
  });

  it('writes the version asked for in the HTML page', () => {
    const html = (translations: TranslationVersion): string => toHtml(parse(src), fonts, { translations }).html.replace(/<style[\s\S]*?<\/style>/g, '');
    expect(html('none')).not.toContain('Watch out!');
    expect(html('side')).toMatch(/Achtung![\s\S]*<span class="i">&quot;Watch out!&quot;<\/span>[\s\S]*ENDE[\s\S]*<span class="i">THE END<\/span>/);
    expect(html('only')).not.toContain('Achtung');
    expect(html('only')).toContain('<span class="i">THE END</span>');
  });
});
