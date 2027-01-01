/**
 * The Syntax Reminder: each example is read by the parser and must be what its line says, in
 * both languages. An example that lies would teach a writer something wrong.
 */
import { describe, expect, it } from 'vitest';
import { centeredFont, exampleRuns, isOpeningMark, lint, misplacedMarks, parse, SYNTAX_REMINDER, titleFont, translatedWords } from '../../src/core';
import { reminderHtml } from '../../src/webview/syntax';
import { summarize } from './helpers';

const LANGUAGES = ['en', 'fr'] as const;
const examples = (id: string, language: 'en' | 'fr'): string[] => SYNTAX_REMINDER.find((g) => g.id === id)!.entries.map((e) => e.example[language]);
const kinds = (text: string): string[] => parse(text).elements.map((e) => e.kind);

describe('the Syntax Reminder', () => {
  it.each(LANGUAGES)('shows examples that are what they say (%s)', (language) => {
    expect(examples('scene', language).map(kinds)).toEqual([['sceneHeading'], ['sceneHeading'], ['sceneHeading'], ['action'], ['action']]);
    expect(examples('speech', language).map(kinds)).toEqual([['dialogueBlock'], ['dialogueBlock'], ['dialogueBlock'], ['dialogueBlock'], ['dualDialogue'], ['dialogueBlock']]);
    expect(examples('other', language).map(kinds)).toEqual([['lyrics'], ['centered'], ['transition'], ['transition'], ['pageBreak']]);
    expect(examples('emphasis', language).map(kinds)).toEqual(Array(5).fill(['action']));
    expect(examples('hidden', language).map(kinds)).toEqual([['action'], [], ['section', 'section'], ['synopsis']]);
    expect(examples('translation', language).map(kinds)).toEqual([
      ['dialogueBlock'],
      ['dialogueBlock'],
      ['action'],
      ['action'],
      // A mark alone on the line under centred text or a song is a block of its own; it still translates them.
      ['centered', 'noteBlock'],
      ['lyrics', 'noteBlock'],
    ]);
    expect(examples('titlePage', language).map((e) => parse(e).titlePage?.entries.map((t) => t.knownKey))).toEqual([
      ['title', 'credit', 'author', 'draftDate', 'contact'],
      ['title', 'header', 'footer', 'watermark'],
    ]);
    expect(examples('titleFont', language).map(kinds)).toEqual([[], ['centered'], ['centered']]);
  });

  it.each(LANGUAGES)('shows what each mark does (%s)', (language) => {
    const heading = parse(examples('scene', language)[1]!).elements[0]!;
    expect(heading.kind === 'sceneHeading' && heading.sceneNumber?.text).toBe('12');
    expect(summarize(parse(examples('speech', language)[1]!)).join('\n')).toContain('parenthetical');
    expect(examples('speech', language)[5]).toMatch(/\n {2}\n/);
    expect(parse(examples('hidden', language)[1]!).boneyards).toHaveLength(1);
    // The mark in the action translates the words after [[tr]], and nothing else.
    const action = parse(examples('translation', language)[2]!).elements[0]!;
    expect(action.kind === 'action' && action.content.some((n) => n.kind === 'note' && isOpeningMark(n))).toBe(true);
    // Outside a speech, one stretch of words each; and no mark that does nothing, anywhere.
    expect(examples('translation', language).slice(2).map((e) => translatedWords(parse(e)).length)).toEqual([1, 1, 1, 1]);
    expect(examples('translation', language).flatMap((e) => misplacedMarks(parse(e)))).toEqual([]);
  });

  it.each(LANGUAGES)('shows fonts that are read as they are written (%s)', (language) => {
    const [page, again, other] = examples('titleFont', language) as [string, string, string];
    const arial = { family: 'Arial', size: 72, bold: true, italic: false };
    expect(titleFont(parse(page))).toEqual(arial);
    // The second line takes the font of the title page above it.
    const script = parse(`${page}\n\n${again}`);
    expect(centeredFont(script.elements[0]!, script)).toEqual(arial);
    const alone = parse(other);
    expect(centeredFont(alone.elements[0]!, alone)).toEqual({ family: 'Times New Roman', size: 24, bold: false, italic: true });
  });

  it('says which syntaxes only this extension reads', () => {
    expect(SYNTAX_REMINDER.filter((g) => g.note).map((g) => g.id)).toEqual(['translation', 'titleFont']);
  });

  it.each(LANGUAGES)('shows no example that the checks would report (%s)', (language) => {
    for (const group of SYNTAX_REMINDER) {
      for (const e of group.entries) {
        // "The font of the title" needs the title page of the example before it.
        const text = (/\[\[(font: title|police: titre)\]\]/.test(e.example[language]) ? `${group.entries[0]!.example[language]}\n\n` : '') + e.example[language];
        // A heading shown alone is a scene with nothing in it: the only remark an example may have.
        const problems = lint(parse(text), text).filter((d) => d.ruleId !== 'empty-scene');
        expect(problems.map((d) => `${d.ruleId}: ${text}`)).toEqual([]);
      }
    }
  });

  it('colours the examples without changing a letter', () => {
    for (const group of SYNTAX_REMINDER) for (const e of group.entries) for (const l of LANGUAGES) expect(exampleRuns(e.example[l]).map((r) => r.text).join('')).toBe(e.example[l]);
    expect(exampleRuns('She *never* came.')).toEqual([
      { text: 'She ', styles: [] },
      { text: '*never*', styles: ['italic'] },
      { text: ' came.', styles: [] },
    ]);
    expect(exampleRuns('HANS\nWo?\n[[tr: Where?]]').map((r) => r.colour)).toEqual(['character', undefined, 'dialogue', undefined, 'translationMark']);
    expect(exampleRuns('~La la\n[[tr: Tra la]]').map((r) => r.colour)).toEqual(['lyrics', undefined, 'translationMark']);
    // The opening mark too, as in the editor.
    expect(exampleRuns('He says: [[tr]]"Nein."[[tr: "No."]]').map((r) => r.colour)).toEqual([undefined, 'translationMark', undefined, 'translationMark']);
  });

  it('is a page without a script, whose headings start closed and whose one link is the bilingual example', () => {
    const html = reminderHtml({ language: 'fr', bilingualExample: { href: 'command:x?["bilingual"]', text: "Ouvrir l'exemple" } });
    expect(html.match(/<details /g)).toHaveLength(SYNTAX_REMINDER.length);
    expect(html).not.toMatch(/<script|<details[^>]* open/);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('<a href="command:x?[&quot;bilingual&quot;]">Ouvrir l&#39;exemple</a>');
    // In French, a colon stays with the word before it.
    for (const [, what] of html.matchAll(/<dt>(.*?)<\/dt>/g)) expect(what).not.toMatch(/ [:;!?»]|« /);
    expect(html).toContain('</summary><p>Propre à cette extension.');
    // The line of two spaces can be seen.
    expect(html).toContain('\u2423\u2423');
    expect(html).toContain('&lt;');
  });
});
