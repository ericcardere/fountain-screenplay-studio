import type { DialogueBlock, Emphasis, Inline, ParseIssue, Range } from '../../ast';
import {
  hasSceneHeadingPrefix,
  isNaturalCharacterCue,
  isNaturalTransition,
  matchCentered,
} from '../../parser/patterns';
import type { LintContext } from '../context';
import type { LintRule, TextEdit } from '../types';
import { blankAt, insertAt, replace, trimmed } from './helpers';

/** An unclosed "[[" whose note was cut by a truly empty line (the "]]" sits in a later paragraph). */
function brokenNotes(ctx: LintContext): Map<ParseIssue, { close: ParseIssue; emptyLines: number[] }> {
  const result = new Map<ParseIssue, { close: ParseIssue; emptyLines: number[] }>();
  const issues = ctx.script.issues;
  issues.forEach((issue, i) => {
    if (issue.code !== 'unclosed-note') return;
    for (let j = i + 1; j < issues.length; j++) {
      const other = issues[j];
      if (!other) break;
      if (other.code === 'unclosed-note') break;
      if (other.code !== 'unopened-note') continue;
      const emptyLines: number[] = [];
      for (let l = issue.range.start.line + 1; l < other.range.start.line; l++) if (ctx.isBlank(l)) emptyLines.push(l);
      if (emptyLines.length > 0) result.set(issue, { close: other, emptyLines });
      break;
    }
  });
  return result;
}

export const noteBlankLine: LintRule = {
  id: 'note-blank-line',
  defaultSeverity: 'error',
  description: {
    en: 'A note "[[…]]" cut in two by an empty line.',
    fr: 'Note « [[…]] » coupée en deux par une ligne vide.',
  },
  texts: {
    broken: {
      en: 'This note is cut by an empty line, so it is not a note any more. To keep an empty line inside a note, put exactly two spaces on it.',
      fr: "Cette note est coupée par une ligne vide : ce n'est plus une note. Pour garder une ligne vide dans une note, mettez exactement deux espaces dessus.",
    },
    keep: { en: 'Put two spaces on the empty lines', fr: 'Mettre deux espaces sur les lignes vides' },
  },
  check(ctx, report) {
    for (const [open, { emptyLines }] of brokenNotes(ctx)) {
      const edits = emptyLines.map((l) => {
        const line = ctx.lines[l]!;
        return replace(ctx.lineRange(line), '  ');
      });
      report({ range: open.range, message: 'broken', fixes: [{ title: 'keep', edits, preferred: true }] });
    }
  },
};

export const unclosedNote: LintRule = {
  id: 'unclosed-note',
  defaultSeverity: 'error',
  description: {
    en: 'A note opened with "[[" and never closed, or "]]" without "[[".',
    fr: 'Note ouverte par « [[ » et jamais fermée, ou « ]] » sans « [[ ».',
  },
  texts: {
    open: { en: 'Note not closed: "]]" is missing.', fr: 'Note non fermée : il manque « ]] ».' },
    close: { en: '"]]" without a "[[" before it.', fr: '« ]] » sans « [[ » avant.' },
    addClose: { en: 'Close the note at the end of the paragraph', fr: 'Fermer la note à la fin du paragraphe' },
    removeClose: { en: 'Remove "]]"', fr: 'Supprimer « ]] »' },
  },
  check(ctx, report) {
    const broken = brokenNotes(ctx);
    const pairedCloses = new Set([...broken.values()].map((v) => v.close));
    for (const issue of ctx.script.issues) {
      if (issue.code === 'unclosed-note' && !broken.has(issue)) {
        const el = ctx.elementOfLine[issue.range.start.line];
        const end = el ? el.range.end.offset : ctx.lines[issue.range.start.line]?.end ?? issue.range.end.offset;
        report({ range: issue.range, message: 'open', fixes: [{ title: 'addClose', edits: [insertAt(ctx, end, ']]')], preferred: true }] });
      } else if (issue.code === 'unopened-note' && !pairedCloses.has(issue)) {
        report({ range: issue.range, message: 'close', fixes: [{ title: 'removeClose', edits: [replace(issue.range, '')] }] });
      }
    }
  },
};

export const unclosedBoneyard: LintRule = {
  id: 'unclosed-boneyard',
  defaultSeverity: 'error',
  fixable: false,
  description: {
    en: 'Hidden text opened with "/*" and never closed, or "*/" without "/*".',
    fr: 'Texte masqué ouvert par « /* » et jamais fermé, ou « */ » sans « /* ».',
  },
  texts: {
    open: {
      en: 'Hidden text not closed: "*/" is missing, so the text after "/*" is NOT hidden.',
      fr: "Texte masqué non fermé : il manque « */ », donc le texte qui suit « /* » n'est PAS masqué.",
    },
    close: { en: '"*/" without a "/*" before it.', fr: '« */ » sans « /* » avant.' },
  },
  check(ctx, report) {
    for (const issue of ctx.script.issues) {
      if (issue.code === 'unclosed-boneyard') report({ range: issue.range, message: 'open' });
      else if (issue.code === 'unopened-boneyard') report({ range: issue.range, message: 'close' });
    }
  },
};

export const unclosedEmphasis: LintRule = {
  id: 'unclosed-emphasis',
  defaultSeverity: 'warning',
  description: {
    en: 'A bold, italics or underline mark (*, **, ***, _) that is not closed on its line: it is printed as is.',
    fr: "Marque de gras, d'italique ou de souligné (*, **, ***, _) non fermée sur sa ligne : elle est imprimée telle quelle.",
  },
  texts: {
    open: {
      en: '"{marker}" is not closed on this line, so it will be printed as is. Bold, italics and underline cannot continue on the next line. If you want the character itself, put a backslash before it: \\{marker}',
      fr: "« {marker} » n'est pas fermé sur cette ligne : il sera imprimé tel quel. Le gras, l'italique et le souligné ne continuent pas à la ligne suivante. Si vous voulez le caractère lui-même, mettez une barre oblique inversée devant : \\{marker}",
    },
    close: {
      en: '"{marker}" closes bold, italics or underline that was not opened on this line, so it will be printed as is.',
      fr: "« {marker} » ferme un gras, un italique ou un souligné qui n'a pas été ouvert sur cette ligne : il sera imprimé tel quel.",
    },
    escape: { en: 'Print "{marker}" as is (add "\\")', fr: 'Imprimer « {marker} » tel quel (ajouter « \\ »)' },
  },
  check(ctx, report) {
    for (const issue of ctx.script.issues) {
      if (issue.code !== 'unclosed-emphasis' && issue.code !== 'unopened-emphasis') continue;
      const marker = issue.data?.['marker'] ?? '*';
      const escaped = [...marker].map((c) => `\\${c}`).join('');
      report({
        range: issue.range,
        message: issue.code === 'unclosed-emphasis' ? 'open' : 'close',
        data: { marker },
        fixes: [{ title: 'escape', data: { marker }, edits: [replace(issue.range, escaped)] }],
      });
    }
  },
};

/** Every emphasis of the printed text: title page, headings, action, dialogue, lyrics, transitions. */
function printedEmphasis(ctx: LintContext): Emphasis[] {
  const out: Emphasis[] = [];
  const walk = (nodes: readonly Inline[]): void => {
    for (const n of nodes) {
      if (n.kind !== 'emphasis') continue;
      out.push(n);
      walk(n.children);
    }
  };
  const block = (b: DialogueBlock): void => {
    for (const c of b.children) walk(c.content);
  };
  for (const entry of ctx.script.titlePage?.entries ?? []) for (const v of entry.values) walk(v);
  for (const el of ctx.script.elements) {
    if (el.kind === 'dialogueBlock') block(el);
    else if (el.kind === 'dualDialogue') {
      block(el.left);
      block(el.right);
    } else if (el.kind === 'action' || el.kind === 'centered' || el.kind === 'lyrics' || el.kind === 'sceneHeading' || el.kind === 'transition') {
      walk(el.content);
    }
  }
  return out;
}

export const emphasisSpaceBeforeClose: LintRule = {
  id: 'emphasis-space-before-close',
  defaultSeverity: 'info',
  obviousFix: true,
  description: {
    en: 'Bold, italics or underline closed after a space ("*Wait. *"): read as such here, but other Fountain apps print the marks as they are.',
    fr: "Gras, italique ou souligné fermé après une espace (« *Attends. * ») : lu comme tel ici, mais d'autres logiciels Fountain impriment les marques telles quelles.",
  },
  texts: {
    space: {
      en: 'Space before the closing "{marker}": this extension reads it as bold, italics or underline, but other Fountain apps will print the marks as they are.',
      fr: "Espace avant le « {marker} » qui ferme : cette extension y voit bien du gras, de l'italique ou du souligné, mais d'autres logiciels Fountain imprimeront les marques telles quelles.",
    },
    remove: { en: 'Remove the space before "{marker}"', fr: "Retirer l'espace avant « {marker} »" },
  },
  check(ctx, report) {
    for (const em of printedEmphasis(ctx)) {
      // A closing marker after a space is only possible through the parser's leniency.
      const marker = em.style === 'underline' ? '_' : em.style === 'bold' ? '**' : '*';
      const close = em.range.end.offset - marker.length;
      let from = close;
      while (from > em.range.start.offset && /[ \t]/.test(ctx.source[from - 1] ?? '')) from--;
      if (from === close || ctx.source.slice(close, em.range.end.offset) !== marker) continue;
      const line = em.range.end.line;
      const column = (offset: number): number => em.range.end.character - (em.range.end.offset - offset);
      const space: Range = { start: { line, character: column(from), offset: from }, end: { line, character: column(close), offset: close } };
      report({
        range: { start: space.start, end: em.range.end },
        message: 'space',
        data: { marker },
        fixes: [{ title: 'remove', data: { marker }, edits: [replace(space, '')] }],
      });
    }
  },
};

export const oddEmphasisMarkers: LintRule = {
  id: 'odd-emphasis-markers',
  defaultSeverity: 'warning',
  fixable: false,
  description: {
    en: 'A line with an odd number of "*" or "_" (escaped ones not counted): a bold, italics or underline mark is probably incomplete.',
    fr: "Ligne avec un nombre impair de « * » ou de « _ » (hors caractères échappés) : une marque de gras, d'italique ou de souligné est sans doute incomplète.",
  },
  texts: {
    odd: {
      en: 'Odd number of "{marker}" on this line: a bold, italics or underline mark is probably missing. If you want the character itself, put a backslash before it: \\{marker}',
      fr: "Nombre impair de « {marker} » sur cette ligne : il manque sans doute une marque de gras, d'italique ou de souligné. Si vous voulez le caractère lui-même, mettez une barre oblique inversée devant : \\{marker}",
    },
  },
  check(ctx, report) {
    const emphasisLines = new Set(
      ctx.script.issues.filter((i) => i.code === 'unclosed-emphasis' || i.code === 'unopened-emphasis').map((i) => i.range.start.line),
    );
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role === 'blank' || role === 'boneyard' || emphasisLines.has(line.index)) continue;
      const counts: Record<string, number> = { '*': 0, _: 0 };
      const s = line.text;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '\\') {
          i++;
          continue;
        }
        if (c !== '*' && c !== '_') continue;
        if (c === '*' && (s[i - 1] === '/' || s[i + 1] === '/')) continue;
        if (!ctx.isScriptText(line.start + i)) continue;
        counts[c] = (counts[c] ?? 0) + 1;
      }
      for (const marker of ['*', '_']) {
        if ((counts[marker] ?? 0) % 2 === 1) report({ range: ctx.trimmedLineRange(line), message: 'odd', data: { marker } });
      }
    }
  },
};

export const unnecessaryForce: LintRule = {
  id: 'unnecessary-force',
  // Off by default: a forcing mark helps other apps that read the line differently.
  defaultSeverity: 'off',
  description: {
    en: 'A mark that says what the line is (".", "@", "!", ">"), on a line that would be read the same way without it. Off by default: such marks help other Fountain apps.',
    fr: "Marque qui dit ce qu'est la ligne (« . », « @ », « ! », « > »), sur une ligne qui serait lue pareil sans elle. Désactivée par défaut : ces marques aident d'autres logiciels Fountain.",
  },
  texts: {
    heading: { en: 'This line is a scene heading even without ".".', fr: 'Cette ligne est un en-tête de scène même sans « . ».' },
    character: { en: 'This line is a character name even without "@".', fr: 'Cette ligne est un nom de personnage même sans « @ ».' },
    action: { en: 'This line is action even without "!".', fr: "Cette ligne est de l'action même sans « ! »." },
    transition: { en: 'This line is a transition even without ">".', fr: 'Cette ligne est une transition même sans « > ».' },
    remove: { en: 'Remove "{marker}"', fr: 'Supprimer « {marker} »' },
  },
  check(ctx, report) {
    const emit = (marker: string, at: { start: { offset: number; line: number } }, message: string): void => {
      const range = ctx.range(at.start.offset, at.start.offset + 1);
      const edits: TextEdit[] = [replace(range, '')];
      report({ range, message, data: { marker }, fixes: [{ title: 'remove', data: { marker }, edits, preferred: true }] });
    };
    for (const el of ctx.script.elements) {
      const line = ctx.lines[el.range.start.line];
      if (!line) continue;
      const prevBlank = blankAt(ctx, line.index - 1);
      const lastLine = el.range.end.line;
      const nextBlank = blankAt(ctx, lastLine + 1);
      if (el.kind === 'sceneHeading' && el.forceMarker) {
        const body = trimmed(line).text.slice(1);
        if (hasSceneHeadingPrefix(body) && prevBlank && blankAt(ctx, line.index + 1)) emit('.', el.forceMarker, 'heading');
      } else if (el.kind === 'transition' && el.forceMarker) {
        const body = trimmed(line).text.slice(1).trim();
        if (isNaturalTransition(body) && prevBlank && nextBlank) emit('>', el.forceMarker, 'transition');
      } else if (el.kind === 'action' && el.forceMarker) {
        const body = trimmed(line).text.slice(1);
        const startsElement = prevBlank;
        const nextIsBlank = blankAt(ctx, line.index + 1);
        const special =
          /^\s*[.!@>~=#]/.test(body) ||
          /^\s*={3,}\s*$/.test(body) ||
          matchCentered(body.trim()) !== null ||
          (startsElement &&
            ((nextIsBlank && (hasSceneHeadingPrefix(body.trim()) || isNaturalTransition(body.trim()))) ||
              (!nextIsBlank && isNaturalCharacterCue(body.trim()))));
        if (!special && body.trim() !== '') emit('!', el.forceMarker, 'action');
      } else if ((el.kind === 'dialogueBlock' || el.kind === 'dualDialogue') && line) {
        const blocks = el.kind === 'dualDialogue' ? [el.left, el.right] : [el];
        for (const b of blocks) {
          const c = b.character;
          if (!c.forceMarker) continue;
          const cueLine = ctx.lines[c.range.start.line];
          if (!cueLine) continue;
          const body = trimmed(cueLine).text.slice(1);
          if (isNaturalCharacterCue(body) && blankAt(ctx, cueLine.index - 1) && !blankAt(ctx, cueLine.index + 1)) emit('@', c.forceMarker, 'character');
        }
      }
    }
  },
};

export const markupRules: LintRule[] = [noteBlankLine, unclosedNote, unclosedBoneyard, unclosedEmphasis, emphasisSpaceBeforeClose, oddEmphasisMarkers, unnecessaryForce];
