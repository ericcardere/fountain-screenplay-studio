import type { Character } from '../../ast';
import { isNaturalCharacterCue, isParenthetical, splitCue } from '../../parser/patterns';
import { characterKey } from '../../query/characters';
import { editDistance, normalizeWord, stripAccents } from '../text';
import type { LintRule, TextEdit } from '../types';
import { deleteLinesBetween, insertAt, nextElement, previousElement, replace, textNodes, trimmed } from './helpers';

export const characterNameTypo: LintRule = {
  id: 'character-name-typo',
  defaultSeverity: 'warning',
  description: {
    en: 'A character name used rarely that is very close to a more frequent one (probable typo).',
    fr: "Nom de personnage peu utilisé et très proche d'un nom plus fréquent (faute de frappe probable).",
  },
  texts: {
    typo: {
      en: '"{name}" is very close to "{other}" ({count} speeches). Typo?',
      fr: '« {name} » ressemble beaucoup à « {other} » ({count} répliques). Faute de frappe ?',
    },
    replace: { en: 'Replace with "{other}"', fr: 'Remplacer par « {other} »' },
  },
  check(ctx, report) {
    const names = [...ctx.cues.entries()].map(([name, cues]) => ({ name, cues, norm: normalizeWord(name) }));
    for (const rare of names) {
      if (rare.cues.length > 2) continue;
      let best: (typeof names)[number] | null = null;
      for (const common of names) {
        if (common === rare || common.cues.length <= rare.cues.length) continue;
        if (rare.name.replace(/\d/g, '') === common.name.replace(/\d/g, '') && /\d/.test(rare.name + common.name)) continue;
        const shortest = Math.min(rare.norm.length, common.norm.length);
        const allowed = shortest >= 8 ? 2 : shortest >= 4 ? 1 : 0;
        const close = rare.norm === common.norm || (Math.abs(rare.norm.length - common.norm.length) <= allowed && editDistance(rare.norm, common.norm) <= allowed);
        if (close && (!best || common.cues.length > best.cues.length)) best = common;
      }
      if (!best) continue;
      const other = best.cues[0]?.character.name.text ?? best.name;
      for (const { character } of rare.cues) {
        report({
          range: character.name.range,
          message: 'typo',
          data: { name: character.name.text, other, count: best.cues.length },
          fixes: [{ title: 'replace', data: { other }, edits: [replace(character.name.range, other)], preferred: true }],
        });
      }
    }
  },
};

const normExtension = (s: string): string => stripAccents(s).toUpperCase().replace(/[’‘]/g, "'").replace(/\s+/g, '');

/** Cues that name a group or a voice, not a character who appears ("They all laugh"). */
const GROUP_CUES = new Set(
  [
    'ALL', 'EVERYONE', 'EVERYBODY', 'BOTH', 'TOGETHER', 'CROWD', 'THE CROWD', 'VOICE', 'VOICES', 'OTHERS', 'AUDIENCE', 'CHORUS', 'GROUP',
    'TOUS', 'TOUTES', 'TOUS ENSEMBLE', 'ENSEMBLE', 'LES DEUX', 'FOULE', 'LA FOULE', 'VOIX', 'LES AUTRES', 'PUBLIC', 'LE PUBLIC', 'CHOEUR', 'LE CHOEUR',
  ].map(normalizeWord),
);

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const characterIntroduction: LintRule = {
  id: 'character-introduction',
  defaultSeverity: 'info',
  description: {
    en: 'A speaking character whose first appearance in the action is not written in capitals (the usual convention). Only mentions starting with a capital letter are considered, so that a name which is also a common word is not mistaken for the character.',
    fr: "Personnage qui parle et dont la première apparition dans l'action n'est pas écrite en majuscules (l'usage). Seules les mentions qui commencent par une majuscule comptent, pour qu'un nom qui est aussi un mot courant ne soit pas pris pour le personnage.",
  },
  texts: {
    first: {
      en: '"{name}" appears here for the first time in the action. The convention is to write a character\'s name in capitals the first time: "{caps}".',
      fr: "« {name} » apparaît ici pour la première fois dans l'action. L'usage est d'écrire le nom d'un personnage en majuscules la première fois : « {caps} ».",
    },
    later: {
      en: '"{name}" appears here for the first time in the action, but is written in capitals only later (line {line}). The convention is capitals the first time: "{caps}".',
      fr: "« {name} » apparaît ici pour la première fois dans l'action, mais n'est écrit en majuscules que plus loin (ligne {line}). L'usage est les majuscules la première fois : « {caps} ».",
    },
    upper: { en: 'Write "{caps}"', fr: 'Écrire « {caps} »' },
  },
  check(ctx, report) {
    // The name as it should look in capitals: a forced name with lowercase letters
    // (@McCLANE) keeps them.
    const caps = new Map<string, string>();
    for (const block of ctx.dialogueBlocks) {
      const key = characterKey(block.character.name.text);
      if (caps.has(key) || GROUP_CUES.has(normalizeWord(key)) || (key.match(/\p{L}/gu) ?? []).length < 2) continue;
      const written = block.character.name.text.replace(/[*_]/g, '').trim().replace(/\s+/g, ' ');
      caps.set(key, /\p{Ll}/u.test(written) ? written : key);
    }
    if (caps.size === 0) return;
    // One pass over the action for every name, longest first ("ANNA MARIA" before "ANNA").
    const names = [...caps.keys()].sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((n) => n.split(' ').map(escapeRegExp).join('\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    const first = new Map<string, { start: number; end: number; text: string; inCaps: boolean }>();
    const firstInCaps = new Map<string, number>();
    // A one-word name the script also uses as an ordinary word ("PETIT", "petit") is
    // only the character away from the start of a sentence: "Petit portail rouillé."
    const ordinary = new Map<string, boolean>();
    const isOrdinaryWord = (key: string): boolean => {
      let v = ordinary.get(key);
      if (v === undefined) {
        const word = caps.get(key)!.toLowerCase();
        v = !word.includes(' ') && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, 'u').test(ctx.source);
        ordinary.set(key, v);
      }
      return v;
    };
    const atSentenceStart = (offset: number): boolean => {
      const line = ctx.lines[ctx.range(offset, offset).start.line];
      const head = line ? ctx.source.slice(line.start, offset) : '';
      return /^[\s*_"\u00ab\u201c\u2014\u2013-]*$/u.test(head) || /[.!?\u2026:]["\u00bb\u201d)\]]*[\s\u00a0*_]+$/u.test(head);
    };
    for (const el of ctx.script.elements) {
      if (el.kind !== 'action') continue;
      for (const node of textNodes(el.content)) {
        const text = ctx.source.slice(node.range.start.offset, node.range.end.offset);
        for (const m of text.matchAll(pattern)) {
          const start = node.range.start.offset + m.index;
          if (!ctx.isScriptText(start)) continue;
          // "jean" (the trousers) or "all" are words, not the character.
          if (!/(?:^|[\s\-'\u2019])\p{Lu}/u.test(m[0])) continue;
          const key = characterKey(m[0]);
          const want = caps.get(key);
          if (want === undefined) continue;
          if (m[0] !== m[0].toUpperCase() && atSentenceStart(start) && isOrdinaryWord(key)) continue;
          const inCaps = m[0].replace(/\s+/g, ' ') === want || m[0] === m[0].toUpperCase();
          if (!first.has(key)) first.set(key, { start, end: start + m[0].length, text: m[0], inCaps });
          if (inCaps && !firstInCaps.has(key)) firstInCaps.set(key, start);
        }
      }
    }
    for (const [key, f] of first) {
      if (f.inCaps) continue;
      const want = caps.get(key)!;
      const range = ctx.range(f.start, f.end);
      const later = firstInCaps.get(key);
      report({
        range,
        message: later === undefined ? 'first' : 'later',
        data: { name: f.text, caps: want, ...(later === undefined ? {} : { line: ctx.range(later, later).start.line + 1 }) },
        fixes: [{ title: 'upper', data: { caps: want }, edits: [replace(range, want)], preferred: true }],
      });
    }
  },
};

export const characterExtensionUnknown: LintRule = {
  id: 'character-extension-unknown',
  defaultSeverity: 'warning',
  description: {
    en: 'A character extension in capitals that is not in the accepted list (setting "Character Extensions"). Lowercase extensions are not checked.',
    fr: "Extension de personnage en majuscules absente de la liste acceptée (réglage « Character Extensions »). Les extensions en minuscules ne sont pas vérifiées.",
  },
  texts: {
    unknown: {
      en: 'Extension "{extension}" is not in the accepted list. If it is intended, add it to the setting "Fountain Screenplay Studio › Checks: Character Extensions".',
      fr: "Extension « {extension} » absente de la liste acceptée. Si elle est voulue, ajoutez-la au réglage « Fountain Screenplay Studio › Checks: Character Extensions ».",
    },
    replace: { en: 'Replace with "({suggestion})"', fr: 'Remplacer par « ({suggestion}) »' },
  },
  check(ctx, report) {
    const known = new Map(ctx.config.characterExtensions.map((e) => [normExtension(e), e]));
    for (const block of ctx.dialogueBlocks) {
      for (const ext of block.character.extensions) {
        if (!ext.text.startsWith('(')) continue;
        const inner = ext.text.replace(/^\(/, '').replace(/\)$/, '');
        if (/\p{Ll}/u.test(inner) || inner.trim() === '') continue;
        const norm = normExtension(inner);
        if (known.has(norm)) continue;
        let suggestion: string | null = null;
        for (const [k, original] of known) if (editDistance(k, norm) <= 1) suggestion = original;
        report({
          range: ext.range,
          message: 'unknown',
          data: { extension: ext.text },
          fixes: suggestion ? [{ title: 'replace', data: { suggestion }, edits: [replace(ext.range, `(${suggestion})`)], preferred: true }] : [],
        });
      }
    }
  },
};

export const unintendedCharacter: LintRule = {
  id: 'unintended-character',
  defaultSeverity: 'warning',
  description: {
    en: 'A capitalised line used only once as a character name and ending like a sentence ("BOOM!"): probably action read as a character.',
    fr: "Ligne en majuscules utilisée une seule fois comme personnage et finissant comme une phrase (« BOUM ! ») : sans doute de l'action lue comme un personnage.",
  },
  texts: {
    unintended: {
      en: 'Fountain reads "{name}" as a character name, and the next line as dialogue. If it is action, start the line with "!".',
      fr: "Fountain lit « {name} » comme un nom de personnage, et la ligne suivante comme sa réplique. Si c'est de l'action, commencez la ligne par « ! ».",
    },
    force: { en: 'Mark it as action with "!"', fr: "La marquer comme de l'action avec « ! »" },
  },
  check(ctx, report) {
    for (const [, cues] of ctx.cues) {
      if (cues.length !== 1) continue;
      const c = cues[0]!.character;
      if (c.forceMarker || !/[!?.…:]$/.test(c.name.text)) continue;
      report({
        range: c.range,
        message: 'unintended',
        data: { name: c.name.text },
        fixes: [{ title: 'force', edits: [insertAt(ctx, c.range.start.offset, '!')], preferred: true }],
      });
    }
  },
};

export const characterBlankAfter: LintRule = {
  id: 'character-blank-after',
  defaultSeverity: 'warning',
  description: {
    en: 'A known character name followed by a blank line: it is read as action, and its speech as action too.',
    fr: "Nom de personnage connu suivi d'une ligne vide : il est lu comme de l'action, et sa réplique aussi.",
  },
  texts: {
    blank: {
      en: '"{name}" is followed by a blank line, so Fountain reads it as action, not as a character name. Remove the blank line.',
      fr: "« {name} » est suivi d'une ligne vide : Fountain le lit comme de l'action, pas comme un nom de personnage. Retirez la ligne vide.",
    },
    remove: { en: 'Remove the blank line', fr: 'Retirer la ligne vide' },
  },
  check(ctx, report) {
    for (const el of ctx.script.elements) {
      if (el.kind !== 'action' || el.forceMarker || el.range.start.line !== el.range.end.line) continue;
      const line = ctx.lines[el.range.start.line];
      const next = nextElement(ctx, el);
      if (!line || !next || next.kind !== 'action') continue;
      const t = trimmed(line);
      if (!isNaturalCharacterCue(t.text)) continue;
      const cue = splitCue(t.text);
      const name = t.text.slice(cue.nameStart, cue.nameEnd).toUpperCase();
      if (!ctx.cues.has(name)) continue;
      const after = ctx.lines[next.range.start.line];
      const edit = after ? deleteLinesBetween(ctx, line, after) : null;
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: 'blank',
        data: { name: t.text.slice(cue.nameStart, cue.nameEnd) },
        fixes: edit ? [{ title: 'remove', edits: [edit], preferred: true }] : [],
      });
    }
  },
};

export const parentheticalUnclosed: LintRule = {
  id: 'parenthetical-unclosed',
  defaultSeverity: 'warning',
  description: {
    en: 'A line of dialogue that opens a parenthesis without closing it: it is printed as dialogue, not as a parenthetical.',
    fr: "Ligne de réplique qui ouvre une parenthèse sans la fermer : elle est imprimée comme une réplique, pas comme une parenthèse.",
  },
  texts: {
    unclosed: {
      en: 'Parenthesis not closed on this line: it is printed as dialogue, not as a parenthetical. A parenthetical must open and close on the same line.',
      fr: "Parenthèse non fermée sur cette ligne : la ligne est imprimée comme une réplique. Une parenthèse doit s'ouvrir et se fermer sur la même ligne.",
    },
    close: { en: 'Add ")" at the end', fr: 'Ajouter « ) » à la fin' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      if (ctx.roles[line.index] !== 'dialogue') continue;
      const t = trimmed(line);
      if (!t.text.startsWith('(') || t.text.includes(')')) continue;
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: 'unclosed',
        fixes: [{ title: 'close', edits: [insertAt(ctx, line.start + t.to, ')')], preferred: true }],
      });
    }
  },
};

export const parentheticalOutsideDialogue: LintRule = {
  id: 'parenthetical-outside-dialogue',
  defaultSeverity: 'warning',
  description: {
    en: 'A parenthetical that is not inside a speech (often separated from it by a blank line): it is printed as action.',
    fr: "Parenthèse en dehors d'une réplique (souvent séparée d'elle par une ligne vide) : elle est imprimée comme de l'action.",
  },
  texts: {
    outside: {
      en: 'This parenthetical is not inside a speech, so it is printed as action. A parenthetical goes right under the character name or a line of dialogue, without a blank line.',
      fr: "Cette parenthèse n'est pas dans une réplique : elle est imprimée comme de l'action. Une parenthèse se place juste sous le nom du personnage ou une ligne de réplique, sans ligne vide.",
    },
    join: { en: 'Remove the blank line above', fr: 'Retirer la ligne vide au-dessus' },
  },
  check(ctx, report) {
    for (const el of ctx.script.elements) {
      if (el.kind !== 'action') continue;
      for (let l = el.range.start.line; l <= el.range.end.line; l++) {
        const line = ctx.lines[l];
        if (!line) continue;
        const t = trimmed(line);
        if (!isParenthetical(t.text)) continue;
        const fixes: { title: string; edits: TextEdit[]; preferred: boolean }[] = [];
        const prev = previousElement(ctx, el);
        if (l === el.range.start.line && prev && (prev.kind === 'dialogueBlock' || prev.kind === 'dualDialogue')) {
          const before = ctx.lines[prev.range.end.line];
          const edit = before ? deleteLinesBetween(ctx, before, line) : null;
          if (edit) fixes.push({ title: 'join', edits: [edit], preferred: true });
        }
        report({ range: ctx.lineRange(line, t.from, t.to), message: 'outside', fixes });
      }
    }
  },
};

function cueEnd(c: Character): number {
  return c.range.end.offset;
}

export const dualDialogueCaret: LintRule = {
  id: 'dual-dialogue-caret',
  defaultSeverity: 'warning',
  description: {
    en: 'A dual dialogue mark "^" with no speech right before it.',
    fr: "Marque de dialogue double « ^ » sans réplique juste avant.",
  },
  texts: {
    orphan: {
      en: 'There is no speech right before this "^". For two characters speaking at the same time, put "^" after the SECOND name.',
      fr: "Il n'y a pas de réplique juste avant ce « ^ ». Pour deux personnages qui parlent en même temps, mettez « ^ » après le DEUXIÈME nom.",
    },
    move: { en: 'Move "^" to the next character', fr: 'Déplacer « ^ » sur le personnage suivant' },
    remove: { en: 'Remove "^"', fr: 'Supprimer « ^ »' },
  },
  check(ctx, report) {
    for (const issue of ctx.script.issues) {
      if (issue.code !== 'orphan-dual-marker') continue;
      const start = issue.range.start.offset;
      let from = start;
      while (from > 0 && /[ \t]/.test(ctx.source[from - 1] ?? '')) from--;
      const removal = replace(ctx.range(from, issue.range.end.offset), '');
      const block = ctx.dialogueBlocks.find((b) => b.character.dualMarker?.start.offset === start);
      const el = block ? ctx.script.elements.find((e) => e === block) : undefined;
      const next = el ? nextElement(ctx, el) : undefined;
      const fixes =
        next && next.kind === 'dialogueBlock' && !next.character.dualMarker
          ? [{ title: 'move', edits: [removal, insertAt(ctx, cueEnd(next.character), ' ^')], preferred: true }]
          : [{ title: 'remove', edits: [removal], preferred: true }];
      report({ range: issue.range, message: 'orphan', fixes });
    }
  },
};

export const characterRules: LintRule[] = [
  characterNameTypo,
  characterIntroduction,
  characterExtensionUnknown,
  unintendedCharacter,
  characterBlankAfter,
  parentheticalUnclosed,
  parentheticalOutsideDialogue,
  dualDialogueCaret,
];
