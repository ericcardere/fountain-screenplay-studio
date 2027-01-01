/**
 * The text a new script starts with: a title page to fill in, and the first
 * scene. In the syntax of VS Code snippets: `${1:…}` is a place to fill in, reached with Tab,
 * and `$0` is where the cursor ends up.
 *
 * The keys of the title page are in English in every language: this is how other Fountain
 * programs know them.
 */

const LONG_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };

/** A date as a title page has it: "December 31, 2026", "31 décembre 2026". */
export function longDate(language: 'en' | 'fr', date: Date): string {
  return date.toLocaleDateString(language === 'fr' ? 'fr-FR' : 'en-US', LONG_DATE).replace(/\s/g, ' ');
}

export function newScriptSnippet(language: 'en' | 'fr', today: Date): string {
  const fr = language === 'fr';
  const date = longDate(language, today);
  return [
    `Title: \${1:${fr ? 'Titre du scénario' : 'Title of the script'}}`,
    `Credit: ${fr ? 'Écrit par' : 'Written by'}`,
    `Author: \${2:${fr ? 'Votre nom' : 'Your name'}}`,
    `Draft date: ${date}`,
    '',
    `INT. \${3:${fr ? 'LIEU' : 'PLACE'}} - \${4:${fr ? 'JOUR' : 'DAY'}}`,
    '',
    `\${5:${fr ? "Ce que l'on voit en premier." : 'What we see first.'}}`,
    '',
    '$0',
  ].join('\n');
}
