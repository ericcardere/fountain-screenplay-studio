import type { LintContext } from '../context';
import type { LintRule, Report } from '../types';
import { replace } from './helpers';

function eachChar(ctx: LintContext, test: (c: string, i: number) => boolean, scriptTextOnly: boolean, fn: (offset: number) => void): void {
  const s = ctx.source;
  for (let i = 0; i < s.length; i++) {
    if (!test(s[i] ?? '', i)) continue;
    if (scriptTextOnly && !ctx.isScriptText(i)) continue;
    fn(i);
  }
}

export const lineSeparator: LintRule = {
  id: 'line-separator',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'An invisible line or paragraph separator character (U+2028, U+2029), often pasted from another program: it can cause errors in conversions.',
    fr: "Caractère invisible de séparation de ligne ou de paragraphe (U+2028, U+2029), souvent collé depuis un autre logiciel : il peut provoquer des erreurs lors des conversions.",
  },
  texts: {
    line: {
      en: 'Invisible "line separator" character: it can cause errors when converting the script. Replace it with a real line break.',
      fr: "Caractère invisible « séparateur de ligne » : il peut provoquer des erreurs lors de la conversion du scénario. Remplacez-le par un vrai retour à la ligne.",
    },
    paragraph: {
      en: 'Invisible "paragraph separator" character: it can cause errors when converting the script. Replace it with a real line break.',
      fr: "Caractère invisible « séparateur de paragraphe » : il peut provoquer des erreurs lors de la conversion du scénario. Remplacez-le par un vrai retour à la ligne.",
    },
    replaceIt: { en: 'Replace with a line break', fr: 'Remplacer par un retour à la ligne' },
  },
  check(ctx, report) {
    eachChar(ctx, (c) => c === '\u2028' || c === '\u2029', false, (i) => {
      const range = ctx.range(i, i + 1);
      report({
        range,
        message: ctx.source[i] === '\u2028' ? 'line' : 'paragraph',
        fixes: [{ title: 'replaceIt', edits: [replace(range, ctx.eol)], preferred: true }],
      });
    });
  },
};

export const narrowNoBreakSpace: LintRule = {
  id: 'narrow-no-break-space',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'A narrow no-break space (U+202F, French typography before ; ! ? :): invisible, it can cause problems in other software.',
    fr: "Espace fine insécable (U+202F, typographie française avant ; ! ? :) : invisible, elle peut poser problème dans d'autres logiciels.",
  },
  texts: {
    nnbsp: {
      en: 'Narrow no-break space: some screenwriting software does not handle it.',
      fr: "Espace fine insécable : certains logiciels d'écriture de scénario ne la gèrent pas.",
    },
    space: { en: 'Replace with a normal space', fr: 'Remplacer par une espace normale' },
  },
  check(ctx, report) {
    eachChar(ctx, (c) => c === '\u202f', true, (i) => {
      const range = ctx.range(i, i + 1);
      report({ range, message: 'nnbsp', fixes: [{ title: 'space', edits: [replace(range, ' ')], preferred: true }] });
    });
  },
};

export const noBreakSpaceEmphasis: LintRule = {
  id: 'no-break-space-emphasis',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'A no-break space (U+00A0) right before or after "*" or "_": some software then misreads the bold, italics or underline.',
    fr: "Espace insécable (U+00A0) juste avant ou après « * » ou « _ » : certains logiciels lisent alors mal le gras, l'italique ou le souligné.",
  },
  texts: {
    nbsp: {
      en: 'No-break space next to "{marker}": some software misreads the bold, italics or underline.',
      fr: "Espace insécable à côté de « {marker} » : certains logiciels lisent mal le gras, l'italique ou le souligné.",
    },
    space: { en: 'Replace with a normal space', fr: 'Remplacer par une espace normale' },
  },
  check(ctx, report) {
    const s = ctx.source;
    eachChar(ctx, (c, i) => c === '\u00a0' && (/[*_]/.test(s[i - 1] ?? '') || /[*_]/.test(s[i + 1] ?? '')), true, (i) => {
      const range = ctx.range(i, i + 1);
      const marker = /[*_]/.test(s[i - 1] ?? '') ? (s[i - 1] ?? '*') : (s[i + 1] ?? '*');
      const r: Report = { range, message: 'nbsp', data: { marker }, fixes: [{ title: 'space', edits: [replace(range, ' ')], preferred: true }] };
      report(r);
    });
  },
};

export const ellipsisCharacter: LintRule = {
  id: 'ellipsis-character',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'The single-character ellipsis "…" instead of three separate periods "...".',
    fr: 'Les points de suspension en un seul caractère « … » au lieu de trois points séparés « ... ».',
  },
  texts: {
    ellipsis: {
      en: 'Single-character ellipsis "…": use three separate periods "..." instead.',
      fr: 'Points de suspension en un seul caractère « … » : utilisez trois points séparés « ... ».',
    },
    dots: { en: 'Replace with "..."', fr: 'Remplacer par « ... »' },
  },
  check(ctx, report) {
    eachChar(ctx, (c) => c === '\u2026', true, (i) => {
      const range = ctx.range(i, i + 1);
      report({ range, message: 'ellipsis', fixes: [{ title: 'dots', edits: [replace(range, '...')], preferred: true }] });
    });
  },
};

export const typographyRules: LintRule[] = [lineSeparator, narrowNoBreakSpace, noBreakSpaceEmphasis, ellipsisCharacter];
