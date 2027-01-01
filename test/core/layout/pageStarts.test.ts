import { describe, expect, it } from 'vitest';
import { layout, pageAt, pageStarts, parse, type LayoutResult, type PageStart } from '../../../src/core';
import { generateScript } from '../../bench/generate';

const startsOf = (src: string, paper: 'a4' | 'letter' = 'a4'): readonly PageStart[] => pageStarts(layout(parse(src), { paper }), src);
const places = (src: string): [number, number, number][] => startsOf(src).map((s) => [s.page, s.line, s.character]);

/** Offsets in the source of everything printed on each body page. */
function sourceOffsets(result: LayoutResult): number[][] {
  return result.pages
    .filter((p) => p.kind === 'body')
    .map((p) => p.entries.flatMap((e) => (e.type === 'row' ? e.row.items.flatMap((i) => i.runs.map((r) => r.src).filter((o) => o >= 0)) : [])));
}

describe('where pages begin in the text', () => {
  it('finds the first line of each page', () => {
    expect(places('INT. A - DAY\n\nOne.\n\n===\n\nINT. B - DAY\n\nTwo.\n\n===\n\nThree.\n')).toEqual([
      [1, 0, 0],
      [2, 6, 0],
      [3, 12, 0],
    ]);
  });

  it('says whether the page begins with its line and after a blank line', () => {
    const [, second] = startsOf('One.\n\n===\n\nTwo.\n');
    expect(second).toMatchObject({ page: 2, line: 4, atLineStart: true, afterBlankLine: true });
    // A line right under another has no blank line above.
    const [, under] = startsOf('One.\n\n===\nTwo.\n');
    expect(under).toMatchObject({ line: 3, character: 0, atLineStart: true, afterBlankLine: false });
  });

  it('does not count the title page', () => {
    const src = 'Title: T\nAuthor: A\n\nINT. A - DAY\n\nOne.\n';
    const starts = startsOf(src);
    expect(starts.map((s) => [s.page, s.line])).toEqual([[1, 3]]);
    expect(pageAt(starts, 0)).toBe(0);
    expect(pageAt(starts, src.indexOf('INT.'))).toBe(1);
    expect(pageAt(starts, src.length)).toBe(1);
  });

  it('begins a page with the sections, synopses and notes shown above its first row', () => {
    const src = 'One.\n\n===\n\n# Act Two\n\n= What happens.\n\n[[A note.]]\n\nINT. B - DAY\n\nTwo.\n';
    expect(places(src)[1]).toEqual([2, 4, 0]);
  });

  it('finds a break inside a long paragraph, at the sentence the next page starts with', () => {
    const filler = Array.from({ length: 26 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
    // Each sentence fills a row exactly, so the paragraph can be cut after any of them.
    const long = Array.from({ length: 12 }, (_, i) => `${`Sentence ${i + 1} `.padEnd(59, 'x')}.`).join(' ');
    const src = `${filler}\n\n${long}\n`;
    const starts = startsOf(src);
    expect(starts).toHaveLength(2);
    const second = starts[1]!;
    expect(second.line).toBe(52);
    expect(second.atLineStart).toBe(false);
    // 51 rows above and a blank one: six rows of the paragraph stay on the first page.
    expect(src.slice(second.offset)).toMatch(/^Sentence 7 x/);
  });

  it('finds a break inside a speech: the text after (MORE), not the repeated name', () => {
    const filler = Array.from({ length: 24 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
    const speech = Array.from({ length: 30 }, (_, i) => `I say sentence ${i + 1} now.`).join(' ');
    const src = `${filler}\n\nANNA\n${speech}\n`;
    const result = layout(parse(src));
    const second = pageStarts(result, src)[1]!;
    expect(second.line).toBe(49);
    expect(second.atLineStart).toBe(false);
    expect(src.slice(second.offset)).toMatch(/^I say sentence \d+ now\./);
    const kinds = result.pages[1]!.entries.flatMap((e) => (e.type === 'row' ? e.row.items.map((i) => i.kind) : []));
    expect(kinds[0]).toBe('continued');
  });

  it('gives the same lines and columns with Windows line endings', () => {
    const src = 'Title: T\n\nINT. A - DAY #1#\n\nOne.\n\n===\n\n# Act\n\n    EXT. B - DAY\n\nTwo.\n';
    expect(places(src.replace(/\n/g, '\r\n'))).toEqual(places(src));
    expect(places(src)).toEqual([
      [1, 2, 0],
      [2, 8, 0],
    ]);
  });

  it('has nothing to say about an empty script', () => {
    expect(startsOf('')).toEqual([]);
    expect(startsOf('\n\n\n')).toEqual([]);
    expect(pageAt([], 12)).toBe(0);
  });

  it.each(['a4', 'letter'] as const)('puts every printed character between the start of its page and the start of the next (%s)', (paper) => {
    const src = generateScript();
    const result = layout(parse(src), { paper });
    const starts = pageStarts(result, src);
    const pages = sourceOffsets(result);
    expect(pages.length).toBeGreaterThan(100);
    expect(starts.map((s) => s.page)).toEqual(pages.map((_, i) => i + 1));
    pages.forEach((offsets, i) => {
      const from = starts[i]!.offset;
      const to = starts[i + 1]?.offset ?? Number.POSITIVE_INFINITY;
      for (const o of offsets) if (o < from || o >= to) throw new Error(`page ${i + 1}: offset ${o} outside ${from}-${to}`);
      expect(pageAt(starts, from)).toBe(i + 1);
      expect(pageAt(starts, to === Number.POSITIVE_INFINITY ? src.length : to - 1)).toBe(i + 1);
    });
    expect(pageStarts(result, src)).toBe(starts);
  });
});
