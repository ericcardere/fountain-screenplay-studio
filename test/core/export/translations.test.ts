/**
 * Bilingual scripts in the Final Draft and Fade In exports: a speech with translations as a
 * dual dialogue with the same name on both sides, and the other forms; outside a speech, a
 * translation under the words it translates, in the same paragraph.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromFadeIn, fromFdx, parse, toFadeIn, toFdx, type FdxOptions } from '../../../src/core';
import { children, describeContent, parseXml, textOf, vocabulary } from './xml';

const script = (...lines: string[]): string => lines.join('\n') + '\n';
const EXAMPLE = readFileSync('examples/bilingual.fountain', 'utf8');
const REFERENCE_FDX = readFileSync('test/fixtures/fdx/fadein-reference.fdx', 'utf8');

/** The paragraphs of the Final Draft file, one line each. */
const fdx = (src: string, options: Partial<FdxOptions> = {}): string[] => describeContent(parseXml(toFdx(parse(src), options)));

/** The paragraphs of the Fade In file, one line each: "Style [dual]: text", italics as {i}. */
function fadeIn(src: string, options: Partial<FdxOptions> = {}): string[] {
  const root = parseXml(toFadeIn(parse(src), options));
  return children(children(root, 'paragraphs')[0]!, 'para').map((p) => {
    const style = children(p, 'style')[0]!;
    const text = children(p, 'text')
      .map((t) => {
        const marks = ['bold', 'italic', 'underline'].filter((a) => t.attrs[a] === '1').map((a) => a[0]).join('');
        return marks ? `{${marks}}${textOf(t)}{/}` : textOf(t);
      })
      .join('')
      .replace(/\n/g, '⏎');
    return `${style.attrs['basestyle']}${style.attrs['dualdialogue'] ? ' [dual]' : ''}${p.attrs['note'] !== undefined ? ` (note ${JSON.stringify(p.attrs['note'])})` : ''}: ${text}`;
  });
}

const SPEECH = script('HANS', '(in German)', 'Wo ist er?', '[[tr: Where is he?]]', '(beat)', 'Ich habe dich was gefragt. [[tr: I asked you a question.]]', '', 'MARIE', "I don't speak German.");

describe('Final Draft export of a bilingual script: a dual dialogue with the same name on both sides', () => {
  it('writes the speech on the left and its translation on the right in italics, the parentheticals on both sides', () => {
    expect(fdx(SPEECH)).toEqual([
      '<dual dialogue>',
      '  Character: HANS',
      '  Parenthetical: (in German)',
      '  Dialogue: Wo ist er?',
      '  Parenthetical: (beat)',
      '  Dialogue: Ich habe dich was gefragt.',
      '  Character: HANS',
      '  Parenthetical: (in German)',
      '  Dialogue: {Italic}Where is he?{/}',
      '  Parenthetical: (beat)',
      '  Dialogue: {Italic}I asked you a question.{/}',
      'Character: MARIE',
      "Dialogue: I don't speak German.",
    ]);
  });

  it('is the form of the export unless told otherwise', () => {
    expect(fdx(SPEECH, { translationsAs: 'dual' })).toEqual(fdx(SPEECH));
  });

  it('keeps the name as typed on both sides, extensions included', () => {
    expect(fdx(script('HANS (O.S.)', 'Ja.', '[[tr: Yes.]]')).filter((l) => l.includes('Character'))).toEqual(['  Character: HANS (O.S.)', '  Character: HANS (O.S.)']);
  });

  it('makes a stressed word of the translation upright, and keeps bold and underline', () => {
    expect(fdx(script('HANS', '*Nein!* Danke.', '[[tr: *No*, **never**, _ever_, ***not at all***.]]')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: {Italic}Nein!{/} Danke.',
      '  Character: HANS',
      '  Dialogue: No{Italic}, {/}{Bold+Italic}never{/}{Italic}, {/}{Italic+Underline}ever{/}{Italic}, {/}{Bold}not at all{/}{Italic}.{/}',
    ]);
  });

  it('gives each translated passage a paragraph of its own on both sides, in the same order', () => {
    expect(fdx(script('HANS', 'Eins.', 'Noch eins.', '[[tr: One.', 'One more.]]', 'Zwei. [[tr: Two.]]', 'Drei.', '[[tr: Three.]]')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: Eins.⏎Noch eins.',
      '  Dialogue: Zwei.',
      '  Dialogue: Drei.',
      '  Character: HANS',
      '  Dialogue: {Italic}One.⏎One more.{/}',
      '  Dialogue: {Italic}Two.{/}',
      '  Dialogue: {Italic}Three.{/}',
    ]);
    // Without marks the same lines are one paragraph, as ever.
    expect(fdx(script('HANS', 'Eins.', 'Noch eins.', 'Zwei.', 'Drei.'))).toEqual(['Character: HANS', 'Dialogue: Eins.⏎Noch eins.⏎Zwei.⏎Drei.']);
  });

  it('leaves the right side empty after the last translation: no parenthetical alone there', () => {
    expect(fdx(script('HANS', 'Danke.', '[[tr: Thank you.]]', '(beat)', 'Thank you.', '(leaving)', 'Bye.')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: Danke.',
      '  Parenthetical: (beat)',
      '  Dialogue: Thank you.',
      '  Parenthetical: (leaving)',
      '  Dialogue: Bye.',
      '  Character: HANS',
      '  Dialogue: {Italic}Thank you.{/}',
    ]);
    expect(fdx(script('HANS', 'Danke. [[tr: Thank you.]]', 'Thank you.')).slice(1)).toEqual(['  Character: HANS', '  Dialogue: Danke.', '  Dialogue: Thank you.', '  Character: HANS', '  Dialogue: {Italic}Thank you.{/}']);
  });

  it('keeps the place of lines without a translation when a translation follows them', () => {
    // Before a parenthetical, nothing is needed: the parenthetical is on both sides.
    expect(fdx(script('HANS', 'Hello.', '(beat)', 'Danke.', '[[tr: Thank you.]]')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: Hello.',
      '  Parenthetical: (beat)',
      '  Dialogue: Danke.',
      '  Character: HANS',
      '  Parenthetical: (beat)',
      '  Dialogue: {Italic}Thank you.{/}',
    ]);
    // Lines closed by an empty mark, then translated lines: an empty paragraph on the right.
    expect(fdx(script('HANS', 'Hello. [[tr:]]', 'Danke.', '[[tr: Thank you.]]')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: Hello.',
      '  Dialogue: Danke.',
      '  Character: HANS',
      '  Dialogue: ',
      '  Dialogue: {Italic}Thank you.{/}',
    ]);
  });

  it('keeps the lines of a mark, joins two marks in a row, and translates lyrics', () => {
    expect(fdx(script('HANS', '~La la', '~Lo lo', '[[tr: La la', 'Lo lo, in English]]', '[[tr: and more]]')).slice(1)).toEqual([
      '  Character: HANS',
      '  Dialogue: {Italic}♫ La la⏎♫ Lo lo{/}',
      '  Character: HANS',
      // The translation of lyrics has their note before each of its lines.
      '  Dialogue: {Italic}♫ La la⏎♫ Lo lo, in English⏎♫ and more{/}',
    ]);
  });

  it('exports a speech without translation as ever, and one whose marks translate nothing', () => {
    const plain = ['Character: HANS', 'Parenthetical: (low)', 'Dialogue: Eins.⏎Zwei.'];
    expect(fdx(script('HANS', '(low)', 'Eins.', 'Zwei.'))).toEqual(plain);
    expect(fdx(script('HANS', '[[tr: lost]]', '(low [[tr: lost too]])', 'Eins.', 'Zwei. [[tr:]]'))).toEqual(plain);
  });

  it('puts a translation under its lines, in italics, inside a real dual dialogue', () => {
    expect(fdx(script('HANS', 'Eins.', '[[tr: One.]]', 'Zwei.', '', 'GRETA ^', '(loud)', 'Drei. [[tr: *Three*.]]'))).toEqual([
      '<dual dialogue>',
      '  Character: HANS',
      '  Dialogue: Eins.',
      '  Dialogue: {Italic}One.{/}',
      '  Dialogue: Zwei.',
      '  Character: GRETA',
      '  Parenthetical: (loud)',
      '  Dialogue: Drei.',
      '  Dialogue: Three{Italic}.{/}',
    ]);
  });

  it('keeps the notes of the speech on its left side, and never writes a mark as a note', () => {
    const xml = toFdx(parse(script('[[before]]', '', 'HANS', 'Eins. [[slower]]', '[[a thought]]', '[[tr: One.]]', '(beat [[in the beat]])', 'Zwei.', '[[tr: Two.]]')));
    const notes = (node: ReturnType<typeof parseXml>, out: string[] = []): string[] => {
      if (node.name === 'ScriptNote') out.push(children(node, 'Paragraph').map((p) => children(p, 'Text').map(textOf).join('')).join('|'));
      for (const c of node.children) if (typeof c !== 'string') notes(c, out);
      return out;
    };
    const content = children(parseXml(xml), 'Content')[0]!;
    expect(notes(content)).toEqual(['before', 'slower', 'in the beat', 'a thought']);
    expect(describeContent(parseXml(xml))).toEqual([
      '<dual dialogue>',
      '  Character: HANS',
      '  Dialogue (+1 note): Eins. ',
      '  Parenthetical (+1 note): (beat )',
      '  Dialogue (+1 note): Zwei.',
      '  Character: HANS',
      '  Dialogue: {Italic}One.{/}',
      '  Parenthetical: (beat )',
      '  Dialogue: {Italic}Two.{/}',
    ]);
    expect(xml).not.toContain('tr:');
    expect(toFdx(parse(script('HANS', 'Eins. [[slower]]', '[[tr: One.]]')), { notes: 'omit' })).not.toContain('slower');
  });

  it('starts the pair on a new page when the speech does', () => {
    const xml = toFdx(parse(script('Before.', '', '===', '', 'HANS', 'Eins.', '[[tr: One.]]')));
    expect(xml).toMatch(/<Paragraph StartsNewPage="Yes">\s*<DualDialogue>/);
  });

  it('measures the scenes as they are spoken: page and length do not count the translations', () => {
    const scene = (marks: boolean): string => script('INT. STATION - NIGHT', '', ...Array.from({ length: 30 }, (_, i) => ['HANS', `Zeile ${i}.`, ...(marks ? [`[[tr: A much longer line in the other language, number ${i}, which wraps over more than one row.]]`] : []), '']).flat(), 'INT. TRAIN - NIGHT', '', 'End.');
    const props = (src: string): string[] => [...toFdx(parse(src)).matchAll(/<SceneProperties ([^>]*?)\/?>/g)].map((m) => m[1]!);
    expect(props(scene(true))).toEqual(props(scene(false)));
  });

  it('uses only elements and attributes found in a real Final Draft file', () => {
    const allowed = vocabulary(parseXml(REFERENCE_FDX));
    for (const translationsAs of ['dual', 'under', 'none', 'only'] as const) {
      expect([...vocabulary(parseXml(toFdx(parse(EXAMPLE), { translationsAs })))].filter((v) => !allowed.has(v))).toEqual([]);
    }
  });
});

describe('Final Draft export of a bilingual script: the other forms', () => {
  it('underneath: each translation under the lines it translates, in italics, in the same speech', () => {
    expect(fdx(SPEECH, { translationsAs: 'under' })).toEqual([
      'Character: HANS',
      'Parenthetical: (in German)',
      'Dialogue: Wo ist er?',
      'Dialogue: {Italic}Where is he?{/}',
      'Parenthetical: (beat)',
      'Dialogue: Ich habe dich was gefragt.',
      'Dialogue: {Italic}I asked you a question.{/}',
      'Character: MARIE',
      "Dialogue: I don't speak German.",
    ]);
  });

  it('translation only: each translation in place of the lines it translates, the rest as spoken', () => {
    expect(fdx(script('HANS', '(in German)', 'Wo ist er?', '[[tr: Where is *he*?]]', '(beat)', 'Danke.', '', 'MARIE ^', 'Hier. [[tr: Here.]]'), { translationsAs: 'only' })).toEqual([
      '<dual dialogue>',
      '  Character: HANS',
      '  Parenthetical: (in German)',
      '  Dialogue: {Italic}Where is {/}he{Italic}?{/}',
      '  Parenthetical: (beat)',
      '  Dialogue: Danke.',
      '  Character: MARIE',
      '  Dialogue: {Italic}Here.{/}',
    ]);
  });

  it('without translations: the file of the script without its marks', () => {
    const bare = SPEECH.replace(/ ?\[\[tr:[^\]]*\]\]\n?/g, (m) => (m.startsWith(' ') ? '\n' : ''));
    expect(bare).not.toContain('[[');
    expect(fdx(SPEECH, { translationsAs: 'none' })).toEqual(fdx(bare));
    expect(fdx(SPEECH, { translationsAs: 'none' })).toEqual(['Character: HANS', 'Parenthetical: (in German)', 'Dialogue: Wo ist er?', 'Parenthetical: (beat)', 'Dialogue: Ich habe dich was gefragt.', 'Character: MARIE', "Dialogue: I don't speak German."]);
  });

  it('a script without translations is the same file in every form', () => {
    const src = readFileSync('examples/demo.fountain', 'utf8');
    const plain = toFdx(parse(src), { translationsAs: 'none' });
    for (const translationsAs of ['dual', 'under', 'only'] as const) expect(toFdx(parse(src), { translationsAs })).toBe(plain);
  });
});

describe('Fade In export of a bilingual script', () => {
  it('writes the two speeches one after the other, the first name marked as a dual dialogue, the translation in italics', () => {
    expect(fadeIn(SPEECH)).toEqual([
      'Character [dual]: HANS',
      'Parenthetical: in German',
      'Dialogue: Wo ist er?',
      'Parenthetical: beat',
      'Dialogue: Ich habe dich was gefragt.',
      'Character: HANS',
      'Parenthetical: in German',
      'Dialogue: {i}Where is he?{/}',
      'Parenthetical: beat',
      'Dialogue: {i}I asked you a question.{/}',
      'Character: MARIE',
      "Dialogue: I don't speak German.",
    ]);
  });

  it('follows the same forms as the Final Draft export', () => {
    expect(fadeIn(SPEECH, { translationsAs: 'under' })).toEqual([
      'Character: HANS',
      'Parenthetical: in German',
      'Dialogue: Wo ist er?',
      'Dialogue: {i}Where is he?{/}',
      'Parenthetical: beat',
      'Dialogue: Ich habe dich was gefragt.',
      'Dialogue: {i}I asked you a question.{/}',
      'Character: MARIE',
      "Dialogue: I don't speak German.",
    ]);
    expect(fadeIn(SPEECH, { translationsAs: 'only' }).slice(0, 5)).toEqual(['Character: HANS', 'Parenthetical: in German', 'Dialogue: {i}Where is he?{/}', 'Parenthetical: beat', 'Dialogue: {i}I asked you a question.{/}']);
    expect(fadeIn(SPEECH, { translationsAs: 'none' }).slice(0, 5)).toEqual(['Character: HANS', 'Parenthetical: in German', 'Dialogue: Wo ist er?', 'Parenthetical: beat', 'Dialogue: Ich habe dich was gefragt.']);
  });

  it('keeps what stands before the speech (a note, a page break) on the first name of the pair', () => {
    const lines = fadeIn(script('Before.', '', '===', '', '[[careful]]', '', 'HANS', 'Eins.', '[[tr: One.]]'));
    expect(lines.slice(1)).toEqual(['Character [dual] (note "careful"): HANS', 'Dialogue: Eins.', 'Character: HANS', 'Dialogue: {i}One.{/}']);
    expect(toFadeIn(parse(script('Before.', '', '===', '', 'HANS', 'Eins.', '[[tr: One.]]')))).toMatch(/pagebreakbefore="1"[^>]*dualdialogue="1"|dualdialogue="1"[^>]*pagebreakbefore="1"/);
  });

  it('counts the pages of the script as it is spoken', () => {
    const src = Array.from({ length: 60 }, (_, i) => script('HANS', `Zeile ${i}.`, `[[tr: A much longer line in the other language, number ${i}, which wraps over more than one row.]]`, '')).join('');
    const count = (text: string): string | undefined => /pagecount="(\d+)"/.exec(toFadeIn(parse(text)))?.[1];
    expect(count(src)).toBe(count(src.replace(/\[\[tr:[^\]]*\]\]\n/g, '')));
  });
});

describe('Final Draft and Fade In export: translations outside speeches', () => {
  const QUOTE = script('On the screen, the minister: [[tr]]"Nein, *niemals*."[[tr: "No, *never*."]], then he leaves.');
  const SIDE = ['dual', 'under'] as const;

  it('writes the translation under the words it translates, in italics, in the same paragraph, and goes on under it', () => {
    for (const translationsAs of SIDE) {
      expect(fdx(QUOTE, { translationsAs })).toEqual(['Action: On the screen, the minister: "Nein, {Italic}niemals{/}.",{Italic}⏎"No, {/}never{Italic}."{/}⏎then he leaves.']);
      expect(fadeIn(QUOTE, { translationsAs })).toEqual(['Action: On the screen, the minister: "Nein, {i}niemals{/}.",{i}⏎"No, {/}never{i}."{/}⏎then he leaves.']);
    }
  });

  it('translation only: the translation in place of the words, in italics; without: the paragraph as it is spoken', () => {
    expect(fdx(QUOTE, { translationsAs: 'only' })).toEqual(['Action: On the screen, the minister: {Italic}"No, {/}never{Italic}."{/}, then he leaves.']);
    expect(fdx(QUOTE, { translationsAs: 'none' })).toEqual(['Action: On the screen, the minister: "Nein, {Italic}niemals{/}.", then he leaves.']);
    expect(fadeIn(QUOTE, { translationsAs: 'only' })).toEqual(['Action: On the screen, the minister: {i}"No, {/}never{i}."{/}, then he leaves.']);
    expect(fadeIn(QUOTE, { translationsAs: 'none' })).toEqual(['Action: On the screen, the minister: "Nein, {i}niemals{/}.", then he leaves.']);
  });

  it('never writes a mark as a script note, in any form, and keeps the ordinary notes', () => {
    const src = script('The minister[[who?]]: [[tr]]"Nein."[[tr: "No."]] He leaves.', '', '> TITEL <', '[[tr: TITLE]]', '', '~Ein Lied', '[[tr: A song]]', '', '> ENDE <', '[[a thought]]');
    for (const translationsAs of ['dual', 'under', 'only', 'none'] as const) {
      const notes = (xml: string): string[] => [...xml.matchAll(/<ScriptNote[\s\S]*?<\/ScriptNote>/g)].map((m) => m[0].replace(/<[^>]+>/g, '').trim());
      expect(notes(toFdx(parse(src), { translationsAs })), translationsAs).toEqual(['who?', 'a thought']);
      expect(toFdx(parse(src), { translationsAs })).not.toMatch(/tr:|\[\[/);
      const fadeInNotes = fadeIn(src, { translationsAs }).flatMap((l) => /\(note ("[^"]*")\)/.exec(l)?.[1] ?? []);
      expect(fadeInNotes, translationsAs).toEqual(['"who?"', '"a thought"']);
      expect(toFadeIn(parse(src), { translationsAs })).not.toMatch(/tr:|\[\[/);
    }
  });

  it('keeps a title on the screen and a centred line with their translation, the centred one centred', () => {
    const src = script('!"WIR SCHAFFEN DAS."', '[[tr: "WE CAN DO THIS."]]', '', '> TITEL <', '[[tr: TITLE]]');
    for (const translationsAs of SIDE) {
      expect(fdx(src, { translationsAs })).toEqual(['Action: "WIR SCHAFFEN DAS."{Italic}⏎"WE CAN DO THIS."{/}', 'Action [Alignment=Center]: TITEL{Italic}⏎TITLE{/}']);
    }
    expect(fdx(src, { translationsAs: 'only' })).toEqual(['Action: {Italic}"WE CAN DO THIS."{/}', 'Action [Alignment=Center]: {Italic}TITLE{/}']);
    expect(fdx(src, { translationsAs: 'none' })).toEqual(['Action: "WIR SCHAFFEN DAS."', 'Action [Alignment=Center]: TITEL']);
    expect(fadeIn(src, { translationsAs: 'under' })).toEqual(['Action: "WIR SCHAFFEN DAS."{i}⏎"WE CAN DO THIS."{/}', 'Action: TITEL{i}⏎TITLE{/}']);
  });

  it('sets the translation upright under lyrics, which are in italics, and in italics in their place', () => {
    const src = script('~Ein Lied [[tr: A *sad* song]]', '~Zwei', '[[tr: Two]]');
    for (const translationsAs of SIDE) {
      expect(fdx(src, { translationsAs })).toEqual(['Dialogue: {Italic}♫ Ein Lied{/}⏎♫ A {Italic}sad{/} song{Italic}⏎♫ Zwei{/}⏎♫ Two']);
    }
    expect(fdx(src, { translationsAs: 'only' })).toEqual(['Dialogue: {Italic}♫ A {/}sad{Italic} song⏎♫ Two{/}']);
    expect(fdx(src, { translationsAs: 'none' })).toEqual(['Dialogue: {Italic}♫ Ein Lied⏎♫ Zwei{/}']);
    expect(fdx(src, { translationsAs: 'under', lyrics: 'action' })).toEqual(['Action: {Italic}♫ Ein Lied{/}⏎♫ A {Italic}sad{/} song{Italic}⏎♫ Zwei{/}⏎♫ Two']);
  });

  it('sets the translation upright under the lyrics of a speech too, when it is written underneath', () => {
    const src = script('HANS', '~La la', '[[tr: La la, *sung*]]', 'Ja. [[tr: Yes.]]');
    expect(fdx(src, { translationsAs: 'under' })).toEqual(['Character: HANS', 'Dialogue: {Italic}♫ La la{/}', 'Dialogue: ♫ La la, {Italic}sung{/}', 'Dialogue: Ja.', 'Dialogue: {Italic}Yes.{/}']);
    // In the second column, and in place of the lyrics, a translation is in italics like the others.
    expect(fdx(src, { translationsAs: 'dual' }).slice(-2)).toEqual(['  Dialogue: {Italic}♫ La la, {/}sung', '  Dialogue: {Italic}Yes.{/}']);
    expect(fdx(src, { translationsAs: 'only' })).toEqual(['Character: HANS', 'Dialogue: {Italic}♫ La la, {/}sung', 'Dialogue: {Italic}Yes.{/}']);
  });

  it('keeps a centred line in a chosen font in that font, its translation with it', () => {
    const xml = toFdx(parse(script('> TITEL [[font: Times New Roman 24]] <', '[[tr: TITLE]]')), { translationsAs: 'under' });
    const texts = [...xml.matchAll(/<Text ([^>]*)>([^<]*)<\/Text>/g)].filter((m) => /TITEL|TITLE/.test(m[2]!));
    expect(texts.map((m) => m[2]!.trim())).toEqual(['TITEL', 'TITLE']);
    for (const m of texts) expect(m[1]).toMatch(/Font="Times New Roman"/);
    expect(xml).not.toMatch(/font:|tr:/);
  });

  it('comes back from the file as the text it is, an italic line under the words, not as a mark', () => {
    const back = 'On the screen, the minister: "Nein, *niemals*.",\n*"No,* never*."*\nthen he leaves.';
    expect(fromFdx(toFdx(parse(QUOTE), { translationsAs: 'under' })).fountain.trim()).toBe(back);
    expect(fromFadeIn(toFadeIn(parse(QUOTE), { translationsAs: 'under' })).fountain.trim()).toBe(back);
    expect(fromFdx(toFdx(parse(QUOTE), { translationsAs: 'only' })).fountain.trim()).toBe('On the screen, the minister: *"No,* never*."*, then he leaves.');
  });

  it('leaves a paragraph without marks, and a block of ordinary notes, as they were', () => {
    const src = script('He waits. [[slow]]', '', '> ENDE <', '[[a thought]]', '', '[[alone]]', '', 'Done.');
    const plain = toFdx(parse(src), { translationsAs: 'none' });
    for (const translationsAs of ['dual', 'under', 'only'] as const) expect(toFdx(parse(src), { translationsAs })).toBe(plain);
    // A block of notes goes on the paragraph that follows it.
    expect(fdx(src)).toEqual(['Action (+1 note): He waits. ', 'Action [Alignment=Center]: ENDE', 'Action (+2 note): Done.']);
  });
});
