/**
 * TextMate grammar tests, using the same tokenizer engine as VS Code.
 * The grammar only handles what can be recognised line by line.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import * as oniguruma from 'vscode-oniguruma';
import * as vsctm from 'vscode-textmate';

let grammar: vsctm.IGrammar;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  const registry = new vsctm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (sources: string[]) => new oniguruma.OnigScanner(sources),
      createOnigString: (s: string) => new oniguruma.OnigString(s),
    }),
    loadGrammar: async (scopeName: string) =>
      scopeName === 'text.fountain'
        ? vsctm.parseRawGrammar(readFileSync('syntaxes/fountain.tmLanguage.json', 'utf8'), 'fountain.tmLanguage.json')
        : null,
  });
  const g = await registry.loadGrammar('text.fountain');
  if (!g) throw new Error('grammar not loaded');
  grammar = g;
});

/** Tokenizes a document and returns [text, scopes] pairs. */
function tokens(src: string): [string, string][] {
  const out: [string, string][] = [];
  let stack = vsctm.INITIAL;
  for (const line of src.split('\n')) {
    const r = grammar.tokenizeLine(line, stack);
    for (const t of r.tokens) out.push([line.slice(t.startIndex, t.endIndex), t.scopes.join(' ')]);
    stack = r.ruleStack;
  }
  return out;
}

/** Scopes of the first token whose text equals `text`. */
function scopeOf(src: string, text: string): string {
  const found = tokens(src).find(([t]) => t === text);
  if (!found) throw new Error(`no token "${text}" in ${JSON.stringify(tokens(src))}`);
  return found[1];
}

describe('TextMate grammar', () => {
  it('colours boneyard across lines', () => {
    expect(scopeOf('a /* b\nc */ d', 'c ')).toContain('comment.block.boneyard');
    expect(scopeOf('a /* b\nc */ d', ' d')).not.toContain('comment');
  });

  it('colours notes, including inside dialogue lines', () => {
    expect(scopeOf('Hello [[a note]] there', 'a note')).toContain('comment.block.note');
  });

  it('colours sections, synopses and page breaks', () => {
    expect(scopeOf('## Act two', 'Act two')).toContain('entity.name.section');
    expect(scopeOf('= The plan fails', 'The plan fails')).toContain('comment.line.synopsis');
    expect(scopeOf('===', '===')).toContain('keyword.control.page-break');
    expect(scopeOf('==', '==')).not.toContain('page-break');
  });

  it('colours forced elements and their markers', () => {
    expect(scopeOf('.FLASHBACK #12#', 'FLASHBACK')).toContain('entity.name.function.scene-heading');
    expect(scopeOf('.FLASHBACK #12#', '#12#')).toContain('constant.numeric.scene-number');
    expect(scopeOf('...and then', '...and then')).not.toContain('scene-heading');
    expect(scopeOf('@McCLANE', 'McCLANE')).toContain('entity.name.tag.character');
    expect(scopeOf('> FADE OUT.', ' FADE OUT.')).toContain('keyword.control.transition');
    expect(scopeOf('!LOUD NOISE', '!')).toContain('keyword.operator.forced');
    expect(scopeOf('~La la la', 'La la la')).toContain('markup.italic.lyrics');
  });

  it('tells centered text from a forced transition', () => {
    expect(scopeOf('> THE END <', ' THE END ')).toContain('meta.centered');
    expect(scopeOf('> THE END <', ' THE END ')).not.toContain('transition');
  });

  it('colours emphasis, nested, and respects escapes and spacing', () => {
    expect(scopeOf('a **bold** b', 'bold')).toContain('markup.bold');
    expect(scopeOf('a *it* b', 'it')).toContain('markup.italic');
    expect(scopeOf('a ***both*** b', 'both')).toMatch(/markup\.bold.*markup\.italic/);
    expect(scopeOf('a _under_ b', 'under')).toContain('markup.underline');
    expect(scopeOf('_Steel *scope* now_', 'scope')).toMatch(/markup\.underline.*markup\.italic/);
    expect(scopeOf('5 * 3 * 2', '5 * 3 * 2')).not.toContain('markup');
    expect(scopeOf('a \\*not\\* b', '\\*')).toContain('constant.character.escape');
    expect(tokens('john_doe_smith').some(([, s]) => s.includes('underline'))).toBe(false);
  });

  it('colours emphasis closed after a space, like the parser', () => {
    expect(scopeOf('*Attends. *', 'Attends. ')).toContain('markup.italic');
    expect(scopeOf('**Non ** dit-il', 'Non ')).toContain('markup.bold');
    expect(scopeOf('***Tout ***', 'Tout ')).toMatch(/markup\.bold.*markup\.italic/);
    expect(scopeOf('_Dehors _, vite', 'Dehors ')).toContain('markup.underline');
    expect(scopeOf('**Il dit *non * et part**', 'non ')).toMatch(/markup\.bold.*markup\.italic/);
    expect(scopeOf('*Attends. * Il part. *Vite*.', ' Il part. ')).not.toContain('markup');
    // A later closing marker without a space wins; a marker that opens a word never closes.
    expect(scopeOf('*2 * 3 = 6*', '2 * 3 = 6')).toContain('markup.italic');
    expect(tokens('He dialed *69 and then *23, and then hung up.').some(([, sc]) => sc.includes('italic'))).toBe(false);
    expect(tokens('5 * 3 = 15 *').some(([, sc]) => sc.includes('markup'))).toBe(false);
  });

  it('does not colour natural headings or characters (left to semantic tokens)', () => {
    for (const [, s] of tokens('INT. HOUSE - DAY\n\nBOB\nHi.')) {
      expect(s).toBe('text.fountain');
    }
  });
});
