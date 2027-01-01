import { describe, expect, it } from 'vitest';
import { lint, newScriptSnippet, parse } from '../../../src/core';

/** The snippet as it stands before the writer fills it in. */
const text = (language: 'en' | 'fr'): string => newScriptSnippet(language, new Date(2026, 11, 31)).replace(/\$\{\d:([^}]*)\}/g, '$1').replace('$0', '');

describe('a new script', () => {
  it('has a title page to fill in and a first scene', () => {
    const script = parse(text('en'));
    expect(script.titlePage?.entries.map((e) => e.knownKey)).toEqual(['title', 'credit', 'author', 'draftDate']);
    expect(script.elements.map((e) => e.kind)).toEqual(['sceneHeading', 'action']);
    expect(text('en')).toContain('Draft date: December 31, 2026');
  });

  it('is in French for a French interface, with the keys other Fountain programs know', () => {
    const script = parse(text('fr'));
    expect(script.titlePage?.entries.map((e) => e.key.text)).toEqual(['Title', 'Credit', 'Author', 'Draft date']);
    expect(text('fr')).toContain('Draft date: 31 décembre 2026');
    expect(text('fr')).toContain('INT. LIEU - JOUR');
  });

  it('starts without a problem', () => {
    for (const language of ['en', 'fr'] as const) {
      const source = text(language);
      expect(lint(parse(source), source).map((d) => d.ruleId)).toEqual([]);
    }
  });
});
