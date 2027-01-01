import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layout, parse } from '../../src/core';
import { NOTES_FONT_FAMILY } from '../../src/core/export/notesFont';
import { escapeHtml, renderPages } from '../../src/webview/render';

const html = (src: string): string => renderPages(layout(parse(src), { paper: 'letter' }));

describe('preview HTML', () => {
  it('escapes text', () => {
    expect(escapeHtml(`<b>"Tom" & 'Jerry'</b>`)).toBe('&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;');
    expect(html('Tom & Jerry <script>')).toContain('Tom &amp; Jerry &lt;script&gt;');
  });

  it('writes columns, source lines and offsets as data attributes, never inline styles', () => {
    const out = html('INT. A - DAY\n\nBob **runs**.');
    expect(out).toContain('<span class="it k-sceneHeading" data-c="15" data-l="0" data-le="0">');
    expect(out).toContain('<span class="r b" data-s="20">runs</span>');
    expect(out).not.toContain('style=');
  });

  it('renders page numbers, annotations and note markers', () => {
    const out = html(`# Act\n\n${Array.from({ length: 80 }, (_, i) => `L${i}.`).join('\n')}\n\nEnd[[a "note"]].`);
    expect(out).toContain('<div class="around number" data-c="73">2.</div>');
    expect(out).toContain('<div class="ann ann-section d1" data-l="0" data-le="0"># Act</div>');
    expect(out).toContain('<span class="nm" title="a &quot;note&quot;"></span>');
  });

  it('prints the header, the footer and the watermark around the script, as the PDF does', () => {
    const result = layout(parse('Title: T\n\nOne.\n\n===\n\nTwo.\n'), { paper: 'letter' });
    const pages = renderPages(result, { header: 'A & B', footer: 'F', watermark: 'DRAFT <1>' }).split('<section').slice(1);
    const around = pages.map((p) => [...p.matchAll(/<div class="around (\w+)" data-c="(\d+)">([^<]*)</g)].map((m) => m.slice(1)));
    expect(around).toEqual([[], [['footer', '15', 'F']], [['number', '73', '2.'], ['header', '15', 'A &amp; B'], ['footer', '15', 'F']]]);
    for (const p of pages) expect(p).toMatch(/^ class="page page-\w+" data-page="\d"><div class="wm" aria-hidden="true"><span data-em="[\d.]+" data-transform="rotate\(-[\d.]+deg\) translateY\([\d.]+em\)">DRAFT &lt;1&gt;<\/span><\/div>/);
    expect(renderPages(result)).not.toMatch(/class="(wm|around header|around footer)"/);
  });

  it('writes the note before lyrics as text that points to no place in the script, before the words that do', () => {
    const out = html('~La la la');
    expect(out).toContain('<span class="it k-lyrics" data-c="28" data-l="0" data-le="0"><span class="r">♫ </span><span class="r i" data-s="1">La la la</span></span>');
  });

  it('asks for the font of the musical notes after Courier Prime, and for no ligatures', () => {
    const css = readFileSync('media/preview.css', 'utf8');
    expect(css).toContain(`font-family: 'Courier Prime', '${NOTES_FONT_FAMILY}', 'Courier New', Courier, monospace;`);
    expect(css.match(/font-family: 'Fountain Notes';\s+src: url\('fonts\/FountainNotes\.ttf'\) format\('truetype'\);\s+font-weight: 100 900;\s+font-style: (normal|italic);/g)?.length).toBe(2);
    expect(css).toContain('font-variant-ligatures: none;');
  });

  it('does not map generated text to the source', () => {
    const speech = Array.from({ length: 30 }, (_, i) => `Sentence ${i}.`).join(' ');
    const out = html(`${Array.from({ length: 48 }, (_, i) => `L${i}.`).join('\n')}\n\nBOB\n${speech}`);
    expect(out).toContain('<span class="it k-more" data-c="40"><span class="r">(MORE)</span></span>');
  });
});
