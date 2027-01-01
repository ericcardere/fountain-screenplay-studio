import { misplacedMarks } from '../../translation';
import type { LintRule } from '../types';

export const translationMark: LintRule = {
  id: 'translation-mark',
  defaultSeverity: 'warning',
  fixable: false,
  description: {
    en: 'A translation mark ([[tr: …]]) or an opening mark ([[tr]]) that does nothing: where marks mean nothing, with nothing to translate, or empty.',
    fr: "Marque de traduction ([[tr: …]]) ou marque d'ouverture ([[tr]]) qui ne sert à rien : là où les marques ne veulent rien dire, sans rien à traduire, ou vide.",
  },
  texts: {
    outside: {
      en: 'A translation mark works only inside a speech, action, centred lines or lyrics, right after what it translates (no blank line between them): here it is an ordinary note.',
      fr: "Une marque de traduction ne sert qu'à l'intérieur d'une réplique, d'une action, de lignes centrées ou de paroles, juste après ce qu'elle traduit (sans ligne vide entre elles) : ici, c'est une note ordinaire.",
    },
    noLine: {
      en: 'This translation has no line of dialogue above it (it comes right after the name or a parenthetical): it is never printed.',
      fr: "Cette traduction n'a aucune ligne de dialogue au-dessus d'elle (elle suit directement le nom ou une parenthèse) : elle n'est jamais imprimée.",
    },
    nothing: {
      en: 'This translation has nothing before it to translate: it is never printed.',
      fr: "Cette traduction n'a rien à traduire avant elle : elle n'est jamais imprimée.",
    },
    opener: {
      en: 'This opening mark has no translation after it in its paragraph, or another opening mark comes first: it does nothing. The words to translate go between [[tr]] and [[tr: …]].',
      fr: "Cette marque d'ouverture n'est suivie d'aucune traduction dans son paragraphe, ou une autre marque d'ouverture vient avant : elle ne sert à rien. Les mots à traduire se placent entre [[tr]] et [[tr: …]].",
    },
    openerOutside: {
      en: 'An opening mark ([[tr]]) works in action, centred lines and lyrics, where it says which words the next translation is for. Here it is an ordinary note: in a speech, a translation is for the lines above it.',
      fr: "Une marque d'ouverture ([[tr]]) sert dans une action, des lignes centrées ou des paroles, où elle dit quels mots la traduction suivante traduit. Ici, c'est une note ordinaire : dans une réplique, une traduction porte sur les lignes au-dessus d'elle.",
    },
    empty: {
      en: 'This translation mark is empty.',
      fr: 'Cette marque de traduction est vide.',
    },
  },
  check(ctx, report) {
    for (const { note, why } of misplacedMarks(ctx.script)) report({ range: note.range, message: why });
  },
};
