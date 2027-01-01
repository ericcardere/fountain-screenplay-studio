import { existsSync, readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fadeInDocument, fadeInFile, FadeInImportError, fromFadeIn, layout, layoutToText, parse, toFadeIn, zip } from '../../../src/core';
import { generateScript } from '../../bench/generate';

const DEMO = readFileSync('examples/demo.fountain', 'utf8');
/** The sample document of the Open Screenplay Format, fetched by `npm run samples` (not ours to publish). */
const OFFICIAL_SAMPLE = 'test/fixtures/samples/OSF-4.0.xml';
const deflate = (d: Uint8Array): Uint8Array => new Uint8Array(deflateRawSync(d));
const inflate = (d: Uint8Array): Uint8Array => new Uint8Array(inflateRawSync(d));
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

/** The printed body pages, as text (title page and non-printing annotations left out). */
function pages(src: string): string {
  const r = layout(parse(src));
  return layoutToText({ ...r, pages: r.pages.filter((p) => p.kind === 'body') })
    .split('\n')
    .filter((l) => !l.startsWith('»'))
    .join('\n');
}

/**
 * The generated scripts have dual dialogues with the same name on both sides. The import
 * reads those as a speech and its translation (see translations-import.test.ts): here the
 * second name is made another one, so that they stay the dual dialogues they are.
 */
function withTwoVoices(src: string): string {
  const ends = parse(src).elements.flatMap((e) => (e.kind === 'dualDialogue' && e.left.character.name.text === e.right.character.name.text ? [e.right.character.name.range.end.offset] : []));
  return ends.reduceRight((text, at) => `${text.slice(0, at)} II${text.slice(at)}`, src);
}

/** The built-in styles as Fade In writes them (indents in tenths of a millimetre from the margins). */
const STYLES = [
  '<style name="Normal Text" builtin="1" builtin_index="0" font="Courier Prime" size="12"/>',
  '<style name="Scene Heading" builtin="1" builtin_index="1" basestyle="Normal Text" bold="1" numbering="true" allcaps="1"/>',
  '<style name="Action" builtin="1" builtin_index="2" basestyle="Normal Text"/>',
  '<style name="Character" builtin="1" builtin_index="3" basestyle="Normal Text" leftindent="635"/>',
  '<style name="Parenthetical" builtin="1" builtin_index="4" basestyle="Normal Text" leftindent="508" rightindent="508"/>',
  '<style name="Dialogue" builtin="1" builtin_index="5" basestyle="Normal Text" leftindent="330" rightindent="254"/>',
  '<style name="Transition" builtin="1" builtin_index="6" basestyle="Normal Text" align="right" leftindent="1016" rightindent="127"/>',
  '<style name="Shot" builtin="1" builtin_index="7" basestyle="Normal Text" allcaps="1"/>',
].join('');

/** A minimal Fade In document around some paragraphs. */
const document = (paras: string, extra = '', styles = STYLES): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<document type="Open Screenplay Format document" version="40"><settings page_width="2159" page_height="2794" margin_left="381" margin_right="254"/><styles>${styles}</styles><paragraphs>${paras}</paragraphs>${extra}</document>`;
/** A paragraph: `texts` is its text, or its <text> elements. */
const para = (style: string, texts: string, attrs = '', styleAttrs = ''): string =>
  `<para${attrs}><style basestyle="${style}"${styleAttrs}/>${texts.startsWith('<text') ? texts : `<text>${texts}</text>`}</para>`;
const body = (paras: string, extra = '', styles = STYLES): string => fromFadeIn(document(paras, extra, styles)).fountain;

describe('Fade In import: the file', () => {
  it('takes the document out of the archive', () => {
    const xml = document(para('Action', 'Rain.'));
    expect(fadeInDocument(fadeInFile(xml, deflate), inflate)).toBe(xml);
    // Whatever else the archive holds, and whatever the case of the name.
    const other = zip([{ name: 'notes.txt', data: bytes('x') }, { name: 'Document.XML', data: bytes(xml) }], deflate);
    expect(fadeInDocument(other, inflate)).toBe(xml);
  });

  it('accepts the bare document too, with or without a byte order mark', () => {
    const xml = document(para('Action', 'Rain.'));
    expect(fadeInDocument(bytes(xml), inflate)).toBe(xml);
    expect(fadeInDocument(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(xml)]), inflate)).toBe(xml);
  });

  it('says what is wrong with a file it cannot import', () => {
    const reason = (run: () => unknown): string => {
      try {
        run();
      } catch (e) {
        return e instanceof FadeInImportError ? e.reason : String(e);
      }
      return 'imported';
    };
    expect(reason(() => fadeInDocument(bytes('Just some text.'), inflate))).toBe('notZip');
    expect(reason(() => fadeInDocument(zip([{ name: 'a.txt', data: bytes('x') }], deflate), inflate))).toBe('notFadeIn');
    const damaged = fadeInFile(document(para('Action', 'Rain. '.repeat(40))), deflate);
    damaged[60] = damaged[60]! ^ 0xff;
    expect(reason(() => fadeInDocument(damaged, inflate))).toBe('damaged');
    expect(reason(() => fromFadeIn('<document><paragraphs>'))).toBe('notXml');
    expect(reason(() => fromFadeIn('<FinalDraft><Content/></FinalDraft>'))).toBe('notFadeIn');
    expect(reason(() => fromFadeIn('<document type="Open Screenplay Format document" version="40"><styles/></document>'))).toBe('noScript');
  });
});

describe('Fade In import: paragraphs', () => {
  it('imports each built-in style as the Fountain element of the same kind', () => {
    const src = body(
      [
        para('Scene Heading', 'Int. kitchen - day'),
        para('Action', 'Rain on the window.'),
        para('Character', 'ANNA'),
        para('Parenthetical', '(low)'),
        para('Dialogue', 'Not now.'),
        para('Transition', 'CUT TO:'),
        para('Shot', 'close on the door'),
        para('Normal Text', 'Plain text.'),
      ].join(''),
    );
    expect(src).toBe('INT. KITCHEN - DAY\n\nRain on the window.\n\nANNA\n(low)\nNot now.\n\nCUT TO:\n\nCLOSE ON THE DOOR\n\nPlain text.\n');
  });

  it('adds the parentheses Fade In prints around a parenthetical, outside any emphasis', () => {
    const src = body([para('Character', 'ANNA'), para('Parenthetical', 'low'), para('Dialogue', 'Not now.'), para('Parenthetical', '<text italic="1">to him</text>'), para('Dialogue', 'Later.'), para('Parenthetical', '(typed with them)'), para('Dialogue', 'Bye.')].join(''));
    expect(src).toBe('ANNA\n(low)\nNot now.\n(*to him*)\nLater.\n(typed with them)\nBye.\n');
    expect(parse(src).elements[0]).toMatchObject({ kind: 'dialogueBlock', children: [{ kind: 'parenthetical' }, { kind: 'dialogue' }, { kind: 'parenthetical' }, { kind: 'dialogue' }, { kind: 'parenthetical' }, { kind: 'dialogue' }] });
  });

  it('writes forcing marks where the text alone would be read differently', () => {
    const src = body([para('Scene Heading', 'The garden'), para('Character', 'McAvoy'), para('Dialogue', 'Hello.'), para('Transition', 'Later that day'), para('Action', 'INT. is not a scene here')].join(''));
    expect(src).toBe('.THE GARDEN\n\n@McAvoy\nHello.\n\n> Later that day\n\n!INT. is not a scene here\n');
  });

  it('keeps bold, italics and underline, and the line breaks inside a paragraph', () => {
    const texts = '<text>Plain </text><text bold="1">bold</text><text> </text><text italic="1">italic</text><text> </text><text underline="1" bold="1">both</text><text>\nsecond * line</text>';
    expect(body(para('Action', texts))).toBe('Plain **bold** *italic* _**both**_\nsecond \\* line\n');
  });

  it('does not mark as bold a heading that is bold by its style', () => {
    expect(body(para('Scene Heading', '<text bold="1">INT. HALL - NIGHT</text>'))).toBe('INT. HALL - NIGHT\n');
    // A run can say it does not take the style of its paragraph.
    const styles = STYLES.replace('<style name="Action" ', '<style name="Action" italic="1" ');
    expect(body(para('Action', '<text>Slanted </text><text italic="0">upright</text>'), '', styles)).toBe('*Slanted* upright\n');
  });

  it('keeps struck-through text in boneyard: cut by the writer, kept, not printed', () => {
    expect(body(para('Action', '<text>Kept </text><text strikethrough="1">cut</text><text> kept.</text>'))).toBe('Kept /*cut*/ kept.\n');
    expect(body(para('Action', 'Before.') + para('Action', '<text strikethrough="1">A whole paragraph.</text>') + para('Action', 'After.'))).toBe('Before.\n\n/*\nA whole paragraph.\n*/\n\nAfter.\n');
  });

  it('prints in capitals what a style prints in capitals', () => {
    const styles = STYLES.replace('<style name="Character" ', '<style name="Character" allcaps="1" ');
    expect(body(para('Character', 'Anna') + para('Dialogue', 'Yes.'), '', styles)).toBe('ANNA\nYes.\n');
  });

  it('reads a style of the writer as the built-in style it is based on', () => {
    const styles = `${STYLES}<style name="Card" basestyle="Action" align="center" bold="1"/><style name="Whisper" basestyle="Dialogue" italic="1"/><style name="Note to self" basestyle="Normal Text"/><style name="Song lyrics" basestyle="Dialogue"/>`;
    const r = fromFadeIn(document([para('Card', 'THREE YEARS LATER'), para('Character', 'ANNA'), para('Whisper', 'Come closer.'), para('Note to self', 'Check the date.'), para('Song lyrics', 'La la la')].join(''), '', styles));
    expect(r.fountain).toBe('> **THREE YEARS LATER** <\n\nANNA\n*Come closer.*\n\nCheck the date.\n\n~La la la\n');
    expect(r.unknownTypes).toEqual([]);
  });

  it('imports a style the file does not define as action, and says so', () => {
    const r = fromFadeIn(document(para('Mystery', 'Something.') + para('Mystery', 'Else.')));
    expect(r.fountain).toBe('Something.\n\nElse.\n');
    expect(r.unknownTypes).toEqual([{ type: 'Mystery', count: 2 }]);
  });

  it('keeps centred paragraphs and forced page breaks', () => {
    const src = body([para('Action', 'THE END', '', ' align="center"'), para('Scene Heading', 'Int. hall - day', '', ' pagebreakbefore="1"'), para('Scene Heading', 'End of act one', '', ' align="center"')].join(''));
    expect(src).toBe('> THE END <\n\n===\n\nINT. HALL - DAY\n\n> **END OF ACT ONE** <\n');
  });

  it('keeps the scene numbers the file shows, and only those', () => {
    const paras = para('Scene Heading', 'Int. hall - day', ' number="1"') + para('Scene Heading', 'Ext. street - day', ' number="1A"') + para('Scene Heading', 'Ext. park - day', ' number=""');
    expect(body(paras)).toBe('INT. HALL - DAY #1#\n\nEXT. STREET - DAY #1A#\n\nEXT. PARK - DAY\n');
    expect(body(paras, '', STYLES.replace('numbering="true"', 'numbering="false"'))).toBe('INT. HALL - DAY\n\nEXT. STREET - DAY\n\nEXT. PARK - DAY\n');
  });

  it('puts the two speeches of a dual dialogue side by side', () => {
    const speeches = (second: string): string =>
      [para('Character', 'ANNA', '', ' dualdialogue="1"'), para('Dialogue', 'Left.'), para('Character', 'MARC', '', second), para('Parenthetical', '(at once)'), para('Dialogue', 'Right.'), para('Action', 'Silence.')].join('');
    const expected = 'ANNA\nLeft.\n\nMARC ^\n(at once)\nRight.\n\nSilence.\n';
    // The format's sample marks the first character only; Fade In 5 marks both.
    expect(body(speeches(''))).toBe(expected);
    expect(body(speeches(' dualdialogue="1"'))).toBe(expected);
    expect(parse(expected).elements[0]?.kind).toBe('dualDialogue');
  });

  it('leaves alone a marked speech that no other speech follows', () => {
    expect(body(para('Character', 'ANNA', '', ' dualdialogue="1"') + para('Dialogue', 'Alone.') + para('Action', 'Silence.'))).toBe('ANNA\nAlone.\n\nSilence.\n');
  });

  it('turns notes into Fountain notes, and synopses into synopses', () => {
    const src = body(
      [
        para('Scene Heading', 'Int. hall - day', ' note="Check the light." synopsis="Anna comes home."'),
        para('Action', 'She waits.', ' note="First note.&#10;&#10;Second note,&#10;on two lines."'),
        para('Action', 'She leaves.', ' synopsis="The turn."'),
        para('Character', 'ANNA', ' note="About her."'),
        para('Dialogue', 'Bye.', ' note="Too short?"'),
      ].join(''),
    );
    expect(src).toBe(
      '[[Check the light.]]\n\nINT. HALL - DAY\n\n= Anna comes home.\n\nShe waits. [[First note.]] [[Second note,\non two lines.]]\n\n= The turn.\n\nShe leaves.\n\n[[About her.]]\n\nANNA\nBye. [[Too short?]]\n',
    );
  });

  it('brings back the sections and synopses our export stored in notes', () => {
    const src = body(para('Scene Heading', 'Int. hall - day', ' note="# Act One&#10;= The beginning.&#10;&#10;## Home"') + para('Action', 'She waits.'));
    expect(src).toBe('# Act One\n\n= The beginning.\n\n## Home\n\nINT. HALL - DAY\n\nShe waits.\n');
  });

  it('sets dialogue that follows no character (a card) as action that prints the same', () => {
    const long = 'A quotation long enough to need more than one row at the width of dialogue, and then some more of it.';
    const src = body(para('Action', 'On screen:') + para('Character', '') + para('Dialogue', long) + para('Action', 'It fades.'));
    const rows = src.split('\n\n')[1]!.split('\n');
    expect(rows.length).toBeGreaterThan(2);
    // Each row starts where dialogue starts (13 characters right of action) and is no wider than dialogue (37 characters).
    for (const row of rows) expect(row).toMatch(/^ {13}\S.{0,36}$/);
    expect(rows.map((r) => r.trim()).join(' ')).toBe(long);
    expect(parse(src).elements.map((e) => e.kind)).toEqual(['action', 'action', 'action']);
  });

  it('drops the empty paragraphs before and after the script, and keeps those inside', () => {
    expect(body([para('Action', ''), para('Action', 'One.'), para('Action', ''), para('Action', 'Two.'), para('Action', '')].join(''))).toBe('One.\n\n!\n\nTwo.\n');
  });
});

describe('Fade In import: title page', () => {
  const row = (text: string, align = ''): string => `<para><style basestyle="Normal Text"${align ? ` align="${align}"` : ''}/><text${text.startsWith('<') ? '' : '>'}${text.startsWith('<') ? text.slice(5) : `${text}</text>`}</para>`;
  const empty = row('');

  it('reads the centred lines as title, credit and author, the others by what they hold', () => {
    const title = `<titlepage>${empty.repeat(3)}${row('<text underline="1">THE LAST TRAIN</text>', 'center')}${empty}${row('Written by', 'center')}${empty}${row('A. Writer', 'center')}${empty.repeat(4)}${row('Copyright (c) 2026')}${empty}${row('Draft of 3 March 2026')}${empty}${row('a.writer@example.com')}</titlepage>`;
    const src = body(para('Action', 'Rain.'), title);
    expect(src).toBe('Title: _THE LAST TRAIN_\nCredit: Written by\nAuthor: A. Writer\nDraft date: Draft of 3 March 2026\nContact: a.writer@example.com\nCopyright: Copyright (c) 2026\n\nRain.\n');
    expect(parse(src).titlePage?.entries.map((e) => e.key.text)).toEqual(['Title', 'Credit', 'Author', 'Draft date', 'Contact', 'Copyright']);
  });

  it('writes no title page for an empty one, and keeps a first line that would be read as one', () => {
    expect(body(para('Action', 'Notes: none.'), `<titlepage>${empty.repeat(5)}</titlepage>`)).toBe('!Notes: none.\n');
  });
});

describe('Fade In import: after our export', () => {
  it('gives back the same pages (demo and long scripts)', () => {
    for (const [name, src] of [
      ['demo', DEMO],
      ['generated 1', generateScript(60_000, 1)],
      ['generated 7', generateScript(120_000, 7)],
      ['generated 42', generateScript(30_000, 42)],
    ] as const) {
      const script = withTwoVoices(src);
      // Fade In has nothing for several blank lines in a row between action paragraphs: one is kept.
      const comparable = script.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');
      expect(pages(fromFadeIn(toFadeIn(parse(script))).fountain), name).toBe(pages(comparable));
    }
  });

  it('keeps sections, synopses, notes, scene numbers, centred text, page breaks and dual dialogue', () => {
    const src = '# Act One\n\n= How it starts.\n\nINT. HALL - DAY #1A#\n\n= Anna comes home.\n\nShe waits. [[Too long?]]\n\n> THE END <\n\n===\n\nANNA\nLeft.\n\nMARC ^\n(at once)\nRight.\n\n.inside #2#\n\n**Bold**, *italic* and _underlined_.\n';
    expect(fromFadeIn(toFadeIn(parse(src))).fountain).toBe(src.replace('.inside', '.INSIDE'));
  });

  it('is stable: importing what it exported prints the same pages, on random documents', () => {
    let seed = 5;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY', 'BOB', 'BOB ^', '(beat)', 'Hi', '**b**', '*i*', '_u_', '[[n]]', '/*', '*/', '>', '<', '~', '@', '!', '.', '#1#', '===', 'CUT TO:', 'Title:', 'é', '\t', '  ', ' ', 'Some longer action text', '# Act', '= syn', 'McX', '\\*', '"', '&', ''];
    for (let d = 0; d < 200; d++) {
      let src = '';
      const n = Math.floor(next() * 25);
      for (let i = 0; i < n; i++) {
        const k = Math.floor(next() * 4);
        for (let j = 0; j < k; j++) src += pieces[Math.floor(next() * pieces.length)];
        src += ['\n', '\n', '\n\n'][Math.floor(next() * 3)];
      }
      const once = fromFadeIn(toFadeIn(parse(src))).fountain;
      const twice = fromFadeIn(toFadeIn(parse(once))).fountain;
      expect(pages(twice), JSON.stringify(src)).toBe(pages(once));
    }
  });
});

describe.skipIf(!existsSync(OFFICIAL_SAMPLE))('Fade In import: the sample document of the format', () => {
  const imported = (): string => fromFadeIn(readFileSync(OFFICIAL_SAMPLE, 'utf8')).fountain;

  it('reads every kind of paragraph the sample shows', () => {
    const r = fromFadeIn(readFileSync(OFFICIAL_SAMPLE, 'utf8'));
    expect(r.unknownTypes).toEqual([]);
    const kinds = parse(r.fountain).elements.map((e) => e.kind);
    for (const kind of ['sceneHeading', 'action', 'dialogueBlock', 'dualDialogue', 'transition', 'centered', 'synopsis', 'pageBreak']) expect(kinds, kind).toContain(kind);
  });

  it('reads its styles: capitals, bold, italics, underline, struck-through text, a centred style of the writer', () => {
    const src = imported();
    expect(src).toContain('\n.SCENE HEADING\n');
    expect(src).toContain('\nCHARACTER\n(parenthetical)\nDialogue\n');
    expect(src).toContain('**Bold text** *Italic text* _Underlined text_ /*Strikethrough text*/');
    expect(src).toMatch(/^> _\*\*Open Screenplay Format v4\.0 .*\*\*_ <$/m);
  });

  it('reads the dual dialogue, the note, the synopsis, the locked scene numbers and the page break', () => {
    const src = imported();
    expect(src).toContain('CHARACTER\nDual dialogue\n\nCHARACTER 2 ^\nDual dialogue\n');
    expect(src).toContain('A paragraph with a note. [[Note content]]');
    expect(src).toContain('= Synopsis content\n\nA paragraph with synopsis content.');
    expect(src).toContain('INT. FIRST LOCATION - DAY #1#');
    expect(src).toContain('===\n\nINT. SECOND LOCATION - NIGHT #2#');
  });

  it('reads its title page', () => {
    const title = parse(imported()).titlePage;
    expect(title?.entries.map((e) => e.key.text)).toEqual(['Title', 'Credit', 'Author', 'Contact', 'Copyright']);
  });
});
