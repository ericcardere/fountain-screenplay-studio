/**
 * Bilingual scripts in the Final Draft and Fade In imports: a dual dialogue with the same
 * name on both sides is a speech and its translation, and becomes one speech with marks.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fadeInDocument, fromFadeIn, fromFdx, layout, layoutToText, misplacedMarks, parse, speechParts, toFadeIn, toFdx, type DialogueBlock } from '../../../src/core';
import { inlineText } from '../helpers';

const script = (...lines: string[]): string => lines.join('\n') + '\n';
const EXAMPLE = readFileSync('examples/bilingual.fountain', 'utf8');

/** A minimal Final Draft file around some paragraphs. */
const fdx = (content: string): string => `<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Version="5"><Content>${content}</Content></FinalDraft>`;
/** A paragraph: `text` is its text, or its <Text> elements. */
const para = (type: string, text: string): string => `<Paragraph Type="${type}">${text.startsWith('<Text') || text.startsWith('<ScriptNote') ? text : `<Text>${text}</Text>`}</Paragraph>`;
const italic = (text: string): string => `<Text Style="Italic">${text}</Text>`;
const plain = (text: string): string => `<Text>${text}</Text>`;
const dual = (...paragraphs: string[]): string => `<Paragraph><DualDialogue>${paragraphs.join('')}</DualDialogue></Paragraph>`;
const imported = (content: string): ReturnType<typeof fromFdx> => fromFdx(fdx(content));
const body = (content: string): string => imported(content).fountain;

/** The words of a spoken line: its notes and its emphasis aside (lyrics come back as italics). */
const words = (nodes: Parameters<typeof inlineText>[0]): string =>
  inlineText(nodes)
    .replace(/\s*\[\[[^\]]*\]\]/g, '')
    .replace(/<\/?[a-z]+>/g, '')
    .trim();

/** The speeches of a script: "spoken ⏎ spoken => translation" for each passage, "(…)" for each parenthetical. */
function speeches(src: string): string[][] {
  const blocks = parse(src).elements.flatMap((e): DialogueBlock[] => (e.kind === 'dialogueBlock' ? [e] : e.kind === 'dualDialogue' ? [e.left, e.right] : []));
  return blocks.map((b) => [
    b.character.name.text,
    ...speechParts(b).parts.map((p) => (p.kind === 'parenthetical' ? words(p.node.content) : `${p.lines.map((l) => words(l.content)).join(' ⏎ ')} => ${p.translation ? emphasized(p.translation) : '—'}`)),
  ]);
}

/** The ordinary notes of the speeches, in order. */
const notesOf = (src: string): string[] =>
  parse(src).elements.flatMap((e) => (e.kind === 'dialogueBlock' ? speechParts(e).notes.map((n) => n.text) : []));

/** A translation with its emphasis shown: *upright*, **bold**, _underline_. */
function emphasized(nodes: Parameters<typeof inlineText>[0]): string {
  return nodes.map((n) => (n.kind === 'emphasis' ? `${{ italic: '*', bold: '**', underline: '_' }[n.style]}${emphasized(n.children)}${{ italic: '*', bold: '**', underline: '_' }[n.style]}` : n.kind === 'lineBreak' ? ' ⏎ ' : n.kind === 'text' ? n.value : '')).join('');
}

/** The printed pages of a version, as text, the notes beside the page left out. */
function pages(src: string, translations: 'none' | 'side' | 'only'): string {
  const r = layout(parse(src), { translations });
  return layoutToText({ ...r, pages: r.pages.filter((p) => p.kind === 'body') })
    .split('\n')
    .filter((l) => !l.startsWith('»'))
    .join('\n');
}

const viaFdx = (src: string): string => fromFdx(toFdx(parse(src))).fountain;
const viaFadeIn = (src: string): string => fromFadeIn(toFadeIn(parse(src))).fountain;

describe('Final Draft import: a dual dialogue with the same name on both sides', () => {
  it('becomes one speech: the left side as it is, the right side as marks under the lines it translates', () => {
    const r = imported(dual(para('Character', 'HANS'), para('Dialogue', 'Wo ist er?'), para('Character', 'HANS'), para('Dialogue', italic('Where is he?'))) + para('Action', 'Silence.'));
    expect(r.fountain).toBe('HANS\nWo ist er?\n[[tr: Where is he?]]\n\nSilence.\n');
    expect(r.translations).toEqual({ read: 1, kept: 0 });
    expect(speeches(r.fountain)).toEqual([['HANS', 'Wo ist er? => Where is he?']]);
    expect(misplacedMarks(parse(r.fountain))).toEqual([]);
  });

  it('wants the same name: capitals and (CONT\'D) aside, any other difference leaves a dual dialogue', () => {
    const pair = (left: string, right: string): string => body(dual(para('Character', left), para('Dialogue', 'Ja.'), para('Character', right), para('Dialogue', italic('Yes.'))));
    expect(pair('HANS', "HANS (CONT'D)")).toBe('HANS\nJa.\n[[tr: Yes.]]\n');
    expect(pair("HANS (CONT'D)", 'Hans')).toBe("HANS (CONT'D)\nJa.\n[[tr: Yes.]]\n");
    expect(pair('HANS (V.O.)', 'HANS (V.O.)')).toBe('HANS (V.O.)\nJa.\n[[tr: Yes.]]\n');
    expect(pair('HANS', 'HANS (ON TV)')).toBe('HANS\nJa.\n\nHANS (ON TV) ^\n*Yes.*\n');
    expect(pair('HANS', 'GRETA')).toBe('HANS\nJa.\n\nGRETA ^\n*Yes.*\n');
    expect(imported(dual(para('Character', 'HANS'), para('Dialogue', 'Ja.'), para('Character', 'GRETA'), para('Dialogue', 'Nein.'))).translations).toEqual({ read: 0, kept: 0 });
  });

  it('drops the italics of the right side, and marks what is upright inside them', () => {
    const right = para('Dialogue', `${italic('I would be ')}${plain('on time')}${italic(' this time, ')}<Text Style="Bold+Italic">really</Text>${italic('.')}`);
    expect(body(dual(para('Character', 'HANS'), para('Dialogue', 'Ich komme.'), para('Character', 'HANS'), right))).toBe('HANS\nIch komme.\n[[tr: I would be *on time* this time, **really**.]]\n');
  });

  it('takes a right side that is not in italics as it is', () => {
    const right = para('Dialogue', `${plain('I would be ')}<Text Style="Underline">on time</Text>${plain('.')}`);
    expect(body(dual(para('Character', 'HANS'), para('Dialogue', 'Ich komme.'), para('Character', 'HANS'), right))).toBe('HANS\nIch komme.\n[[tr: I would be _on time_.]]\n');
  });

  it('judges the italics on the whole right side: a passage all stressed beside one in italics stays stressed', () => {
    const src = body(dual(para('Character', 'HANS'), para('Dialogue', 'Nein!'), para('Dialogue', 'Niemals.'), para('Character', 'HANS'), para('Dialogue', plain('No!')), para('Dialogue', italic('Never.'))));
    expect(src).toBe('HANS\nNein!\n[[tr: *No!*]]\nNiemals.\n[[tr: Never.]]\n');
  });

  it('matches the paragraphs of both sides one for one between the parentheticals, written once', () => {
    const src = body(
      dual(
        para('Character', 'HANS'),
        para('Parenthetical', '(in German)'),
        para('Dialogue', 'Eins.'),
        para('Dialogue', 'Zwei.'),
        para('Parenthetical', '(beat)'),
        para('Dialogue', 'Drei.'),
        para('Character', 'HANS'),
        para('Parenthetical', '(in German)'),
        para('Dialogue', italic('One.')),
        para('Dialogue', italic('Two.')),
        para('Parenthetical', '(Beat)'),
        para('Dialogue', italic('Three.')),
      ),
    );
    expect(src).toBe('HANS\n(in German)\nEins.\n[[tr: One.]]\nZwei.\n[[tr: Two.]]\n(beat)\nDrei.\n[[tr: Three.]]\n');
    expect(speeches(src)).toEqual([['HANS', '(in German)', 'Eins. => One.', 'Zwei. => Two.', '(beat)', 'Drei. => Three.']]);
  });

  it('lets the right side stop early: the end of the speech has no translation', () => {
    const left = [para('Character', 'HANS'), para('Dialogue', 'Danke.'), para('Dialogue', 'Thank you.'), para('Parenthetical', '(beat)'), para('Dialogue', 'Bye.')];
    expect(body(dual(...left, para('Character', 'HANS'), para('Dialogue', italic('Thank you.'))))).toBe('HANS\nDanke.\n[[tr: Thank you.]]\nThank you.\n(beat)\nBye.\n');
    // Before a parenthetical too.
    const src = body(dual(...left, para('Character', 'HANS'), para('Dialogue', italic('Thank you.')), para('Parenthetical', '(beat)'), para('Dialogue', italic('Goodbye.'))));
    expect(src).toBe('HANS\nDanke.\n[[tr: Thank you.]]\nThank you.\n(beat)\nBye.\n[[tr: Goodbye.]]\n');
  });

  it('reads an empty paragraph on the right as lines without a translation, kept apart by an empty mark when a translation follows', () => {
    const src = body(dual(para('Character', 'HANS'), para('Dialogue', 'Hello.'), para('Dialogue', 'Danke.'), para('Dialogue', 'Bye.'), para('Character', 'HANS'), '<Paragraph Type="Dialogue"/>', para('Dialogue', italic('Thank you.')), '<Paragraph Type="Dialogue"/>'));
    expect(src).toBe('HANS\nHello.\n[[tr:]]\nDanke.\n[[tr: Thank you.]]\nBye.\n');
    expect(speeches(src)).toEqual([['HANS', 'Hello. => —', 'Danke. => Thank you.', 'Bye. => —']]);
  });

  it('matches a right side without parentheticals paragraph for paragraph, when both sides have as many', () => {
    const left = [para('Character', 'HANS'), para('Parenthetical', '(in German)'), para('Dialogue', 'Eins.'), para('Parenthetical', '(beat)'), para('Dialogue', 'Zwei.')];
    expect(body(dual(...left, para('Character', 'HANS'), para('Dialogue', italic('One.')), para('Dialogue', italic('Two.'))))).toBe('HANS\n(in German)\nEins.\n[[tr: One.]]\n(beat)\nZwei.\n[[tr: Two.]]\n');
    const r = imported(dual(...left, para('Character', 'HANS'), para('Dialogue', italic('One.'))));
    expect(r.translations).toEqual({ read: 0, kept: 1 });
  });

  it('leaves the dual dialogue as it is when the sides do not match up, and counts it', () => {
    const left = [para('Character', 'HANS'), para('Dialogue', 'Eins.'), para('Parenthetical', '(beat)'), para('Dialogue', 'Zwei.')];
    const kept = (...right: string[]): void => {
      const r = imported(dual(...left, para('Character', 'HANS'), ...right));
      expect(r.translations, right.join('')).toEqual({ read: 0, kept: 1 });
      expect(parse(r.fountain).elements[0]?.kind).toBe('dualDialogue');
      expect(r.fountain).not.toContain('[[tr:');
      // Nothing is lost: every word of both sides is still there.
      for (const word of ['Eins.', 'Zwei.', ...right.join('').replace(/<[^>]+>/g, ' ').split(/\s+/).filter((w) => /\w/.test(w))]) expect(r.fountain).toContain(word.replace(/[()]/g, ''));
    };
    // More paragraphs on the right than on the left, before the parenthetical.
    kept(para('Dialogue', italic('One.')), para('Dialogue', italic('More.')), para('Parenthetical', '(beat)'), para('Dialogue', italic('Two.')));
    // A parenthetical the left side does not have, or not the same one.
    kept(para('Parenthetical', '(softly)'), para('Dialogue', italic('One.')));
    kept(para('Dialogue', italic('One.')), para('Parenthetical', '(pause)'), para('Dialogue', italic('Two.')));
    kept(para('Dialogue', italic('One.')), para('Parenthetical', '(beat)'), para('Dialogue', italic('Two.')), para('Parenthetical', '(again)'), para('Dialogue', italic('Three.')));
    // Something that is neither dialogue nor a parenthetical.
    kept(para('Dialogue', italic('One.')), para('Action', 'He leaves.'));
    // Text the writer cut on the right side.
    kept(para('Dialogue', `${italic('One.')}<Text Style="Italic+Strikeout">Cut.</Text>`));
    // A section kept in a note is written out as a section, as ever: no mark is made around it.
    const section = imported(dual(...left, para('Character', 'HANS'), para('Dialogue', `<ScriptNote><Paragraph><Text># Act Two</Text></Paragraph></ScriptNote>${italic('One.')}`)));
    expect(section.translations).toEqual({ read: 0, kept: 1 });
    expect(section.fountain).toContain('# Act Two');
    expect(section.fountain).not.toContain('[[tr:');
    // Nothing said on the right: no translation to read.
    expect(imported(dual(...left, para('Character', 'HANS'), '<Paragraph Type="Dialogue"/>')).translations).toEqual({ read: 0, kept: 1 });
  });

  it('keeps the lines of a translation, and writes them so that the mark stays one mark', () => {
    const right = para('Dialogue', italic('First line\n~second, not sung\n\n===\nlast [one]'));
    const src = body(dual(para('Character', 'HANS'), para('Dialogue', 'Eins.'), para('Character', 'HANS'), right));
    expect(src).toBe(['HANS', 'Eins.', '[[tr: First line', '\\~second, not sung', '  ', '\\===', 'last [one] ]]', ''].join('\n'));
    expect(speeches(src)).toEqual([['HANS', 'Eins. => First line ⏎ ~second, not sung ⏎  ⏎ === ⏎ last [one]']]);
    const tricky = body(dual(para('Character', 'HANS'), para('Dialogue', 'Eins.'), para('Character', 'HANS'), para('Dialogue', italic('2 * 3 [[x]] a_b'))));
    expect(speeches(tricky)).toEqual([['HANS', 'Eins. => 2 * 3 [[x]] a_b']]);
    expect(parse(tricky).elements).toHaveLength(1);
  });

  it('keeps the notes of both sides, those of a translation after its mark', () => {
    const note = (text: string): string => `<ScriptNote><Paragraph><Text>${text}</Text></Paragraph></ScriptNote>`;
    const src = body(dual(para('Character', 'HANS'), para('Dialogue', `${note('slower')}<Text>Eins.</Text>`), para('Character', 'HANS'), para('Dialogue', `${note('check this word')}${italic('One.')}`)));
    expect(src).toBe('HANS\nEins. [[slower]]\n[[tr: One.]] [[check this word]]\n');
    expect(speeches(src)).toEqual([['HANS', 'Eins. => One.']]);
    expect(notesOf(src)).toEqual(['slower', 'check this word']);
  });

  it('keeps an ordinary dual dialogue as ever', () => {
    const r = imported(dual(para('Character', 'ANNA'), para('Dialogue', 'Left.'), para('Character', 'MARC'), para('Parenthetical', '(at once)'), para('Dialogue', 'Right.')));
    expect(r.fountain).toBe('ANNA\nLeft.\n\nMARC ^\n(at once)\nRight.\n');
    expect(r.translations).toEqual({ read: 0, kept: 0 });
  });
});

describe('Fade In import: a dual dialogue with the same name on both sides', () => {
  const STYLES = ['Normal Text', 'Scene Heading', 'Action', 'Character', 'Parenthetical', 'Dialogue', 'Transition', 'Shot'].map((name, i) => `<style name="${name}" builtin="1" builtin_index="${i}"${i ? ' basestyle="Normal Text"' : ''}/>`).join('');
  const document = (paras: string): string =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<document type="Open Screenplay Format document" version="40"><settings page_width="2159" page_height="2794" margin_left="381" margin_right="254"/><styles>${STYLES}</styles><paragraphs>${paras}</paragraphs></document>`;
  const p = (style: string, texts: string, dualdialogue = false): string => `<para><style basestyle="${style}"${dualdialogue ? ' dualdialogue="1"' : ''}/>${texts.startsWith('<text') ? texts : `<text>${texts}</text>`}</para>`;

  it('becomes one speech with marks, the italics of the translation dropped', () => {
    const r = fromFadeIn(
      document(
        [
          p('Character', 'HANS', true),
          p('Parenthetical', 'in German'),
          p('Dialogue', 'Wo ist er?'),
          p('Character', 'HANS'),
          p('Parenthetical', 'in German'),
          p('Dialogue', '<text italic="1">Where is </text><text>he</text><text italic="1">?</text>'),
          p('Action', 'Silence.'),
        ].join(''),
      ),
    );
    expect(r.fountain).toBe('HANS\n(in German)\nWo ist er?\n[[tr: Where is *he*?]]\n\nSilence.\n');
    expect(r.translations).toEqual({ read: 1, kept: 0 });
  });

  it('leaves the dual dialogue when the sides do not match up, and counts it', () => {
    const r = fromFadeIn(document([p('Character', 'HANS', true), p('Dialogue', 'Eins.'), p('Character', 'HANS'), p('Dialogue', 'One.'), p('Dialogue', 'More.')].join('')));
    expect(r.fountain).toBe('HANS\nEins.\n\nHANS ^\nOne.\nMore.\n');
    expect(r.translations).toEqual({ read: 0, kept: 1 });
  });
});

describe('A bilingual script exported and imported again', () => {
  const CASES: Record<string, string> = {
    'one line and its translation': script('HANS', 'Wo ist er?', '[[tr: Where is he?]]'),
    'a mark at the end of the line': script('HANS', 'Wo ist er? [[tr: Where is he?]]', '', 'MARIE', 'Hier.'),
    'passages and parentheticals': script('HANS', '(in German)', 'Eins.', 'Noch eins.', '[[tr: One.', 'One more.]]', 'Zwei. [[tr: Two.]]', '(beat)', 'Drei.', '[[tr: Three.]]'),
    'a speech translated in part, the end without': script('HANS', 'Danke. [[tr: Thank you.]]', 'Thank you.', '(leaving)', 'Bye.'),
    'a speech translated in part, the start without': script('HANS', 'Hello.', '(beat)', 'Danke.', '[[tr: Thank you.]]'),
    'lines closed by an empty mark': script('HANS', 'Hello. [[tr:]]', 'Danke.', '[[tr: Thank you.]]', 'Bye.'),
    'emphasis in the translation': script('HANS', '*Nein!* Danke.', '[[tr: *No*, **never**, _ever_, ***not at all***.]]'),
    'two marks in a row': script('HANS', 'Eins.', '[[tr: One]]', '[[tr: and more]]'),
    'a name with an extension': script("HANS (V.O.) (CONT'D)", 'Ja.', '[[tr: Yes.]]'),
    'a note on a line and a note alone': script('HANS', 'Eins. [[slower]]', '[[a thought]]', '[[tr: One.]]', 'Zwei.', '[[tr: Two.]]'),
    'what Fountain reads as markup': script('HANS', 'Eins.', '[[tr: 2 \\* 3 is \\_six\\_ [\\[really]\\] ]]'),
    'speeches one after the other': script('HANS', 'Eins.', '[[tr: One.]]', '', 'HANS', 'Zwei.', '[[tr: Two.]]', '', 'MARIE', 'Drei.', '', 'HANS', 'Vier.', '[[tr: Four.]]'),
    'after a page break and a section': script('# Act One', '', 'INT. STATION - NIGHT', '', 'Before.', '', '===', '', 'HANS', 'Eins.', '[[tr: One.]]'),
  };

  for (const [name, via] of [['Final Draft', viaFdx], ['Fade In', viaFadeIn]] as const) {
    for (const [what, src] of Object.entries(CASES)) {
      it(`${name}: ${what}`, () => {
        const back = via(src);
        expect(speeches(back)).toEqual(speeches(src));
        expect(notesOf(back)).toEqual(notesOf(src));
        expect(misplacedMarks(parse(back)).map((m) => m.why)).toEqual(misplacedMarks(parse(src)).map((m) => m.why));
        for (const version of ['none', 'side', 'only'] as const) expect(pages(back, version)).toBe(pages(src, version));
        // And it stays what it is: a second trip changes nothing.
        expect(via(back)).toBe(back);
      });
    }

    it(`${name}: the example script comes back with every translation where it was`, () => {
      const back = via(EXAMPLE);
      const names = (s: string): string[][] => speeches(s);
      // The translation inside the real dual dialogue stays under its line, in italics: no mark there.
      const expected = names(EXAMPLE).map((s) => s.map((line) => line.replace('Auf Wiedersehen! => Goodbye!', 'Auf Wiedersehen! ⏎ Goodbye! => —')));
      expect(names(back)).toEqual(expected);
      // Outside the speeches a translation was written under its words: it comes back as that
      // text, not as a mark, and so it is there in every version.
      const typed = (a: string, b: string, s: string): string => {
        expect(s.split(a).length, a).toBe(2);
        return s.replace(a, b);
      };
      const asText = [
        ['[[tr]]"Zug fällt aus."[[tr: "Train cancelled."]] Nobody', '"Zug fällt aus."\n*"Train cancelled."*\nNobody'],
        ['!"KEIN ZUGANG"\n[[tr: "NO ENTRY"]]', '!"KEIN ZUGANG"\n*"NO ENTRY"*'],
        ['[[tr: Thoughts are free,\nwho can guess them?]]', '~Thoughts are free,\n~who can guess them?'],
        ['> ENDE <\n[[tr: THE END]]', '> ENDE <\n> *THE END* <'],
      ].reduce((s, [a, b]) => typed(a!, b!, s), EXAMPLE);
      expect(back).not.toMatch(/\[\[tr\]\]|Train cancelled\."\]\]/);
      // The rows of the pages, but those of the real dual dialogue (it is a row taller once its
      // translation is text, which can move the end of the page: page banners and gaps are left out).
      const rows = (s: string, version: 'none' | 'side' | 'only'): string[] => pages(s, version).split('\n').filter((l) => l.trim() !== '' && !/Wiedersehen|Goodbye|^────/.test(l));
      for (const version of ['none', 'side', 'only'] as const) expect(rows(back, version)).toEqual(rows(asText, version));
      // With the translations on the side, those are the rows of the script itself.
      expect(rows(back, 'side')).toEqual(rows(EXAMPLE, 'side'));
    });

    it(`${name}: the forms that are not dual dialogues do not come back as marks`, () => {
      const src = CASES['passages and parentheticals']!;
      const exported = (translationsAs: 'under' | 'none' | 'only'): string =>
        name === 'Final Draft' ? fromFdx(toFdx(parse(src), { translationsAs })).fountain : fromFadeIn(toFadeIn(parse(src), { translationsAs })).fountain;
      for (const form of ['under', 'none', 'only'] as const) expect(exported(form)).not.toContain('[[tr:');
      expect(pages(exported('none'), 'side')).toBe(pages(src, 'none'));
      expect(exported('under')).toContain('Zwei.\n*Two.*\n');
    });
  }

  it('a real dual dialogue between the same character twice is read as a translation: nobody talks over their own voice', () => {
    const back = viaFdx(script('BOB', 'Left.', '', 'BOB ^', 'Right.'));
    expect(back).toBe('BOB\nLeft.\n[[tr: Right.]]\n');
  });

  it('loses the stress of a translation that is stressed from end to end, the only known difference', () => {
    expect(viaFdx(script('HANS', 'Nein!', '[[tr: *No!*]]'))).toBe('HANS\nNein!\n[[tr: No!]]\n');
  });
});

describe('Real files: no dual dialogue is read as a translation by mistake', () => {
  const inflate = (d: Uint8Array): Uint8Array => new Uint8Array(inflateRawSync(d));
  const files = ['test/fixtures/fdx', 'test/fixtures/samples', 'test/core/__snapshots__', 'test/core/__snapshots__/fadein']
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir).filter((f) => /\.(?:fdx|fadein)$/.test(f)).map((f) => join(dir, f)));

  it('finds the file written by another program that we keep, with its dual dialogue', () => {
    expect(files).toContain(join('test/fixtures/fdx', 'fadein-reference.fdx'));
  });

  // Private scripts are named by their number only.
  files.forEach((file, i) => {
    it(`file ${i + 1} (${file.endsWith('.fdx') ? 'Final Draft' : 'Fade In'})`, () => {
      const r = file.endsWith('.fdx') ? fromFdx(readFileSync(file, 'utf8')) : fromFadeIn(fadeInDocument(new Uint8Array(readFileSync(file)), inflate));
      expect(r.translations).toEqual({ read: 0, kept: 0 });
      expect(r.fountain).not.toMatch(/\[\[tr:/i);
    });
  });

  it('keeps their dual dialogues', () => {
    const duals = files.filter((f) => f.endsWith('.fdx')).map((f) => {
      const xml = readFileSync(f, 'utf8');
      return [xml.split('<DualDialogue>').length - 1, parse(fromFdx(xml).fountain).elements.filter((e) => e.kind === 'dualDialogue').length];
    });
    for (const [inFile, imported] of duals) expect(imported).toBe(inFile);
    expect(duals.reduce((n, d) => n + d[0]!, 0)).toBeGreaterThan(0);
  });
});
