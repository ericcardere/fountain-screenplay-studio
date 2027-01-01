import { knownTitleKey, matchTitleKey } from '../../parser/patterns';
import type { LintRule } from '../types';
import { insertAt, replace } from './helpers';

const FRENCH_KEYS: Readonly<Record<string, string>> = {
  titre: 'Title',
  crédit: 'Credit',
  auteur: 'Author',
  auteurs: 'Authors',
  autrice: 'Author',
  autrices: 'Authors',
  auteure: 'Author',
  auteures: 'Authors',
  révision: 'Revision',
  'en-tête': 'Header',
  'en-tête de page': 'Header',
  'pied de page': 'Footer',
  filigrane: 'Watermark',
  'police du titre': 'Title Font',
};

export const titlePageEmptyKey: LintRule = {
  id: 'title-page-empty-key',
  defaultSeverity: 'warning',
  description: { en: 'A title page field with no value.', fr: 'Champ de la page de titre sans valeur.' },
  texts: {
    empty: { en: 'The field "{key}" has no value.', fr: "Le champ « {key} » n'a pas de valeur." },
    remove: { en: 'Remove this field', fr: 'Supprimer ce champ' },
  },
  check(ctx, report) {
    for (const e of ctx.script.titlePage?.entries ?? []) {
      // An empty `Header:` says something: no header in this script, whatever the settings.
      if (e.values.length > 0 || e.knownKey === 'header') continue;
      const line = ctx.lines[e.key.range.start.line];
      const edits = line ? [replace(ctx.range(line.start, line.end + line.eol.length), '')] : [];
      report({ range: e.key.range, message: 'empty', data: { key: e.key.text }, fixes: [{ title: 'remove', edits }] });
    }
  },
};

export const titlePageMissingBlankLine: LintRule = {
  id: 'title-page-missing-blank-line',
  defaultSeverity: 'warning',
  description: {
    en: 'A line inside the title page that is neither "Key: value" nor an indented value, usually because the blank line after the title page is missing.',
    fr: "Ligne de la page de titre qui n'est ni « Clé: valeur » ni une valeur en retrait, en général parce qu'il manque la ligne vide après la page de titre.",
  },
  texts: {
    stray: {
      en: 'This line is still part of the title page. If the script starts here, add a blank line before it.',
      fr: "Cette ligne fait encore partie de la page de titre. Si le scénario commence ici, ajoutez une ligne vide avant.",
    },
    add: { en: 'Add a blank line before', fr: 'Ajouter une ligne vide avant' },
  },
  check(ctx, report) {
    for (const issue of ctx.script.issues) {
      if (issue.code !== 'title-page-stray-line') continue;
      const line = ctx.lines[issue.range.start.line];
      const fixes = line ? [{ title: 'add', edits: [insertAt(ctx, line.start, ctx.eol)], preferred: true }] : [];
      report({ range: issue.range, message: 'stray', fixes });
    }
  },
};

export const titlePageMisplaced: LintRule = {
  id: 'title-page-misplaced',
  defaultSeverity: 'warning',
  fixable: false,
  description: {
    en: 'Lines that look like a title page but are not at the very start of the file.',
    fr: 'Lignes qui ressemblent à une page de titre mais ne sont pas tout au début du fichier.',
  },
  texts: {
    misplaced: {
      en: 'This looks like a title page, but a title page must be the very first thing in the file. Here it is printed as action.',
      fr: "Ceci ressemble à une page de titre, mais une page de titre doit être tout au début du fichier. Ici, elle est imprimée comme de l'action.",
    },
  },
  check(ctx, report) {
    for (const el of ctx.script.elements) {
      if (el.kind !== 'action') continue;
      let keys = 0;
      let firstIsTitle = false;
      for (let l = el.range.start.line; l <= el.range.end.line; l++) {
        const text = ctx.lines[l]?.text ?? '';
        const m = matchTitleKey(text);
        const known = m ? knownTitleKey(text.slice(0, m.keyEnd)) : null;
        if (known) keys++;
        if (l === el.range.start.line && known === 'title') firstIsTitle = true;
      }
      if (keys >= 2 || firstIsTitle) report({ range: el.range, message: 'misplaced' });
    }
  },
};

export const titlePageUnknownKey: LintRule = {
  id: 'title-page-unknown-key',
  defaultSeverity: 'info',
  fixable: false,
  description: { en: 'A title page field that Fountain does not print.', fr: 'Champ de la page de titre que Fountain n\'imprime pas.' },
  texts: {
    unknown: {
      en: 'The field "{key}" is not a Fountain title page field: it will not be printed.',
      fr: "Le champ « {key} » n'est pas un champ de page de titre Fountain : il ne sera pas imprimé.",
    },
  },
  check(ctx, report) {
    for (const e of ctx.script.titlePage?.entries ?? []) {
      if (e.knownKey === null) report({ range: e.key.range, message: 'unknown', data: { key: e.key.text } });
    }
  },
};

export const titlePageFrenchKey: LintRule = {
  id: 'title-page-french-key',
  defaultSeverity: 'info',
  description: {
    en: 'A French title page field name (Titre, Auteur…): Fountain Screenplay Studio understands it, other Fountain software expects the English name.',
    fr: "Nom de champ en français (Titre, Auteur…) : Fountain Screenplay Studio le comprend, les autres logiciels Fountain attendent le nom anglais.",
  },
  texts: {
    french: {
      en: '"{key}" is understood by Fountain Screenplay Studio only. Other Fountain software expects "{english}".',
      fr: "« {key} » n'est compris que par Fountain Screenplay Studio. Les autres logiciels Fountain attendent « {english} ».",
    },
    use: { en: 'Write "{english}"', fr: 'Écrire « {english} »' },
  },
  check(ctx, report) {
    for (const e of ctx.script.titlePage?.entries ?? []) {
      const english = FRENCH_KEYS[e.key.text.trim().toLowerCase()];
      if (!english) continue;
      report({
        range: e.key.range,
        message: 'french',
        data: { key: e.key.text, english },
        fixes: [{ title: 'use', data: { english }, edits: [replace(e.key.range, english)], preferred: true }],
      });
    }
  },
};

export const titlePageRules: LintRule[] = [titlePageEmptyKey, titlePageMissingBlankLine, titlePageMisplaced, titlePageUnknownKey, titlePageFrenchKey];
