import { describe, expect, it } from 'vitest';
import { parse, scriptStats, type SceneCast } from '../../src/core';
import { DEFAULT_MAP_VIEW } from '../../src/webview/stats/protocol';
import {
  DEFAULT_SORT,
  formatDuration,
  formatSeconds,
  mapColumns,
  mapRows,
  presenceLevel,
  renderMap,
  renderPage,
  sortCharacters,
  tooltipHtml,
} from '../../src/webview/stats/render';

const SCRIPT = `INT. KITCHEN - DAY #1#

Marc pours coffee. Anna & co. are late.

MARC
One.

MARC
Two.

MARC
Three.

EXT. GARDEN - NIGHT

ANNA <SCRIPT>
Hello there, everyone here.

INT. KITCHEN - DAY

Marc sleeps.

ANNA <SCRIPT>
Bye.
`;

const stats = scriptStats(parse(SCRIPT));

describe('statistics page', () => {
  it('formats durations like a writer reads them', () => {
    expect([formatDuration(0.2), formatDuration(52.4), formatDuration(114.3), formatDuration(60)]).toEqual(['< 1 min', '52 min', '1 h 54', '1 h 00']);
    expect([formatSeconds(42), formatSeconds(942)]).toEqual(['42 s', '15 min 42 s']);
  });

  it('shades a character by how much they speak in a scene', () => {
    const cast = (speeches: number, mentioned = false): SceneCast => ({ name: 'A', speeches, words: speeches * 3, mentioned, line: 0 });
    expect([undefined, cast(0, true), cast(2), cast(5), cast(6)].map((c) => presenceLevel(c))).toEqual([0, 1, 2, 3, 4]);
  });

  it('gives each scene a column, of equal width or by length', () => {
    const equal = mapColumns(stats, DEFAULT_MAP_VIEW, 300);
    expect(equal.map((c) => c.w)).toEqual([100, 100, 100]);
    const byLength = mapColumns(stats, { ...DEFAULT_MAP_VIEW, scale: 'pages' }, 300);
    expect(byLength.reduce((s, c) => s + c.w, 0)).toBeCloseTo(300);
    expect(byLength[1]!.x).toBeCloseTo(byLength[0]!.w);
  });

  it('orders the map rows by first appearance or by number of speeches', () => {
    expect(mapRows(stats, DEFAULT_MAP_VIEW).map((c) => c.name)).toEqual(['MARC', 'ANNA <SCRIPT>']);
    expect(mapRows(stats, { ...DEFAULT_MAP_VIEW, order: 'speeches' }).map((c) => c.name)).toEqual(['MARC', 'ANNA <SCRIPT>']);
    expect(sortCharacters(stats.characters, { key: 'speeches', descending: false }).map((c) => c.name)).toEqual(['ANNA <SCRIPT>', 'MARC']);
  });

  it('draws one cell per presence, mentions only when asked', () => {
    const cells = (html: string): string[] => [...html.matchAll(/class="cell (l\d)"/g)].map((m) => m[1]!);
    // Marc speaks 3 times in scene 1 (level 3), is named in scene 3 (level 1); Anna speaks in scenes 2 and 3.
    expect(cells(renderMap(stats, DEFAULT_MAP_VIEW, 300, 'en')).sort()).toEqual(['l1', 'l2', 'l2', 'l3']);
    expect(cells(renderMap(stats, { ...DEFAULT_MAP_VIEW, mentions: false }, 300, 'en')).sort()).toEqual(['l2', 'l2', 'l3']);
  });

  it('explains a scene and a character in the tooltip', () => {
    expect(tooltipHtml(stats, 0, 'MARC', 'en')).toContain('<strong>3 speeches, 3 words</strong>');
    expect(tooltipHtml(stats, 2, 'MARC', 'fr')).toContain('nommé dans l’action');
    expect(tooltipHtml(stats, 1, 'MARC', 'en')).toContain('not in this scene');
    expect(tooltipHtml(stats, 0, null, 'fr')).toContain('Scène 1 · page 1 · ');
  });

  it('escapes the script text, uses no inline style (forbidden by the security policy) and speaks both languages', () => {
    for (const locale of ['en', 'fr'] as const) {
      const html = renderPage(stats, 'a <b>.fountain', locale, DEFAULT_MAP_VIEW, DEFAULT_SORT) + renderMap(stats, DEFAULT_MAP_VIEW, 400, locale);
      expect(html).not.toContain('<SCRIPT>');
      expect(html).not.toContain('<b>');
      expect(html).toContain('ANNA &lt;SCRIPT&gt;');
      expect(html).not.toMatch(/\sstyle=/);
    }
    expect(renderPage(stats, 'x', 'fr', DEFAULT_MAP_VIEW, DEFAULT_SORT)).toContain('Présence des personnages');
    expect(renderPage(stats, 'x', 'en', DEFAULT_MAP_VIEW, DEFAULT_SORT)).toContain('Who is in which scene');
  });

  it('gives the map a table twin and every scene a link to its line', () => {
    const html = renderPage(stats, 'x', 'en', DEFAULT_MAP_VIEW, DEFAULT_SORT);
    expect(html).toContain('All scenes (table)');
    for (const s of stats.scenes) expect(html).toContain(`data-line="${s.line}"`);
  });

  it('says so when there is nothing to show yet', () => {
    const empty = scriptStats(parse('Just a line.\n'));
    expect(renderMap(empty, DEFAULT_MAP_VIEW, 300, 'en')).toContain('No scene heading yet');
    expect(renderPage(empty, 'x', 'fr', DEFAULT_MAP_VIEW, DEFAULT_SORT)).toContain('Aucun personnage ne parle');
  });
});
