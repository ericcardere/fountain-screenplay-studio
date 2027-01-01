import type { Range, SceneHeading } from '../../ast';
import { inlineToPlainText } from '../../parser/inline';
import { hasSceneHeadingPrefix, isUppercaseText, SCENE_NUMBER } from '../../parser/patterns';
import { compareSceneNumbers, suggestedSceneNumbers } from '../../editing/sceneNumbers';
import { badTimeSeparator, missingTimesOfDay } from '../../editing/timesOfDay';
import { editDistance, normalizeWord } from '../text';
import type { LintRule, TextEdit } from '../types';
import { blankAt, blankLinesAround, insertAt, replace, textNodes, trimmed } from './helpers';

function headings(elements: readonly { kind: string }[]): SceneHeading[] {
  return elements.filter((e): e is SceneHeading => e.kind === 'sceneHeading');
}

export const sceneHeadingSpacing: LintRule = {
  id: 'scene-heading-spacing',
  defaultSeverity: 'warning',
  description: {
    en: 'A line that looks like a scene heading but is not read as one, because a blank line is missing before or after it.',
    fr: "Ligne qui ressemble à un en-tête de scène mais n'est pas lue comme tel, faute de ligne vide avant ou après.",
  },
  texts: {
    action: {
      en: 'This looks like a scene heading, but Fountain reads it as action: a scene heading needs a blank line before and after it.',
      fr: "Cette ligne ressemble à un en-tête de scène, mais Fountain la lit comme de l'action : il faut une ligne vide avant et après.",
    },
    character: {
      en: 'This looks like a scene heading, but Fountain reads it as a character name (the next line becomes dialogue): a scene heading needs a blank line after it.',
      fr: "Cette ligne ressemble à un en-tête de scène, mais Fountain la lit comme un nom de personnage (la ligne suivante devient une réplique) : il faut une ligne vide après.",
    },
    fix: { en: 'Add the missing blank lines', fr: 'Ajouter les lignes vides manquantes' },
  },
  check(ctx, report) {
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role !== 'action' && role !== 'cue') continue;
      const t = trimmed(line);
      if (!hasSceneHeadingPrefix(t.text)) continue;
      const edits = blankLinesAround(ctx, line);
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: role === 'cue' ? 'character' : 'action',
        fixes: edits.length ? [{ title: 'fix', edits, preferred: true }] : [],
      });
    }
  },
};

/** The prefixes Fountain reads, which a typo may be meant for. */
const PREFIXES = ['INT', 'EXT', 'EST'] as const;

/** Words one letter away from a prefix that are words of their own. */
const NOT_TYPOS = new Set(['INTO', 'EXIT', 'NEXT', 'TEXT', 'BEST', 'REST', 'TEST', 'WEST', 'EAST', 'LAST', 'PAST', 'FAST', 'JUST', 'MUST', 'LIST', 'MIST', 'NEST', 'VEST', 'ZEST', 'HINT', 'MINT', 'TINT', 'LINT', 'PINT', 'INK', 'ANT', 'ART', 'ACT', 'AIT', 'ENT', 'ESE', 'ETC']);

/** A typo that keeps a line from being read as a scene heading. Offsets in the trimmed line. */
export interface HeadingTypo {
  readonly kind: 'misspelled' | 'mark' | 'reversed';
  /** What was written, and what it is probably meant to be. */
  readonly written: string;
  /** Replacements of `written` (start at 0, `length` characters), the likeliest first; none when only forcing helps. */
  readonly meant: readonly string[];
  readonly length: number;
}

/** The line ends with a separator and a time of day of the list ("… - NIGHT", a scene number aside). */
function endsWithTime(text: string, times: ReadonlySet<string>): boolean {
  const m = /\s(?:-{1,2}|\u2013|\u2014)\s+([^-\u2013\u2014]+)$/u.exec(text.replace(SCENE_NUMBER, ''));
  return m !== null && times.has(normalizeWord(m[1]!));
}

/**
 * Why a line that looks like a scene heading is not read as one: a prefix misspelled
 * ("ITN.", "EXR."), a mark after it that is neither a period nor a space ("INT,", "EXT:",
 * "INT-HOUSE", a tab), or "EXT/INT" without the period that makes it readable. `alone`: the line
 * has blank lines around it. Null for a line read as a heading, or not looking like one.
 */
export function headingTypo(text: string, times: ReadonlySet<string>, alone: boolean): HeadingTypo | null {
  if (hasSceneHeadingPrefix(text) || !/^\p{L}/u.test(text)) return null;
  const timed = endsWithTime(text, times);
  const caps = isUppercaseText(text);
  // Enough to think it is meant as a heading, besides its first word.
  const looksLike = timed || (caps && alone);

  const reversed = /^(EXT|E)(\.?)\s?\/\s?(INT|I)\.?(?=[\s.]|$)/i.exec(text);
  if (reversed) {
    if (text.length === reversed[0].length || !(timed || caps)) return null;
    const full = reversed[1]!.length === 3;
    // "EXT./INT." is read; "E/I" has no readable form, only forcing.
    return { kind: 'reversed', written: reversed[0], meant: full ? [`${reversed[1]}./${reversed[3]}.`] : [], length: reversed[0].length };
  }

  const mark = /^(INT\.?\/EXT|I\/E|INT|EXT|EST)([,:;-]|[\t\u00a0])[ \t\u00a0]*(?=\S)/i.exec(text);
  if (mark) {
    const prefix = mark[1]!;
    if (prefix.toUpperCase() !== prefix || !looksLike || (prefix === 'EST' && !timed)) return null;
    return { kind: 'mark', written: mark[0], meant: [`${prefix}. `], length: mark[0].length };
  }

  const word = /^(\p{L}{2,4})(?:(\.)(?=[ \t\u00a0]*\S)|(?=[ \t\u00a0]+\S))/u.exec(text);
  if (!word) return null;
  const token = word[1]!;
  const dot = word[2] === '.';
  if (token !== token.toUpperCase() || NOT_TYPOS.has(token) || (PREFIXES as readonly string[]).includes(token)) return null;
  const candidates = PREFIXES.filter((p) => editDistance(token, p) === 1);
  if (candidates.length === 0) return null;
  // Two letters ("IN", "IT", "ET"): words too common to go by anything but a period and a time of day.
  const enough = token.length === 2 ? dot && timed : dot ? looksLike : timed;
  if (!enough) return null;
  // The likeliest first: same first letter, then same last letter.
  const score = (p: string): number => (p[0] === token[0] ? 2 : 0) + (p[p.length - 1] === token[token.length - 1] ? 1 : 0);
  const meant = [...candidates].sort((a, b) => score(b) - score(a));
  return { kind: 'misspelled', written: token, meant, length: token.length };
}

export const sceneHeadingTypo: LintRule = {
  id: 'scene-heading-typo',
  defaultSeverity: 'warning',
  description: {
    en: 'A line meant as a scene heading that is not read as one because of a typo in INT/EXT: "ITN.", "EXR.", "INT," or "EXT:" instead of a period or a space, "EXT/INT" without a period.',
    fr: "Ligne voulue comme en-tête de scène mais pas lue comme telle à cause d'une faute dans INT/EXT : « ITN. », « EXR. », « INT, » ou « EXT: » au lieu d'un point ou d'une espace, « EXT/INT » sans point.",
  },
  texts: {
    misspelled: {
      en: '"{written}" is probably "{meant}": as written, Fountain does not read this line as a scene heading.',
      fr: "« {written} » est sans doute « {meant} » : telle qu'elle est écrite, Fountain ne lit pas cette ligne comme un en-tête de scène.",
    },
    mark: {
      en: 'After "{prefix}", Fountain expects a period or a space: it does not read this line as a scene heading.',
      fr: "Après « {prefix} », Fountain attend un point ou une espace : il ne lit pas cette ligne comme un en-tête de scène.",
    },
    reversed: {
      en: 'Fountain reads "{written}" only with a period after the first part ("EXT./INT."), or with a period at the start of the line: as written, this line is not a scene heading.',
      fr: "Fountain ne lit « {written} » qu'avec un point après la première partie (« EXT./INT. »), ou avec un point en début de ligne : telle qu'elle est écrite, cette ligne n'est pas un en-tête de scène.",
    },
    write: { en: 'Write "{line}"', fr: 'Écrire « {line} »' },
    force: { en: 'Keep it as written, read as a scene heading (a period at the start)', fr: 'Le garder tel quel, lu comme un en-tête (un point au début)' },
  },
  check(ctx, report) {
    const times = new Set(ctx.config.timesOfDay.map(normalizeWord));
    for (const line of ctx.lines) {
      const role = ctx.roles[line.index];
      if (role !== 'action' && role !== 'cue') continue;
      const t = trimmed(line);
      const alone = blankAt(ctx, line.index - 1) && blankAt(ctx, line.index + 1);
      const typo = headingTypo(t.text, times, alone);
      if (!typo) continue;
      // Once fixed, it also needs its blank lines: one fix does both. A blank line inserted where
      // the fix starts goes into the fix's own edit, so that no two edits share a place (their
      // order there would decide the text).
      const start = line.start + t.from;
      const before = blankAt(ctx, line.index - 1) ? '' : ctx.eol;
      const after = blankAt(ctx, line.index + 1) ? [] : [insertAt(ctx, line.end, ctx.eol)];
      const own = (at: number, end: number, text: string): TextEdit[] =>
        before && line.start !== at
          ? [insertAt(ctx, line.start, before), replace(ctx.range(at, end), text), ...after]
          : [replace(ctx.range(at, end), before + text), ...after];
      const fixes = typo.meant.map((meant, i) => ({
        title: 'write',
        data: { line: meant + t.text.slice(typo.length) },
        edits: own(start, start + typo.length, meant),
        preferred: i === 0,
      }));
      fixes.push({ title: 'force', data: { line: `.${t.text}` }, edits: own(start, start, '.'), preferred: fixes.length === 0 });
      report({
        range: ctx.lineRange(line, t.from, t.to),
        message: typo.kind,
        data: { written: typo.written.trim(), meant: (typo.meant[0] ?? '').trim(), prefix: typo.written.replace(/[,:;\-\s\u00a0]+$/u, '') },
        fixes,
      });
    }
  },
};

/** Prefix style of a heading: "INT." vs "INT" (simple prefixes only). */
function prefixStyle(ctx: { source: string }, h: SceneHeading): { dot: boolean; base: string } | null {
  const p = h.parts.prefix;
  if (!p) return null;
  const base = p.text.replace(/\.$/, '').toUpperCase();
  if (!['INT', 'EXT', 'EST'].includes(base)) return null;
  const dot = p.text.endsWith('.') || ctx.source[p.range.end.offset] === '.';
  return { dot, base };
}

export const sceneHeadingPrefix: LintRule = {
  id: 'scene-heading-prefix',
  defaultSeverity: 'info',
  description: {
    en: 'Scene headings that write INT/EXT differently from most others (with or without a period).',
    fr: "En-têtes qui écrivent INT/EXT autrement que la plupart des autres (avec ou sans point).",
  },
  texts: {
    missingDot: {
      en: 'Most scene headings use "{base}." with a period.',
      fr: 'La plupart des en-têtes utilisent « {base}. » avec un point.',
    },
    extraDot: {
      en: 'Most scene headings use "{base}" without a period.',
      fr: 'La plupart des en-têtes utilisent « {base} » sans point.',
    },
    addDot: { en: 'Write "{base}."', fr: 'Écrire « {base}. »' },
    removeDot: { en: 'Write "{base}"', fr: 'Écrire « {base} »' },
  },
  check(ctx, report) {
    const styles = headings(ctx.script.elements)
      .map((h) => ({ h, s: prefixStyle(ctx, h) }))
      .filter((x): x is { h: SceneHeading; s: { dot: boolean; base: string } } => x.s !== null);
    const dots = styles.filter((x) => x.s.dot).length;
    const plain = styles.length - dots;
    if (dots === plain || Math.max(dots, plain) < 2) return;
    const wantDot = dots > plain;
    for (const { h, s } of styles) {
      if (s.dot === wantDot) continue;
      const p = h.parts.prefix!;
      const original = ctx.source.slice(p.range.start.offset, p.range.end.offset).replace(/\.$/, '');
      const after = ctx.source[p.range.end.offset];
      const edit = wantDot
        ? replace(p.range, `${original}.${after === ' ' || after === undefined ? '' : ' '}`)
        : replace(
            ctx.range(p.range.start.offset, p.range.end.offset + (p.text.endsWith('.') ? 0 : 1)),
            original + (p.text.endsWith('.') || ctx.source[p.range.end.offset + 1] === ' ' ? '' : ' '),
          );
      report({
        range: p.range,
        message: wantDot ? 'missingDot' : 'extraDot',
        data: { base: s.base },
        fixes: [{ title: wantDot ? 'addDot' : 'removeDot', data: { base: original }, edits: [edit], preferred: true }],
      });
    }
  },
};

function separatorKind(text: string): string {
  return text.trim();
}

export const sceneHeadingSeparator: LintRule = {
  id: 'scene-heading-separator',
  defaultSeverity: 'info',
  description: {
    en: 'Scene headings that separate place and time differently from most others (" - ", " – "…), or with a mark that does not separate them (a comma, a dash without spaces).',
    fr: "En-têtes qui séparent le lieu et le moment autrement que la plupart des autres (« - », « – »…), ou par un signe qui ne les sépare pas (une virgule, un tiret sans espaces).",
  },
  texts: {
    different: {
      en: 'Most scene headings use "{expected}" as separator.',
      fr: 'La plupart des en-têtes utilisent « {expected} » comme séparateur.',
    },
    noSpaces: {
      en: 'The dash before "{time}" has no spaces around it, so place and time are not separated.',
      fr: "Le tiret devant « {time} » n'est pas entouré d'espaces : le lieu et le moment ne sont pas séparés.",
    },
    wrongMark: {
      en: '"{time}" comes after a "{mark}", which does not separate place and time: the time of day is read as part of the place.',
      fr: "« {time} » vient après « {mark} », qui ne sépare pas le lieu du moment : le moment de la journée est lu comme une partie du lieu.",
    },
    useExpected: { en: 'Use " {expected} "', fr: 'Utiliser « {expected} »' },
  },
  check(ctx, report) {
    const all = headings(ctx.script.elements);
    const counts = new Map<string, number>();
    for (const h of all) for (const s of h.parts.separators) counts.set(separatorKind(s.text), (counts.get(separatorKind(s.text)) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const expected = ranked[0]?.[0] ?? '-';
    const clear = ranked.length > 1 && (ranked[0]?.[1] ?? 0) > (ranked[1]?.[1] ?? 0);
    const times = new Set(ctx.config.timesOfDay.map(normalizeWord));
    for (const h of all) {
      if (clear) {
        for (const s of h.parts.separators) {
          if (separatorKind(s.text) === expected) continue;
          report({
            range: s.range,
            message: 'different',
            data: { expected },
            fixes: [{ title: 'useExpected', data: { expected }, edits: [replace(s.range, ` ${expected} `)], preferred: true }],
          });
        }
      }
      const bad = badTimeSeparator(h, times);
      if (bad) {
        const range = ctx.range(bad.start, bad.end);
        report({
          range,
          message: /^[-\u2013\u2014]$/u.test(bad.mark) ? 'noSpaces' : 'wrongMark',
          data: { time: bad.time, mark: bad.mark },
          fixes: [{ title: 'useExpected', data: { expected }, edits: [replace(range, ` ${expected} `)], preferred: true }],
        });
      }
    }
  },
};

export const sceneHeadingCase: LintRule = {
  id: 'scene-heading-case',
  defaultSeverity: 'info',
  description: {
    en: 'A scene heading in lowercase when most are in capitals.',
    fr: 'En-tête en minuscules alors que la plupart sont en majuscules.',
  },
  texts: {
    lowercase: {
      en: 'Most scene headings are in capitals. (It is printed in capitals anyway.)',
      fr: 'La plupart des en-têtes sont en majuscules. (Il sera de toute façon imprimé en majuscules.)',
    },
    upper: { en: 'Write in capitals', fr: 'Écrire en majuscules' },
  },
  check(ctx, report) {
    const all = headings(ctx.script.elements);
    const isUpper = (h: SceneHeading): boolean => isUppercaseText(inlineToPlainText(h.content)) || !/\p{L}/u.test(inlineToPlainText(h.content));
    const upper = all.filter(isUpper).length;
    if (upper < 2 || upper <= all.length - upper) return;
    for (const h of all) {
      if (isUpper(h)) continue;
      const nodes = textNodes(h.content);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!first || !last) continue;
      const edits = nodes.map((n) => replace(n.range, ctx.source.slice(n.range.start.offset, n.range.end.offset).toUpperCase()));
      report({
        range: { start: first.range.start, end: last.range.end },
        message: 'lowercase',
        fixes: [{ title: 'upper', edits, preferred: true }],
      });
    }
  },
};

export const sceneHeadingTime: LintRule = {
  id: 'scene-heading-time',
  // Off by default: "Review Scene Headings" offers the times of day instead, when the writer asks.
  defaultSeverity: 'off',
  description: {
    en: 'A scene heading without a time of day (DAY, NIGHT…). Off by default: the command "Review Scene Headings" finds them all the same and offers a time.',
    fr: "En-tête sans moment de la journée (JOUR, NUIT…). Désactivée par défaut : la commande « Vérifier les en-têtes de scène » les trouve quand même et propose un moment.",
  },
  texts: {
    missing: {
      en: 'No time of day (DAY, NIGHT…) in this scene heading.',
      fr: 'Pas de moment de la journée (JOUR, NUIT…) dans cet en-tête.',
    },
    previous: { en: 'Add "{time}" as in the previous scene', fr: 'Ajouter « {time} » comme dans la scène précédente' },
    previousAt: { en: 'Add "{time}" as in the scene at line {line}', fr: 'Ajouter « {time} » comme dans la scène de la ligne {line}' },
  },
  check(ctx, report) {
    const missing = new Map(missingTimesOfDay(ctx.script, ctx.config.timesOfDay, []).map((m) => [m.line, m]));
    for (const h of headings(ctx.script.elements)) {
      const m = missing.get(h.range.start.line);
      if (!m) continue;
      const nodes = textNodes(h.content);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const previous = m.suggestions.find((s) => s.reason === 'previous');
      const fixes =
        previous?.line !== undefined
          ? [
              {
                title: previous.adjacent ? 'previous' : 'previousAt',
                data: { time: previous.time, line: String(previous.line + 1) },
                edits: [replace({ start: m.at, end: m.at }, m.separator + previous.time)],
              },
            ]
          : [];
      if (first && last) report({ range: { start: first.range.start, end: last.range.end }, message: 'missing', fixes });
    }
  },
};

/** Leading articles that do not change a place: "LA CUISINE" is "CUISINE". */
const PLACE_ARTICLE = /^(?:THE|AN?|LES?|LA|L'|UNE?|DES)(?:\s+|(?<=')(?=\S))/;

/**
 * A place reduced to what identifies it: capitals, no accents, no leading article,
 * punctuation and dashes as spaces. "La Cuisine", "CUISINE" and "cuisine." meet.
 */
export function placeKey(place: string): string {
  let s = normalizeWord(place);
  for (let i = 0; i < 3 && PLACE_ARTICLE.test(s); i++) s = s.replace(PLACE_ARTICLE, '');
  return s.replace(/[.,;:!?'"\-\u2010-\u2014_/]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Two places that differ only by a number or a single letter ("ROOM 1", "ROOM 2") are different places. */
function numberedApart(a: string, b: string): boolean {
  const ta = a.split(' ');
  const tb = b.split(' ');
  if (ta.length !== tb.length) return false;
  const diff = ta.map((t, i) => [t, tb[i]!] as const).filter(([x, y]) => x !== y);
  return diff.length === 1 && diff.every(([x, y]) => /^\d+$/.test(x) || /^\d+$/.test(y) || (x.length === 1 && y.length === 1));
}

export const sceneHeadingPlaceVariant: LintRule = {
  id: 'scene-heading-place-variant',
  defaultSeverity: 'info',
  description: {
    en: 'The same place written two ways in scene headings ("CUISINE" and "LA CUISINE", "CAFÉ" and "CAFE", or a probable typo): the statistics and the Places view would count two places.',
    fr: "Le même lieu écrit de deux façons dans les en-têtes (« CUISINE » et « LA CUISINE », « CAFÉ » et « CAFE », ou une faute de frappe probable) : les statistiques et la vue Lieux compteraient deux lieux.",
  },
  texts: {
    variant: {
      en: 'This place is written "{other}" in {count} other scenes.',
      fr: 'Ce lieu est écrit « {other} » dans {count} autres scènes.',
    },
    variantOnce: {
      en: 'This place is written "{other}" in another scene.',
      fr: 'Ce lieu est écrit « {other} » dans une autre scène.',
    },
    typo: {
      en: '"{name}" is very close to "{other}" ({count} scenes). The same place?',
      fr: '« {name} » ressemble beaucoup à « {other} » ({count} scènes). Le même lieu ?',
    },
    useOther: { en: 'Write "{other}"', fr: 'Écrire « {other} »' },
    useThis: { en: 'Write "{name}" in every scene', fr: 'Écrire « {name} » dans toutes les scènes' },
  },
  check(ctx, report) {
    // Places as written (spaces collapsed, capitals), grouped by what identifies them.
    type Place = { range: Range; written: string };
    const groups = new Map<string, Map<string, Place[]>>();
    for (const h of headings(ctx.script.elements)) {
      const loc = h.parts.prefix ? h.parts.segments[0] : undefined;
      if (!loc) continue;
      const written = loc.text.trim().replace(/\s+/g, ' ');
      const key = placeKey(written);
      if (!/\p{L}/u.test(key)) continue;
      const form = written.toUpperCase();
      const forms = groups.get(key) ?? new Map<string, Place[]>();
      forms.set(form, [...(forms.get(form) ?? []), { range: loc.range, written }]);
      groups.set(key, forms);
    }
    // The form most used (the first one on a tie) is the reference of its group.
    const ranked = new Map<string, Place[][]>();
    for (const [key, forms] of groups) {
      ranked.set(key, [...forms.values()].sort((a, b) => b.length - a.length || a[0]!.range.start.offset - b[0]!.range.start.offset));
    }
    const total = (key: string): number => (ranked.get(key) ?? []).reduce((n, f) => n + f.length, 0);
    for (const [key, forms] of ranked) {
      // A rarely used place very close to a more frequent one: probably a typo.
      const count = total(key);
      let best: string | null = null;
      if (count <= 2) {
        for (const common of ranked.keys()) {
          if (common === key || total(common) <= count || numberedApart(key, common)) continue;
          const shortest = Math.min(key.length, common.length);
          const allowed = shortest >= 8 ? 2 : shortest >= 5 ? 1 : 0;
          if (allowed === 0 || Math.abs(key.length - common.length) > allowed) continue;
          if (editDistance(key, common) <= allowed && (!best || total(common) > total(best))) best = common;
        }
      }
      if (best) {
        const target = ranked.get(best)![0]![0]!.written;
        for (const p of forms.flat()) {
          report({
            range: p.range,
            message: 'typo',
            data: { name: p.written, other: target, count: total(best) },
            fixes: [{ title: 'useOther', data: { other: target }, edits: [replace(p.range, target)], preferred: true }],
          });
        }
        continue;
      }
      // The same place, written differently.
      const reference = forms[0]!;
      const other = reference[0]!.written;
      for (const variant of forms.slice(1)) {
        const name = variant[0]!.written;
        const everywhere: TextEdit[] = forms.flat().map((q) => replace(q.range, name));
        for (const p of variant) {
          report({
            range: p.range,
            message: reference.length === 1 ? 'variantOnce' : 'variant',
            data: { other, count: reference.length },
            fixes: [
              { title: 'useOther', data: { other }, edits: [replace(p.range, other)], preferred: true },
              { title: 'useThis', data: { name }, edits: everywhere },
            ],
          });
        }
      }
    }
  },
};

export const emptyScene: LintRule = {
  id: 'empty-scene',
  defaultSeverity: 'warning',
  fixable: false,
  description: {
    en: 'A scene heading followed directly by another scene heading or section, with nothing in between.',
    fr: "En-tête de scène suivi directement d'un autre en-tête ou d'une section, sans rien entre les deux.",
  },
  texts: {
    empty: { en: 'This scene is empty.', fr: 'Cette scène est vide.' },
  },
  check(ctx, report) {
    const els = ctx.script.elements;
    els.forEach((el, i) => {
      if (el.kind !== 'sceneHeading') return;
      for (let j = i + 1; j < els.length; j++) {
        const next = els[j];
        if (!next || next.kind === 'sceneHeading' || next.kind === 'section') break;
        if (['action', 'dialogueBlock', 'dualDialogue', 'centered', 'lyrics'].includes(next.kind)) return;
      }
      report({ range: el.range, message: 'empty' });
    });
  },
};

/** Where " #12#" goes: right after the heading's text. */
function numberInsertion(h: SceneHeading): number | null {
  const last = h.content[h.content.length - 1];
  return last ? last.range.end.offset : null;
}

export const sceneNumberDuplicate: LintRule = {
  id: 'scene-number-duplicate',
  defaultSeverity: 'warning',
  description: { en: 'The same scene number used twice.', fr: 'Le même numéro de scène utilisé deux fois.' },
  texts: {
    duplicate: {
      en: 'Scene number {number} is already used on line {line}.',
      fr: 'Le numéro de scène {number} est déjà utilisé ligne {line}.',
    },
    renumber: { en: 'Give this scene the number {number}', fr: 'Donner à cette scène le numéro {number}' },
  },
  check(ctx, report) {
    const all = headings(ctx.script.elements);
    let suggested: string[] | undefined;
    const seen = new Map<string, number>();
    all.forEach((h, i) => {
      if (!h.sceneNumber) return;
      const key = h.sceneNumber.text.toUpperCase();
      const first = seen.get(key);
      if (first === undefined) {
        seen.set(key, h.sceneNumber.range.start.line);
        return;
      }
      suggested ??= suggestedSceneNumbers(ctx.script);
      const number = suggested[i]!;
      const r = h.sceneNumber.range;
      report({
        range: r,
        message: 'duplicate',
        data: { number: h.sceneNumber.text, line: first + 1 },
        fixes: [{ title: 'renumber', data: { number }, edits: [{ range: r, newText: number }], preferred: true }],
      });
    });
  },
};

/** Only info: in production, a moved scene keeps its number, so numbers may go backwards on purpose. */
export const sceneNumberOrder: LintRule = {
  id: 'scene-number-order',
  defaultSeverity: 'info',
  fixable: false,
  description: { en: 'Scene numbers that go backwards.', fr: 'Numéros de scène qui reculent.' },
  texts: {
    order: {
      en: 'Scene number {number} comes after {previous}: numbers go backwards.',
      fr: 'Le numéro de scène {number} vient après {previous} : les numéros reculent.',
    },
  },
  check(ctx, report) {
    let previous: string | null = null;
    const seen = new Set<string>();
    for (const h of headings(ctx.script.elements)) {
      if (!h.sceneNumber) continue;
      const n = h.sceneNumber.text;
      // A number used twice is reported once, as such.
      if (seen.has(n.toUpperCase())) continue;
      seen.add(n.toUpperCase());
      if (previous !== null && compareSceneNumbers(n, previous) < 0) report({ range: h.sceneNumber.range, message: 'order', data: { number: n, previous } });
      previous = n;
    }
  },
};

export const sceneNumberPartial: LintRule = {
  id: 'scene-number-partial',
  defaultSeverity: 'info',
  description: {
    en: 'Some scenes are numbered and others are not.',
    fr: "Certaines scènes sont numérotées et d'autres non.",
  },
  texts: {
    missing: { en: 'This scene has no number, while others do.', fr: "Cette scène n'a pas de numéro alors que d'autres en ont." },
    number: { en: 'Number this scene {number}', fr: 'Numéroter cette scène {number}' },
  },
  check(ctx, report) {
    const all = headings(ctx.script.elements);
    if (!all.some((h) => h.sceneNumber) || all.every((h) => h.sceneNumber)) return;
    const suggested = suggestedSceneNumbers(ctx.script);
    all.forEach((h, i) => {
      if (h.sceneNumber) return;
      const at = numberInsertion(h);
      const number = suggested[i]!;
      report({
        range: h.range,
        message: 'missing',
        fixes: at === null ? [] : [{ title: 'number', data: { number }, edits: [{ range: ctx.range(at, at), newText: ` #${number}#` }], preferred: true }],
      });
    });
  },
};

export const headingRules: LintRule[] = [
  sceneHeadingSpacing,
  sceneHeadingTypo,
  sceneHeadingPrefix,
  sceneHeadingSeparator,
  sceneHeadingCase,
  sceneHeadingTime,
  sceneHeadingPlaceVariant,
  emptyScene,
  sceneNumberDuplicate,
  sceneNumberOrder,
  sceneNumberPartial,
];
