import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FdxImportError, fromFdx, layout, layoutToText, parse, toFdx } from '../../../src/core';
import { parseXml, textContent } from '../../../src/core/import/xml';
import { generateScript } from '../../bench/generate';

const FADEIN = readFileSync('test/fixtures/fdx/fadein-reference.fdx', 'utf8');
const DEMO = readFileSync('examples/demo.fountain', 'utf8');
const BOM = String.fromCharCode(0xfeff);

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

/** A minimal Final Draft file around some paragraphs. */
const fdx = (content: string, extra = ''): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Version="5"><Content>${content}</Content>${extra}</FinalDraft>`;
const para = (type: string, text: string, attrs = ''): string => `<Paragraph Type="${type}"${attrs}><Text>${text}</Text></Paragraph>`;
const body = (content: string, extra = ''): string => fromFdx(fdx(content, extra)).fountain;

describe('XML reading', () => {
  it('accepts what other programs write: comments, CDATA, doctype, single quotes, a byte order mark', () => {
    const root = parseXml(`${BOM}<?xml version='1.0'?><!DOCTYPE x [<!ENTITY y 'z'>]><!-- c --><a b='1 &amp; 2'><![CDATA[<raw> & ]]>&lt;&#233;&#x20AC;&unknown;</a>`);
    expect(root.attrs['b']).toBe('1 & 2');
    expect(textContent(root)).toBe('<raw> & <é€&unknown;');
  });

  it('refuses a broken structure', () => {
    expect(() => parseXml('<a><b></a></b>')).toThrow(/closes/);
    expect(() => parseXml('<a>')).toThrow(/never closed/);
    expect(() => parseXml('just text')).toThrow(/no root/);
  });
});

describe('Final Draft import', () => {
  it('turns each paragraph into the same Fountain element, forcing it where needed', () => {
    expect(
      body(
        para('Scene Heading', 'INT. HOUSE - DAY', ' Number="12A"') +
          para('Action', 'Bob enters.') +
          para('Character', 'BOB (V.O.)') +
          para('Parenthetical', 'quietly') +
          para('Dialogue', 'Hello.') +
          para('Transition', 'CUT TO:') +
          para('Scene Heading', 'FLASHBACK') +
          para('Action', 'LOUD NOISE\nThen silence.') +
          para('Character', 'McCLANE') +
          para('Dialogue', 'Yippee.') +
          para('Transition', 'FADE OUT.') +
          para('Action', 'THE END', ' Alignment="Center"'),
      ),
    ).toBe(
      [
        'INT. HOUSE - DAY #12A#',
        'Bob enters.',
        'BOB (V.O.)\n(quietly)\nHello.',
        'CUT TO:',
        '.FLASHBACK',
        '!LOUD NOISE\nThen silence.',
        '@McCLANE\nYippee.',
        '> FADE OUT.',
        '> THE END <',
      ].join('\n\n') + '\n',
    );
  });

  it('writes bold, italics and underline as Fountain emphasis, never across spaces at the edges or line breaks', () => {
    const runs =
      '<Text Style="Bold">Bold with </Text><Text Style="Bold+Italic">italic</Text><Text Style="Bold"> inside.</Text><Text> </Text><Text Style="Underline">Under</Text><Text Style="Italic">Two\nlines</Text>';
    expect(body(`<Paragraph Type="Action">${runs}</Paragraph>`)).toBe('**Bold with *italic* inside.** _Under_*Two*\n*lines*\n');
  });

  it('escapes what Fountain would read as markup', () => {
    expect(body(para('Action', 'Stars *a* _b_ \\c [[d]] /* e */'))).toBe('Stars \\*a\\* \\_b\\_ \\\\c [\\[d]\\] /\\* e \\*/\n');
    expect(body(para('Action', 'First line\n#hashtag\n~tilde\n=equal\n===\n.dot'))).toBe('First line\n\\#hashtag\n\\~tilde\n\\=equal\n\\===\n\\.dot\n');
    expect(body(para('Character', 'ANNA') + para('Dialogue', '(not a parenthetical) said she'))).toBe('ANNA\n\\(not a parenthetical) said she\n');
  });

  it('keeps an empty line inside a speech with two spaces, and the dual dialogue', () => {
    expect(body(para('Character', 'BOB') + para('Dialogue', 'One.') + para('Dialogue', '\nTwo.'))).toBe('BOB\nOne.\n' + '  ' + '\nTwo.\n');
    const dual = `<Paragraph><DualDialogue>${para('Character', 'ANNA')}${para('Dialogue', 'Left.')}${para('Character', 'BOB')}${para('Dialogue', 'Right.')}</DualDialogue></Paragraph>`;
    expect(body(dual)).toBe('ANNA\nLeft.\n\nBOB ^\nRight.\n');
  });

  it('shows in capitals what Final Draft shows in capitals (element style AllCaps)', () => {
    const settings =
      '<ElementSettings Type="Scene Heading"><FontSpec Style="AllCaps"/></ElementSettings><ElementSettings Type="Character"><FontSpec Style="AllCaps"/></ElementSettings>';
    expect(body(para('Scene Heading', 'int. house - day') + para('Character', 'anna') + para('Dialogue', 'hi.'), settings)).toBe('INT. HOUSE - DAY\n\nANNA\nhi.\n');
  });

  it('puts back sections and synopses (from notes and scene summaries), and keeps other notes', () => {
    const note = (lines: string[]): string => `<ScriptNote>${lines.map((l) => `<Paragraph><Text>${l}</Text></Paragraph>`).join('')}</ScriptNote>`;
    const heading = `<Paragraph Type="Scene Heading">${note(['# ACT ONE', '= The setup.'])}<SceneProperties><Summary><Paragraph><Text>Marc waits.</Text></Paragraph></Summary></SceneProperties><Text>INT. A - DAY</Text></Paragraph>`;
    const action = `<Paragraph Type="Action">${note(['Check this.'])}<Text>Bob runs.</Text></Paragraph>`;
    const paren = `${para('Character', 'BOB')}<Paragraph Type="Parenthetical">${note(['why?'])}<Text>(quietly)</Text></Paragraph>${para('Dialogue', 'Hi.')}`;
    const transition = `<Paragraph Type="Transition">${note(['maybe'])}<Text>CUT TO:</Text></Paragraph>`;
    expect(body(heading + action + paren + transition)).toBe(
      ['# ACT ONE', '= The setup.', 'INT. A - DAY', '= Marc waits.', 'Bob runs. [[Check this.]]', 'BOB\n(quietly [[why?]])\nHi.', '[[maybe]]', 'CUT TO:'].join('\n\n') + '\n',
    );
  });

  it('keeps text the writer cut (struck out or hidden) in boneyard, where it prints nothing', () => {
    const cut = (type: string, text: string): string => `<Paragraph Type="${type}"><Text Style="Strikeout">${text}</Text></Paragraph>`;
    const src = body(
      para('Action', 'Kept.') +
        cut('Scene Heading', 'INT. ESCALIER') +
        cut('Action', 'Gone */ too.') +
        cut('Character', 'MARIE') +
        cut('Dialogue', 'Cut speech.') +
        para('Action', 'Back.') +
        para('Character', 'BOB') +
        para('Dialogue', 'One.') +
        cut('Dialogue', 'Cut line.') +
        para('Dialogue', 'Two.') +
        '<Paragraph Type="Action"><Text>Partly </Text><Text Style="Strikeout+Italic">cut</Text><Text> text.</Text><Text Style="HiddenText"> hidden</Text></Paragraph>',
    );
    expect(src).toBe(
      // Inside, the text stays Fountain (escaped): it reads right if the boneyard marks are removed.
      ['Kept.', '/*\nINT. ESCALIER\n\nGone \\* / too.\n\nMARIE\nCut speech.\n*/', 'Back.', 'BOB\nOne. /*Cut line.*/\nTwo.', 'Partly /*cut*/ text./* hidden*/'].join('\n\n') + '\n',
    );
    // Printed, the cut text leaves no trace: the same pages as without it.
    expect(pages(src)).toBe(pages('Kept.\n\nBack.\n\nBOB\nOne.\nTwo.\n\nPartly  text.\n'));
  });

  it('keeps the space of empty paragraphs and of line breaks at the start of a paragraph', () => {
    const empty = (type: string, attrs = ''): string => `<Paragraph Type="${type}"${attrs}/>`;
    expect(
      body(
        empty('Action') + para('Character', 'BOB') + para('Dialogue', 'Hi.') + empty('Action') + para('Action', 'Le titre :') +
          para('Action', '\nLE PONT :', ' Alignment="Center"') + para('Action', '\nINT. NOT A HEADING') + empty('General'),
      ),
    ).toBe('BOB\nHi.\n\n!\n\nLe titre :\n\n> <\n> LE PONT : <\n\n!\nINT. NOT A HEADING\n');
    // Printed like Final Draft: an empty paragraph is its space before plus one empty row.
    expect(pages('BOB\nHi.\n\n!\n\nLe titre :\n').split('\n').slice(1, 7).map((l) => l.trim())).toEqual(['BOB', 'Hi.', '', '', '', 'Le titre :']);
  });

  it('marks page breaks', () => {
    expect(body(para('Action', 'Before.') + para('Action', 'After.', ' StartsNewPage="Yes"'))).toBe('Before.\n\n===\n\nAfter.\n');
  });

  it('matches the title page lines to Fountain keys by their place and content', () => {
    const tp = (align: string, text: string): string => `<Paragraph Alignment="${align}"><Text>${text}</Text></Paragraph>`;
    const title = `<TitlePage><Content>${tp('Center', 'THE LAST TRAIN')}${tp('Center', '')}${tp('Center', 'Written by')}${tp('Center', 'Ana Silva')}${tp('Center', 'Based on the novel')}${tp('Left', 'March 3, 2026')}${tp('Left', 'ana@example.com\n555 0100 200')}${tp('Right', '(c) 2026 Ana Silva')}${tp('Right', 'Second draft for the')}${tp('Right', 'producers.')}</Content></TitlePage>`;
    expect(fromFdx(fdx(para('Action', 'Go.'), title)).fountain).toBe(
      'Title: THE LAST TRAIN\nCredit: Written by\nAuthor: Ana Silva\nSource: Based on the novel\nDraft date: March 3, 2026\nContact:\n    ana@example.com\n    555 0100 200\nCopyright: (c) 2026 Ana Silva\nNotes: Second draft for the producers.\n\nGo.\n',
    );
  });

  it('takes the first block of centred lines as the title when there is no credit line of its own', () => {
    const tp = (align: string, text: string): string => (text ? `<Paragraph Alignment="${align}"><Text>${text}</Text></Paragraph>` : `<Paragraph Alignment="${align}"/>`);
    const title = `<TitlePage><Content>${tp('Center', 'LE PONT :')}${tp('Center', '')}${tp('Center', 'PREMIÈRE PARTIE')}${tp('Center', '')}${tp('Center', '')}${tp('Center', '')}${tp('Center', 'Réalisation : A. B.')}${tp('Center', 'Scénario : C. D. &amp; E. F.')}${tp('Left', '')}${tp('Left', 'Mai 2019')}</Content></TitlePage>`;
    expect(fromFdx(fdx(para('Action', 'Go.'), title)).fountain).toBe(
      'Title:\n    LE PONT :\n    PREMIÈRE PARTIE\nAuthor:\n    Réalisation : A. B.\n    Scénario : C. D. & E. F.\nDraft date: Mai 2019\n\nGo.\n',
    );
  });

  it('leaves an ellipsis at the start of a line alone (it is not a forced heading)', () => {
    expect(body(para('Action', '... dans le couloir.\n...et après.'))).toBe('... dans le couloir.\n...et après.\n');
    expect(parse('... dans le couloir.\n').elements[0]?.kind).toBe('action');
  });

  it('never lets a first line be read as a title page when there is none', () => {
    expect(body(para('Action', 'Notes: bring coffee.'))).toBe('!Notes: bring coffee.\n');
  });

  it('reports paragraph types Fountain has not, imported as action', () => {
    const r = fromFdx(fdx(para('Shot', 'CLOSE ON BOB') + para('Montage Header', 'Montage') + para('Montage Header', 'Again')));
    expect(r.fountain).toBe('CLOSE ON BOB\n\nMontage\n\nAgain\n');
    expect(r.unknownTypes).toEqual([{ type: 'Montage Header', count: 2 }]);
  });

  it('says why a file cannot be imported', () => {
    const reason = (xml: string): string | undefined => {
      try {
        fromFdx(xml);
        return undefined;
      } catch (e) {
        return e instanceof FdxImportError ? e.reason : 'other';
      }
    };
    expect(reason('not xml at all <')).toBe('notXml');
    expect(reason('<html><body/></html>')).toBe('notFinalDraft');
    expect(reason('<FinalDraft><TitlePage/></FinalDraft>')).toBe('noScript');
  });

  it('takes what a paragraph does not say from the element settings, as Final Draft does', () => {
    const settings = (type: string, style: string, alignment: string, newPage: string): string =>
      `<ElementSettings Type="${type}"><FontSpec Style="${style}"/><ParagraphSpec Alignment="${alignment}" StartsNewPage="${newPage}"/></ElementSettings>`;
    expect(
      body(
        para('Action', 'Bob leaves.') +
          para('End of Act', 'end of act one') +
          para('New Act', 'ACT TWO') +
          // What the paragraph says wins: its alignment, the style of its text.
          para('End of Act', 'END', ' Alignment="Left"') +
          '<Paragraph Type="New Act"><Text Style="Italic">ACT THREE</Text></Paragraph>',
        settings('New Act', 'Bold+Underline+AllCaps', 'Center', 'Yes') + settings('End of Act', 'Bold+Underline+AllCaps', 'Center', 'No'),
      ),
    ).toBe(['Bob leaves.', '> _**END OF ACT ONE**_ <', '===', '# ACT TWO', '> _**ACT TWO**_ <', '_**END**_', '===', '# ACT THREE', '> *ACT THREE* <'].join('\n\n') + '\n');
  });

  it('gives a run with a style of its own only that style (no capitals of the element)', () => {
    const caps = '<ElementSettings Type="Character"><FontSpec Style="AllCaps"/></ElementSettings>';
    const cue = `<Paragraph Type="Character"><Text>walter (V.O.)</Text><Text Style=""> (cont'd</Text><Text>)</Text></Paragraph>`;
    expect(body(cue + para('Dialogue', 'Hi.'), caps)).toBe("WALTER (V.O.) (cont'd)\nHi.\n");
  });

  it('indents dialogue printed outside a speech (a card, a sign) to where Final Draft prints it', () => {
    const indents = (action: number, dialogue: number): string =>
      `<ElementSettings Type="Action"><ParagraphSpec LeftIndent="${action}"/></ElementSettings><ElementSettings Type="Dialogue"><ParagraphSpec LeftIndent="${dialogue}"/></ElementSettings>`;
    const card = para('Action', 'He reads:') + '<Paragraph Type="Dialogue"><Text>Dear Bob --\n\nSee you.</Text></Paragraph>';
    expect(body(card, indents(1.25, 2.25))).toBe('He reads:\n\n          Dear Bob --\n\n          See you.\n');
    expect(body(card)).toBe('He reads:\n\n          Dear Bob --\n\n          See you.\n');
    expect(body(card, indents(1.5, 2.38))).toContain('\n         Dear Bob --');
    expect(body(para('Action', 'He reads:') + para('Parenthetical', '(smiling)'))).toBe('He reads:\n\n               (smiling)\n');
  });

  it('keeps the parentheses of a parenthetical outside its emphasis, so Fountain still reads one', () => {
    const src = body(`${para('Character', 'BOB')}<Paragraph Type="Parenthetical"><Text Style="Italic">(to himself)</Text></Paragraph>${para('Dialogue', 'Hi.')}<Paragraph Type="Parenthetical"><Text>(half </Text><Text Style="Bold">loud)</Text></Paragraph>${para('Dialogue', 'Ho.')}`);
    expect(src).toBe('BOB\n(*to himself*)\nHi.\n(half **loud**)\nHo.\n');
    expect(parse(src).elements[0]).toMatchObject({ kind: 'dialogueBlock', children: [{ kind: 'parenthetical' }, { kind: 'dialogue' }, { kind: 'parenthetical' }, { kind: 'dialogue' }] });
  });

  it('keeps a heading the paragraph centres (THE END) centred, in the style of headings', () => {
    const bold = '<ElementSettings Type="Scene Heading"><FontSpec Style="Bold+AllCaps"/></ElementSettings>';
    expect(body(para('Scene Heading', 'the end', ' Alignment="Center"'), bold)).toBe('> **THE END** <\n');
    expect(body(para('Scene Heading', 'int. house - day'), bold)).toBe('INT. HOUSE - DAY\n');
  });

  it('turns an empty dialogue paragraph outside a speech into space, not an empty lyric', () => {
    expect(body(para('Action', 'Bob laughs.') + '<Paragraph Type="Dialogue"><Text Style="Bold"></Text></Paragraph>' + para('Action', 'He leaves.'))).toBe('Bob laughs.\n\n!\n\nHe leaves.\n');
  });

  it('imports the file FadeIn wrote', async () => {
    const r = fromFdx(FADEIN);
    expect(r.unknownTypes).toEqual([]);
    await expect(r.fountain).toMatchFileSnapshot('../__snapshots__/fadein-reference.imported.fountain');
    const script = parse(r.fountain);
    expect(script.titlePage?.entries.map((e) => e.key.text)).toEqual(['Title', 'Credit', 'Author', 'Draft date', 'Contact', 'Copyright']);
    expect(script.elements.flatMap((e) => (e.kind === 'sceneHeading' ? [e.sceneNumber?.text] : []))).toEqual(['1', '1A', '2', '3', '4', '4', '5']);
    expect(script.elements.filter((e) => e.kind === 'dualDialogue')).toHaveLength(1);
  });

  it('gives back the same pages after an export to Final Draft (demo and long scripts)', () => {
    for (const [name, src] of [
      ['demo', DEMO],
      ['generated 1', generateScript(60_000, 1)],
      ['generated 7', generateScript(120_000, 7)],
      ['generated 42', generateScript(30_000, 42)],
    ] as const) {
      const script = withTwoVoices(src);
      // Final Draft has nothing for several blank lines in a row between action paragraphs: one is kept.
      const comparable = script.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');
      expect(pages(fromFdx(toFdx(parse(script))).fountain), name).toBe(pages(comparable));
    }
  });

  it('is stable: importing what it exported prints the same pages, on random documents', () => {
    let seed = 3;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY', 'BOB', 'BOB ^', '(beat)', 'Hi', '**b**', '*i*', '_u_', '[[n]]', '/*', '*/', '>', '<', '~', '@', '!', '.', '#1#', '===', 'CUT TO:', 'Title:', 'é', '\t', '  ', ' ', 'Some longer action text', '# Act', '= syn', 'McX', '\\*', ''];
    for (let d = 0; d < 200; d++) {
      let src = '';
      const n = Math.floor(next() * 25);
      for (let i = 0; i < n; i++) {
        const k = Math.floor(next() * 4);
        for (let j = 0; j < k; j++) src += pieces[Math.floor(next() * pieces.length)];
        src += ['\n', '\n', '\n\n'][Math.floor(next() * 3)];
      }
      const once = fromFdx(toFdx(parse(src))).fountain;
      const twice = fromFdx(toFdx(parse(once))).fountain;
      expect(pages(twice), JSON.stringify(src)).toBe(pages(once));
    }
  });
});
