import { describe, expect, it } from 'vitest';
import { barHtml, type BarTexts } from '../../src/webview/bar';

const TEXTS: BarTexts = {
  translations: 'Translations',
  versions: [
    { id: 'side', label: 'On the side', detail: 'Two columns.' },
    { id: 'none', label: 'Without', detail: 'As spoken.' },
    { id: 'only', label: 'Only', detail: 'In place of the lines.' },
  ],
  export: 'Export',
  exports: [
    { id: 'pdf', label: 'PDF', detail: 'The pages.' },
    { id: 'fdx', label: 'Final Draft', detail: 'To go on writing.' },
  ],
};

describe('the bar at the top of the preview', () => {
  it('has the versions and the exports, in the order given', () => {
    const html = barHtml(TEXTS);
    expect([...html.matchAll(/data-version="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]])).toEqual([['side', 'On the side'], ['none', 'Without'], ['only', 'Only']]);
    expect([...html.matchAll(/data-export="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]])).toEqual([['pdf', 'PDF'], ['fdx', 'Final Draft']]);
  });

  it('shows nothing until a script is there, and the versions only when told to', () => {
    const html = barHtml(TEXTS);
    expect(html).toMatch(/<header id="bar" hidden>/);
    expect(html).toMatch(/<div id="versions"[^>]* hidden>/);
    expect(html).toMatch(/<div id="export-menu"[^>]* hidden>/);
    expect(html).not.toContain('aria-pressed="true"');
  });

  it('is usable with a keyboard and a screen reader: buttons, a group and a menu with their names', () => {
    const html = barHtml(TEXTS);
    expect(html).toContain('role="group" aria-label="Translations"');
    expect(html).toContain('role="menu" aria-label="Export"');
    expect(html).toContain('aria-haspopup="menu" aria-expanded="false" aria-controls="export-menu"');
    expect(html.match(/<button type="button"/g)).toHaveLength(6);
  });

  it('keeps the words as text, whatever they hold, and has no style or script of its own (the page forbids them)', () => {
    const html = barHtml({ ...TEXTS, export: 'A & <b>"x"</b>', versions: [{ id: 'side', label: '<i>', detail: 'a "quote"' }] });
    expect(html).toContain('A &amp; &lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(html).toContain('title="a &quot;quote&quot;">&lt;i&gt;</button>');
    expect(html).not.toMatch(/<b>|<i>|style=|onclick|<script/);
  });
});
