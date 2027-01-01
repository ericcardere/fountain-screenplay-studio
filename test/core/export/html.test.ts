import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layout, parse, toHtml, type HtmlOptions, type LayoutResult } from '../../../src/core';
import { base64 } from '../../../src/core/export/html';
import { notesFont } from '../../../src/core/export/notesFont';

const font = (style: string): Uint8Array => new Uint8Array(readFileSync(`media/fonts/CourierPrime-${style}.ttf`));
const FONTS = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
const DEMO = readFileSync('examples/demo.fountain', 'utf8');
const REFERENCE = readFileSync('test/fixtures/fdx/fadein-reference.fountain', 'utf8');

const html = (src: string, options: Partial<HtmlOptions> = {}): string => toHtml(parse(src), FONTS, options).html;

const unescape = (s: string): string =>
  s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e] ?? '');

/** What the page shows: each page's number and its rows as text, every item at its column. */
function htmlPages(page: string): { number: string | null; rows: string[] }[] {
  return [...page.matchAll(/<section class="page[^"]*">([\s\S]*?)<\/section>/g)].map((section) => {
    const content = section[1]!;
    const number = /<div class="top" style="top:\d+em;left:[\d.]+em">(\d+\.)<\/div>/.exec(content)?.[1] ?? null;
    const rows = [...content.matchAll(/<div class="row">([\s\S]*?)<\/div>/g)].map((row) => {
      const cells: string[] = [];
      // Items are spans placed with left:<em>; one column is 0.6 em.
      for (const item of row[1]!.matchAll(/<span class="it[^"]*" style="left:([\d.]+)em[^"]*">((?:<span[^>]*>(?:<span[^>]*>[^<]*<\/span>|[^<])*<\/span>|<span[^>]*>[^<]*<\/span>|[^<])*)<\/span>/g)) {
        const col = Math.round(Number(item[1]) / 0.6);
        const text = unescape(item[2]!.replace(/<[^>]+>/g, ''));
        Array.from(text).forEach((c, i) => (cells[col + i] = c));
      }
      return Array.from(cells, (c) => c ?? ' ').join('').trimEnd();
    });
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    return { number, rows };
  });
}

/** What the layout prints on each page (no annotations, no note markers; font lines at their centre). */
function layoutPages(result: LayoutResult, sceneNumbers = true): { number: string | null; rows: string[] }[] {
  return result.pages.map((p) => {
    const rows = p.entries.flatMap((e) => {
      if (e.type !== 'row') return [];
      const cells: string[] = [];
      for (const it of e.row.items) {
        if (it.kind === 'sceneNumber' && !sceneNumbers) continue;
        const chars = Array.from(it.runs.map((r) => (r.note !== undefined ? '' : r.text)).join(''));
        chars.forEach((c, i) => (cells[Math.max(0, it.col) + i] = c));
      }
      return [Array.from(cells, (c) => c ?? ' ').join('').trimEnd()];
    });
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    return { number: p.number, rows };
  });
}

describe('HTML export', () => {
  it.each([
    ['the demo script on A4', DEMO, 'a4'],
    ['the demo script on US Letter', DEMO, 'letter'],
    ['the Fade In reference script on A4', REFERENCE, 'a4'],
  ] as const)('shows the pages of the layout, every character on its column: %s', (_, src, paper) => {
    const page = html(src, { paper });
    expect(htmlPages(page)).toEqual(layoutPages(layout(parse(src), { paper })));
    expect(toHtml(parse(src), FONTS, { paper }).pageCount).toBe(layout(parse(src), { paper }).pages.length);
  });

  it('asks the printer for the paper size and no margins, one page per sheet', () => {
    expect(html(DEMO, { paper: 'a4' })).toMatch(/@page\{size:8\.2\d*in 11\.69?\d*in;margin:0\}/);
    expect(html(DEMO, { paper: 'letter' })).toContain('@page{size:8.5in 11in;margin:0}');
    expect(html(DEMO)).toContain('break-after:page');
  });

  it('holds Courier Prime in its four styles, and loads nothing from anywhere else', () => {
    const page = html(DEMO);
    const faces = [...page.matchAll(/@font-face\{font-family:'Courier Prime';src:url\(data:font\/ttf;base64,([A-Za-z0-9+/=]+)\) format\('truetype'\);font-weight:(\w+);font-style:(\w+)\}/g)];
    expect(faces.map((f) => `${f[2]} ${f[3]}`)).toEqual(['normal normal', 'bold normal', 'normal italic', 'bold italic']);
    expect(new Uint8Array(Buffer.from(faces[0]![1]!, 'base64'))).toEqual(FONTS.regular);
    expect(new Uint8Array(Buffer.from(faces[3]![1]!, 'base64'))).toEqual(FONTS.boldItalic);
    expect(page).not.toMatch(/\b(?:src|href)\s*=/i);
    expect([...page.matchAll(/url\(([^)]*)\)/g)].every((m) => m[1]!.startsWith('data:'))).toBe(true);
    expect(page).not.toContain('<script'); // no font of its own: nothing to measure
  });

  it('holds the font of the musical notes when a page has one: the note before lyrics, or a note typed', () => {
    const NOTES = /@font-face\{font-family:'Fountain Notes';src:url\(data:font\/ttf;base64,([A-Za-z0-9+/=]+)\) format\('truetype'\);font-weight:100 900;font-style:(\w+)\}/g;
    for (const src of ['~La la la\n', `A radio. ${String.fromCharCode(0x266a)}\n`]) {
      const faces = [...html(src).matchAll(NOTES)];
      // One face for upright and for italic text: the note is never slanted by the browser.
      expect(faces.map((f) => f[2])).toEqual(['normal', 'italic']);
      for (const f of faces) expect(new Uint8Array(Buffer.from(f[1]!, 'base64'))).toEqual(notesFont());
    }
    // The note is text of the page, before the words in italics: it is copied and found like them.
    expect(html('~La la la\n')).toContain('<span class="it" style="left:16.8em">♫ <span class="i">La la la</span></span>');
    expect(html('~La la la\n', { lyricsSymbol: '' })).toContain('<span class="it" style="left:16.8em"><span class="i">La la la</span></span>');
    // Asked for after Courier Prime, which has no note, and before the fonts of the reader's computer.
    expect(html('Just action.\n')).toContain("#pages{font-family:'Courier Prime','Fountain Notes','Courier New',Courier,monospace;");
    // A page without a note does not carry the font.
    expect([...html('Just action.\n').matchAll(NOTES)]).toEqual([]);
    expect([...html('~La la la\n', { lyricsSymbol: '' }).matchAll(NOTES)]).toEqual([]);
  });

  it('turns ligatures off: Courier Prime Italic would join "fi" and "fl" into one character, a column short', () => {
    expect(html('*fliegen*\n')).toMatch(/#pages\{[^}]*font-variant-ligatures:none/);
  });

  it('encodes in base64 as Node does', () => {
    for (let n = 0; n < 8; n++) {
      const bytes = new Uint8Array(Array.from({ length: n }, (_, i) => (i * 97 + 31) % 256));
      expect(base64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });

  it('follows the settings of the PDF: scene numbers, notes, header', () => {
    const src = 'Title: THE FILM\n\nINT. HOUSE - DAY #1#\n\nBob waits. [[call Anna]]\n\n===\n\nEXT. GARDEN - NIGHT #2#\n\nRain.\n';
    expect(html(src)).toContain('>1</span>');
    expect(htmlPages(html(src, { sceneNumbers: false }))).toEqual(layoutPages(layout(parse(src)), false));
    expect(html(src)).not.toContain('call Anna');
    expect(html(src, { printNotes: true })).toMatch(/class="it note"[^>]*>.*call Anna/);
    const withHeader = html(src, { header: 'THE FILM · blue draft' });
    // Beside the number, from the second page on: not on the title page nor on page 1.
    const pages = withHeader.split('<section').slice(1);
    expect(pages.map((p) => p.includes('THE FILM · blue draft'))).toEqual([false, false, true]);
  });

  it('has the footer at the bottom of every page but the title page, and the watermark under every page', () => {
    const src = 'Title: THE FILM\n\nBob waits.\n\n===\n\nRain.\n';
    const page = html(src, { footer: 'Copy <1>', watermark: 'DRAFT & co', paper: 'letter' });
    const pages = page.split('<section').slice(1);
    expect(pages.map((p) => p.includes('<div class="top" style="top:62em;left:9em">Copy &lt;1&gt;</div>'))).toEqual([false, true, true]);
    for (const p of pages) expect(p).toMatch(/^ class="page page-\w+"><div class="wm" aria-hidden="true"><span>DRAFT &amp; co<\/span><\/div>/);
    expect(page).toMatch(/\.wm span\{flex:none;font-size:9\.1667em;line-height:1;transform:rotate\(-52\.3058deg\)/);
    expect(page).toContain('print-color-adjust:exact');
    // Nothing of it on a script without one.
    expect(html(src)).not.toMatch(/class="wm"|\.wm|isolation/);
  });

  it('cuts a long header short before the page number, as the PDF does', () => {
    const src = 'INT. HOUSE - DAY\n\nBob waits.\n\n===\n\nRain.\n';
    const page = html(src, { header: 'x'.repeat(200) });
    const header = /<div class="top" style="top:\d+em;left:9em">(x+)…<\/div>/.exec(page);
    expect(header?.[1]?.length).toBeGreaterThan(40);
    expect(header?.[1]?.length).toBeLessThan(60);
  });

  it('asks for a font of its own by name, with Courier Prime when it is missing, and makes a wide line smaller', () => {
    const page = html('Title: THE FILM\nTitle Font: "Bodoni 72" 40 bold\n\n> THE END [[font: title]] <\n');
    expect(page).toContain(`font-family:&#39;Bodoni 72&#39;,&#39;Courier Prime&#39;,monospace;font-size:3.3333em;font-weight:bold`);
    expect(page).toContain('<script>');
    expect(page).toContain('document.fonts');
  });

  it('shows a bilingual script with its translations on the side, in italics, as the layout places them', () => {
    const src = readFileSync('examples/bilingual.fountain', 'utf8');
    const page = html(src, { translations: 'side' });
    expect(htmlPages(page)).toEqual(layoutPages(layout(parse(src), { translations: 'side' })));
    expect(page).toMatch(/<span class="it" style="left:27\.6em"><span class="i">Lyon\. The train\.<\/span><\/span>/);
    expect(html(src)).not.toContain('The train');
  });

  it('shows the translation alone when that version is asked for, in the place of the dialogue', () => {
    const src = readFileSync('examples/bilingual.fountain', 'utf8');
    const page = html(src, { translations: 'only' });
    expect(htmlPages(page)).toEqual(layoutPages(layout(parse(src), { translations: 'only' })));
    expect(page).toMatch(/<span class="it" style="left:16\.8em"><span class="i">Lyon\. The train\.<\/span><\/span>/);
    expect(page).not.toContain('Der Zug');
  });

  it('escapes the text of the script', () => {
    const page = html('Title: <b>Me</b> & you\n\nINT. HOUSE - DAY\n\nBob types <script>alert(1)</script> & "quotes".\n');
    expect(page).toContain('<title>&lt;b&gt;Me&lt;/b&gt; &amp; you</title>');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;.');
    expect(page.match(/<script/g)).toBeNull();
  });

  it('gives the page the title, the author and the language', () => {
    const page = html('Title: THE FILM\nAuthor: Anna\n\nINT. HOUSE - DAY\n', { language: 'fr' });
    expect(page).toContain('<html lang="fr">');
    expect(page).toContain('<title>THE FILM</title>');
    expect(page).toContain('<meta name="author" content="Anna">');
    expect(html('INT. HOUSE - DAY\n')).toContain('<title>Screenplay</title>');
  });
});
