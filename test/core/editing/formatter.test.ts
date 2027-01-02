import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyToText } from '../../../src/core/lint/obvious';
import { FORMAT_RULES, formatScript, layout, pagesSignature, parse, scriptSignature, type FormatRule } from '../../../src/core';
import { generateScript } from '../../bench/generate';

const ELLIPSIS = String.fromCharCode(0x2026);
const NARROW = String.fromCharCode(0x202f);
const NBSP = String.fromCharCode(0xa0);

/** Scripts to format: shipped examples, the fountain.io samples and private scripts when present. */
function corpus(): { name: string; text: string }[] {
  const files = ['examples/demo.fountain', 'test/fixtures/fdx/fadein-reference.fountain'];
  for (const dir of ['test/fixtures/samples', 'test/core/__snapshots__/private']) {
    if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => f.endsWith('.fountain'))) files.push(join(dir, f));
  }
  // Private scripts are named by number only.
  return files.map((f, i) => ({ name: f.includes('private') ? `private script ${i}` : f, text: readFileSync(f, 'utf8') }));
}

const samePages = (a: string, b: string): boolean =>
  (['a4', 'letter'] as const).every((paper) => pagesSignature(layout(parse(a), { paper })) === pagesSignature(layout(parse(b), { paper })));

describe('formatter: what it tidies', () => {
  it('removes extra blank lines, spaces at the end of lines and lines of spaces', () => {
    const src = 'Title: X\n\n\n\nINT. HOUSE - DAY\n\n\n\nBob sits.   \n   \n\nBOB\nHello.  \n';
    const r = formatScript(src);
    expect(r.text).toBe('Title: X\n\nINT. HOUSE - DAY\n\nBob sits.\n\nBOB\nHello.\n');
    expect(r.applied).toEqual([
      { rule: 'trailing-spaces', count: 3 },
      { rule: 'blank-lines', count: 3 },
    ]);
    expect(r.dropped).toEqual([]);
  });

  it('removes blank lines at the start of the file, and keeps a single line break at its end', () => {
    expect(formatScript('\n\n\nINT. A - DAY\n\nBob sits.\n\n\n\n').text).toBe('INT. A - DAY\n\nBob sits.\n');
    expect(formatScript('INT. A - DAY\n\nBob sits.').text).toBe('INT. A - DAY\n\nBob sits.');
    expect(formatScript('INT. A - DAY\r\n\r\nBob sits.\r\n').text).toBe('INT. A - DAY\r\n\r\nBob sits.\r\n');
    expect(formatScript('INT. A - DAY\r\n\r\nBob sits.\r\n\r\n').text).toBe('INT. A - DAY\r\n\r\nBob sits.\r\n');
  });

  it('writes scene headings in capitals, but not their notes nor their scene numbers', () => {
    expect(formatScript('int. house - day #12a#\n\nx\n').text).toBe('INT. HOUSE - DAY #12a#\n\nx\n');
    expect(formatScript('.flashback [[in lowercase]]\n\nx\n').text).toBe('.FLASHBACK [[in lowercase]]\n\nx\n');
  });

  it('puts single spaces in scene headings, and spaces around the dash before the time of day', () => {
    expect(formatScript('INT.  HOUSE -DAY\n\nx\n').text).toBe('INT. HOUSE - DAY\n\nx\n');
    expect(formatScript('INT. SAINT-DENIS\t- NIGHT\n\nx\n').text).toBe('INT. SAINT-DENIS - NIGHT\n\nx\n');
    expect(formatScript(`INT. HOUSE${String.fromCharCode(0x2013)}DAY\n\nx\n`).text).toBe(`INT. HOUSE ${String.fromCharCode(0x2013)} DAY\n\nx\n`);
    // A comma is the writer's choice to make (the linter points it out).
    expect(formatScript('INT. CAR, DAY\n\nx\n').text).toBe('INT. CAR, DAY\n\nx\n');
    expect(formatScript('INT.  HOUSE -DAY\n\nx\n', { rules: { 'scene-heading-spaces': false } }).text).toBe('INT.  HOUSE -DAY\n\nx\n');
  });

  it('writes three periods and normal no-break spaces', () => {
    const r = formatScript(`BOB\nWell${ELLIPSIS} Really${NARROW}?\n`);
    expect(r.text).toBe(`BOB\nWell... Really${NBSP}?\n`);
  });

  it('makes the line endings of a file one kind', () => {
    expect(formatScript('INT. A - DAY\r\n\r\nOne.\r\nTwo.\n\r\nThree.\r\n').text).toBe('INT. A - DAY\r\n\r\nOne.\r\nTwo.\r\n\r\nThree.\r\n');
  });

  it('keeps blank lines that print (between two action paragraphs)', () => {
    const src = 'INT. A - DAY\n\nOne.\n\n\n\nTwo.\n\n[[A note.]]\n\n\nThree.\n';
    const r = formatScript(src);
    expect(r.text).toBe(src);
    expect(r.dropped).toEqual([]);
  });

  it('never touches a line of two spaces, notes or boneyard', () => {
    const src = `BOB\nFirst part.\n  \nSecond part.\n\n[[Note${ELLIPSIS} as written${NARROW}!]]\n\n/* cut${ELLIPSIS} */\n`;
    expect(formatScript(src).text).toBe(src);
  });

  it('leaves alone what the writer silenced', () => {
    const src = 'INT. A - DAY\n\n/* lint-ignore ellipsis-character */\nWait…\n';
    expect(formatScript(src).text).toBe(src);
  });

  it('applies only the rules turned on', () => {
    const src = `INT. A - DAY\n\n\n\nWait${ELLIPSIS}\n`;
    expect(formatScript(src, { rules: { 'blank-lines': false } }).text).toBe('INT. A - DAY\n\n\n\nWait...\n');
    expect(formatScript(src, { rules: { ellipsis: false } }).text).toBe(`INT. A - DAY\n\nWait${ELLIPSIS}\n`);
  });

  it('gives edits against the original text, which give the tidied text', () => {
    const src = `Title: X\n\n\n\nINT. A - DAY  \n\n\nWait${ELLIPSIS}  \r\nNo.\n`;
    const r = formatScript(src);
    expect(applyToText(src, r.edits)).toBe(r.text);
    expect(formatScript(src).edits.length).toBeGreaterThan(0);
    expect(formatScript(r.text).edits).toEqual([]);
  });
});

describe('formatter: the safety net', () => {
  /** A rule that changes every given word into another. */
  const replacing = (pairs: readonly [string, string][], changesPrint = false): FormatRule => ({
    id: 'test',
    label: { en: '', fr: '' },
    description: { en: '', fr: '' },
    defaultOn: true,
    changesPrint,
    changes: (text) =>
      pairs.flatMap(([from, to]) => {
        const at = text.indexOf(from);
        return at < 0 ? [] : [[{ start: at, end: at + from.length, newText: to }]];
      }),
  });

  it('drops a change of the words, keeps the others of the same rule', () => {
    const src = 'INT. A - DAY\n\nBob sits.  \n\nAnna leaves.\n\nTom stays.  \n';
    const r = formatScript(src, { ruleSet: [replacing([['sits.  ', 'sits.'], ['Anna', 'Anne'], ['stays.  ', 'stays.']])] });
    expect(r.text).toBe('INT. A - DAY\n\nBob sits.\n\nAnna leaves.\n\nTom stays.\n');
    expect(r.dropped).toEqual([{ rule: 'test', line: 4, reason: 'script' }]);
  });

  it('drops a change of the spaces inside a line: they print', () => {
    const src = 'INT. A - DAY\n\nBob  sits.\n';
    expect(formatScript(src, { ruleSet: [replacing([['Bob  sits', 'Bob sits']])] }).dropped).toEqual([{ rule: 'test', line: 2, reason: 'pages' }]);
  });

  it('drops a change that moves the text on the page', () => {
    const src = 'INT. A - DAY\n\nBob sits.\n\n\nHe stands.\n';
    const r = formatScript(src, { ruleSet: [replacing([['sits.\n\n\n', 'sits.\n\n']])] });
    expect(r.text).toBe(src);
    expect(r.dropped).toEqual([{ rule: 'test', line: 2, reason: 'pages' }]);
  });

  it('lets a rule that changes the print on purpose change the pages, never the words', () => {
    const src = 'INT. A - DAY\n\nWait… no.\n';
    expect(formatScript(src, { ruleSet: [replacing([['…', '...']], true)] }).text).toBe('INT. A - DAY\n\nWait... no.\n');
    expect(formatScript(src, { ruleSet: [replacing([['Wait', 'Stop']], true)] }).text).toBe(src);
  });

  it('compares scripts without their spaces, and scene headings without their case', () => {
    expect(scriptSignature(parse('int. a - day\n\nBob   sits.\n'))).toBe(scriptSignature(parse('INT. A - DAY\n\nBob sits.\n')));
    expect(scriptSignature(parse('INT. A - DAY\n\nbob sits.\n'))).not.toBe(scriptSignature(parse('INT. A - DAY\n\nBob sits.\n')));
    expect(scriptSignature(parse('INT. A - DAY\n\n*Bob* sits.\n'))).not.toBe(scriptSignature(parse('INT. A - DAY\n\nBob sits.\n')));
  });
});

describe('formatter: on whole scripts', () => {
  for (const { name, text } of corpus()) {
    it(`${name}: same pages, and nothing left to tidy the second time`, () => {
      // Some rules change the print on purpose (typography, heading spaces); the others must not.
      const r = formatScript(text, { rules: Object.fromEntries(FORMAT_RULES.filter((x) => x.changesPrint).map((x) => [x.id, false])) });
      expect(applyToText(text, r.edits)).toBe(r.text);
      expect(scriptSignature(parse(r.text))).toBe(scriptSignature(parse(text)));
      expect(samePages(text, r.text)).toBe(true);
      const again = formatScript(formatScript(text).text);
      expect(again.edits).toEqual([]);
    });
  }

  // The computers GitHub lends are slower, and not always at the same speed: they get three times as long.
  const seconds = process.env['CI'] ? 15 : 5;
  it('tidies a 120-page script with 1,600 extra blank lines in under five seconds', { retry: 2, timeout: 60_000 }, () => {
    const src = generateScript().replace(/\n\n/g, '\n\n\n');
    const t0 = performance.now();
    const r = formatScript(src);
    expect(performance.now() - t0).toBeLessThan(seconds * 1000);
    expect(r.applied.length).toBeGreaterThan(0);
  });
});

describe('formatter: nothing lost, on scripts made of awkward pieces', () => {
  const LINE_SEPARATOR = String.fromCharCode(0x2028);
  const PIECES = [
    'INT. HOUSE - DAY', 'int. house  -  day', 'EXT.  GARDEN -NIGHT', 'INT.HOUSE - DAY #12#', '.FORCED HEADING', 'ITN. TYPO - DAY',
    `Bob waits${ELLIPSIS}`, 'Bob waits.   ', '    Indented action.', '\tTabbed action.', `Quoi${NARROW}?`, `Mot${NBSP}!`,
    'BOB', 'BOB (V.O.)', '@McCLANE', 'BOB ^', '(whispering)', 'Hello there.', '  ', '   ', ' ', '\t', '', '', '', '',
    '[[a note]]', '[[a note', 'that goes on]]', '/* boneyard', 'inside  ', '*/', '/* lint-ignore trailing-whitespace */',
    '> CENTERED <', 'CUT TO:', '> FORCED TRANSITION', '===', '# Act One', '= A synopsis.', '~Lyrics la la',
    'Title: THE FILM', '    Indented value', '*bold* _under_', `Line with ${LINE_SEPARATOR} separator`, '!FORCED ACTION', NBSP,
  ];
  const SPACES = new RegExp(`[\\s${NBSP}${NARROW}${LINE_SEPARATOR}]+`, 'g');
  /** Every printed character in order; capitals, three periods and spaces aside (what the rules change). */
  const ink = (s: string): string => s.split(ELLIPSIS).join('...').replace(SPACES, '').toUpperCase();
  /** As VS Code applies edits: against the original, by start then end, ties in the order given. */
  const asVsCode = (src: string, edits: readonly { start: number; end: number; newText: string }[]): string => {
    let out = '';
    let last = 0;
    for (const { e } of edits.map((e, i) => ({ e, i })).sort((a, b) => a.e.start - b.e.start || a.e.end - b.e.end || a.i - b.i)) {
      expect(e.start).toBeGreaterThanOrEqual(last);
      out += src.slice(last, e.start) + e.newText;
      last = e.end;
    }
    return out + src.slice(last);
  };

  it('keeps every character, gives edits VS Code applies to the same text, never splits a CRLF, and is done in one run', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let changed = 0;
    for (let k = 0; k < 300; k++) {
      const eol = random() < 0.2 ? '\r\n' : '\n';
      const lines = Array.from({ length: 3 + Math.floor(random() * 25) }, () => PIECES[Math.floor(random() * PIECES.length)]!);
      const src = (random() < 0.3 ? '\n\n' : '') + lines.join(eol) + ['', eol, eol + eol][Math.floor(random() * 3)];
      const r = formatScript(src);
      if (r.edits.length) changed++;
      expect(asVsCode(src, r.edits), JSON.stringify(src)).toBe(r.text);
      expect(ink(r.text), JSON.stringify(src)).toBe(ink(src));
      const splits = (o: number): boolean => o > 0 && src[o - 1] === '\r' && src[o] === '\n';
      expect(r.edits.some((e) => splits(e.start) || splits(e.end)), JSON.stringify(src)).toBe(false);
      expect(formatScript(r.text).edits, JSON.stringify(src)).toEqual([]);
    }
    expect(changed).toBeGreaterThan(250);
  });
});
