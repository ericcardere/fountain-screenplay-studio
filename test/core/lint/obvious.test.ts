import { describe, expect, it } from 'vitest';
import { fixObvious, lint, parse, RULES, type OffsetEdit } from '../../../src/core';
import { generateScript } from '../../bench/generate';
import { allowed } from '../../bench/allowed';

const NNBSP = '\u202f';
const NBSP = '\u00a0';
const LS = '\u2028';
const ELLIPSIS = '\u2026';
/** Spaces at the end of a line are not checked by default: turned on where a test needs them. */
const TRAILING = { config: { rules: { 'trailing-whitespace': 'info' as const } } };

function apply(src: string, edits: readonly OffsetEdit[]): string {
  let out = src;
  for (const e of [...edits].reverse()) out = out.slice(0, e.start) + e.newText + out.slice(e.end);
  return out;
}

const OBVIOUS = new Set(RULES.filter((r) => r.obviousFix).map((r) => r.id));
const obviousLeft = (src: string): string[] => lint(parse(src), src).filter((d) => OBVIOUS.has(d.ruleId)).map((d) => d.ruleId);

describe('fix obvious problems', () => {
  it('marks only the rules whose fix is certain', () => {
    expect([...OBVIOUS].sort()).toEqual([
      'ellipsis-character',
      'emphasis-space-before-close',
      'line-separator',
      'narrow-no-break-space',
      'no-break-space-emphasis',
      'trailing-whitespace',
      'transition-space-before-colon',
      'transition-trailing-space',
      'whitespace-only-line',
    ]);
  });

  it('fixes ellipses, invisible characters and useless spaces in one go', () => {
    const src = `INT. HOUSE - DAY\n\nBob waits${ELLIPSIS}  \n\nBOB\nQuoi${NNBSP}?\n\nCUT TO :\n\nEXT. GARDEN - NIGHT\n\n*Splash*${NBSP}!\n`;
    const r = fixObvious(src);
    // Spaces at the end of a line stay: that check is off by default.
    expect(r.text).toBe('INT. HOUSE - DAY\n\nBob waits...  \n\nBOB\nQuoi ?\n\nCUT TO:\n\nEXT. GARDEN - NIGHT\n\n*Splash* !\n');
    expect(r.count).toBe(4);
    expect(apply(src, r.edits)).toBe(r.text);
    expect(fixObvious(src, TRAILING).text).toBe('INT. HOUSE - DAY\n\nBob waits...\n\nBOB\nQuoi ?\n\nCUT TO:\n\nEXT. GARDEN - NIGHT\n\n*Splash* !\n');
    expect(r.edits).toEqual([
      { start: 27, end: 28, newText: '...' },
      { start: 40, end: 41, newText: ' ' },
      { start: 50, end: 51, newText: '' },
      { start: 83, end: 84, newText: ' ' },
    ]);
  });

  it('leaves alone what the writer may have meant', () => {
    const src = 'INT. HOUSE - DAY\n\n    Indented action.\n\n\n\nTab\there.\n\nFADE OUT.\n\n> THE END\n';
    expect(fixObvious(src)).toEqual({ edits: [], count: 0, text: src });
  });

  it('keeps the two-space line that holds a speech together, and empties the others', () => {
    expect(fixObvious('BOB\nHello.\n  \nStill me.\n').count).toBe(0);
    expect(fixObvious('Action.\n   \nMore action.\n').text).toBe('Action.\n\nMore action.\n');
  });

  it('respects checks turned off and lint-ignore comments', () => {
    const src = `Wait${ELLIPSIS}\n\nAgain${ELLIPSIS}/* lint-ignore ellipsis-character */\n`;
    expect(fixObvious(src).text).toBe(`Wait...\n\nAgain${ELLIPSIS}/* lint-ignore ellipsis-character */\n`);
    expect(fixObvious(src, { config: { rules: { 'ellipsis-character': 'off' } } }).count).toBe(0);
  });

  it('fixes what a first fix reveals, in a single change', () => {
    // The line separator becomes a line break; the spaces before it are then at the end of a line.
    const r = fixObvious(`Hello  ${LS}World\n`, TRAILING);
    expect(r.text).toBe('Hello\nWorld\n');
    expect(r.edits).toEqual([{ start: 5, end: 8, newText: '\n' }]);
    // Two checks on the same character: replaced by a space, then removed as a trailing space.
    expect(fixObvious(`Bonjour${NNBSP}\n`, TRAILING).text).toBe('Bonjour\n');
    expect(fixObvious(`CUT TO${NNBSP}:\n`).text).toBe('CUT TO:\n');
  });

  it('keeps Windows line endings', () => {
    expect(fixObvious(`Wait${ELLIPSIS} \r\n\r\nBOB\r\nHi.${LS}Bye.\r\n`, TRAILING).text).toBe('Wait...\r\n\r\nBOB\r\nHi.\r\nBye.\r\n');
  });

  it('leaves nothing obvious on random documents, with consistent edits', () => {
    let seed = 11;
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pieces = ['INT. A - DAY', 'BOB', '(beat)', 'Hi', '*', '_', '[[', ']]', '/*', '*/', '>', '<', '!', 'CUT TO:', 'TO :',
      LS, '\u2029', NNBSP, NBSP, ELLIPSIS, '\t', '  ', ' ', ''];
    for (let d = 0; d < 500; d++) {
      let src = '';
      const n = Math.floor(next() * 20);
      for (let i = 0; i < n; i++) {
        const k = Math.floor(next() * 5);
        for (let j = 0; j < k; j++) src += pieces[Math.floor(next() * pieces.length)];
        src += ['\n', '\n', '\r\n', '\n\n'][Math.floor(next() * 4)];
      }
      const r = fixObvious(src);
      const label = JSON.stringify(src);
      expect(apply(src, r.edits), label).toBe(r.text);
      for (let i = 1; i < r.edits.length; i++) expect(r.edits[i]!.start, label).toBeGreaterThan(r.edits[i - 1]!.end - 1);
      expect(obviousLeft(r.text), label).toEqual([]);
      expect(fixObvious(r.text).count, label).toBe(0);
    }
  });

  it('fixes a 120-page script quickly', { retry: 3 }, () => {
    const src = generateScript().replace(/\.\.\./g, ELLIPSIS).replace(/\n/g, ' \n');
    const t0 = performance.now();
    const r = fixObvious(src, TRAILING);
    const ms = performance.now() - t0;
    expect(r.count).toBeGreaterThan(1000);
    expect(obviousLeft(r.text)).toEqual([]);
    expect(ms).toBeLessThan(allowed(1000));
  });
});
