import { describe, expect, it } from 'vitest';
import { layout, parse } from '../../../src/core';
import { generateScript } from '../../bench/generate';
import { allowed } from '../../bench/allowed';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = ['INT. HOUSE - DAY', 'BOB', 'BOB ^', '(beat)', 'Some words here', ' and more words', '***', '[[n]]',
  '> X <', '> CUT', '~la', '===', '# S', '= syn', 'TO:', 'Title: T', '   ', '', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'];

describe('layout robustness', () => {
  it.each(['a4', 'letter'] as const)('keeps every row within the page and the paper (%s)', (paper) => {
    const next = rng(99);
    for (let d = 0; d < 500; d++) {
      let src = '';
      const n = Math.floor(next() * 120);
      for (let i = 0; i < n; i++) src += (PIECES[Math.floor(next() * PIECES.length)] ?? '') + (next() < 0.5 ? '\n' : '\n\n');
      const r = layout(parse(src), { paper });
      const maxCol = Math.floor(r.geometry.width * 10);
      for (const p of r.pages) {
        const rows = p.entries.filter((e) => e.type === 'row');
        if (rows.length > r.geometry.linesPerPage) throw new Error(`doc ${d}: ${rows.length} rows on a page`);
        for (const e of rows) {
          if (e.type !== 'row') continue;
          for (const it of e.row.items) {
            if (it.col < 0 || it.col + it.width > maxCol) throw new Error(`doc ${d}: item ${it.kind} at ${it.col}+${it.width}`);
          }
        }
      }
    }
    expect(true).toBe(true);
  });

  it('lays out a 120-page script in under 60 ms', () => {
    const script = parse(generateScript());
    for (let i = 0; i < 3; i++) layout(script);
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now();
      layout(script);
      times.push(performance.now() - t0);
    }
    expect(Math.min(...times)).toBeLessThan(allowed(60)); // best run: other tests may run in parallel
  });
});
