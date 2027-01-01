import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT_OPTIONS,
  fromFadeIn,
  fromFdx,
  hasTranslations,
  layout,
  layoutToText,
  misplacedMarks,
  pageStarts,
  parse,
  scriptLength,
  scriptStats,
  sidesOf,
  speechParts,
  toFadeIn,
  toFdx,
  translationMarks,
  translationValue,
  type DialogueBlock,
  type Inline,
  type Note,
  type Script,
} from '../../src/core';
import { buildBlocks } from '../../src/core/layout/blocks';
import { DEFAULT_PARAGRAPH_OPTIONS, paragraphsOf, type Para } from '../../src/core/export/paragraphs';
import { inlineText } from './helpers';
import { at, diagnostics } from './lint/helpers';

const script = (...lines: string[]): string => lines.join('\n') + '\n';

function speech(src: string, index = 0): DialogueBlock {
  const blocks = parse(src).elements.flatMap((e) => (e.kind === 'dialogueBlock' ? [e] : e.kind === 'dualDialogue' ? [e.left, e.right] : []));
  const block = blocks[index];
  if (!block) throw new Error(`no speech #${index}`);
  return block;
}

/** "spoken ⏎ spoken => translation" for each passage, "(…)" for each parenthetical. */
function parts(src: string, index = 0): string[] {
  return speechParts(speech(src, index)).parts.map((p) =>
    p.kind === 'parenthetical' ? inlineText(p.node.content) : `${p.lines.map((l) => (l.kind === 'lyrics' ? '~' : '') + inlineText(l.content)).join(' ⏎ ')} => ${p.translation ? inlineText(p.translation) : '—'}`,
  );
}

function notesIn(nodes: readonly Inline[], out: Note[] = []): Note[] {
  for (const n of nodes) {
    if (n.kind === 'note') out.push(n);
    else if (n.kind === 'emphasis') notesIn(n.children, out);
  }
  return out;
}

const firstMark = (src: string): Note => {
  const mark = translationMarks(parse(src))[0];
  if (!mark) throw new Error('no mark');
  return mark;
};

const pages = (s: Script | string, options = {}): string => layoutToText(layout(typeof s === 'string' ? parse(s) : s, options));

describe('translation marks: reading', () => {
  it('knows a mark by its first word, whatever the case and the spaces', () => {
    expect(translationValue('tr: Where is he?')).toBe('Where is he?');
    expect(translationValue('TR:Where is he?')).toBe('Where is he?');
    expect(translationValue('  Translation :  Where is he?  ')).toBe('Where is he?');
    expect(translationValue('traduction: Où est-il ?')).toBe('Où est-il ?');
    expect(translationValue('tr:')).toBe('');
  });

  it('leaves every other note alone', () => {
    for (const note of ['trad: x', 'translate: x', 'try: x', 'a tr: x', 'tr x', 'font: Arial 12', 'Where is he?']) expect(translationValue(note), note).toBeNull();
    const src = script('HANS', 'Wo ist er? [[check the German]]');
    expect(translationMarks(parse(src))).toEqual([]);
    expect(notesIn(speech(src).children[0]!.content)[0]!.translation).toBeUndefined();
  });

  it('reads the translation like a line of dialogue: emphasis, escapes', () => {
    expect(inlineText(firstMark(script('HANS', 'Wo?', '[[tr: *Where* is **he**, _now_? \\*]]')).translation!)).toBe('<i>Where</i> is <b>he</b>, <u>now</u>? *');
  });

  it('keeps the lines of a mark that runs over several lines, each trimmed', () => {
    const mark = firstMark(script('HANS', 'Wo ist er?', '[[tr: Where', '   is he?  ', ']]', 'Hier.'));
    expect(inlineText(mark.translation!)).toBe('Where⏎is he?');
    expect(mark.text).toBe('tr: Where\n   is he?  \n');
  });

  it('gives an empty translation for an empty mark', () => {
    expect(firstMark(script('HANS', 'Wo?', '[[tr:   ]]')).translation).toEqual([]);
  });

  it('places every piece of the translation exactly in the source, CRLF and boneyard included', () => {
    const src = ['HANS', 'Wo /* cut */ist er?', '[[ tr :  *Where* is', '  he, **now**?]]', ''].join('\r\n');
    const visit = (nodes: readonly Inline[]): void => {
      for (const n of nodes) {
        if (n.kind === 'text') expect(src.slice(n.range.start.offset, n.range.end.offset)).toBe(n.value);
        else if (n.kind === 'emphasis') visit(n.children);
        else if (n.kind === 'lineBreak') expect(src.slice(n.range.start.offset, n.range.end.offset)).toBe('\r\n  ');
      }
    };
    const mark = firstMark(src);
    expect(inlineText(mark.translation!)).toBe('<i>Where</i> is⏎he, <b>now</b>?');
    visit(mark.translation!);
    expect(mark.translation![0]!.range.start.line).toBe(2);
  });

  it('reports emphasis left open inside a translation', () => {
    expect(at(script('HANS', 'Wo?', '[[tr: *Where is he?]]'), 'unclosed-emphasis')).toEqual(['2:6-7']);
  });

  it('still reports a mark left open, like any note', () => {
    expect(at(script('HANS', 'Wo?', '[[tr: Where'), 'unclosed-note')).toEqual(['2:0-2']);
  });
});

describe('translation marks: passages of a speech', () => {
  it('translates the lines just above the mark, on a line of its own or at the end of the last line', () => {
    const src = script('HANS', '(in German)', 'Wo ist er?', '[[tr: Where is he?]]', '(beat)', 'Ich habe dich was gefragt. [[tr: I asked you a question.]]');
    expect(parts(src)).toEqual(['(in German)', 'Wo ist er? => Where is he?', '(beat)', 'Ich habe dich was gefragt. => I asked you a question.']);
  });

  it('cuts a long speech at each mark, and leaves the end untranslated when no mark follows', () => {
    expect(parts(script('HANS', 'Eins.', 'Zwei.', '[[tr: One. Two.]]', 'Drei.', '[[tr: Three.]]', 'Four, in English.'))).toEqual(['Eins. ⏎ Zwei. => One. Two.', 'Drei. => Three.', 'Four, in English. => —']);
  });

  it('never translates across a parenthetical', () => {
    expect(parts(script('HANS', 'Eins.', '(beat)', 'Zwei.', '[[tr: Two.]]'))).toEqual(['Eins. => —', '(beat)', 'Zwei. => Two.']);
  });

  it('takes a second mark in a row as the rest of the first, on a new line', () => {
    expect(parts(script('HANS', 'Eins.', '[[tr: One.]]', '[[tr: And more.]]', 'Zwei.'))).toEqual(['Eins. => One.⏎And more.', 'Zwei. => —']);
    expect(parts(script('HANS', 'Eins. [[tr: One.]] [[tr: And more.]]'))).toEqual(['Eins. => One.⏎And more.']);
  });

  it('counts a mark in the middle of a line as closing that line', () => {
    expect(parts(script('HANS', 'Eins [[tr: One two.]] zwei.', 'Drei.'))).toEqual(['Eins zwei. => One two.', 'Drei. => —']);
    expect(parts(script('HANS', 'Eins[[tr: One two.]] zwei.'))).toEqual(['Eins zwei. => One two.']);
    expect(parts(script('HANS', '*Eins [[tr: One two.]] zwei.*'))).toEqual(['<i>Eins zwei.</i> => One two.']);
  });

  it('translates lyrics inside a speech', () => {
    expect(parts(script('HANS', '~La la', '[[tr: La la in English]]', '~Lo lo [[tr: Lo lo in English]]'))).toEqual(['~La la => La la in English', '~Lo lo => Lo lo in English']);
  });

  it('lets an empty mark close a passage without translating it', () => {
    const src = script('HANS', 'Eins.', '[[tr:]]', 'Zwei.', '[[tr: Two.]]');
    expect(parts(src)).toEqual(['Eins. => —', 'Zwei. => Two.']);
    expect(speechParts(speech(src)).parts[0]).toMatchObject({ kind: 'passage', translation: null, marks: [{ text: 'tr:' }] });
  });

  it('sets aside a mark with no line above it: after the name, after a parenthetical, inside a parenthetical', () => {
    const src = script('HANS', '[[tr: lost 1]]', 'Eins.', '(beat)', '[[tr: lost 2]]', 'Zwei.', '(sighs [[tr: lost 3]])', 'Drei.');
    expect(parts(src)).toEqual(['Eins. => —', '(beat)', 'Zwei. => —', '(sighs [[tr: lost 3]])', 'Drei. => —']);
    expect(speechParts(speech(src)).stray.map((n) => n.text)).toEqual(['tr: lost 1', 'tr: lost 2', 'tr: lost 3']);
  });

  it('keeps ordinary notes where they are, and lists them', () => {
    const src = script('HANS', 'Eins. [[slower]]', '[[a thought]]', 'Zwei.', '[[tr: One. Two.]]');
    expect(parts(src)).toEqual(['Eins. [[slower]] ⏎ Zwei. => One. Two.']);
    expect(speechParts(speech(src)).notes.map((n) => n.text)).toEqual(['slower', 'a thought']);
  });

  it('keeps a line left empty on purpose (two spaces) as a spoken line', () => {
    expect(parts(script('HANS', 'Eins.', '  ', 'Zwei.', '[[tr: One. Two.]]'))).toEqual(['Eins. ⏎  ⏎ Zwei. => One. Two.']);
  });

  it('works on both sides of a dual dialogue', () => {
    const src = script('HANS', 'Eins. [[tr: One.]]', '', 'GRETA ^', 'Zwei.', '[[tr: Two.]]');
    expect(parts(src, 0)).toEqual(['Eins. => One.']);
    expect(parts(src, 1)).toEqual(['Zwei. => Two.']);
  });

  it('gives each spoken line its source line, after a mark over several lines too', () => {
    const src = script('HANS', 'Eins.', '[[tr: One', 'and more]]', 'Zwei.', '  ', 'Drei.');
    expect(speechParts(speech(src)).parts.flatMap((p) => (p.kind === 'passage' ? p.lines.map((l) => l.line) : []))).toEqual([1, 4, 5, 6]);
  });

  it('says whether a script has a translation that prints', () => {
    expect(hasTranslations(parse(script('HANS', 'Eins.', '[[tr: One.]]')))).toBe(true);
    expect(hasTranslations(parse(script('HANS', 'Eins.', '[[tr:]]')))).toBe(false);
    expect(hasTranslations(parse(script('HANS', '[[tr: lost]]', 'Eins.')))).toBe(false);
    // Outside a speech too (bilingual-paragraphs.test.ts), but not where a mark means nothing.
    expect(hasTranslations(parse(script('He walks. [[tr: He walks.]]')))).toBe(true);
    expect(hasTranslations(parse(script('INT. BAHNHOF - NACHT [[tr: lost]]', '', 'He walks.')))).toBe(false);
    expect(hasTranslations(parse(script('He walks.', '', '[[tr: lost]]')))).toBe(false);
    expect(hasTranslations(parse(script('HANS', 'Eins. [[a note]]')))).toBe(false);
  });
});

describe('translation marks: nothing printed', () => {
  const marked = script(
    'INT. STATION - NIGHT',
    '',
    'HANS',
    '(in German)',
    'Wo ist er?',
    '[[tr: Where is he?]]',
    '(beat)',
    'Ich habe dich was gefragt. [[tr: I asked you a question.]]',
    '[[tr: Twice.]]',
    '',
    'MARIE',
    '[[tr: lost]]',
    "I don't speak German.",
    '',
    'HANS',
    '~La la',
    '[[tr: La la]]',
    '',
    'GRETA ^',
    'Nein. [[tr: No.]]',
  );
  const bare = script(
    'INT. STATION - NIGHT',
    '',
    'HANS',
    '(in German)',
    'Wo ist er?',
    '(beat)',
    'Ich habe dich was gefragt.',
    '',
    'MARIE',
    "I don't speak German.",
    '',
    'HANS',
    '~La la',
    '',
    'GRETA ^',
    'Nein.',
  );

  it('prints a script with marks exactly like the same script without them', () => {
    expect(pages(marked)).toBe(pages(bare));
    expect(pages(marked, { paper: 'letter' })).toBe(pages(bare, { paper: 'letter' }));
  });

  it('does not show marks as notes, and does not print them with the notes', () => {
    expect(pages(marked)).not.toContain('[[');
    expect(pages(marked, { printNotes: true })).toBe(pages(bare, { printNotes: true }));
    expect(pages(marked, { printNotes: true })).not.toMatch(/Where is he|lost|Twice|La la\n.*La la/);
  });

  it('leaves no empty line for an ordinary note alone on its line inside a speech, and still shows the note', () => {
    const text = pages(script('HANS', 'Eins.', '[[a thought]]', 'Zwei.'));
    expect(text).toContain('Eins.\n                            Zwei.\n» [[a thought]]');
  });

  it('prints a note in its place when notes are printed, without a gap in the speech', () => {
    const text = pages(script('HANS', 'Eins.', '[[a thought]]', 'Zwei.', '', 'He leaves.'), { printNotes: true });
    expect(text).toContain('Eins.\n                            Zwei.\n\n               a thought\n\n               He leaves.');
  });

  it('still prints a line left empty on purpose', () => {
    expect(pages(script('HANS', 'Eins.', '  ', 'Zwei.'))).toContain('Eins.\n\n                            Zwei.');
  });

  it('prints the name alone when nothing of the speech is spoken', () => {
    const r = layout(parse(script('HANS', '[[tr: lost]]', '', 'He leaves.')));
    expect(layoutToText(r)).toContain('HANS\n\n               He leaves.');
  });

  it('keeps a mark where it means nothing as the ordinary note it is', () => {
    expect(pages(script('He walks.', '', '[[tr: lost]]'))).toContain('» [[tr: lost]]');
    expect(pages(script('INT. BAHNHOF - NACHT [[tr: lost]]', '', 'He walks.'))).toContain('» [[tr: lost]]');
  });

  it('counts the same words, pages and speeches with and without marks', () => {
    const a = scriptStats(parse(marked), {});
    const b = scriptStats(parse(bare), {});
    expect(a.scenes.map((s) => s.dialogueWords)).toEqual(b.scenes.map((s) => s.dialogueWords));
    expect(a.pages).toBe(b.pages);
    const cast = (s: typeof a): string => JSON.stringify(s.characters).replace(/"line":\d+/g, '');
    expect(cast(a)).toBe(cast(b));
  });

  it('exports to Final Draft without translations the same paragraphs with and without marks, and no mark as a note', () => {
    const body = (src: string): string => toFdx(parse(src), { notes: 'note', translationsAs: 'none' }).split('<TitlePage>')[0]!;
    expect(body(marked)).toBe(body(bare));
    const fdx = toFdx(parse(script('HANS', 'Eins.', '[[a thought]]', 'Zwei.', '[[tr: One. Two.]]')), { notes: 'note', translationsAs: 'none' });
    expect(fdx).toContain('<Text>Eins.\nZwei.</Text>');
    expect(fdx).toContain('<Text>a thought</Text>');
    expect(fdx).not.toContain('One. Two.');
  });
});

describe('translation marks: a script we have, with a mark under every line of dialogue', () => {
  function corpus(): { name: string; text: string }[] {
    const files = ['examples/demo.fountain'];
    for (const dir of ['test/fixtures/samples', 'test/core/__snapshots__/private']) {
      if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => f.endsWith('.fountain'))) files.push(join(dir, f));
    }
    return files.map((f, i) => ({ name: f.includes('private') ? `private script ${i}` : f, text: readFileSync(f, 'utf8') }));
  }

  /** Adds a mark to every dialogue and lyrics line group: in turn on a line of its own, at the end of the line, over two lines. */
  function withMarks(src: string): { text: string; count: number } {
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const ends: number[] = [];
    for (const el of parse(src).elements) {
      const blocks = el.kind === 'dialogueBlock' ? [el] : el.kind === 'dualDialogue' ? [el.left, el.right] : [];
      for (const b of blocks) for (const c of b.children) if (c.kind !== 'parenthetical') ends.push(c.range.end.offset);
    }
    let out = '';
    let last = 0;
    ends.forEach((end, i) => {
      const mark = i % 3 === 0 ? `${eol}[[tr: A *translation* of line ${i}.]]` : i % 3 === 1 ? ` [[tr: Line ${i}.]]` : `${eol}[[translation: Line ${i}${eol}over two lines.]]`;
      out += src.slice(last, end) + mark;
      last = end;
    });
    return { text: out + src.slice(last), count: ends.length };
  }

  /** The same script with every line of dialogue replaced by what `withMarks` gives as its translation. */
  function translated(src: string): string {
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const lines: { start: number; end: number }[] = [];
    for (const el of parse(src).elements) {
      const blocks = el.kind === 'dialogueBlock' ? [el] : el.kind === 'dualDialogue' ? [el.left, el.right] : [];
      for (const b of blocks) for (const c of b.children) if (c.kind !== 'parenthetical') lines.push({ start: c.range.start.offset, end: c.range.end.offset });
    }
    let out = '';
    let last = 0;
    lines.forEach(({ start, end }, i) => {
      out += src.slice(last, start) + (i % 3 === 0 ? `A translation of line ${i}.` : i % 3 === 1 ? `Line ${i}.` : `Line ${i}${eol}over two lines.`);
      last = end;
    });
    return out + src.slice(last);
  }

  /** The text printed, by kind of item, spaces aside (lines wrap differently in narrower columns). */
  function printed(script: Script, options: object, keep: (kind: string) => boolean, inSourceOrder = false): string {
    // The note before lyrics is no word of the script: these tests count words.
    const items = layout(script, { lyricsSymbol: '', ...options }).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items.filter((it) => keep(it.kind)) : [])));
    // The two columns of a dual dialogue are read row by row: the order of the source puts each column back together.
    if (inSourceOrder) items.sort((a, b) => (a.runs[0]?.src ?? 0) - (b.runs[0]?.src ?? 0));
    return items
      .map((it) => it.runs.map((r) => r.text).join(''))
      .join('')
      .replace(/\s+/g, '');
  }
  const GENERATED = new Set(['more', 'continued']);

  for (const { name, text } of corpus()) {
    it(`${name}: on the side, every spoken word and every translated word is printed once`, () => {
      const script = parse(withMarks(text).text);
      const spoken = (kind: string): boolean => kind !== 'translation' && !GENERATED.has(kind);
      for (const paper of ['a4', 'letter'] as const) {
        expect(printed(script, { paper, translations: 'side' }, spoken)).toBe(printed(parse(text), { paper }, spoken));
        const translated = translationMarks(script).map((n) => translationValue(n.text)!.replace(/[*\s]/g, '')).join('');
        expect(printed(script, { paper, translations: 'side' }, (kind) => kind === 'translation', true)).toBe(translated);
      }
    });

    it(`${name}: without marks, the version on the side is the usual script, to the letter`, () => {
      for (const paper of ['a4', 'letter'] as const) expect(pages(text, { paper, translations: 'side' })).toBe(pages(text, { paper }));
    });

    it(`${name}: the translation alone prints like the script rewritten in the other language`, () => {
      const marked = parse(withMarks(text).text);
      const rewritten = parse(translated(text));
      // Notes typed on a line of dialogue are shown beside the page in one and are gone from the other.
      // Without the note before lyrics: the rewritten script has lines of dialogue where the other has the translation of a song.
      const body = (s: Script, paper: 'a4' | 'letter'): string =>
        pages(s, { paper, translations: 'only', lyricsSymbol: '' })
          .split('\n')
          .filter((row) => !row.startsWith('» '))
          .join('\n');
      for (const paper of ['a4', 'letter'] as const) {
        expect(body(marked, paper)).toBe(body(rewritten, paper));
        // Nothing of a translated line is left as spoken dialogue.
        expect(printed(marked, { paper, translations: 'only' }, (kind) => kind === 'dialogue' || kind === 'lyrics')).toBe('');
        expect(pages(text, { paper, translations: 'only' })).toBe(pages(text, { paper }));
      }
    });

    it(`${name}: exported as dual dialogues, every spoken paragraph and every translation is in the file once`, () => {
      const marked = withMarks(text);
      const script = parse(marked.text);
      // Without the note before lyrics, which is no word of the script: this test counts words.
      const options = { ...DEFAULT_PARAGRAPH_OPTIONS, notes: 'omit', lyricsSymbol: '' } as const;
      const plain = (p: Para): string => p.runs.map((r) => r.text).join('');
      const TRANSLATION = /^(?:A translation of line (\d+)\.|Line (\d+)\.|Line (\d+)\r?\nover two lines\.)$/;
      const spoken: string[] = [];
      const translations: number[] = [];
      let pairs = 0;
      for (const p of paragraphsOf(script, { ...options, translationsAs: 'dual' })) {
        const second = p.dual ? p.dual.findIndex((d, i) => i > 0 && d.type === 'Character') : -1;
        const right = p.dual && second > 0 ? p.dual.slice(second) : [];
        // Ours: the same name on both sides, and nothing on the right but translations and parentheticals.
        const ours = p.dual !== undefined && right.length > 1 && plain(right[0]!) === plain(p.dual[0]!) && right.slice(1).every((d) => d.type === 'Parenthetical' || d.runs.length === 0 || TRANSLATION.test(plain(d)));
        if (ours) pairs++;
        for (const d of p.dual ? (ours ? p.dual.slice(0, second) : p.dual) : [p]) {
          const m = d.type === 'Dialogue' ? TRANSLATION.exec(plain(d)) : null;
          if (m) translations.push(Number(m[1] ?? m[2] ?? m[3]));
          else spoken.push(plain(d));
        }
        for (const d of ours ? right.slice(1) : []) {
          const m = TRANSLATION.exec(plain(d));
          if (m) {
            translations.push(Number(m[1] ?? m[2] ?? m[3]));
            // In italics, the stressed word of every third one upright.
            expect(d.runs.filter((r) => r.text.trim()).map((r) => r.style)).toEqual(m[1] ? ['Italic', '', 'Italic'] : ['Italic']);
          }
        }
      }
      expect(pairs).toBeGreaterThan(0);
      expect(translations).toEqual(Array.from({ length: marked.count }, (_, i) => i));
      const without = paragraphsOf(parse(text), { ...options, translationsAs: 'none' }).flatMap((p) => p.dual ?? [p]).map(plain);
      // A passage is a paragraph of its own: the same text, cut in more paragraphs.
      const letters = (list: string[]): string => list.join('').replace(/\s+/g, '');
      expect(letters(spoken)).toBe(letters(without));
      // The other forms: nothing but the translations in place of the dialogue, or both.
      const only = paragraphsOf(script, { ...options, translationsAs: 'only' }).flatMap((p) => p.dual ?? [p]);
      expect(letters(only.map(plain))).toBe(letters(paragraphsOf(parse(translated(text)), { ...options, translationsAs: 'none' }).flatMap((p) => p.dual ?? [p]).map(plain)));
      const under = paragraphsOf(script, { ...options, translationsAs: 'under' }).flatMap((p) => p.dual ?? [p]).map(plain);
      expect(under.filter((t) => TRANSLATION.test(t)).length).toBe(marked.count);
      expect(letters(under.filter((t) => !TRANSLATION.test(t)))).toBe(letters(without));
    });

    it(`${name}: exported to Final Draft and to Fade In and imported again, every translation is back under its lines`, () => {
      const marked = withMarks(text);
      const script = parse(marked.text);
      const speech = (kind: string): boolean => kind === 'dialogue' || kind === 'lyrics' || kind === 'translation';
      const single = script.elements.filter((e) => e.kind === 'dialogueBlock');
      // A translation inside a real dual dialogue is written under its lines: that one does not come back as a mark.
      const expected = single.flatMap((b) => speechParts(b).parts.flatMap((p) => (p.kind === 'passage' ? p.marks : []))).map((n) => translationValue(n.text)!.replace(/[*\s]/g, '')).join('');
      const twice = script.elements.filter((e) => e.kind === 'dualDialogue' && e.left.character.name.text === e.right.character.name.text).length;
      for (const result of [fromFdx(toFdx(script)), fromFadeIn(toFadeIn(script))]) {
        const back = parse(result.fountain);
        expect(result.translations.read + result.translations.kept).toBe(single.filter((b) => speechParts(b).parts.some((p) => p.kind === 'passage' && p.translation)).length + twice);
        expect(result.translations.kept).toBeLessThanOrEqual(twice);
        expect(misplacedMarks(back)).toEqual([]);
        if (twice === 0) expect(printed(back, { translations: 'side' }, (kind) => kind === 'translation', true)).toBe(expected);
        // Every word said and every word of a translation, in the order of the script.
        expect(printed(back, { translations: 'side' }, speech, true)).toBe(printed(script, { translations: 'side' }, speech, true));
      }
    });

    it(`${name}: the marks change no page`, () => {
      const marked = withMarks(text);
      const script = parse(marked.text);
      expect(marked.count).toBeGreaterThan(0);
      expect(translationMarks(script).length).toBe(marked.count);
      expect(misplacedMarks(script)).toEqual([]);
      for (const paper of ['a4', 'letter'] as const) {
        expect(pages(script, { paper })).toBe(pages(text, { paper }));
        expect(pages(script, { paper, printNotes: true })).toBe(pages(text, { paper, printNotes: true }));
      }
    });
  }
});

describe('translations on the side', () => {
  const side = (src: string, options = {}): string => pages(src, { translations: 'side', ...options });
  /** The rows of the first page, without the page banner. */
  const rowsOf = (src: string, options = {}): string[] => side(src, options).split('\n').slice(1, -1);
  const items = (src: string, options = {}) =>
    layout(parse(src), { translations: 'side', ...options }).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items : [])));

  it('puts the speech in the left column and each translation beside the first line it translates, the name over the left column', () => {
    const src = script('HANS', '(in German)', 'Wo ist er?', '[[tr: Where is he?]]', '(beat)', 'Ich habe dich was gefragt. [[tr: I asked you a question.]]', '', 'MARIE', "I don't speak German.");
    expect(rowsOf(src)).toEqual([
      '                       HANS',
      '                  (in German)',
      '               Wo ist er?                     Where is he?',
      '                  (beat)',
      '               Ich habe dich was gefragt.     I asked you a question.',
      '',
      '                                        MARIE',
      "                            I don't speak German.",
    ]);
  });

  it('uses the columns of dual dialogue: 29 characters each, at 15 and 46', () => {
    const src = script('HANS', 'Eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf.', '[[tr: One two three four five six seven eight nine ten eleven twelve.]]');
    const found = items(src);
    expect(found.filter((it) => it.kind === 'dialogue').map((it) => it.col)).toEqual([15, 15, 15]);
    expect(found.filter((it) => it.kind === 'translation').map((it) => it.col)).toEqual([46, 46, 46]);
    expect(Math.max(...found.filter((it) => it.kind !== 'character').map((it) => it.width))).toBeLessThanOrEqual(29);
  });

  it('lets the longer of the two set the height of a passage, and starts the next passage level again', () => {
    const src = script('HANS', 'Ja.', '[[tr: Yes, of course, with the greatest of pleasure, whenever you like.]]', 'Nein.', '[[tr: No.]]');
    expect(rowsOf(src)).toEqual([
      '                       HANS',
      '               Ja.                            Yes, of course, with the',
      '                                              greatest of pleasure,',
      '                                              whenever you like.',
      '               Nein.                          No.',
    ]);
  });

  it('leaves the right side empty beside lines that are not translated', () => {
    expect(rowsOf(script('HANS', 'Eins.', '(beat)', 'Zwei. [[tr: Two.]]', 'Drei.'))).toEqual(['                       HANS', '               Eins.', '                  (beat)', '               Zwei.                          Two.', '               Drei.']);
  });

  it('prints the translation in italics, a stressed word upright, bold and underline kept', () => {
    const src = script('HANS', 'Nein!', '[[tr: *No*, **never**, _ever_, ***not at all***.]]');
    const runs = items(src).filter((it) => it.kind === 'translation').flatMap((it) => it.runs.map((r) => `${r.text}|${r.italic ? 'i' : ''}${r.bold ? 'b' : ''}${r.underline ? 'u' : ''}`));
    expect(runs).toEqual(['No|', ', |i', 'never|ib', ', |i', 'ever|iu', ', |i', 'not at all|b', '.|i']);
    // The spoken side is untouched: its own italics are italics.
    const spoken = items(script('HANS', '*Nein!* [[tr: No.]]')).filter((it) => it.kind === 'dialogue').flatMap((it) => it.runs.map((r) => `${r.text}|${r.italic ? 'i' : ''}`));
    expect(spoken).toEqual(['Nein!|i']);
  });

  it('keeps the line breaks of a mark, and of two marks in a row', () => {
    expect(rowsOf(script('HANS', 'Eins.', '[[tr: One', 'and more]]', '[[tr: and more still]]'))).toEqual(['                       HANS', '               Eins.                          One', '                                              and more', '                                              and more still']);
  });

  it('translates lyrics, which stay in italics on the left', () => {
    const src = script('HANS', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]');
    expect(rowsOf(src)).toEqual(['                       HANS', '               ♫ La la                        ♫ La la', '               ♫ Lo lo                        ♫ Lo lo, in English']);
    expect(items(src).filter((it) => it.kind === 'lyrics').every((it) => it.runs.every((r) => r.italic || r.src < 0))).toBe(true);
  });

  it('prints a speech without translation in its usual place, and a script without marks as ever', () => {
    const src = script('INT. STATION - NIGHT', '', 'HANS', '(low)', 'Eins.', '', 'He leaves. [[a note]]', '', 'MARIE', 'Zwei.', '', 'GRETA ^', 'Drei.');
    expect(side(src)).toBe(pages(src));
  });

  it('puts the translations under the lines, in italics, inside each column of a dual dialogue', () => {
    const src = script('HANS', 'Eins.', '[[tr: One.]]', 'Zwei.', '', 'GRETA ^', '(loud)', 'Drei. [[tr: Three.]]');
    expect(rowsOf(src)).toEqual([
      '                       HANS                           GRETA',
      '               Eins.                             (loud)',
      '               One.                           Drei.',
      '               Zwei.                          Three.',
    ]);
    expect(items(src).filter((it) => it.kind === 'translation').map((it) => `${it.col}:${it.runs.every((r) => r.italic)}`)).toEqual(['15:true', '46:true']);
  });

  it('sets a translation upright under lyrics, in a dual dialogue: they are in italics themselves', () => {
    const src = script('HANS', '~La la', '[[tr: La la, *sung*]]', 'Zwei. [[tr: Two.]]', '', 'GRETA ^', 'Drei.');
    const translations = items(src).filter((it) => it.kind === 'translation');
    expect(translations.map((it) => it.runs.map((r) => `${r.text}|${r.italic ? 'i' : ''}`).join(' '))).toEqual(['♫ | La la, | sung|i', 'Two.|i']);
    expect(items(src).filter((it) => it.kind === 'lyrics').every((it) => it.runs.every((r) => r.italic || r.src < 0))).toBe(true);
  });

  it('shows ordinary notes with the notes, and never a mark', () => {
    const text = side(script('HANS', 'Eins. [[slower]]', '[[a thought]]', '[[tr: One.]]', '(beat [[tr: lost]])', 'Zwei.'));
    expect(text).toContain('               Eins.                          One.\n                  (beat)\n               Zwei.\n» [[slower]]\n» [[a thought]]\n');
    expect(text).not.toContain('tr:');
  });

  it('places every word of a translation in the source: a click in the preview lands on the mark', () => {
    const src = script('HANS', 'Wo ist er?', '[[tr: Where is *he*,', '   now?]]');
    for (const it of items(src).filter((x) => x.kind === 'translation')) {
      for (const r of it.runs) expect(src.slice(r.src, r.src + r.text.length)).toBe(r.text);
      expect([2, 3]).toContain(it.line);
    }
  });

  it('measures the length of the script as it is spoken, whatever the version', () => {
    const src = Array.from({ length: 60 }, (_, i) => script('HANS', `Eine ziemlich lange Zeile auf Deutsch, Nummer ${i}, die umbricht.`, `[[tr: A fairly long line in German, number ${i}, which wraps over more than one row here.]]`, '')).join('');
    const parsed = parse(src);
    const none = scriptStats(parsed, { layout: { paper: 'a4' } });
    const withSide = scriptStats(parsed, { layout: { paper: 'a4', translations: 'side' } });
    expect(withSide.pages).toBe(none.pages);
    expect(withSide.minutes).toBe(none.minutes);
    // The status bar counts the pages of the version on screen, and keeps the spoken length.
    const length = scriptLength(parsed, { paper: 'a4', translations: 'side' });
    expect(length.pages).toBeGreaterThan(none.pages);
    expect(length.pages).toBe(layout(parsed, { paper: 'a4', translations: 'side' }).pages.length);
    expect(length.minutes).toBe(none.minutes);
  });
});

describe('translations on the side: a speech across two pages', () => {
  const LINES_PER_PAGE = 58; // A4
  /** Action that takes exactly `rows` rows at the top of the first page. */
  const above = (rows: number): string => (rows > 0 ? Array.from({ length: rows }, (_, i) => `Row ${i}`).join('\n') + '\n\n' : '');
  /** A passage: `n` spoken lines, one per row, and as many translated lines. `open` lists the translated lines that do not end a sentence. */
  const passage = (name: string, n: number, open: readonly number[] = []): string[] => [
    ...Array.from({ length: n }, (_, i) => `${name}${i}.`),
    `[[tr: ${Array.from({ length: n }, (_, i) => `t${name}${i}${open.includes(i) ? ' and' : '.'}`).join('\n')}]]`,
  ];
  /** The rows of each page as text. */
  const pageRows = (src: string): string[][] =>
    layout(parse(src), { paper: 'a4', translations: 'side' }).pages.map((p) =>
      p.entries.flatMap((e) => (e.type === 'row' ? [e.row.items.map((it) => `${it.col}:${it.runs.map((r) => r.text).join('')}`).join(' | ')] : [])),
    );
  /**
   * A speech placed so that at most `keep` of its rows (name included) fit above (MORE) on
   * the first page: what is printed just before (MORE), and at the top of the next page.
   */
  const cut = (keep: number, lines: string[]): { before: string | undefined; more: string | undefined; next: string[]; pages: number } => {
    const pages = pageRows(above(LINES_PER_PAGE - 2 - keep) + script('HANS', ...lines));
    const first = pages[0]!;
    return { before: first[first.length - 2], more: first[first.length - 1], next: (pages[1] ?? []).slice(0, 2), pages: pages.length };
  };

  it('cuts both columns at the same row, (MORE) under the spoken column and the name again on the next page', () => {
    const r = cut(5, [...passage('a', 2), ...passage('b', 2), ...passage('c', 2), ...passage('d', 2)]);
    expect(r).toEqual({ before: '15:b1. | 46:tb1.', more: '23:(MORE)', next: ["23:HANS (CONT'D)", '15:c0. | 46:tc0.'], pages: 2 });
  });

  it('prefers the end of a passage a few rows higher to a cut inside the next passage', () => {
    // Up to eight rows fit: three rows into the third passage. Its start, three rows higher, is preferred.
    expect(cut(8, [...passage('a', 2), ...passage('b', 2), ...passage('c', 6)])).toMatchObject({ before: '15:b1. | 46:tb1.', next: ["23:HANS (CONT'D)", '15:c0. | 46:tc0.'] });
  });

  it('cuts inside a long passage, after a sentence in both columns, when the last passage end is far above', () => {
    expect(cut(12, [...passage('a', 2), ...passage('b', 20)])).toMatchObject({ before: '15:b8. | 46:tb8.', more: '23:(MORE)', next: ["23:HANS (CONT'D)", '15:b9. | 46:tb9.'] });
  });

  it('prefers a row where the translation ends a sentence too, up to two rows higher, and else cuts the translation where it is', () => {
    const lines = passage('a', 12, [0, 1, 2, 4, 5, 6, 8, 9, 10]); // the translation ends a sentence on rows 3, 7 and 11 only
    expect(cut(10, lines).before).toBe('15:a7. | 46:ta7.'); // one row higher than the last that fits
    expect(cut(7, lines).before).toBe('15:a3. | 46:ta3.'); // two rows higher
    expect(cut(8, lines).before).toBe('15:a6. | 46:ta6 and'); // three rows higher would be too many: the spoken sentence decides
  });

  it('never cuts where the spoken column is in the middle of a sentence', () => {
    const lines = ['Eins und', 'zwei und', 'drei und', 'vier und', 'fünf und', 'sechs.', '[[tr: One.\nTwo.\nThree.\nFour.\nFive.\nSix.]]'];
    // Five rows left under the action: the name and four rows would fit above (MORE), but no sentence ends there.
    const pages = pageRows(above(52) + script('HANS', ...lines));
    expect(pages[0]!.some((row) => row.includes('HANS'))).toBe(false);
    expect(pages[1]!.slice(0, 2)).toEqual(['23:HANS', '15:Eins und | 46:One.']);
  });

  it('keeps the name and two rows at the bottom of a page, and two rows at the top of the next, as for any speech', () => {
    const lines = [...passage('a', 1), ...passage('b', 1), ...passage('c', 1), ...passage('d', 1)];
    // Room for the name and one row only: the speech moves whole.
    expect(cut(2, lines).more).not.toBe('23:(MORE)');
    expect(cut(2, lines).next).toEqual(['23:HANS', '15:a0. | 46:ta0.']);
    // Room for the name and two rows: cut there, two rows left for the next page.
    expect(cut(3, lines)).toMatchObject({ before: '15:b0. | 46:tb0.', more: '23:(MORE)', next: ["23:HANS (CONT'D)", '15:c0. | 46:tc0.'] });
  });

  it('never leaves a parenthetical just above (MORE)', () => {
    const r = cut(4, [...passage('a', 2), '(beat)', ...passage('b', 3)]);
    expect(r).toMatchObject({ before: '15:a1. | 46:ta1.', more: '23:(MORE)', next: ["23:HANS (CONT'D)", '18:(beat)'] });
  });

  it('cuts a very long speech as many times as it takes', () => {
    const pages = pageRows(script('HANS', ...Array.from({ length: 70 }, (_, i) => passage(`p${i}x`, 2)).flat()));
    expect(pages.length).toBe(3);
    expect(pages.map((p) => p[p.length - 1])).toEqual(['23:(MORE)', '23:(MORE)', '15:p69x1. | 46:tp69x1.']);
    expect(pages.map((p) => p[0])).toEqual(['23:HANS', "23:HANS (CONT'D)", "23:HANS (CONT'D)"]);
    for (const p of pages) expect(p.length).toBeLessThanOrEqual(LINES_PER_PAGE);
  });

  it('leaves the cut of a normal speech as it was', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `Line ${i}.`);
    const src = above(46) + script('HANS', ...lines);
    expect(pages(src, { paper: 'a4', translations: 'side' })).toBe(pages(src, { paper: 'a4' }));
    expect(pages(src, { paper: 'a4' })).toContain('                                        (MORE)');
  });

  it('holds on thousands of random speeches at random places on the page: nothing lost, nothing twice, the columns level', () => {
    // A small generator with a seed, so that a failure can be run again.
    let seed = 20261216;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
    const WORDS = ['ja', 'nein', 'vielleicht', 'morgen', 'der Zug', 'nach Lyon', 'ich weiß nicht', 'warum', 'Mitternacht', 'wunderbar', 'so', 'und'];
    const sentence = (): string => {
      const text = Array.from({ length: int(1, 14) }, () => WORDS[int(0, WORDS.length - 1)]).join(' ');
      return text + ['.', '.', '.', '!', '?', '', ','][int(0, 6)];
    };
    const speechLines = (): string[] => {
      const out: string[] = [];
      const parts = int(1, random() < 0.15 ? 40 : 8);
      for (let p = 0; p < parts; p++) {
        if (random() < 0.2) out.push(`(${WORDS[int(0, WORDS.length - 1)]})`);
        for (let l = int(1, 4); l > 0; l--) out.push(random() < 0.1 ? `~${sentence()}` : sentence());
        const r = random();
        if (r < 0.75) out.push(`[[tr: ${Array.from({ length: int(1, 4) }, sentence).join(random() < 0.5 ? '\n' : ' ')}]]`);
        else if (r < 0.8) out[out.length - 1] += ` [[tr: ${sentence()}]]`;
      }
      return out;
    };
    const SPEECH_KINDS = new Set(['character', 'parenthetical', 'dialogue', 'lyrics', 'translation']);
    const rowText = (items: readonly { kind: string; col: number; runs: readonly { text: string }[] }[]): string => items.map((it) => `${it.kind}@${it.col}:${it.runs.map((r) => r.text).join('')}`).join(' | ');

    let cutSpeeches = 0;
    const ranks = [0, 0, 0, 0];
    for (let n = 0; n < 3000; n++) {
      const src = above(int(0, LINES_PER_PAGE - 1)) + script('HANS', ...speechLines()) + '\nAfter.\n';
      const parsed = parse(src);
      const options = { ...DEFAULT_LAYOUT_OPTIONS, paper: 'a4' as const, translations: 'side' as const };
      const block = buildBlocks(parsed, options).blocks.find((b) => b.kind === 'dialogueBlock');
      const expected = block!.lines.map((l) => rowText(l.items));
      // A speech that happens to have no translation is a normal speech, name at column 40.
      const cueCol = block!.cueCol ?? 40;
      const result = layout(parsed, options).pages.map((p) => p.entries.flatMap((e) => (e.type === 'row' ? [e.row.items] : [])));
      const context = `case ${n}: ${JSON.stringify(src)}`;
      const got: string[] = [];
      result.forEach((rows, pageIndex) => {
        expect(rows.length, context).toBeLessThanOrEqual(LINES_PER_PAGE);
        rows.forEach((items, i) => {
          const kinds = items.map((it) => it.kind);
          if (kinds.includes('more')) {
            cutSpeeches++;
            // (MORE) ends the page, under the spoken column, after a row of dialogue; the name comes back on the next page.
            expect(i, context).toBe(rows.length - 1);
            expect(rowText(items), context).toBe(`more@${cueCol}:(MORE)`);
            // The cut is at a place the rules allow, unless the speech fills the whole page and has none.
            const fillsThePage = rows.length === LINES_PER_PAGE && rows.every((r) => r.some((it) => SPEECH_KINDS.has(it.kind) || it.kind === 'more' || it.kind === 'continued'));
            if (!fillsThePage) expect(block!.lines[got.length - 1]?.sentenceEnd, context).toBe(true);
            if (block!.cueCol !== undefined && block!.lines[got.length - 1]?.cutRank) ranks[block!.lines[got.length - 1]!.cutRank!]!++;
            expect((rows[i - 1] ?? []).some((it) => it.kind === 'dialogue' || it.kind === 'lyrics' || it.kind === 'translation'), context).toBe(true);
            expect(rowText(result[pageIndex + 1]?.[0] ?? []), context).toBe(`continued@${cueCol}:HANS (CONT'D)`);
            // Two rows of the speech at least come after the name on the next page.
            const after = (result[pageIndex + 1] ?? []).slice(1, 3);
            expect(after.length === 2 && after.every((r) => r.some((it) => SPEECH_KINDS.has(it.kind))), context).toBe(true);
          } else if (kinds.includes('continued')) {
            expect(i, context).toBe(0);
          } else if (kinds.some((k) => SPEECH_KINDS.has(k))) got.push(rowText(items));
        });
      });
      // Every row of the speech, once, in order, each with both its columns.
      expect(got, context).toEqual(expected);
      // The pages begin further and further in the file: the page marks of the editor stay in order.
      const starts = pageStarts(layout(parsed, options), src).map((p) => p.offset);
      expect(starts.every((offset, i) => i === 0 || offset > starts[i - 1]!), context).toBe(true);
    }
    expect(cutSpeeches).toBeGreaterThan(300);
    // Every kind of cut happened: between passages, after a sentence in both columns, after a spoken sentence.
    expect(Math.min(ranks[1]!, ranks[2]!, ranks[3]!)).toBeGreaterThan(10);
    // About two seconds alone, more when the computer is busy.
  }, 30_000);
});

describe('the translation alone', () => {
  const only = (src: string, options = {}): string => pages(src, { translations: 'only', ...options });
  const rowsOf = (src: string, options = {}): string[] => only(src, options).split('\n').slice(1, -1);
  const items = (src: string, options = {}) =>
    layout(parse(src), { translations: 'only', ...options }).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items : [])));
  const style = (r: { text: string; italic?: boolean; bold?: boolean; underline?: boolean }): string => `${r.text}|${r.italic ? 'i' : ''}${r.bold ? 'b' : ''}${r.underline ? 'u' : ''}`;

  it('puts each translation in place of the lines it translates, in the usual columns, the name and the parentheticals where they were', () => {
    const src = script('HANS', '(in German)', 'Wo ist er?', '[[tr: Where is he?]]', '(beat)', 'Ich habe dich was gefragt. [[tr: I asked you a question.]]', '', 'MARIE', "I don't speak German.");
    expect(rowsOf(src)).toEqual([
      '                                        HANS',
      '                                  (in German)',
      '                            Where is he?',
      '                                  (beat)',
      '                            I asked you a question.',
      '',
      '                                        MARIE',
      "                            I don't speak German.",
    ]);
    expect(only(src)).not.toMatch(/Wo ist|gefragt/);
  });

  it('prints the translation in italics, a stressed word upright, and what has no translation as it is spoken', () => {
    const src = script('HANS', 'Nein! Danke.', '[[tr: *No*, **never**, _ever_.]]', '(beat)', 'Gut. *Sehr* gut.');
    const found = items(src);
    expect(found.filter((it) => it.kind === 'translation').flatMap((it) => it.runs.map(style))).toEqual(['No|', ', |i', 'never|ib', ', |i', 'ever|iu', '.|i']);
    expect(found.filter((it) => it.kind === 'dialogue').flatMap((it) => it.runs.map(style))).toEqual(['Gut. |', 'Sehr|i', ' gut.|']);
    expect(found.map((it) => `${it.kind}@${it.col}`)).toEqual(['character@40', 'translation@28', 'parenthetical@34', 'dialogue@28']);
  });

  it('uses the whole width of the dialogue, not the narrow columns of the version on the side', () => {
    const src = script('HANS', 'Eins.', '[[tr: One two three four five six seven eight nine ten eleven twelve thirteen.]]');
    expect(rowsOf(src)).toEqual(['                                        HANS', '                            One two three four five six seven', '                            eight nine ten eleven twelve', '                            thirteen.']);
  });

  it('keeps the line breaks of a mark, of two marks in a row, and replaces lyrics too', () => {
    const src = script('HANS', 'Eins.', '[[tr: One', 'and more]]', '[[tr: and more still]]', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]');
    expect(rowsOf(src)).toEqual(['                                        HANS', '                            One', '                            and more', '                            and more still', '                            ♫ La la', '                            ♫ Lo lo, in English']);
    expect(items(src).some((it) => it.kind === 'lyrics')).toBe(false);
  });

  it('keeps the lines whose mark is empty, and those after the last mark', () => {
    expect(rowsOf(script('HANS', 'Eins. [[tr: One.]]', 'Zwei. [[tr:]]', 'Drei.'))).toEqual(['                                        HANS', '                            One.', '                            Zwei.', '                            Drei.']);
  });

  it('prints a speech without translation, and a script without marks, as ever', () => {
    const src = script('INT. STATION - NIGHT', '', 'HANS', '(low)', 'Eins.', '', 'He leaves. [[a note]]', '', 'MARIE', '~Zwei.', '', 'GRETA ^', 'Drei.');
    expect(only(src)).toBe(pages(src));
  });

  it('replaces the lines inside each column of a dual dialogue', () => {
    const src = script('HANS', 'Eins.', '[[tr: One.]]', 'Zwei.', '', 'GRETA ^', '(loud)', 'Drei. [[tr: Three.]]');
    expect(rowsOf(src)).toEqual(['                       HANS                           GRETA', '               One.                              (loud)', '               Zwei.                          Three.']);
    expect(items(src).filter((it) => it.kind === 'translation').map((it) => `${it.col}:${it.runs.every((r) => r.italic)}`)).toEqual(['15:true', '46:true']);
  });

  it('shows ordinary notes with the notes, and never a mark', () => {
    const text = only(script('HANS', 'Eins. [[slower]]', '[[a thought]]', '[[tr: One.]]', '(beat [[tr: lost]])', 'Zwei.'));
    expect(text).toContain('                            One.\n                                  (beat)\n                            Zwei.\n» [[slower]]\n» [[a thought]]\n');
    expect(text).not.toContain('tr:');
  });

  it('places every word in the source: a click on a translation lands on its mark', () => {
    const src = script('HANS', 'Wo ist er?', '[[tr: Where is *he*,', '   now?]]', 'Danke.');
    for (const it of items(src)) {
      for (const r of it.runs) expect(src.slice(r.src, r.src + r.text.length)).toBe(r.text);
      if (it.kind === 'translation') expect([2, 3]).toContain(it.line);
    }
  });

  it('cuts a long speech between two pages like any speech: (MORE) under the name, the name again, after a sentence of the translation', () => {
    const above = Array.from({ length: 46 }, (_, i) => `Row ${i}`).join('\n') + '\n\n';
    const lines = Array.from({ length: 12 }, (_, i) => [`Zeile ${i} und`, `[[tr: Line ${i}.]]`]).flat();
    const src = above + script('HANS', ...lines);
    const rewritten = above + script('HANS', ...Array.from({ length: 12 }, (_, i) => `Line ${i}.`));
    expect(only(src, { paper: 'a4' })).toBe(pages(rewritten, { paper: 'a4' }));
    expect(only(src, { paper: 'a4' })).toMatch(/\n {40}\(MORE\)\n──── page 2[^\n]*\n {40}HANS \(CONT'D\)\n {28}Line \d+\.\n/);
    // The version on the side cuts the same speech too, but in its two columns.
    expect(pages(src, { paper: 'a4', translations: 'side' })).toMatch(/\n {23}\(MORE\)\n──── page 2[^\n]*\n {23}HANS \(CONT'D\)\n {15}Zeile \d+ und {19,}Line \d+\.\n/);
  });

  it('measures the length of the script as it is spoken, and counts the pages of the version', () => {
    const src = Array.from({ length: 60 }, (_, i) => script('HANS', `Kurz ${i}.`, `[[tr: A much longer line in the other language, number ${i}, which wraps over more than one row of the page.]]`, '')).join('');
    const parsed = parse(src);
    const none = scriptStats(parsed, { layout: { paper: 'a4' } });
    expect(scriptStats(parsed, { layout: { paper: 'a4', translations: 'only' } })).toEqual(none);
    const length = scriptLength(parsed, { paper: 'a4', translations: 'only' });
    expect(length.pages).toBe(layout(parsed, { paper: 'a4', translations: 'only' }).pages.length);
    expect(length.pages).toBeGreaterThan(none.pages);
    expect(length.minutes).toBe(none.minutes);
    expect(pageStarts(layout(parsed, { paper: 'a4', translations: 'only' }), src).length).toBe(length.pages);
  });
});

describe('the sides of a character in a bilingual script', () => {
  const src = script('INT. STATION - NIGHT', '', 'HANS', 'Wo ist er?', '[[tr: Where is he?]]', '', 'MARIE', 'Hier.', '[[tr: Here.]]', '', 'INT. TRAIN - NIGHT', '', 'MARIE', 'Allein.', '[[tr: Alone.]]');
  const sides = sidesOf(parse(src), ['HANS']);

  it('follow the version: on the side, without translations, or the translation alone', () => {
    expect(pages(sides.script, { translations: 'side' })).toContain('               Wo ist er?                     Where is he?\n');
    expect(pages(sides.script, { translations: 'side' })).toContain('               Hier.                          Here.\n');
    expect(pages(sides.script, { translations: 'only' })).toContain('                            Where is he?\n');
    expect(pages(sides.script, { translations: 'only' })).not.toContain('Wo ist er?');
    expect(pages(sides.script)).not.toMatch(/Where|Here/);
    for (const version of ['none', 'side', 'only'] as const) expect(pages(sides.script, { translations: version })).not.toMatch(/Allein|Alone/);
  });

  it('highlight the translation of a speech with the speech', () => {
    for (const version of ['side', 'only'] as const) {
      const rows = layout(sides.script, { translations: version }).pages.flatMap((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items : [])));
      const translations = rows.filter((it) => it.kind === 'translation');
      expect(translations.map((it) => sides.speechLines.has(it.line))).toEqual([true, false]);
    }
  });
});

describe('the bilingual example script', () => {
  const src = readFileSync('examples/bilingual.fountain', 'utf8');

  it('has marks in every form, none of them misplaced', () => {
    const script = parse(src);
    // Six in the speeches; in the action a quote between its two marks, a sign, a song and a centred line.
    expect(translationMarks(script).length).toBe(11);
    expect(translationMarks(script).filter((n) => n.translation === undefined).length).toBe(1);
    expect(translationMarks(script).some((n) => n.range.start.line !== n.range.end.line)).toBe(true);
    expect(misplacedMarks(script)).toEqual([]);
    expect(diagnostics(src)).toEqual([]);
  });

  it('prints as it would without its marks', () => {
    const bare = src.replace(/\[\[tr\]\]/g, '').replace(/ ?\[\[tr:[^\]]*\]\](\n?)/g, (m, eol: string) => (m.startsWith(' ') ? eol : ''));
    expect(bare).not.toContain('[[');
    expect(bare).toContain('one line blinks: "Zug fällt aus." Nobody looks at it.\n');
    expect(pages(src)).toBe(pages(bare));
    expect(pages(src)).not.toMatch(/Excuse me|Goodbye|Train cancelled|NO ENTRY|Thoughts are free|THE END/);
  });

  it('prints its translations alone, the lines that have none as they are spoken', () => {
    const text = pages(src, { translations: 'only' });
    for (const line of ['Excuse me. Does this train go to', 'Lyon. The train.', 'Thank you.', 'Must I, then, must I', 'leave the little town', 'Goodbye!', "I'm sorry, I don't speak German."]) expect(text).toContain(line);
    // Outside the speeches too, and the narration around a quote stays.
    for (const line of ['On the board, one line blinks: "Train cancelled." Nobody', '"NO ENTRY"', 'Thoughts are free,', 'who can guess them?', 'THE END']) expect(text).toContain(line);
    expect(text).not.toMatch(/Entschuldigung|Der Zug|Mitternacht|Danke|Muss i denn|Wiedersehen|Zug fällt|KEIN ZUGANG|Gedanken|ENDE/);
    expect(text.match(/Thank you\./g)?.length).toBe(2);
  });
});

describe('lint: translation-mark', () => {
  const messages = (src: string): string[] => diagnostics(src, 'translation-mark').map((d) => `${d.range.start.line}: ${d.message}`);

  it('says nothing about a mark that translates something', () => {
    expect(messages(script('HANS', 'Wo ist er?', '[[tr: Where is he?]]', '(beat)', 'Hier. [[tr: Here.]]', '[[tr: Right here.]]'))).toEqual([]);
  });

  it('reports a mark where it means nothing: alone after a blank line, on the title page, in a scene heading', () => {
    const src = script('Title: Zug [[tr: Train]]', '', 'He walks. [[tr: He walks.]]', '', 'HANS', 'Wo ist er?', '', '[[tr: Where is he?]]', '', '~La la [[tr: La la]]', '', 'INT. ZUG - TAG [[tr: train]]', '', 'He sits.');
    expect(messages(src).map((m) => m.replace(/ inside a speech.*/, ''))).toEqual([0, 7, 11].map((line) => `${line}: A translation mark works only`));
  });

  it('reports a mark with no line of dialogue above it', () => {
    expect(messages(script('HANS', '[[tr: lost]]', 'Eins.', '(beat)', '[[tr: lost too]]', 'Zwei.')).map((m) => m.replace(/ above it.*/, ''))).toEqual(['1: This translation has no line of dialogue', '4: This translation has no line of dialogue']);
  });

  it('reports an empty mark', () => {
    expect(messages(script('HANS', 'Eins.', '[[tr: ]]'))).toEqual(['2: This translation mark is empty.']);
  });

  it('is a warning without a fix, in French too', () => {
    const [d] = diagnostics(script('HANS', 'Eins.', '[[tr:]]'), 'translation-mark', { locale: 'fr' });
    expect(d).toMatchObject({ severity: 'warning', fixes: [], message: 'Cette marque de traduction est vide.' });
  });
});
