/**
 * Performance budget: the whole pipeline (parse + lint) must stay under 50 ms
 * for a 120-page script. Parsing gets a generous 25 ms share here; the exact
 * numbers are measured with `npm run bench`.
 */
import { describe, expect, it } from 'vitest';
import { parse } from '../../src/core';
import { generateScript } from '../bench/generate';
import { allowed } from '../bench/allowed';

describe('performance', () => {
  // Retried when other tests or programs slow the machine down; the budget stays the same.
  it('parses a 120-page script in under 25 ms (best of 15 runs, so other tests running in parallel do not skew it)', { retry: 3 }, () => {
    const src = generateScript();
    expect(src.length).toBeGreaterThan(180_000);
    for (let i = 0; i < 5; i++) parse(src); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      parse(src);
      times.push(performance.now() - t0);
    }
    expect(Math.min(...times)).toBeLessThan(allowed(25));
  });
});
