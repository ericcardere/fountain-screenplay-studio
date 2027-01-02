import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromFdx, parse, toFdx, type FdxOptions } from '../../../src/core';
import { children, describeContent, parseXml, textOf, vocabulary, type XmlNode } from './xml';

const REFERENCE_FDX = readFileSync('test/fixtures/fdx/fadein-reference.fdx', 'utf8');
const REFERENCE_FOUNTAIN = readFileSync('test/fixtures/fdx/fadein-reference.fountain', 'utf8');
const DEMO = readFileSync('examples/demo.fountain', 'utf8');

const exportXml = (src: string, options: Partial<FdxOptions> = {}): XmlNode => parseXml(toFdx(parse(src), options));
const content = (src: string, options: Partial<FdxOptions> = {}): string[] => describeContent(exportXml(src, options));

describe('FDX export: valid XML', () => {
  it('produces well-formed UTF-8 XML for the demo and the reference script', () => {
    expect(() => parseXml(toFdx(parse(DEMO)))).not.toThrow();
    expect(() => parseXml(toFdx(parse(REFERENCE_FOUNTAIN)))).not.toThrow();
  });

  it('escapes &, < and > and keeps quotes readable', () => {
    const xml = toFdx(parse('Tom & Jerry <3 "quotes" \'single\'.'));
    expect(xml).toContain('<Text>Tom &amp; Jerry &lt;3 "quotes" \'single\'.</Text>');
  });

  it('removes characters XML forbids and turns line separators into line breaks', () => {
    const src = `Bell${String.fromCharCode(7)} rings.${String.fromCharCode(0x2028)}Then silence. Half emoji ${String.fromCharCode(0xd83c)}!`;
    const xml = toFdx(parse(src));
    expect(() => parseXml(xml)).not.toThrow();
    expect(xml).toContain('<Text>Bell rings.\nThen silence. Half emoji !</Text>');
  });

  it('stays well-formed on random documents', () => {
    let seed = 11;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY #1#', 'BOB', 'BOB ^', '(beat)', 'Hi & bye', '<', '>', '"', '*', '**', '_', '[[n]]', '/* b */', '~la',
      '> X <', '> CUT', '===', '# S', '= syn', 'Title: T', String.fromCharCode(1), String.fromCharCode(0x2028), String.fromCharCode(0xdc00), ''];
    for (let d = 0; d < 300; d++) {
      let src = '';
      const n = Math.floor(next() * 30);
      for (let i = 0; i < n; i++) src += (pieces[Math.floor(next() * pieces.length)] ?? '') + (next() < 0.5 ? '\n' : '\n\n');
      for (const o of [{}, { boneyard: 'note', sections: 'summary', synopses: 'note' } as const]) {
        try {
          parseXml(toFdx(parse(src), o));
        } catch (e) {
          throw new Error(`document ${JSON.stringify(src)}: ${(e as Error).message}`);
        }
      }
    }
    expect(true).toBe(true);
  });
});

/**
 * What FadeIn's file has no use for and every template of Final Draft 12 and 13 with words in its
 * header has: the tab stop that puts the page number at the right of them.
 */
const FINAL_DRAFT = ['Tabstops', 'Tabstop', 'Tabstop@Position', 'Tabstop@Type'];

describe('FDX export: follows the real file', () => {
  it('uses only elements and attributes found in the file exported by FadeIn, or in the headers of Final Draft', () => {
    const allowed = new Set([...vocabulary(parseXml(REFERENCE_FDX)), ...FINAL_DRAFT]);
    const fonts = 'Title: THE FILM\nTitle Font: Arial 72 bold\n\n> THE FILM [[font: title]] <\n\nText.\n';
    const used = new Set([...vocabulary(exportXml(DEMO)), ...vocabulary(exportXml(REFERENCE_FOUNTAIN, { boneyard: 'note', sections: 'summary' })), ...vocabulary(exportXml(fonts)), ...vocabulary(exportXml('Text.', { header: 'A', footer: 'B' }))]);
    expect([...used].filter((v) => !allowed.has(v))).toEqual([]);
  });

  it('writes the same blocks in the same order as the real file', () => {
    const order = (root: XmlNode): string[] => children(root).map((c) => c.name);
    const ours = order(exportXml(DEMO));
    const theirs = order(parseXml(REFERENCE_FDX));
    expect(ours.filter((n) => theirs.includes(n))).toEqual(theirs.filter((n) => ours.includes(n)));
  });
});

describe('FDX export: mapping', () => {
  it('maps every element to its paragraph type', () => {
    expect(content('INT. HOUSE - DAY #4A#\n\nBob enters.\n\nBOB (V.O.)\n(beat)\nHi.\nBye.\n\nCUT TO:\n\n> THE END <')).toEqual([
      'Scene Heading [Number=4A]: INT. HOUSE - DAY',
      'Action: Bob enters.',
      'Character: BOB (V.O.)',
      'Parenthetical: (beat)',
      'Dialogue: Hi.⏎Bye.',
      'Transition: CUT TO:',
      'Action [Alignment=Center]: THE END',
    ]);
  });

  it('writes styles like Final Draft (Bold, Italic, Underline, combined with +)', () => {
    expect(content('*i* **b** ***bi*** _u_ _**bu**_ *_iu_* ***_all_***')).toEqual([
      'Action: {Italic}i{/} {Bold}b{/} {Bold+Italic}bi{/} {Underline}u{/} {Bold+Underline}bu{/} {Italic+Underline}iu{/} {Bold+Italic+Underline}all{/}',
    ]);
  });

  it('keeps line breaks, indentation (tabs as four spaces) and the empty line kept by two spaces', () => {
    expect(content('    One\n\tTwo\n\nBOB\nA\n  \nB')).toEqual(['Action:     One⏎    Two', 'Character: BOB', 'Dialogue: A⏎⏎B']);
  });

  it('wraps dual dialogue and marks page breaks on the next paragraph', () => {
    expect(content('A\nOne.\n\nB ^\nTwo.\n\n===\n\nAfter.')).toEqual([
      '<dual dialogue>',
      '  Character: A',
      '  Dialogue: One.',
      '  Character: B',
      '  Dialogue: Two.',
      'Action [StartsNewPage=Yes]: After.',
    ]);
  });

  it('keeps names and extensions as typed (Final Draft shows character names in capitals itself)', () => {
    expect(content("@McCLANE (on the radio) (CONT'D)\nYippie.")[0]).toBe("Character: McCLANE (on the radio) (CONT'D)");
  });

  it('turns notes into script notes on their paragraph, standalone notes on the next one', () => {
    const root = exportXml('Bob[[check]] runs.\n\n[[alone\non two lines]]\n\nHe stops.');
    const paras = children(children(root, 'Content')[0]!, 'Paragraph');
    const notes = (p: XmlNode): string[][] => children(p, 'ScriptNote').map((n) => children(n, 'Paragraph').map((x) => textOf(children(x, 'Text')[0]!)));
    expect(paras.map(notes)).toEqual([[['check']], [['alone', 'on two lines']]]);
    expect(describeContent(root)).toEqual(['Action (+1 note): Bob runs.', 'Action (+1 note): He stops.']);
  });

  it('puts sections in script notes and scene synopses in the scene summary (defaults)', () => {
    const root = exportXml('# Act One\n\n= About the act.\n\nINT. A - DAY\n\n= About the scene.\n\nBob.\n\n= Later in the scene.');
    const heading = children(children(root, 'Content')[0]!, 'Paragraph')[0]!;
    const summary = children(children(heading, 'SceneProperties')[0]!, 'Summary')[0]!;
    expect(children(summary, 'Paragraph').map((p) => textOf(children(p, 'Text')[0]!))).toEqual(['About the scene.', 'Later in the scene.']);
    // A synopsis right after a section describes the section (spec example): it stays with it.
    const note = children(heading, 'ScriptNote')[0]!;
    expect(children(note, 'Paragraph').map((p) => textOf(children(p, 'Text')[0]!))).toEqual(['# Act One', '= About the act.']);
  });

  it('writes musical notes in a font that has them, which Final Draft\'s own Courier has not, and they come back', () => {
    const [eighth, beamed] = [String.fromCharCode(0x266a), String.fromCharCode(0x266b)];
    const src = `ANNA\n~La la la\nA radio: ${eighth}${beamed} and ${beamed}\n\nRain ${eighth}.\n`;
    const texts = children(children(exportXml(src), 'Content')[0]!, 'Paragraph').flatMap((x) => children(x, 'Text'));
    const inNoteFont = texts.filter((t) => t.attrs['Font'] === 'Courier New').map((t) => [textOf(t), t.attrs['Style']]);
    expect(inNoteFont).toEqual([[beamed, 'Italic'], [eighth + beamed, undefined], [beamed, undefined], [eighth, undefined]]);
    expect(texts.filter((t) => !t.attrs['Font']).some((t) => /[\u266a\u266b]/.test(textOf(t)))).toBe(false);
    expect(texts.map(textOf).join('')).toContain(`${beamed} La la la`);
    const back = fromFdx(toFdx(parse(src))).fountain;
    expect(toFdx(parse(back))).toBe(toFdx(parse(src)));
    expect(back).toContain(`A radio: ${eighth}${beamed} and ${beamed}`);
  });

  it('honours the options for sections, synopses, notes, boneyard and lyrics', () => {
    const src = '# Act\n\n= Syn\n\nINT. A - DAY\n\nBob[[n]] /* old */runs.\n\n~La la';
    expect(content(src, { sections: 'omit', synopses: 'omit', notes: 'omit', boneyard: 'omit' })).toEqual([
      'Scene Heading: INT. A - DAY',
      'Action: Bob runs.',
      'Dialogue: {Italic}♫ La la{/}',
    ]);
    expect(content(src, { sections: 'summary', synopses: 'note', boneyard: 'note', lyrics: 'action' })).toEqual([
      'Scene Heading (+summary): INT. A - DAY',
      'Action (+2 note): Bob runs.',
      'Action: {Italic}♫ La la{/}',
    ]);
  });

  it('gives each scene its page and length in eighths from the layout', () => {
    const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}.`).join('\n');
    const root = exportXml(`INT. A - DAY\n\nShort.\n\nINT. B - DAY\n\n${filler}\n\nINT. C - DAY\n\nEnd.`, { paper: 'letter' });
    const props = children(children(root, 'Content')[0]!, 'Paragraph')
      .filter((p) => p.attrs['Type'] === 'Scene Heading')
      .map((p) => children(p, 'SceneProperties')[0]!.attrs);
    expect(props.map((p) => [p['Page'], p['Length']])).toEqual([
      ['1', '1/8'],
      ['1', '1 1/8'],
      ['2', '1/8'],
    ]);
  });

  it('writes the title page as positioned lines and the labels for split speeches', () => {
    const root = exportXml('Title: My Film\nAuthor: Me\nContact: me@x.com\n\nAction.', { paper: 'letter', moreLabel: '(À SUIVRE)', continuedLabel: '(SUITE)' });
    const paras = children(children(children(root, 'TitlePage')[0]!, 'Content')[0]!, 'Paragraph');
    // One row fewer than a US Letter page: it fits whatever paper Final Draft uses.
    expect(paras).toHaveLength(53);
    const filled = paras.map((p, i) => [i, p.attrs['Alignment'], children(p, 'Text').map(textOf).join('')]).filter((x) => x[2]);
    expect(filled).toEqual([
      [18, 'Center', 'My Film'],
      [20, 'Center', 'Me'],
      [52, 'Left', 'me@x.com'],
    ]);
    const breaks = children(children(root, 'MoresAndContinueds')[0]!, 'DialogueBreaks')[0]!.attrs;
    expect([breaks['DialogueBottom'], breaks['DialogueTop'], breaks['AutomaticCharacterContinueds']]).toEqual(['(À SUIVRE)', '(SUITE)', 'No']);
  });
});

describe('FDX export: header and footer', () => {
  const around = (options: Partial<FdxOptions>): XmlNode => children(exportXml('Title: T\n\nText.', options), 'HeaderAndFooter')[0]!;
  const paragraph = (node: XmlNode, which: string): XmlNode => children(children(node, which)[0]!, 'Paragraph')[0]!;
  const words = (p: XmlNode): string => children(p).map((c) => (c.name === 'DynamicLabel' ? `<${c.attrs['Type']}>` : c.name === 'Text' ? textOf(c) : '')).join('');

  it('writes the header at the left of the page number, from the second page on, and the footer on every page', () => {
    const node = around({ header: 'THE TRAIN · Draft <2>', footer: 'Confidential & private' });
    expect(node.attrs).toEqual({ HeaderFirstPage: 'No', HeaderVisible: 'Yes', FooterFirstPage: 'Yes', FooterVisible: 'Yes', StartingPage: '1' });
    const header = paragraph(node, 'Header');
    expect(words(header)).toBe('THE TRAIN · Draft <2>\t<Page #>.');
    expect(header.attrs['Alignment']).toBe('Left');
    expect(children(children(header, 'Tabstops')[0]!).map((t) => t.attrs)).toEqual([{ Position: '7.25', Type: 'Right' }]);
    const footer = paragraph(node, 'Footer');
    expect([footer.attrs['Alignment'], words(footer)]).toEqual(['Left', 'Confidential & private']);
  });

  it('writes the page number alone at the right when there is no header, and hides an empty footer', () => {
    for (const options of [{}, { header: '', footer: '' }]) {
      const node = around(options);
      expect([node.attrs['FooterVisible'], node.attrs['FooterFirstPage']]).toEqual(['No', 'No']);
      const header = paragraph(node, 'Header');
      expect([header.attrs['Alignment'], words(header), children(header, 'Tabstops').length]).toEqual(['Right', '<Page #>.', 0]);
      expect(words(paragraph(node, 'Footer'))).toBe('');
    }
  });

  it('leaves the title page as it is: the page number only', () => {
    const title = (options: Partial<FdxOptions>): XmlNode => children(children(exportXml('Title: T\n\nText.', options), 'TitlePage')[0]!, 'HeaderAndFooter')[0]!;
    expect(title({ header: 'A', footer: 'B' })).toEqual(title({}));
  });
});

/** Line diff (longest common subsequence): "  " same, "- " FadeIn only, "+ " Fountain Screenplay Studio only. */
function diff(a: string[], b: string[]): string[] {
  const m = a.length;
  const n = b.length;
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (j < n && (i === m || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      out.push(`+ ${b[j]}`);
      j++;
    } else {
      out.push(`- ${a[i]}`);
      i++;
    }
  }
  return out;
}

describe('FDX export: title page and styles', () => {
  it('wraps long title page values itself, so the page never spills over (seen in Final Draft)', () => {
    const src = 'Title: Film\nContact: me@x.com\nNotes: Demonstration file for Fountain Screenplay Studio. It uses every part of the Fountain syntax.\n\nx';
    const paras = children(children(children(exportXml(src), 'TitlePage')[0]!, 'Content')[0]!, 'Paragraph');
    expect(paras).toHaveLength(53);
    const right = paras.filter((p) => p.attrs['Alignment'] === 'Right').map((p) => children(p, 'Text').map(textOf).join(''));
    expect(right).toEqual(['Demonstration file for', 'Fountain Screenplay Studio. It', 'uses every part of the', 'Fountain syntax.']);
    expect(right.every((l) => l.length <= 30)).toBe(true);
  });

  it('shows character names and transitions as typed; scene headings in bold capitals, like the preview', () => {
    const styles = (options: Partial<FdxOptions> = {}): Record<string, string | undefined> =>
      Object.fromEntries(children(exportXml('x', options), 'ElementSettings').map((e) => [e.attrs['Type'], children(e, 'FontSpec')[0]!.attrs['Style']]));
    const bold = styles();
    expect([bold['Scene Heading'], bold['Character'], bold['Transition']]).toEqual(['Bold+AllCaps', '', '']);
    expect(styles({ boldSceneHeadings: false })['Scene Heading']).toBe('AllCaps');
    // As in a script saved by Final Draft with bold headings: the bold is in the element style only, never on the text.
    expect(content('INT. A - *DAY*')).toEqual(['Scene Heading: INT. A - {Italic}DAY{/}']);
    expect(content('INT. A - *DAY*', { boldSceneHeadings: false })).toEqual(['Scene Heading: INT. A - {Italic}DAY{/}']);
  });
});

describe('FDX export: snapshots', () => {
  it('exports the demo and the reference script as expected', async () => {
    await expect(toFdx(parse(DEMO))).toMatchFileSnapshot('../__snapshots__/demo.fdx');
    await expect(toFdx(parse(REFERENCE_FOUNTAIN), { paper: 'letter' })).toMatchFileSnapshot('../__snapshots__/fadein-reference.fdx');
  });

  it('records how our export of the reference script differs from FadeIn\'s', async () => {
    const theirs = describeContent(parseXml(REFERENCE_FDX));
    const ours = describeContent(exportXml(REFERENCE_FOUNTAIN, { paper: 'letter' }));
    const header = [
      '# Script paragraphs: FadeIn (-) versus Fountain Screenplay Studio (+), same lines unmarked.',
      '# Generated by test/core/export/fdx.test.ts. Explanations in docs/fdx.md.',
      '',
    ];
    await expect([...header, ...diff(theirs, ours)].join('\n') + '\n').toMatchFileSnapshot('../../fixtures/fdx/fadein-vs-export.diff');
  });
});
