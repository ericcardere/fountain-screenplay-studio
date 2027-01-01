import type { LintContext } from '../context';
import type { LintRule } from '../types';
import { replace } from './helpers';


/** A line of exactly two spaces that Fountain uses to keep a speech or a note together. */
function isKeptEmptyLine(ctx: LintContext, index: number): boolean {
  const line = ctx.lines[index];
  if (!line || line.text !== '  ') return false;
  if (ctx.roles[index] === 'dialogue') return true;
  return ctx.inNote(line.start);
}

/** Off by default (the author's choice): spaces after the text are invisible and print nothing. */
export const trailingWhitespace: LintRule = {
  id: 'trailing-whitespace',
  defaultSeverity: 'off',
  obviousFix: true,
  description: { en: 'Spaces at the end of a line that has text. Off by default.', fr: 'Espaces en fin de ligne après du texte. Désactivée par défaut.' },
  texts: {
    trailing: { en: 'Spaces at the end of the line.', fr: 'Espaces en fin de ligne.' },
    remove: { en: 'Remove them', fr: 'Les supprimer' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      if (/^\s*$/.test(line.text)) continue;
      const m = /[ \t\u00a0\u202f]+$/.exec(line.text);
      if (!m || ctx.inBoneyard(line.start + m.index)) continue;
      const before = line.text.slice(0, m.index).trim();
      if (/TO:$/.test(before)) continue; // reported by transition-trailing-space
      const range = ctx.lineRange(line, m.index);
      report({ range, message: 'trailing', fixes: [{ title: 'remove', edits: [replace(range, '')], preferred: true }] });
    }
  },
};

export const leadingWhitespace: LintRule = {
  id: 'leading-whitespace',
  defaultSeverity: 'warning',
  description: {
    en: 'Spaces or tabs at the start of a line (indented title page values excepted).',
    fr: 'Espaces ou tabulations en début de ligne (sauf valeurs en retrait de la page de titre).',
  },
  texts: {
    action: {
      en: 'Indent at the start of the line: in action, Fountain keeps it when printing. Make sure it is intended.',
      fr: "Retrait en début de ligne : dans l'action, Fountain le conserve à l'impression. Vérifiez qu'il est voulu.",
    },
    ignored: {
      en: 'Spaces at the start of the line: Fountain ignores them here, but other software may misread the line.',
      fr: "Espaces en début de ligne : Fountain les ignore ici, mais d'autres logiciels peuvent mal lire la ligne.",
    },
    remove: { en: 'Remove them', fr: 'Les supprimer' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      if (/^\s*$/.test(line.text)) continue;
      const role = ctx.roles[line.index];
      if (role === 'title' || role === 'boneyard') continue;
      const m = /^[ \t\u00a0\u202f]+/.exec(line.text);
      if (!m || ctx.inBoneyard(line.start)) continue;
      const range = ctx.lineRange(line, 0, m[0].length);
      report({ range, message: role === 'action' ? 'action' : 'ignored', fixes: [{ title: 'remove', edits: [replace(range, '')], preferred: true }] });
    }
  },
};

export const whitespaceOnlyLine: LintRule = {
  id: 'whitespace-only-line',
  defaultSeverity: 'warning',
  obviousFix: true,
  ignorable: false,
  description: {
    en: 'A line containing only spaces (except a line of exactly two spaces that keeps a speech or a note together).',
    fr: "Ligne qui ne contient que des espaces (sauf une ligne d'exactement deux espaces qui garde une réplique ou une note entière).",
  },
  texts: {
    spaces: {
      en: 'This line contains only spaces: it counts as a blank line, but the spaces are invisible. To keep an empty line inside a speech, put exactly two spaces on it.',
      fr: "Cette ligne ne contient que des espaces : elle compte comme une ligne vide, mais les espaces sont invisibles. Pour garder une ligne vide dans une réplique, mettez exactement deux espaces.",
    },
    twoSpaces: {
      en: 'Two spaces keep an empty line only inside a speech or a note. Here the line counts as a plain blank line.',
      fr: "Deux espaces ne gardent une ligne vide qu'à l'intérieur d'une réplique ou d'une note. Ici, la ligne compte comme une simple ligne vide.",
    },
    empty: { en: 'Empty the line', fr: 'Vider la ligne' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      if (line.text === '' || !/^\s*$/.test(line.text) || ctx.inBoneyard(line.start)) continue;
      if (isKeptEmptyLine(ctx, line.index)) continue;
      const range = ctx.lineRange(line);
      report({
        range,
        message: line.text === '  ' ? 'twoSpaces' : 'spaces',
        fixes: [{ title: 'empty', edits: [replace(range, '')], preferred: true }],
      });
    }
  },
};

export const consecutiveBlankLines: LintRule = {
  id: 'consecutive-blank-lines',
  defaultSeverity: 'warning',
  ignorable: false,
  description: {
    en: 'Two or more blank lines in a row.',
    fr: 'Deux lignes vides ou plus à la suite.',
  },
  texts: {
    many: {
      en: '{count} blank lines in a row. Between action paragraphs, each extra blank line is printed.',
      fr: '{count} lignes vides à la suite. Entre deux paragraphes d\'action, chaque ligne vide en plus est imprimée.',
    },
    keepOne: { en: 'Keep a single blank line', fr: 'Garder une seule ligne vide' },
  },
  check(ctx, report) {
    const isEmpty = (i: number): boolean => {
      const l = ctx.lines[i];
      return l !== undefined && /^\s*$/.test(l.text) && !isKeptEmptyLine(ctx, i) && !(l.text !== '' && ctx.inBoneyard(l.start));
    };
    for (let i = 0; i < ctx.lines.length; i++) {
      if (!isEmpty(i)) continue;
      let j = i;
      while (isEmpty(j + 1)) j++;
      const count = j - i + 1;
      // The empty last line after a final line break is not a blank line.
      const atEnd = j === ctx.lines.length - 1 && ctx.lines[j]?.text === '';
      const effective = atEnd ? count - 1 : count;
      if (effective >= 2) {
        const second = ctx.lines[i + 1]!;
        const last = ctx.lines[atEnd ? j - 1 : j]!;
        const afterRun = ctx.lines[(atEnd ? j - 1 : j) + 1];
        const range = ctx.range(second.start, last.end);
        const deleteTo = afterRun ? afterRun.start : last.end;
        report({
          range,
          message: 'many',
          data: { count: effective },
          fixes: [{ title: 'keepOne', edits: [replace(ctx.range(second.start, deleteTo), '')], preferred: true }],
        });
      }
      i = j;
    }
  },
};

export const tabCharacter: LintRule = {
  id: 'tab-character',
  defaultSeverity: 'info',
  description: {
    en: 'A tab inside a line (tabs at the start are reported as indentation).',
    fr: 'Tabulation au milieu d\'une ligne (celles du début sont signalées comme retrait).',
  },
  texts: {
    tab: { en: 'Tab inside the line: it is printed as four spaces.', fr: 'Tabulation dans la ligne : elle est imprimée comme quatre espaces.' },
    spaces: { en: 'Replace with four spaces', fr: 'Remplacer par quatre espaces' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      const lead = /^\s*/.exec(line.text)?.[0].length ?? 0;
      for (let i = lead; i < line.text.length; i++) {
        if (line.text[i] !== '\t' || !ctx.isScriptText(line.start + i)) continue;
        if (i >= line.text.trimEnd().length) continue; // trailing: reported as trailing whitespace
        const range = ctx.lineRange(line, i, i + 1);
        report({ range, message: 'tab', fixes: [{ title: 'spaces', edits: [replace(range, '    ')], preferred: true }] });
      }
    }
  },
};

export const mixedLineEndings: LintRule = {
  id: 'mixed-line-endings',
  defaultSeverity: 'info',
  fixable: false,
  ignorable: false,
  description: {
    en: 'Different kinds of line endings in the same file (VS Code itself unifies them when it opens a file, so this mostly concerns other tools).',
    fr: "Plusieurs sortes de fins de ligne dans le même fichier (VS Code les unifie lui-même à l'ouverture : cela concerne surtout les autres outils).",
  },
  texts: {
    mixed: {
      en: 'This line ends differently ({kind}) from most lines of the file.',
      fr: 'Cette ligne se termine autrement ({kind}) que la plupart des lignes du fichier.',
    },
  },
  check(ctx, report) {
    const names: Record<string, string> = { '\n': 'LF', '\r\n': 'CRLF', '\r': 'CR' };
    const counts = new Map<string, number>();
    for (const l of ctx.lines) if (l.eol) counts.set(l.eol, (counts.get(l.eol) ?? 0) + 1);
    if (counts.size < 2) return;
    const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const odd = ctx.lines.find((l) => l.eol && l.eol !== main);
    if (odd) report({ range: ctx.range(odd.end, odd.end + odd.eol.length), message: 'mixed', data: { kind: names[odd.eol] ?? '?' } });
  },
};

export const whitespaceRules: LintRule[] = [
  trailingWhitespace,
  leadingWhitespace,
  whitespaceOnlyLine,
  consecutiveBlankLines,
  tabCharacter,
  mixedLineEndings,
];

