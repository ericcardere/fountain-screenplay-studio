import { describe, expect, it } from 'vitest';
import { fromFadeIn, fromFdx, layout, pageTexts, parse, toFadeIn, toFdx } from '../../../src/core';

const CONTENT = '<Content><Paragraph Type="Action"><Text>Rain.</Text></Paragraph></Content>';
const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** A line of a header: words, and labels between angle brackets ("Blue <Page #>."). */
const line = (s: string): string =>
  `<Paragraph Alignment="Left">${s.replace(/<([^>]+)>|[^<]+/g, (t, label?: string) => (label ? `<DynamicLabel Style="" Type="${label}"/>` : `<Text Size="12">${t}</Text>`))}<Tabstops><Tabstop Position="7.25" Type="Right"/></Tabstops></Paragraph>`;
const finalDraft = (header: string, footer = '', attrs = 'HeaderVisible="Yes" FooterVisible="Yes"'): string =>
  fromFdx(
    `<FinalDraft>${CONTENT}<HeaderAndFooter ${attrs}><Header>${header.split('\n').map(line).join('')}</Header><Footer>${line(footer)}</Footer></HeaderAndFooter></FinalDraft>`,
  ).fountain;
const fadeIn = (header: string, footer = ''): string =>
  fromFadeIn(`<document><settings page_header="${escape(header)}" page_footer="${escape(footer)}"/><styles/><paragraphs><para><style basestyle="Action"/><text>Rain.</text></para></paragraphs></document>`).fountain;
/** The lines of the title page an import wrote. */
const lines = (fountain: string): string[] => (fountain.startsWith('Rain.') ? [] : fountain.split('\n\n')[0]!.split('\n'));

describe('the header and the footer of a Final Draft file', () => {
  it('a header that is only the page number gives nothing', () => {
    for (const header of ['<Page #>.', '\t\t<Page #>.', '\t<Collated Revisions>\t<Page #>.', ' -<Page #>-      ', 'Page <Page #>', '', ' ', '      <Last Revised>       <Page #>']) {
      expect(finalDraft(header, ' ')).toBe('Rain.\n');
    }
  });

  it('keeps the words, without the page number and what the program fills in', () => {
    const header = (s: string): string[] => lines(finalDraft(s));
    expect(header('"Episode Title"\t<Collated Revisions>\t<Page #>.')).toEqual(['Header: "Episode Title"']);
    expect(header('Your Last Name / <Page #>.')).toEqual(['Header: Your Last Name']);
    expect(header('Book Title, Issue #  -  Plot Outline\t<Page #>.')).toEqual(['Header: Book Title, Issue # - Plot Outline']);
    expect(header('THE TRAIN (<Active Revision>) - <Last Revised>\tPage <Page #>')).toEqual(['Header: THE TRAIN']);
    expect(header('THE TRAIN · <Label> · Ann Lee\t<Page #>.')).toEqual(['Header: THE TRAIN · Ann Lee']);
    expect(header('THE LAST PAGE\t<Page #>.')).toEqual(['Header: THE LAST PAGE']);
  });

  it('puts the parts of the line, and several lines, one after the other', () => {
    expect(lines(finalDraft('BOOK TITLE <Label>\tPSEUDONYM -- \t<Page #>.'))).toEqual(['Header: BOOK TITLE · PSEUDONYM --']);
    expect(lines(finalDraft("Book Title\t<Page #>.\nWriter's Name \n"))).toEqual(["Header: Book Title · Writer's Name"]);
    expect(lines(finalDraft('Author Name                 Name of Book'))).toEqual(['Header: Author Name · Name of Book']);
  });

  it('keeps a date and the name of the file as places, and never makes a place of words in braces', () => {
    expect(lines(finalDraft('<File Name> · <Date>\t<Page #>.'))).toEqual(['Header: {file} · {date}']);
    expect(lines(finalDraft('{title} {x\t<Page #>.'))).toEqual(['Header: (title) {x']);
    expect(lines(finalDraft('{{title}} {}\t<Page #>.'))).toEqual(['Header: ((title)) {}']);
  });

  it('reads the footer too, and leaves out the one or the other when the file hides it', () => {
    expect(lines(finalDraft('A\t<Page #>.', 'Confidential'))).toEqual(['Header: A', 'Footer: Confidential']);
    expect(lines(finalDraft('A', 'B', 'HeaderVisible="Yes" FooterVisible="No"'))).toEqual(['Header: A']);
    expect(lines(finalDraft('A', 'B', 'HeaderVisible="No" FooterVisible="Yes"'))).toEqual(['Footer: B']);
  });

  it('writes what Fountain would read as a mark as plain text', () => {
    const src = finalDraft('A *B* _C_ [[D]] \\E');
    expect(pageTexts(parse(src)).header).toBe('A *B* _C_ [[D]] \\E');
  });

  it('puts them after the other lines of the title page, and prints no title page for them alone', () => {
    const title = '<TitlePage><HeaderAndFooter HeaderVisible="Yes"><Header><Paragraph><Text>Not this one</Text></Paragraph></Header></HeaderAndFooter><Content><Paragraph Alignment="Center"><Text>THE TRAIN</Text></Paragraph></Content></TitlePage>';
    const around = '<HeaderAndFooter HeaderVisible="Yes"><Header><Paragraph><Text>Draft 2</Text></Paragraph></Header></HeaderAndFooter>';
    expect(fromFdx(`<FinalDraft>${CONTENT}${around}${title}</FinalDraft>`).fountain).toBe('Title: THE TRAIN\nHeader: Draft 2\n\nRain.\n');
    expect(fromFdx(`<FinalDraft>${CONTENT}${title}</FinalDraft>`).fountain).toBe('Title: THE TRAIN\n\nRain.\n');
    expect(layout(parse(finalDraft('Draft 2'))).pages.map((p) => p.kind)).toEqual(['body']);
  });

  it('leaves out words the writer struck out or hid', () => {
    const around = '<HeaderAndFooter HeaderVisible="Yes"><Header><Paragraph><Text>Draft 2</Text><Text Style="Strikeout"> of 3</Text><Text Style="AllCaps"> blue</Text></Paragraph></Header></HeaderAndFooter>';
    expect(lines(fromFdx(`<FinalDraft>${CONTENT}${around}</FinalDraft>`).fountain)).toEqual(['Header: Draft 2 BLUE']);
  });
});

describe('the header and the footer of a Fade In file', () => {
  it('a header that is only the page number gives nothing', () => {
    for (const header of ['#.', '', '* #.', '** #', '{PageColor? page} {Page}.', 'Page {Page} of {Pages}', '- # -', '#:03']) expect(fadeIn(header)).toBe('Rain.\n');
  });

  it('keeps the words; signs that stand for something are read, those after a backslash are words', () => {
    expect(lines(fadeIn('THE TRAIN  #.', 'Confidential'))).toEqual(['Header: THE TRAIN', 'Footer: Confidential']);
    expect(lines(fadeIn('THE TRAIN - ** #.'))).toEqual(['Header: THE TRAIN']);
    expect(lines(fadeIn('Issue \\#3, me\\@x.org, \\{x} \\\\ a\\b'))).toEqual(['Header: Issue #3, me@x.org, (x) \\\\ a\\\\b']);
  });

  it('turns its fields into places: the date, the file, the lines of the title page', () => {
    expect(lines(fadeIn('{Title} · {Draft} · {Author} #.'))).toEqual(['Header: {title} · {draft date} · {author}']);
    expect(lines(fadeIn('{Filename}, @', '{yy-mm-dd}'))).toEqual(['Header: {file}, {date}', 'Footer: {date}']);
    expect(lines(fadeIn('{mmm. d, yyyy} {Title? (draft)}'))).toEqual(['Header: {date} {title} (draft)']);
  });

  it('leaves out the fields our pages cannot fill in', () => {
    expect(lines(fadeIn('THE TRAIN · {Revision? revisions} · {"Scene Heading"<25} · {Scene:03} · {constructor}'))).toEqual(['Header: THE TRAIN']);
  });
});

describe('a script exported and imported back', () => {
  const back = (src: string, values = {}): { fdx: string; fadein: string } => {
    const script = parse(src);
    const texts = pageTexts(script, values);
    return { fdx: fromFdx(toFdx(script, texts)).fountain, fadein: fromFadeIn(toFadeIn(script, texts)).fountain };
  };

  it('has its header and its footer again, as they were printed', () => {
    const { fdx, fadein } = back('Title: The Train\nAuthor: Ann Lee\nHeader: {title} · {date}\nFooter: Confidential\nWatermark: DRAFT\n\nRain.\n', { date: 'May 3, 2026' });
    expect(fdx).toBe(fadein);
    expect(lines(fdx).slice(-2)).toEqual(['Header: The Train · May 3, 2026', 'Footer: Confidential']);
    // The watermark has no place in these files.
    expect(fdx).not.toContain('DRAFT');
  });

  it('has none when it had none', () => {
    expect(back('Rain.\n')).toEqual({ fdx: 'Rain.\n', fadein: 'Rain.\n' });
    expect(back('Title: The Train\nHeader:\n\nRain.\n').fdx).toBe('Title: The Train\n\nRain.\n');
  });

  it('prints the same header and footer, whatever they say', () => {
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const pieces = ['THE TRAIN', '?', '\\?', 'A VERY LONG TITLE FOR A FILM', 'Page', 'page 3', 'p.', '#3', '#', '*', '**bold**', '\\*', '_', '@', 'me@x.org', '-', '·', '/', '(', ')', '()', '[[', ']]', '{', '}', '\\', '\\\\', '<b>', '&', '"', "l'été", '.', ':', '…', 'of', '12'];
    let printed = 0;
    for (let i = 0; i < 600; i++) {
      const text = (): string => Array.from({ length: 1 + next(6) }, () => pieces[next(pieces.length)]).join(next(3) ? ' ' : '');
      const src = `Title: T\nHeader: ${text()}\nFooter: ${text()}\n\nRain.\n`;
      const { header, footer } = pageTexts(parse(src));
      const { fdx, fadein } = back(src);
      if (header && footer) printed++;
      for (const again of [fdx, fadein]) expect(pageTexts(parse(again)), src).toEqual({ header, footer, watermark: '' });
    }
    expect(printed).toBeGreaterThan(400);
  });
});
