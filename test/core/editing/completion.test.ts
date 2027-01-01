import { describe, expect, it } from 'vitest';
import { completions, parse, type CompletionConfig, type Locale, type Suggestion } from '../../../src/core';

const SCRIPT = `Title: Test

INT. KITCHEN - DAY

MARC
Coffee?

MARCEL (V.O.)
No.

MARC
Tea?

EXT. GARDEN - NIGHT

Bob waits.

SMASH CUT TO:

INT. KITCHEN - NIGHT

`;

/** Suggestions for a line typed at the end of SCRIPT; "|" marks the cursor. */
function suggest(line: string, options: { explicit?: boolean; after?: string; locale?: Locale; config?: CompletionConfig } = {}): Suggestion[] {
  const cursor = line.indexOf('|');
  const lineText = line.replace('|', '');
  const src = SCRIPT + lineText + (options.after ?? '');
  const lines = src.split('\n');
  const lineIndex = SCRIPT.split('\n').length - 1;
  return completions(parse(src), {
    lineText: lines[lineIndex] ?? '',
    line: lineIndex,
    character: cursor,
    previousLineBlank: true,
    atDocumentStart: false,
    explicit: options.explicit ?? false,
  }, options.config ?? {}, options.locale ?? 'en');
}

const labels = (s: Suggestion[], kind?: Suggestion['kind']): string[] => s.filter((x) => !kind || x.kind === kind).map((x) => x.label);

describe('completion', () => {
  it('offers characters by frequency, prefixes and transitions when typing in capitals', () => {
    const s = suggest('M|');
    expect(labels(s, 'character')).toEqual(['MARC', 'MARCEL']);
    expect(s.find((x) => x.label === 'MARC')?.detail).toBe('2 speeches');
    expect(labels(s, 'prefix')).toEqual(['INT.', 'EXT.', 'INT./EXT.', 'I/E', 'EST.']);
    expect(labels(s, 'transition')).toContain('SMASH CUT TO:');
    expect(s.find((x) => x.label === 'FADE OUT.')?.insertText).toBe('> FADE OUT.');
  });

  it('stays quiet while writing ordinary text', () => {
    expect(suggest('Marc|')).toEqual([]);
    expect(suggest('|')).toEqual([]);
    expect(suggest('He said MA|').length).toBe(0);
  });

  it('does not offer what is already typed (Enter must stay a line break)', () => {
    expect(labels(suggest('MARC|'), 'character')).toEqual(['MARCEL']);
  });

  it('offers places after a prefix, then times after a dash', () => {
    const places = suggest('INT. |');
    expect(labels(places, 'location')).toEqual(['KITCHEN', 'GARDEN']);
    expect(places[0]).toMatchObject({ from: 5, to: 5, detail: '2 scenes' });
    expect(labels(suggest('EXT. GA|'), 'location')).toEqual(['KITCHEN', 'GARDEN']);
    const times = suggest('INT. KITCHEN - |');
    expect(labels(times, 'time').slice(0, 3)).toEqual(['NIGHT', 'DAY', 'MORNING']);
    expect(labels(suggest('.FLASHBACK - |'), 'time')).toContain('NIGHT');
  });

  it('offers extensions after "(" on a character line, closing the parenthesis if needed', () => {
    const s = suggest('BOB (|');
    expect(labels(s, 'extension').slice(0, 3)).toEqual(['V.O.', 'O.S.', 'O.C.']);
    expect(s[0]?.insertText).toBe('V.O.)');
    expect(suggest('BOB (|', { after: ')' })[0]?.insertText).toBe('V.O.');
  });

  it('offers snippets only when asked (Ctrl+Space), and the title page only at the top', () => {
    expect(labels(suggest('|', { explicit: true }), 'snippet')).toContain('Dual dialogue');
    expect(labels(suggest('|', { explicit: true }), 'snippet')).not.toContain('Title page');
    const top = completions(parse(''), { lineText: '', line: 0, character: 0, previousLineBlank: true, atDocumentStart: true, explicit: true }, {}, 'fr');
    expect(labels(top, 'snippet')[0]).toBe('Page de titre');
    expect(top.find((x) => x.label === 'Dialogue double')?.insertText).toBe('${1:NOM}\n${2:Réplique.}\n\n${3:NOM} ^\n${4:Réplique.}');
  });

  it('offers French times, extensions and transitions when VS Code is in French', () => {
    const fr = { locale: 'fr' as const };
    // What the script uses comes first, whatever its language.
    const times = labels(suggest('INT. KITCHEN - |', fr), 'time');
    expect(times.slice(0, 4)).toEqual(['NIGHT', 'DAY', 'JOUR', 'NUIT']);
    expect(times).not.toContain('MORNING');
    const extensions = labels(suggest('BOB (|', fr), 'extension');
    expect(extensions.slice(0, 3)).toEqual(['V.O.', 'OFF', 'HC']);
    expect(extensions).not.toContain('O.S.');
    const s = suggest('F|', fr);
    expect(labels(s, 'transition').slice(0, 3)).toEqual(['SMASH CUT TO:', 'FONDU AU NOIR.', 'FONDU ENCHAÎNÉ.']);
    expect(s.find((x) => x.label === 'FONDU AU NOIR.')).toMatchObject({ insertText: '> FONDU AU NOIR.', detail: 'Transition (marquée par « > »)' });
    expect(labels(s, 'transition')).toContain('CUT TO:');
    expect(labels(s, 'transition')).not.toContain('FADE OUT.');
    expect(labels(suggest('F|'), 'transition')).not.toContain('FONDU AU NOIR.');
  });

  it('uses the lists set by the writer instead of the language defaults', () => {
    const config = { timesOfDay: ['DAY', 'GOLDEN HOUR'], characterExtensions: ['TÉL.'] };
    expect(labels(suggest('INT. KITCHEN - |', { locale: 'fr', config }), 'time')).toEqual(['NIGHT', 'DAY', 'GOLDEN HOUR']);
    expect(labels(suggest('BOB (|', { locale: 'fr', config }), 'extension')).toEqual(['V.O.', 'TÉL.']);
  });

  it('writes snippets in French', () => {
    const s = suggest('|', { explicit: true, locale: 'fr' });
    const body = (label: string): string | undefined => s.find((x) => x.label === label)?.insertText;
    expect(body('Texte centré')).toBe('> ${1:FIN} <');
    expect(body('Section')).toBe('# ${1:Acte}');
    expect(body('Personnage, parenthèse et réplique')).toBe('${1:NOM}\n(${2:un temps})\n${3:Réplique.}');
    expect(body('Transition')).toMatch(/^\$\{1\|SMASH CUT TO:,> FONDU AU NOIR\.,/);
    expect(body('En-tête de scène')).toContain('${3|NIGHT,DAY,JOUR,NUIT,');
    const top = completions(parse(''), { lineText: '', line: 0, character: 0, previousLineBlank: true, atDocumentStart: true, explicit: true }, {}, 'fr');
    expect(top.find((x) => x.label === 'Page de titre')?.insertText).toContain('Credit: Écrit par\n');
  });

  it('does not count the line being typed', () => {
    const src = `${SCRIPT}ZO\nHello.`;
    const lineIndex = SCRIPT.split('\n').length - 1;
    const s = completions(parse(src), { lineText: 'ZO', line: lineIndex, character: 2, previousLineBlank: true, atDocumentStart: false, explicit: false }, {});
    expect(labels(s, 'character')).toEqual(['MARC', 'MARCEL']);
  });
});
