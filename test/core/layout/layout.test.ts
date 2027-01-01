import { describe, expect, it } from 'vitest';
import { layout, layoutToText, parse, type LayoutItem, type LayoutResult, type Page } from '../../../src/core';

const lay = (src: string, paper: 'a4' | 'letter' = 'letter'): LayoutResult => layout(parse(src), { paper });
const text = (src: string, paper: 'a4' | 'letter' = 'letter'): string => layoutToText(lay(src, paper));

function items(page: Page | undefined): LayoutItem[] {
  return (page?.entries ?? []).flatMap((e) => (e.type === 'row' ? e.row.items : []));
}
function rowsOf(page: Page | undefined): LayoutItem[][] {
  return (page?.entries ?? []).flatMap((e) => (e.type === 'row' ? [[...e.row.items]] : []));
}
const itemText = (it: LayoutItem): string => it.runs.map((r) => r.text).join('');

describe('element placement', () => {
  const page = lay(`INT. HOUSE - DAY #12A#

Bob enters.

BOB (V.O.)
(quietly, almost to himself, while looking away)
Hello there.

CUT TO:

> THE END <`).pages[0];
  const byKind = (kind: LayoutItem['kind']): LayoutItem[] => items(page).filter((i) => i.kind === kind);

  it('uses the standard columns', () => {
    expect(byKind('sceneHeading')[0]?.col).toBe(15);
    expect(byKind('action')[0]?.col).toBe(15);
    expect(byKind('character')[0]?.col).toBe(40);
    expect(byKind('dialogue')[0]?.col).toBe(28);
  });

  it('hangs the opening parenthesis one column to the left', () => {
    const p = byKind('parenthetical');
    expect(p.map((i) => i.col)).toEqual([34, 35, 35]);
    expect(p.every((i) => i.col + i.width <= 55)).toBe(true);
  });

  it('right-aligns transitions and centers centered text', () => {
    const t = byKind('transition')[0];
    expect(t && t.col + t.width).toBe(70);
    const c = byKind('centered')[0];
    expect(c && Math.abs(c.col + c.width / 2 - 45)).toBeLessThanOrEqual(0.5);
  });

  it('prints scene numbers in both margins', () => {
    const nums = byKind('sceneNumber');
    expect(nums.map((n) => [itemText(n), n.col])).toEqual([
      ['12A', 10],
      ['12A', 77],
    ]);
  });
});

describe('spacing', () => {
  it('splits a speech only after a row that ends a sentence, like Final Draft; otherwise it moves whole', () => {
    const filler = Array.from({ length: 49 }, (_, i) => `Line ${i}.`).join('\n');
    const oneSentence = 'Si le phare s’éteint encore cette nuit, Camille, il faudra monter là-haut avec la lanterne, et rester près de la fenêtre jusqu’à l’aube pour que le dernier bateau de l’île retrouve enfin son chemin.';
    const pagesOf = (speech: string): string[] => text(`${filler}\n\nMARTIN\n${speech}`, 'letter').split('──── page ').slice(1);
    const split = pagesOf(oneSentence);
    expect(split[0]).not.toContain('(MORE)');
    expect(split[1]).toContain('MARTIN');
    const twoSentences = pagesOf('Une première phrase assez longue pour remplir deux lignes entières de réplique. Et une seconde phrase qui continue encore un peu plus loin.');
    expect(twoSentences.length).toBe(2);
  });

  it('leaves no gap where a note, a section or hidden text sits between action paragraphs', () => {
    const rows = (src: string): string[] => text(src).split('\n').slice(1).filter((l) => !l.startsWith('»')).map((l) => l.trim()).slice(0, 4);
    expect(rows('A.\n\nB.\n')).toEqual(['A.', '', 'B.', '']);
    expect(rows('A.\n\n[[A note.]]\n\nB.\n')).toEqual(['A.', '', 'B.', '']);
    expect(rows('A.\n\n# Act\n\n= Synopsis.\n\nB.\n')).toEqual(['A.', '', 'B.', '']);
    expect(rows('A.\n\n/*Hidden paragraph.*/\n\nB.\n')).toEqual(['A.', '', 'B.', '']);
    expect(rows('A.\n\n/*\nX.\n\nY.\n*/\n\nB.\n')).toEqual(['A.', '', 'B.', '']);
    // Blank lines typed on purpose still print.
    expect(rows('A.\n\n\n\nB.\n')).toEqual(['A.', '', '', '']);
    expect(rows('A.\n\n\n[[A note.]]\n\nB.\n')).toEqual(['A.', '', '', 'B.']);
  });

  it('prints notes in italics where they are only when asked (PDF drafts)', () => {
    const src = 'INT. HOUSE - DAY\n\nBob waits. [[Shorter?]]\n\n[[A note\non two lines.]]\n\nBOB\nHi.';
    const kinds = (printNotes: boolean): string[] =>
      items(layout(parse(src), { printNotes }).pages[0]).map((i) => `${i.kind}:${i.runs.map((r) => (r.italic ? `_${r.text}_` : r.text)).join('')}`);
    expect(kinds(false).filter((k) => k.startsWith('note'))).toEqual([]);
    expect(kinds(true).filter((k) => k.startsWith('note'))).toEqual(['note:_Shorter?_', 'note:_A note_', 'note:_on two lines._']);
    const withNotes = items(layout(parse(src), { printNotes: true }).pages[0]);
    expect(withNotes.find((i) => i.kind === 'note')?.col).toBe(15);
    expect(withNotes.map((i) => i.kind)).toEqual(['sceneHeading', 'action', 'note', 'note', 'note', 'character', 'dialogue']);
  });

  it('prints scene headings and their numbers in bold, unless asked not to', () => {
    const styles = (it: LayoutItem): string[] => it.runs.map((r) => `${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}:${r.text}`);
    const heading = (options: { boldSceneHeadings?: boolean } = {}): LayoutItem[] =>
      items(layout(parse('INT. HOUSE - *DAY* #3#\n\nBob enters.'), options).pages[0]).filter((i) => i.kind === 'sceneHeading' || i.kind === 'sceneNumber');
    expect(heading().map(styles)).toEqual([['b:3'], ['b:INT. HOUSE - ', 'bi:DAY'], ['b:3']]);
    expect(heading({ boldSceneHeadings: false }).map(styles)).toEqual([[':3'], [':INT. HOUSE - ', 'i:DAY'], [':3']]);
    const action = items(layout(parse('INT. HOUSE - DAY\n\nBob enters.')).pages[0]).filter((i) => i.kind === 'action');
    expect(action.map(styles)).toEqual([[':Bob enters.']]);
  });

  it('puts two blank rows before a scene heading, one before action and cues, none in dialogue', () => {
    expect(text('Bob waits.\n\nINT. HOUSE - DAY\n\nBob enters.\n\nBOB\n(beat)\nHi.')).toBe(`──── page 1 ────
               Bob waits.


               INT. HOUSE - DAY

               Bob enters.

                                        BOB
                                  (beat)
                            Hi.
`);
  });

  it('keeps extra blank lines between action paragraphs', () => {
    const rows = rowsOf(lay('One.\n\n\n\nTwo.').pages[0]);
    expect(rows.map((r) => r.length)).toEqual([1, 0, 0, 0, 1]);
  });

  it('starts a new page at a page break, without blank rows at the top', () => {
    const r = lay('One.\n\n===\n\nINT. HOUSE - DAY');
    expect(r.pages).toHaveLength(2);
    expect(rowsOf(r.pages[1])[0]?.[0]?.kind).toBe('sceneHeading');
  });

  it('upper-cases scene headings but keeps a forced character as written', () => {
    expect(text('int. house - day\n\n@McCLANE\nYippie.')).toContain('INT. HOUSE - DAY');
    expect(text('int. house - day\n\n@McCLANE\nYippie.')).toContain('McCLANE');
  });
});

describe('pagination', () => {
  const filler = (n: number): string => Array.from({ length: n }, (_, i) => `Line ${i + 1}.`).join('\n');

  it('never puts more rows on a page than it holds', () => {
    for (const paper of ['a4', 'letter'] as const) {
      const r = lay(filler(400), paper);
      for (const p of r.pages) expect(rowsOf(p).length).toBeLessThanOrEqual(r.geometry.linesPerPage);
    }
  });

  it('splits a long action paragraph, keeping at least two rows on each page', () => {
    // 53 rows used, then a 3-row paragraph: it cannot leave 2 rows on both pages, so it moves.
    const r = lay(`${filler(52)}\n\nA.\nB.\nC.`);
    expect(r.pages).toHaveLength(2);
    expect(rowsOf(r.pages[1]).map((row) => itemText(row[0]!))).toEqual(['A.', 'B.', 'C.']);
  });

  it('keeps a scene heading with what follows it', () => {
    const r = lay(`${filler(50)}\n\nINT. HOUSE - DAY\n\nBob enters.\nHe sits.`);
    const last = rowsOf(r.pages[0]).at(-1);
    expect(last?.[0]?.kind).toBe('action');
    expect(rowsOf(r.pages[1])[0]?.[0]?.kind).toBe('sceneHeading');
  });

  it('moves a scene heading to the next page when what follows cannot start under it', () => {
    // Four rows whose first sentence ends in the middle of the second: the paragraph can only
    // be split after its last row, so it moves whole, and the heading with it.
    const action =
      'The camera follows Anna down the long corridor of the old hotel, past the doors. Then it ' +
      'stops in front of room twelve, where a light is still on under the door at this hour, and ' +
      'a radio plays very softly behind it:';
    for (let n = 40; n <= 56; n++) {
      const r = lay(`${filler(n)}\n\nINT. HOTEL - NIGHT\n\n${action}\n\nBOB\nHello.`);
      for (const page of r.pages) {
        const rows = rowsOf(page).filter((row) => row.length);
        expect(rows.at(-1)?.[0]?.kind, `${n} rows of filler`).not.toBe('sceneHeading');
      }
    }
  });

  it('moves empty scenes that end a page together with the next one', () => {
    for (let n = 44; n <= 52; n++) {
      const r = lay(`${filler(n)}\n\nINT. A - DAY\n\nINT. B - DAY\n\nBob enters. He sits.`);
      for (const page of r.pages) expect(rowsOf(page).filter((row) => row.length).at(-1)?.[0]?.kind, `${n}`).not.toBe('sceneHeading');
    }
  });

  it('splits a speech with (MORE) and CONT\'D, at the end of a sentence', () => {
    const speech = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} is here.`).join(' ');
    const r = lay(`${filler(44)}\n\nBOB (V.O.)\n${speech}`);
    const first = rowsOf(r.pages[0]);
    const more = first.at(-1)?.[0];
    expect(more && [more.kind, itemText(more), more.col]).toEqual(['more', '(MORE)', 40]);
    expect(itemText(first.at(-2)![0]!).endsWith('.')).toBe(true);
    const cont = rowsOf(r.pages[1])[0]?.[0];
    expect(cont && [cont.kind, itemText(cont), cont.col]).toEqual(['continued', "BOB (V.O.) (CONT'D)", 40]);
  });

  it('does not repeat CONT\'D when the cue already has it, and honours custom labels', () => {
    const speech = Array.from({ length: 24 }, (_, i) => `Phrase ${i + 1} ici.`).join(' ');
    const r = layout(parse(`${filler(48)}\n\nBOB (SUITE)\n${speech}`), { paper: 'letter', moreLabel: '(À SUIVRE)', continuedLabel: '(SUITE)' });
    expect(items(r.pages[0]).some((i) => itemText(i) === '(À SUIVRE)')).toBe(true);
    expect(itemText(rowsOf(r.pages[1])[0]![0]!)).toBe('BOB (SUITE)');
  });

  it('never splits a dual dialogue', () => {
    const r = lay(`${filler(50)}\n\nA\nOne two three four five six seven eight nine ten eleven twelve.\nMore.\n\nB ^\nShort.`);
    expect(items(r.pages[0]).some((i) => i.kind === 'character')).toBe(false);
    expect(items(r.pages[1]).filter((i) => i.kind === 'character').map((i) => i.col)).toEqual([23, 54]);
  });

  it('numbers pages from 2, the first body page and the title page carrying no number', () => {
    const r = lay(`Title: T\n\n${filler(120)}`);
    expect(r.pages.map((p) => [p.kind, p.number])).toEqual([
      ['title', null],
      ['body', null],
      ['body', '2.'],
      ['body', '3.'],
    ]);
  });
});

describe('title page', () => {
  it('centers title, credit, author and source; puts contact and date at the lower left', () => {
    const r = lay('Title: My Film\nCredit: by\nAuthor: Me\nDraft date: Today\nContact: me@x.com\nWatermark: hidden\n\nAction.');
    const page = r.pages[0];
    expect(page?.kind).toBe('title');
    const all = items(page).map((i) => [itemText(i), i.col] as const);
    expect(all.find(([t]) => t === 'My Film')?.[1]).toBe(45 - 3);
    expect(all.find(([t]) => t === 'Today')?.[1]).toBe(15);
    expect(all.some(([t]) => t === 'hidden')).toBe(false);
    expect(rowsOf(page).length).toBe(r.geometry.linesPerPage);
  });
});

describe('annotations and source mapping', () => {
  it('places sections and synopses before the next block, notes after their element', () => {
    const r = lay('# Act\n\n= Setup\n\nINT. A - DAY\n\nBob[[check]] runs.\n\n[[standalone]]');
    const entries = r.pages[0]!.entries.map((e) => (e.type === 'annotation' ? `${e.annotation.kind}:${e.annotation.text}` : 'row'));
    expect(entries).toEqual(['section:Act', 'synopsis:Setup', 'row', 'row', 'row', 'note:check', 'note:standalone']);
  });

  it('anchors inline notes as zero-width markers', () => {
    const it0 = items(lay('Bob[[check]] runs.').pages[0]).find((i) => i.kind === 'action');
    expect(it0?.runs.map((r) => r.note ?? r.text)).toEqual(['Bob', 'check', ' runs.']);
    expect(it0?.width).toBe(9);
  });

  it('records the source lines and offsets of each row', () => {
    const src = 'INT. A - DAY\n\nFirst line of action.\nSecond line.\n\nBOB\nHi.';
    const its = items(lay(src).pages[0]);
    expect(its.map((i) => [i.kind, i.line, i.endLine])).toEqual([
      ['sceneHeading', 0, 0],
      ['action', 2, 2],
      ['action', 3, 3],
      ['character', 5, 5],
      ['dialogue', 6, 6],
    ]);
    const second = its[2]!;
    expect(src.slice(second.runs[0]!.src, second.runs[0]!.src + 6)).toBe('Second');
  });

  it('keeps bold, italic and underline in runs', () => {
    const it0 = items(lay('A **b** *i* _u_').pages[0])[0];
    expect(it0?.runs.map((r) => [r.text, !!r.bold, !!r.italic, !!r.underline])).toEqual([
      ['A ', false, false, false],
      ['b', true, false, false],
      [' ', false, false, false],
      ['i', false, true, false],
      [' ', false, false, false],
      ['u', false, false, true],
    ]);
  });
});

describe('one layout per syntax tree and set of options', () => {
  const src = 'INT. A - DAY\n\nBob waits. [[a note]]\n\nBOB\nHi.\n';

  it('is made once, whoever asks, with the options written out or left to their defaults', () => {
    const script = parse(src);
    const first = layout(script);
    expect(layout(script)).toBe(first);
    expect(layout(script, { paper: 'a4', moreLabel: '(MORE)', continuedLabel: "(CONT'D)", boldSceneHeadings: true })).toBe(first);
    // Options of an export that the layout does not read make no difference.
    expect(layout(script, { paper: 'a4', sceneNumbers: false } as Parameters<typeof layout>[1])).toBe(first);
  });

  it('is made again for other options, and for another tree of the same text', () => {
    const script = parse(src);
    const first = layout(script);
    for (const other of [{ paper: 'letter' }, { moreLabel: '(SUITE)' }, { continuedLabel: '(SUITE)' }, { boldSceneHeadings: false }, { printNotes: true }] as const) {
      const result = layout(script, other);
      expect(result, JSON.stringify(other)).not.toBe(first);
      expect(layout(script, other), JSON.stringify(other)).toBe(result);
    }
    expect(layoutToText(layout(script, { printNotes: true }))).not.toBe(layoutToText(first));
    expect(layout(parse(src))).not.toBe(first);
    expect(layout(parse(src))).toEqual(first);
  });
});
