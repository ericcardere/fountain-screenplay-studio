import { bench, describe } from 'vitest';
import { highlights, layout, lint, parse } from '../../src/core';
import { generateScript } from './generate';

const script = generateScript();

describe(`120-page script (${Math.round(script.length / 1000)} KB, ${script.split('\n').length} lines)`, () => {
  bench('parse', () => {
    parse(script);
  });
  bench('parse + highlights', () => {
    highlights(parse(script));
  });
});

describe('layout', () => {
  // A new tree each time: the layout of a tree is kept, a second one would cost nothing.
  bench('parse + layout (A4)', () => {
    layout(parse(script));
  });
});

describe('lint', () => {
  bench('parse + lint', () => {
    lint(parse(script), script);
  });
});
