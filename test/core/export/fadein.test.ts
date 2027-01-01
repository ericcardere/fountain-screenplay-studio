import { existsSync, readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fadeInFile, layout, parse, toFadeIn, unzip, type FadeInOptions } from '../../../src/core';
import { children, parseXml, textOf, vocabulary, type XmlNode } from './xml';

const REFERENCE_FOUNTAIN = readFileSync('test/fixtures/fdx/fadein-reference.fountain', 'utf8');
const DEMO = readFileSync('examples/demo.fountain', 'utf8');
/** A title in a font of its own, on the title page and in the script. */
const FONTS = 'Title: THE FILM\nTitle Font: Arial 72 bold\n\n> THE FILM [[font: title]] <\n\nINT. HALL - DAY\n\nText.\n';
/** The sample document of the Open Screenplay Format, fetched by `npm run samples` (not ours to publish). */
const OFFICIAL_SAMPLE = 'test/fixtures/samples/OSF-4.0.xml';

const exportXml = (src: string, options: Partial<FadeInOptions> = {}): XmlNode => parseXml(toFadeIn(parse(src), options));
const child = (node: XmlNode, name: string): XmlNode => children(node, name)[0]!;

/** One line per script paragraph: "Style [attributes]: text", runs marked {b}, {i}, {u}. */
function content(src: string, options: Partial<FadeInOptions> = {}): string[] {
  return children(child(exportXml(src, options), 'paragraphs'), 'para').map((p) => {
    const style = child(p, 'style');
    const attrs = [
      ...['number', 'note', 'synopsis'].filter((a) => p.attrs[a] !== undefined).map((a) => `${a}=${JSON.stringify(p.attrs[a])}`),
      ...['align', 'pagebreakbefore', 'dualdialogue'].filter((a) => style.attrs[a] !== undefined).map((a) => `${a}=${style.attrs[a]}`),
    ];
    const text = children(p, 'text')
      .map((t) => {
        const marks = ['bold', 'italic', 'underline'].filter((a) => t.attrs[a] === '1').map((a) => a[0]).join('');
        return marks ? `{${marks}}${textOf(t)}{/}` : textOf(t);
      })
      .join('')
      .replace(/\n/g, '⏎');
    return `${style.attrs['basestyle']}${attrs.length ? ` [${attrs.join(' ')}]` : ''}: ${text}`;
  });
}

/**
 * Every element and attribute the export writes. Each is in the format's sample, or among the
 * settings Fade In 5 writes (FADE_IN_5): check there before adding one.
 */
const WRITTEN = [
  'character', 'character@name', 'characters', 'document', 'document@type', 'document@version', 'extension', 'extension@name', 'extensions',
  'footer_style', 'footer_style@basestyle', 'header_style', 'header_style@basestyle', 'info', 'info@draft_uuid', 'info@pagecount', 'info@uuid', 'lists',
  'location', 'location@name', 'locations', 'para', 'para@note', 'para@number', 'para@synopsis', 'paragraphs', 'scene_intro', 'scene_intro@name',
  'scene_intros', 'scene_time', 'scene_time@name', 'scene_times', 'settings', 'settings@break_on_sentences', 'settings@cont_text', 'settings@continued_text',
  'settings@dialogue_continues', 'settings@dialogue_pagebreaks', 'settings@element_spacing', 'settings@footer_alignment', 'settings@footer_first_page',
  'settings@header_alignment', 'settings@header_first_page', 'settings@margin_bottom', 'settings@margin_left', 'settings@margin_right', 'settings@margin_top',
  'settings@more_text', 'settings@normal_linesperinch', 'settings@number_continued', 'settings@page_footer',
  'settings@page_header', 'settings@page_height', 'settings@page_width', 'settings@pagenumber_mode', 'settings@pagenumber_start', 'settings@pages_combine', 'settings@pages_locked',
  'settings@revision', 'settings@document_revision', 'settings@revision_mode', 'settings@scene_time_separator', 'settings@scenes_continue',
  'settings@selected_revisions', 'settings@show_revisions', 'style', 'style@align', 'style@allcaps', 'style@autoomit', 'style@basestyle', 'style@bold', 'style@builtin', 'style@builtin_index',
  'style@dualdialogue', 'style@font', 'style@keepwithnext', 'style@leftindent', 'style@name', 'style@number_format', 'style@number_locked', 'style@number_mode',
  'style@number_position', 'style@number_reset_after', 'style@number_skip_io', 'style@number_start', 'style@numbering', 'style@omitted_text',
  'style@pagebreakbefore', 'style@rightindent', 'style@size', 'style@spacebefore', 'style@style_enter', 'style@style_tab_after', 'style@style_tab_before',
  'style@use_base_numbering',
  'styles', 'text', 'text@bold', 'text@font', 'text@italic', 'text@size', 'text@underline', 'titlepage', 'transition', 'transition@name', 'transitions',
];

/** Settings a file saved by Fade In 5.0 has and the format's sample (version 4.0) has not. */
const FADE_IN_5 = ['settings@pages_combine', 'settings@document_revision', 'settings@revision_mode'];

describe('Fade In export: valid XML', () => {
  it('produces well-formed XML for the demo and the reference script', () => {
    expect(() => parseXml(toFadeIn(parse(DEMO)))).not.toThrow();
    expect(() => parseXml(toFadeIn(parse(REFERENCE_FOUNTAIN)))).not.toThrow();
  });

  it('escapes &, < and > in text, and quotes and line breaks in attributes', () => {
    const xml = toFadeIn(parse('Tom & Jerry <3 "quotes". [[A "note" & more,\non two lines]]'));
    expect(xml).toContain('<text>Tom &amp; Jerry &lt;3 "quotes". </text>');
    expect(xml).toContain('note="A &quot;note&quot; &amp; more,&#10;on two lines"');
  });

  it('removes characters XML forbids and turns line separators into line breaks', () => {
    const src = `Bell${String.fromCharCode(7)} rings.${String.fromCharCode(0x2028)}Then silence. Half emoji ${String.fromCharCode(0xd83c)}!`;
    const xml = toFadeIn(parse(src));
    expect(() => parseXml(xml)).not.toThrow();
    expect(xml).toContain('<text>Bell rings.\nThen silence. Half emoji !</text>');
  });

  it('stays well-formed on random documents', () => {
    let seed = 13;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY #1#', 'BOB', 'BOB ^', '(beat)', 'Hi & bye', '<', '>', '"', '*', '**', '_', '[[n]]', '/* b */', '~la',
      '> X <', '> CUT', '===', '# S', '= syn', 'Title: T', String.fromCharCode(1), String.fromCharCode(0x2028), String.fromCharCode(0xdc00), ''];
    for (let d = 0; d < 300; d++) {
      let src = '';
      const n = Math.floor(next() * 30);
      for (let i = 0; i < n; i++) src += (pieces[Math.floor(next() * pieces.length)] ?? '') + (next() < 0.5 ? '\n' : '\n\n');
      for (const o of [{}, { boneyard: 'note', sections: 'summary', synopses: 'note' } as const]) {
        try {
          parseXml(toFadeIn(parse(src), o));
        } catch (e) {
          throw new Error(`document ${JSON.stringify(src)}: ${(e as Error).message}`);
        }
      }
    }
    expect(true).toBe(true);
  });
});

describe('Fade In export: follows the format', () => {
  const used = (): string[] =>
    [...new Set([...vocabulary(exportXml(DEMO)), ...vocabulary(exportXml(REFERENCE_FOUNTAIN, { boneyard: 'note', sections: 'summary' })), ...vocabulary(exportXml(FONTS))])].sort();

  it('writes the elements and attributes it is known to write, and no other', () => {
    expect(used()).toEqual([...WRITTEN].sort());
  });

  it.skipIf(!existsSync(OFFICIAL_SAMPLE))('uses only elements and attributes found in the sample document of the format, or written by Fade In 5', () => {
    const allowed = new Set([...vocabulary(parseXml(readFileSync(OFFICIAL_SAMPLE, 'utf8'))), ...FADE_IN_5]);
    expect(used().filter((v) => !allowed.has(v))).toEqual([]);
  });

  it('writes the blocks in the order of the format: info, settings, styles, paragraphs, title page, lists', () => {
    const root = exportXml(DEMO);
    expect(root.name).toBe('document');
    // Fade In 5 saves version 50, and warns that a document saying 40 comes from an older Fade In.
    expect(root.attrs).toEqual({ type: 'Open Screenplay Format document', version: '50' });
    expect(children(root).map((c) => c.name)).toEqual(['info', 'settings', 'styles', 'paragraphs', 'titlepage', 'lists']);
  });

  it('declares the eight built-in styles, in their order', () => {
    const styles = children(child(exportXml(DEMO), 'styles'), 'style');
    expect(styles.map((s) => `${s.attrs['builtin_index']} ${s.attrs['name']}`)).toEqual(['0 Normal Text', '1 Scene Heading', '2 Action', '3 Character', '4 Parenthetical', '5 Dialogue', '6 Transition', '7 Shot']);
    expect(styles.every((s) => s.attrs['builtin'] === '1' && s.attrs['font'] === 'Courier Prime' && s.attrs['size'] === '12')).toBe(true);
  });
});

describe('Fade In export: mapping', () => {
  const settingsOf = (options: Partial<FadeInOptions>, src = 'Text.'): Readonly<Record<string, string>> => child(exportXml(src, options), 'settings').attrs;

  it('writes the header at the left of the line and the page number at the right, as on our pages', () => {
    const at = (options: Partial<FadeInOptions>, src?: string): [string, string] => [settingsOf(options, src)['page_header']!, settingsOf(options, src)['header_alignment']!];
    const [text, align] = at({ header: 'THE TRAIN' });
    // Aligned on the left (1); with the number in place of its sign, the line is as wide as action.
    expect([text.replace(/ {3,}/, '<gap>'), text.replace('#', '1').length, align]).toEqual(['THE TRAIN<gap>#.', 60, '1']);
    // The signs marked with a backslash print without it: they take no room in the gap.
    expect(at({ header: 'Issue #3' })[0].replace('\\#', '#').replace(/#\.$/, '1.')).toHaveLength(60);
    // Room for the longest page number: the header starts at the margin from page 2 to page 12.
    const long = Array.from({ length: 300 }, () => 'Rain.').join('\n\n');
    expect(at({ header: 'THE TRAIN' }, long)[0].replace('#', '12')).toHaveLength(60);
    // No room for both: the header stands before the number, at the right (3).
    expect(at({ header: 'x'.repeat(56) })).toEqual([`${'x'.repeat(56)}  #.`, '1']);
    expect(at({ header: 'x'.repeat(57) })).toEqual([`${'x'.repeat(57)}  #.`, '3']);
    expect(at({})).toEqual(['#.', '3']);
  });

  it('writes the footer at the left, on every page', () => {
    const settings = (options: Partial<FadeInOptions>): (string | undefined)[] => {
      const attrs = settingsOf(options);
      return [attrs['page_header'], attrs['page_footer'], attrs['header_first_page'], attrs['footer_first_page'], attrs['footer_alignment']];
    };
    expect(settings({ footer: 'Confidential' })).toEqual(['#.', 'Confidential', 'false', 'true', '1']);
    expect(settings({})).toEqual(['#.', '', 'false', 'false', '3']);
    expect(settings({ header: '', footer: '' })).toEqual(settings({}));
    // Signs Fade In would fill in (the page number, a colour, the date, a field) are written as themselves.
    expect(settings({ header: 'Issue #3 *', footer: 'me@x.org {Title} a\\b \\# \\?' }).slice(0, 2).map((s) => s?.replace(/ {3,}/, '<gap>'))).toEqual([
      'Issue \\#3 \\*<gap>#.',
      'me\\@x.org \\{Title} a\\b \\\\\\# \\\\?',
    ]);
  });

  it('gives every element the style of its kind', () => {
    const src = 'INT. HOUSE - DAY\n\nAction here.\n\nBOB (V.O.)\n(quietly)\nHello.\n\nCUT TO:\n\n> THE END <\n\n~a song line\n';
    expect(content(src)).toEqual([
      'Scene Heading: INT. HOUSE - DAY',
      'Action: Action here.',
      'Character: BOB (V.O.)',
      'Parenthetical: quietly',
      'Dialogue: Hello.',
      'Transition: CUT TO:',
      'Action [align=center]: THE END',
      'Dialogue: {i}♫ a song line{/}',
    ]);
    expect(content('~a song line\n', { lyrics: 'action' })).toEqual(['Action: {i}♫ a song line{/}']);
  });

  it('leaves out the parentheses of a parenthetical: Fade In prints them itself', () => {
    expect(content('BOB\n(quietly)\nHello.\n(*to her*)\nYou.\n(one) (two)\nBye.\n').filter((l) => l.startsWith('Paren'))).toEqual(['Parenthetical: quietly', 'Parenthetical: {i}to her{/}', 'Parenthetical: one) (two']);
  });

  it('marks bold, italics and underline on the text, and keeps line breaks', () => {
    expect(content('Plain **bold** *italic* _under_ ***both***\nsecond line\n')).toEqual(['Action: Plain {b}bold{/} {i}italic{/} {u}under{/} {bi}both{/}⏎second line']);
  });

  it('marks the first character of a dual dialogue, and a page break on the next paragraph', () => {
    expect(content('ANNA\nLeft.\n\nMARC ^\n(at once)\nRight.\n\n===\n\nLater.\n')).toEqual([
      'Character [dualdialogue=1]: ANNA',
      'Dialogue: Left.',
      'Character: MARC',
      'Parenthetical: at once',
      'Dialogue: Right.',
      'Action [pagebreakbefore=1]: Later.',
    ]);
    expect(content('Before.\n\n===\n\nANNA\nLeft.\n\nMARC ^\nRight.\n')[1]).toBe('Character [pagebreakbefore=1 dualdialogue=1]: ANNA');
  });

  it('writes the scene numbers of the script and locks them; without numbers, numbering is off', () => {
    const numbered = exportXml('INT. A - DAY #1A#\n\nText.\n\nINT. B - DAY\n\nText.\n\nINT. C - DAY #7#\n');
    const heading = (root: XmlNode): Readonly<Record<string, string>> => children(child(root, 'styles'), 'style').find((s) => s.attrs['name'] === 'Scene Heading')!.attrs;
    expect(content('INT. A - DAY #1A#\n\nText.\n\nINT. B - DAY\n\nText.\n\nINT. C - DAY #7#\n').filter((l) => l.startsWith('Scene'))).toEqual([
      'Scene Heading [number="1A"]: INT. A - DAY',
      'Scene Heading [number=""]: INT. B - DAY',
      'Scene Heading [number="7"]: INT. C - DAY',
    ]);
    expect([heading(numbered)['numbering'], heading(numbered)['number_locked']]).toEqual(['true', 'true']);
    const plain = exportXml('INT. A - DAY\n\nText.\n');
    expect(content('INT. A - DAY\n\nText.\n')[0]).toBe('Scene Heading: INT. A - DAY');
    expect([heading(plain)['numbering'], heading(plain)['number_locked']]).toEqual(['false', 'false']);
  });

  it('keeps notes on their paragraph (several set apart by an empty line), sections in notes, synopses on their scene', () => {
    const src = '# Act One\n\n= How it starts.\n\nINT. HALL - DAY\n\n= Anna comes home.\n\n[[One.]][[Two.]]She waits.\n';
    expect(content(src)).toEqual(['Scene Heading [note="# Act One\\n= How it starts." synopsis="Anna comes home."]: INT. HALL - DAY', 'Action [note="One.\\n\\nTwo."]: She waits.']);
  });

  it('honours the options for sections, synopses, notes and boneyard', () => {
    const src = '# Act One\n\nINT. HALL - DAY\n\n= Anna comes home.\n\n/* cut */\n\n[[One.]]She waits.\n';
    expect(content(src, { sections: 'summary', synopses: 'note', boneyard: 'note' })).toEqual(['Scene Heading [synopsis="# Act One"]: INT. HALL - DAY', 'Action [note="Anna comes home.\\n\\ncut\\n\\nOne."]: She waits.']);
    expect(content(src, { sections: 'omit', synopses: 'omit', notes: 'omit' })).toEqual(['Scene Heading: INT. HALL - DAY', 'Action: She waits.']);
  });

  it('sets the page and the styles where the layout prints: same margins, same indents, same rows', () => {
    const settings = (paper: 'a4' | 'letter'): Readonly<Record<string, string>> => child(exportXml(DEMO, { paper }), 'settings').attrs;
    const letter = settings('letter');
    expect([letter['page_width'], letter['page_height'], letter['margin_top'], letter['margin_bottom'], letter['margin_left'], letter['margin_right']]).toEqual(['2159', '2794', '254', '254', '381', '254']);
    const a4 = settings('a4');
    expect([a4['page_width'], a4['page_height'], a4['margin_left']]).toEqual(['2100', '2970', '381']);
    // Lengths are tenths of a millimetre: 60 characters across (6 in), and the rows of the layout down the page (6 to an inch).
    for (const [paper, s] of [['letter', letter], ['a4', a4]] as const) {
      expect(Math.round((Number(s['page_width']) - Number(s['margin_left']) - Number(s['margin_right'])) / 25.4)).toBe(60);
      const rows = ((Number(s['page_height']) - Number(s['margin_top']) - Number(s['margin_bottom'])) / 254) * 6;
      expect(Math.floor(rows + 0.02)).toBe(layout(parse('x'), { paper }).geometry.linesPerPage);
    }
    const styles = Object.fromEntries(children(child(exportXml(DEMO), 'styles'), 'style').map((s) => [s.attrs['name'], s.attrs]));
    // The defaults of Fade In itself: 2.5 in, 2 in and 1.3 in from the margin.
    expect([styles['Character']?.['leftindent'], styles['Parenthetical']?.['leftindent'], styles['Parenthetical']?.['rightindent'], styles['Dialogue']?.['leftindent'], styles['Dialogue']?.['rightindent']]).toEqual(['635', '508', '508', '330', '254']);
    expect([styles['Transition']?.['align'], styles['Transition']?.['leftindent'], styles['Transition']?.['rightindent']]).toEqual(['right', '1016', '127']);
    expect(styles['Scene Heading']?.['bold']).toBe('1');
    expect(children(child(exportXml(DEMO, { boldSceneHeadings: false }), 'styles'), 'style')[1]?.attrs['bold']).toBeUndefined();
  });

  it('passes on the labels for split speeches', () => {
    const s = child(exportXml('Text.\n', { moreLabel: '(À SUIVRE)', continuedLabel: '(SUITE)' }), 'settings').attrs;
    expect([s['more_text'], s['cont_text']]).toEqual(['(À SUIVRE)', '(SUITE)']);
  });

  it('writes the title page as rows: the centred block a third of the way down, the rest at the bottom', () => {
    const rows = children(child(exportXml('Title: _THE LAST TRAIN_\nCredit: Written by\nAuthor: A. Writer\nDraft date: March 2026\nCopyright: (c) 2026\n\nText.\n'), 'titlepage'), 'para');
    const filled = rows.flatMap((r, i) => (textOf(child(r, 'text')) ? [`${i} ${child(r, 'style').attrs['align'] ?? 'left'}: ${children(r, 'text').map((t) => `${t.attrs['underline'] ? '_' : ''}${textOf(t)}`).join('')}`] : []));
    expect(filled).toEqual(['18 center: _THE LAST TRAIN', '20 center: Written by', '22 center: A. Writer', '51 left: March 2026', '52 right: (c) 2026']);
    expect(rows.every((r) => child(r, 'style').attrs['basestyle'] === 'Normal Text')).toBe(true);
    expect(children(child(exportXml('Text.\n'), 'titlepage'))).toEqual([]);
  });

  it('fills the completion lists from the script', () => {
    const lists = child(exportXml('INT. KITCHEN - DAWN\n\nANNA (O.S.)\nHi.\n\nSMASH CUT TO:\n\nEST. HARBOUR - NIGHT\n\nMARC\nHi.\n'), 'lists');
    const names = (container: string): string[] => children(child(lists, container)).map((c) => c.attrs['name'] ?? '');
    expect(names('characters')).toEqual(['ANNA', 'MARC']);
    expect(names('locations')).toEqual(['KITCHEN', 'HARBOUR']);
    expect(names('scene_intros')).toEqual(['INT.', 'EXT.', 'INT./EXT.', 'EST.']);
    expect(names('scene_times')).toEqual(['DAY', 'NIGHT', 'DAWN']);
    expect(names('extensions')).toContain('(O.S.)');
    expect(names('transitions')).toContain('SMASH CUT TO:');
  });

  it('says how many pages the script takes, and names the document after its text', () => {
    const info = (src: string): Readonly<Record<string, string>> => child(exportXml(src), 'info').attrs;
    expect(info(DEMO)['pagecount']).toBe(String(layout(parse(DEMO)).pages.filter((p) => p.kind === 'body').length));
    const a = info('INT. A - DAY\n\nText.\n');
    expect(a['uuid']).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
    expect(a['draft_uuid']).not.toBe(a['uuid']);
    // The same script gives the same file; another script, another identifier.
    expect(info('INT. A - DAY\n\nText.\n')).toEqual(a);
    expect(info('INT. A - DAY\n\nOther text.\n')['uuid']).not.toBe(a['uuid']);
  });
});

describe('Fade In export: the file', () => {
  const deflate = (d: Uint8Array): Uint8Array => new Uint8Array(deflateRawSync(d));
  const inflate = (d: Uint8Array): Uint8Array => new Uint8Array(inflateRawSync(d));

  it('is a ZIP archive holding the one document, in UTF-8', () => {
    const xml = toFadeIn(parse(DEMO));
    const file = fadeInFile(xml, deflate);
    expect([...file.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect(file.length).toBeLessThan(xml.length / 2);
    const entries = unzip(file, inflate);
    expect(entries.map((e) => e.name)).toEqual(['document.xml']);
    expect(new TextDecoder().decode(entries[0]!.data)).toBe(xml);
  });
});

describe('Fade In export: snapshots', () => {
  it('exports the demo as expected', async () => {
    await expect(toFadeIn(parse(DEMO))).toMatchFileSnapshot('../__snapshots__/demo.fadein.xml');
  });
});
