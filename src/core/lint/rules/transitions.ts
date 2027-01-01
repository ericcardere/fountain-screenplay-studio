import { isNaturalTransition, isUppercaseText, matchCentered } from '../../parser/patterns';
import { normalizeWord } from '../text';
import type { LintRule } from '../types';
import { blankAt, blankLinesAround, insertAt, replace, trimmed } from './helpers';

const TRAILING_SPACE = /[ \t\u00a0\u202f]+$/;

export const transitionSpacing: LintRule = {
  id: 'transition-spacing',
  defaultSeverity: 'warning',
  description: {
    en: 'A capitalised line ending in "TO:" that is not read as a transition, because it is not alone between blank lines.',
    fr: "Ligne en majuscules finissant par « TO: » qui n'est pas lue comme une transition, faute d'être seule entre deux lignes vides.",
  },
  texts: {
    action: {
      en: 'This looks like a transition, but Fountain reads it as action: a transition must stand alone, with a blank line before and after.',
      fr: "Cette ligne ressemble à une transition, mais Fountain la lit comme de l'action : une transition doit être seule, avec une ligne vide avant et après.",
    },
    character: {
      en: 'This looks like a transition, but Fountain reads it as a character name (the next line becomes dialogue): add a blank line after it.',
      fr: "Cette ligne ressemble à une transition, mais Fountain la lit comme un nom de personnage (la ligne suivante devient une réplique) : ajoutez une ligne vide après.",
    },
    addBlank: { en: 'Add the missing blank lines', fr: 'Ajouter les lignes vides manquantes' },
    force: { en: 'Mark it as a transition with ">"', fr: 'La marquer comme transition avec « > »' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role !== 'action' && role !== 'cue') continue;
      const t = trimmed(line);
      if (!isNaturalTransition(t.text)) continue;
      const edits = blankLinesAround(ctx, line);
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: role === 'cue' ? 'character' : 'action',
        fixes: [
          ...(edits.length ? [{ title: 'addBlank', edits, preferred: true }] : []),
          { title: 'force', edits: [insertAt(ctx, line.start + t.from, '> ')] },
        ],
      });
    }
  },
};

export const transitionTrailingSpace: LintRule = {
  id: 'transition-trailing-space',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'Spaces after the colon of "TO:": some software then no longer sees a transition.',
    fr: "Espaces après les deux-points de « TO: » : certains logiciels ne voient alors plus de transition.",
  },
  texts: {
    trailing: {
      en: 'Spaces after "TO:": some Fountain software will not recognise this transition.',
      fr: 'Espaces après « TO: » : certains logiciels Fountain ne reconnaîtront pas cette transition.',
    },
    remove: { en: 'Remove the spaces', fr: 'Supprimer les espaces' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role === 'blank' || role === 'boneyard' || role === 'title') continue;
      const m = TRAILING_SPACE.exec(line.text);
      if (!m) continue;
      const before = line.text.slice(0, m.index).replace(/^\s*>?\s*/, '');
      if (!before.endsWith('TO:') || !isUppercaseText(before)) continue;
      if (ctx.inBoneyard(line.start + m.index)) continue;
      const range = ctx.lineRange(line, m.index, line.text.length);
      report({ range, message: 'trailing', fixes: [{ title: 'remove', edits: [replace(range, '')], preferred: true }] });
    }
  },
};

export const transitionSpaceBeforeColon: LintRule = {
  id: 'transition-space-before-colon',
  defaultSeverity: 'warning',
  obviousFix: true,
  description: {
    en: 'A space before the colon in "TO :" (French typography): Fountain then does not see a transition.',
    fr: "Une espace avant les deux-points dans « TO : » (typographie française) : Fountain ne voit alors pas de transition.",
  },
  texts: {
    space: {
      en: 'Space before the colon: Fountain needs "TO:" with no space to recognise a transition.',
      fr: 'Espace avant les deux-points : Fountain a besoin de « TO: » sans espace pour reconnaître une transition.',
    },
    remove: { en: 'Write "TO:"', fr: 'Écrire « TO: »' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role === 'blank' || role === 'boneyard' || role === 'title') continue;
      const m = /\bTO([ \t\u00a0\u202f]+):[ \t\u00a0\u202f]*$/.exec(line.text);
      if (!m || m[1] === undefined) continue;
      const before = line.text.slice(0, m.index + 2).replace(/^\s*>?\s*/, '');
      if (!isUppercaseText(before)) continue;
      const from = m.index + 2;
      const range = ctx.lineRange(line, from, from + m[1].length);
      report({ range, message: 'space', fixes: [{ title: 'remove', edits: [replace(range, '')], preferred: true }] });
    }
  },
};

export const likelyTransition: LintRule = {
  id: 'likely-transition',
  defaultSeverity: 'warning',
  description: {
    en: 'A line that is probably meant as a transition (FADE OUT., FONDU AU NOIR.…) but that Fountain reads as action. List in the setting "Transitions".',
    fr: "Ligne sans doute voulue comme transition (FADE OUT., FONDU AU NOIR.…) mais lue comme de l'action. Liste dans le réglage « Transitions ».",
  },
  texts: {
    likely: {
      en: 'Fountain reads this as action, not as a transition (only lines ending in "TO:" are transitions). To print it as a transition, start it with ">".',
      fr: "Fountain lit cette ligne comme de l'action, pas comme une transition (seules les lignes finissant par « TO: » en sont). Pour l'imprimer comme une transition, commencez-la par « > ».",
    },
    force: { en: 'Mark it as a transition with ">"', fr: 'La marquer comme transition avec « > »' },
  },
  check(ctx, report) {
    const strip = (s: string): string => normalizeWord(s).replace(/[\s.:;!]+$/, '').replace(/[\u00a0\u202f]/g, ' ');
    const list = new Set(ctx.config.transitions.map(strip));
    for (const el of ctx.script.elements) {
      if (el.kind !== 'action' || el.forceMarker || el.range.start.line !== el.range.end.line) continue;
      const line = ctx.lines[el.range.start.line];
      if (!line) continue;
      const t = trimmed(line);
      if (t.text.endsWith('TO:') || !list.has(strip(t.text))) continue;
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: 'likely',
        fixes: [{ title: 'force', edits: [insertAt(ctx, line.start + t.from, '> ')], preferred: true }],
      });
    }
  },
};

export const centeredUnbalanced: LintRule = {
  id: 'centered-unbalanced',
  defaultSeverity: 'warning',
  description: {
    en: 'A line ending with "<" without ">" at the start: it is not centered.',
    fr: "Ligne finissant par « < » sans « > » au début : elle n'est pas centrée.",
  },
  texts: {
    missingStart: {
      en: 'This line ends with "<" but does not start with ">": it will not be centered.',
      fr: 'Cette ligne finit par « < » mais ne commence pas par « > » : elle ne sera pas centrée.',
    },
    addStart: { en: 'Add ">" at the start', fr: 'Ajouter « > » au début' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      if (ctx.roles[line.index] !== 'action') continue;
      const t = trimmed(line);
      if (!t.text.endsWith('<') || t.text.startsWith('>') || t.text.startsWith('!') || matchCentered(t.text)) continue;
      if (blankAt(ctx, line.index) || ctx.inBoneyard(line.start + t.to - 1)) continue;
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: 'missingStart',
        fixes: [{ title: 'addStart', edits: [insertAt(ctx, line.start + t.from, '> ')], preferred: true }],
      });
    }
  },
};

export const transitionRules: LintRule[] = [
  transitionSpacing,
  transitionTrailingSpace,
  transitionSpaceBeforeColon,
  likelyTransition,
  centeredUnbalanced,
];
