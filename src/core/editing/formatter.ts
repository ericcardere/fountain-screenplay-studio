/**
 * The cautious formatter: tidies the text of a script (blank lines, spaces, line endings,
 * scene headings…) without changing the script. It runs only when the writer asks for it.
 *
 * Each rule proposes changes; before one is kept, two checks compare the text before and
 * after it:
 *
 * - **same script**: the parsed script holds the same elements, in the same order, with the
 *   same words (spaces aside, and what the rule changes on purpose: the case of a scene
 *   heading, the typography of a rule that changes it);
 * - **same pages**: the layout gives the same pages, row for row and style for style, on A4
 *   and on US Letter (a rule that changes the printed text on purpose skips this one).
 *
 * All the changes of a rule are tried together; when the checks fail, they are split in
 * halves until the faulty ones are found. Those are left out and reported, the others kept.
 * The edits returned are against the original text, so an editor applies them in one step.
 */

import type { DialogueBlock, Inline, Script, SceneHeading, Text } from '../ast';
import { layout } from '../layout';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutOptions, type LayoutResult } from '../layout/types';
import { DEFAULT_LINT_CONFIG, lint, RULES } from '../lint/engine';
import { LintContext } from '../lint/context';
import { applyToPieces, applyToText, conflict, editsFromPieces, preferredEdits, type OffsetEdit, type Piece } from '../lint/obvious';
import type { LintConfig, SeveritySetting, Text2 } from '../lint/types';
import { parse } from '../parser/parse';
import { normalizeWord } from '../lint/text';
import { badTimeSeparator } from './timesOfDay';

export interface FormatRule {
  readonly id: string;
  /** A few words, to list what was tidied ("blank lines"). */
  readonly label: Text2;
  /** One sentence for settings and documentation. */
  readonly description: Text2;
  /** Applied unless the settings say otherwise. */
  readonly defaultOn: boolean;
  /** Changes the printed text on purpose (typography): the pages are not compared. */
  readonly changesPrint?: boolean;
  /** The changes to make in `text`, each a group of edits against it. */
  changes(text: string, script: Script, config: Partial<LintConfig>): OffsetEdit[][];
}

export interface FormatScriptOptions {
  /** Rules turned on or off, by id; the others follow `defaultOn`. */
  readonly rules?: Readonly<Record<string, boolean>>;
  /** Layout settings of the writer (bold headings, labels): the pages are compared with them. */
  readonly layout?: Partial<LayoutOptions>;
  /** Linter settings (lists of times of day, extensions…) for the rules that reuse its fixes. */
  readonly lint?: Partial<LintConfig>;
  /** The rules to use (tests); by default FORMAT_RULES. */
  readonly ruleSet?: readonly FormatRule[];
}

/** A change left out because a check failed. */
export interface DroppedChange {
  readonly rule: string;
  /** Line in the original text (from 0). */
  readonly line: number;
  readonly reason: 'script' | 'pages';
}

export interface FormatScriptResult {
  /** Sorted, non-overlapping, against the original text. Empty when there is nothing to tidy. */
  readonly edits: readonly OffsetEdit[];
  /** The text once tidied. */
  readonly text: string;
  /** Changes kept, by rule, in the order of the rules. */
  readonly applied: readonly { readonly rule: string; readonly count: number }[];
  readonly dropped: readonly DroppedChange[];
}

// ---------------------------------------------------------------------------
// Rules that reuse the fixes of the linter

/** Every lint rule off but these, at warning: the linter then runs only them. */
function onlyRules(ids: readonly string[], config: Partial<LintConfig>): Partial<LintConfig> {
  const rules: Record<string, SeveritySetting> = {};
  for (const r of RULES) rules[r.id] = ids.includes(r.id) ? 'warning' : 'off';
  return { ...config, rules };
}

/**
 * A rule made of the preferred fixes of lint rules. A line where the writer silenced a rule
 * (`/* lint-ignore … *\/`) is left alone, as the linter leaves it.
 */
function fromLint(ids: readonly string[]): FormatRule['changes'] {
  return (text, script, config) =>
    lint(script, text, { config: onlyRules(ids, config) })
      .filter((d) => ids.includes(d.ruleId))
      .map(preferredEdits)
      .filter((g) => g.length > 0);
}

export const FORMAT_RULES: readonly FormatRule[] = [
  {
    id: 'line-endings',
    label: { en: 'line endings', fr: 'fins de ligne' },
    description: { en: 'One kind of line ending in the whole file.', fr: 'Un seul type de fin de ligne dans tout le fichier.' },
    defaultOn: true,
    // The linter only reports the first odd line: every line ending unlike most becomes like them.
    changes: (text) => {
      const ends = [...text.matchAll(/\r\n|\r|\n/g)];
      const counts = new Map<string, number>();
      for (const m of ends) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
      if (counts.size < 2) return [];
      const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
      return ends.filter((m) => m[0] !== main).map((m) => [{ start: m.index, end: m.index + m[0].length, newText: main }]);
    },
  },
  {
    id: 'trailing-spaces',
    label: { en: 'spaces at the end of lines', fr: 'espaces en fin de ligne' },
    description: {
      en: 'No spaces at the end of lines, nor lines of spaces alone (a line of exactly two spaces, which keeps a speech together, stays).',
      fr: 'Pas d’espaces en fin de ligne, ni de lignes faites d’espaces (une ligne de deux espaces exactement, qui garde une réplique d’un seul tenant, reste).',
    },
    defaultOn: true,
    changes: fromLint(['trailing-whitespace', 'whitespace-only-line']),
  },
  {
    id: 'blank-lines',
    label: { en: 'blank lines', fr: 'lignes vides' },
    description: {
      en: 'A single blank line between elements, where more do not print (several blank lines inside action leave room on the page and stay).',
      fr: 'Une seule ligne vide entre les éléments, là où davantage ne s’imprime pas (plusieurs lignes vides dans l’action laissent de la place sur la page et restent).',
    },
    defaultOn: true,
    changes: (text, script, config) => {
      // Between two action paragraphs, blank lines print (layout/blocks.ts): not proposed.
      const printed = script.elements.filter((e) => e.kind !== 'section' && e.kind !== 'synopsis' && e.kind !== 'noteBlock' && e.kind !== 'pageBreak');
      const kindAround = (line: number): [string | undefined, string | undefined] => [
        printed.filter((e) => e.range.end.line < line).at(-1)?.kind,
        printed.find((e) => e.range.start.line > line)?.kind,
      ];
      const lineOf = (offset: number): number => lineAt(text, offset);
      return fromLint(['consecutive-blank-lines'])(text, script, config).filter((g) => {
        const [before, after] = kindAround(lineOf(g[0]!.start));
        return !(before === 'action' && after === 'action');
      });
    },
  },
  {
    id: 'file-edges',
    label: { en: 'start and end of the file', fr: 'début et fin du fichier' },
    description: {
      en: 'No blank lines at the start of the file, and a single line break at its end.',
      fr: 'Pas de lignes vides au début du fichier, et un seul saut de ligne à la fin.',
    },
    defaultOn: true,
    changes: (text) => {
      const out: OffsetEdit[][] = [];
      const start = /^(?:\r\n|\r|\n)+/.exec(text);
      if (start) out.push([{ start: 0, end: start[0].length, newText: '' }]);
      const end = /(?:\r\n|\r|\n)+$/.exec(text);
      const breaks = end?.[0].match(/\r\n|\r|\n/g) ?? [];
      if (end && breaks.length > 1 && end.index >= (start?.[0].length ?? 0)) out.push([{ start: end.index, end: text.length, newText: breaks[0]! }]);
      return out;
    },
  },
  {
    id: 'scene-heading-case',
    label: { en: 'scene headings in capitals', fr: 'en-têtes en capitales' },
    description: { en: 'Scene headings in capitals (they print in capitals anyway).', fr: 'Les en-têtes de scène en capitales (ils s’impriment de toute façon en capitales).' },
    defaultOn: true,
    // The words of the heading only: not its notes, nor its scene number.
    changes: (text, script) =>
      headingTexts(script).flatMap((t) => {
        const typed = text.slice(t.range.start.offset, t.range.end.offset);
        const upper = typed.toUpperCase();
        return upper === typed ? [] : [[{ start: t.range.start.offset, end: t.range.end.offset, newText: upper }]];
      }),
  },
  {
    id: 'scene-heading-spaces',
    label: { en: 'spaces in scene headings', fr: 'espaces des en-têtes' },
    description: {
      en: 'One space between the words of a scene heading, and around the dash before its time of day ("INT.  HOUSE -DAY" becomes "INT. HOUSE - DAY"). Changes the printed heading slightly.',
      fr: 'Une seule espace entre les mots d’un en-tête de scène, et autour du tiret avant le moment de la journée (« INT.  MAISON -JOUR » devient « INT. MAISON - JOUR »). Change un peu l’en-tête imprimé.',
    },
    defaultOn: true,
    changesPrint: true,
    changes: (text, script, config) => {
      const out: OffsetEdit[][] = [];
      for (const t of headingTexts(script)) {
        const typed = text.slice(t.range.start.offset, t.range.end.offset);
        for (const m of typed.matchAll(/ {2,}|\t[ \t]*/g)) out.push([{ start: t.range.start.offset + m.index, end: t.range.start.offset + m.index + m[0].length, newText: ' ' }]);
      }
      const times = new Set((config.timesOfDay ?? DEFAULT_LINT_CONFIG.timesOfDay).map(normalizeWord));
      for (const el of script.elements) {
        if (el.kind !== 'sceneHeading') continue;
        const bad = badTimeSeparator(el, times);
        // A dash, kept as typed; a comma or a period is a matter for the writer.
        if (bad && /^[-\u2013\u2014]$/u.test(bad.mark)) out.push([{ start: bad.start, end: bad.end, newText: ` ${bad.mark} ` }]);
      }
      return out;
    },
  },
  {
    id: 'ellipsis',
    label: { en: 'three periods', fr: 'trois points' },
    description: { en: 'Three periods "..." instead of the single character "\u2026".', fr: 'Trois points « ... » au lieu du caractère unique « \u2026 ».' },
    defaultOn: true,
    changesPrint: true,
    changes: fromLint(['ellipsis-character']),
  },
  {
    id: 'no-break-space',
    label: { en: 'no-break spaces', fr: 'espaces insécables' },
    description: {
      en: 'A normal no-break space instead of a narrow one (French typography before ; ! ? :).',
      fr: 'Une espace insécable normale au lieu d’une espace fine (typographie française avant ; ! ? :).',
    },
    defaultOn: true,
    // The linter's fix puts an ordinary space; a no-break space keeps the sign on its line.
    changes: (text, script, config) => {
      const ctx = new LintContext(script, text, { ...DEFAULT_LINT_CONFIG, ...config });
      const out: OffsetEdit[][] = [];
      for (let i = text.indexOf('\u202f'); i >= 0; i = text.indexOf('\u202f', i + 1)) {
        if (ctx.isScriptText(i)) out.push([{ start: i, end: i + 1, newText: '\u00a0' }]);
      }
      return out;
    },
  },
];

/** The text nodes of every scene heading (not its notes, nor its scene number). */
function headingTexts(script: Script): Text[] {
  const out: Text[] = [];
  const visit = (nodes: readonly Inline[]): void => {
    for (const n of nodes) {
      if (n.kind === 'text') out.push(n);
      else if (n.kind === 'emphasis') visit(n.children);
    }
  };
  for (const el of script.elements) if (el.kind === 'sceneHeading') visit((el as SceneHeading).content);
  return out;
}

// ---------------------------------------------------------------------------
// Checks

const NARROW_NBSP = /\u202f/g;

/** A text as the checks compare it: spaces aside, the typography the rules change made one. */
function normal(s: string): string {
  return s
    .replace(/\u2026/g, '...')
    .replace(NARROW_NBSP, '\u00a0')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

function inlineSig(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.kind) {
        case 'text':
          return n.value;
        case 'lineBreak':
          return '\n';
        case 'note':
          return `[[${normal(n.text)}]]`;
        case 'emphasis':
          return `<${n.style}>${inlineSig(n.children)}</${n.style}>`;
      }
    })
    .join('');
}

/** What the script holds, without places in the text: two texts of the same script give the same. */
export function scriptSignature(script: Script): string {
  const out: string[] = [];
  for (const e of script.titlePage?.entries ?? []) out.push(`title ${normal(e.key.text).toLowerCase()}: ${e.values.map((v) => normal(inlineSig(v))).join(' / ')}`);
  const block = (kind: string, b: DialogueBlock): void => {
    const c = b.character;
    out.push(`${kind} ${normal([c.name.text, ...c.extensions.map((x) => x.text)].join(' '))}${c.dualMarker ? ' ^' : ''}`);
    for (const child of b.children) out.push(`  ${child.kind} ${normal(inlineSig(child.content))}`);
  };
  for (const el of script.elements) {
    switch (el.kind) {
      case 'sceneHeading':
        // Headings print in capitals: their case is not part of the script; nor are the spaces around a dash.
        out.push(`sceneHeading ${normal(inlineSig(el.content)).toUpperCase().replace(/\s*([-\u2013\u2014])\s*/gu, '$1')} #${el.sceneNumber?.text ?? ''}#${el.forceMarker ? ' forced' : ''}`);
        break;
      case 'action':
      case 'transition':
        out.push(`${el.kind}${el.forceMarker ? ' forced' : ''} ${normal(inlineSig(el.content))}`);
        break;
      case 'centered':
      case 'lyrics':
      case 'synopsis':
        out.push(`${el.kind} ${normal(inlineSig(el.content))}`);
        break;
      case 'section':
        out.push(`section ${el.depth} ${normal(el.title.text)}`);
        break;
      case 'noteBlock':
        out.push(`notes ${el.notes.map((n) => normal(n.text)).join(' | ')}`);
        break;
      case 'pageBreak':
        out.push('pageBreak');
        break;
      case 'dialogueBlock':
        block('speech', el);
        break;
      case 'dualDialogue':
        block('dual left', el.left);
        block('dual right', el.right);
        break;
    }
  }
  for (const b of script.boneyards) out.push(`boneyard ${normal(b.text)}`);
  return out.join('\n');
}

/** The pages, row for row: what each item prints, where, in which style; and the annotations. */
export function pagesSignature(r: LayoutResult): string {
  const out: string[] = [];
  for (const p of r.pages) {
    out.push(`== ${p.kind} ${p.number ?? ''}`);
    for (const e of p.entries) {
      if (e.type === 'annotation') {
        out.push(`» ${e.annotation.kind} ${normal(e.annotation.text)}`);
        continue;
      }
      out.push(
        e.row.items
          .map(
            (it) =>
              `${it.kind}@${it.col}:` +
              it.runs.map((r) => (r.note !== undefined ? '[[]]' : `${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${r.underline ? 'u' : ''}{${r.text.replace(NARROW_NBSP, '\u00a0')}}`)).join(''),
          )
          .join(' | '),
      );
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// The formatter

const MAX_PASSES = 10;

/** Where an offset of the current text was in the original text. */
function originalOffset(pieces: readonly Piece[], pos: number): number {
  let at = 0;
  let lastEnd = 0;
  for (const p of pieces) {
    const length = 'text' in p ? p.text.length : p.to - p.from;
    if (pos < at + length || (pos === at + length && !('text' in p))) return 'text' in p ? lastEnd : p.from + (pos - at);
    if (!('text' in p)) lastEnd = p.to;
    at += length;
  }
  return lastEnd;
}

const lineAt = (text: string, offset: number): number => {
  let n = 0;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

/** Groups that do not overlap one another, in order of the text. */
function separate(groups: readonly OffsetEdit[][]): OffsetEdit[][] {
  const chosen: OffsetEdit[][] = [];
  const taken: OffsetEdit[] = [];
  for (const g of groups) {
    if (g.some((e) => taken.some((t) => conflict(e, t)))) continue; // next pass
    chosen.push(g);
    taken.push(...g);
  }
  return chosen;
}

const sorted = (groups: readonly OffsetEdit[][]): OffsetEdit[] => groups.flat().sort((a, b) => a.start - b.start || a.end - b.end);

export function formatScript(source: string, options: FormatScriptOptions = {}): FormatScriptResult {
  const layoutOptions: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...options.layout };
  const config = options.lint ?? {};
  const rules = (options.ruleSet ?? FORMAT_RULES).filter((r) => options.rules?.[r.id] ?? r.defaultOn);

  let text = source;
  let pieces: Piece[] = [{ from: 0, to: source.length }];
  const applied: { rule: string; count: number }[] = [];
  const dropped: DroppedChange[] = [];
  const droppedAt = new Set<string>();

  const signatures = (t: string): { script: Script; sig: string; pages: () => string } => {
    const script = parse(t);
    let pages: string | null = null;
    return {
      script,
      sig: scriptSignature(script),
      pages: () => (pages ??= (['a4', 'letter'] as const).map((paper) => pagesSignature(layout(script, { ...layoutOptions, paper }))).join('\n')),
    };
  };

  for (const rule of rules) {
    let count = 0;
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const base = signatures(text);
      // A change refused once is not tried again.
      const groups = separate(rule.changes(text, base.script, config).filter((g) => !droppedAt.has(`${rule.id}:${originalOffset(pieces, g[0]!.start)}`)));
      if (!groups.length) break;

      /** Why these changes cannot be kept together, or null when they can. */
      const failure = (candidate: readonly OffsetEdit[][]): DroppedChange['reason'] | null => {
        const after = signatures(applyToText(text, sorted(candidate)));
        if (after.sig !== base.sig) return 'script';
        if (!rule.changesPrint && after.pages() !== base.pages()) return 'pages';
        return null;
      };
      const kept: OffsetEdit[][] = [];
      const left: { group: OffsetEdit[]; reason: DroppedChange['reason'] }[] = [];
      const tryGroups = (gs: OffsetEdit[][]): void => {
        const reason = failure([...kept, ...gs]);
        if (reason === null) kept.push(...gs);
        else if (gs.length === 1) left.push({ group: gs[0]!, reason });
        else {
          const half = Math.ceil(gs.length / 2);
          tryGroups(gs.slice(0, half));
          tryGroups(gs.slice(half));
        }
      };
      tryGroups(groups);

      for (const { group, reason } of left) {
        const at = originalOffset(pieces, group[0]!.start);
        const key = `${rule.id}:${at}`;
        if (droppedAt.has(key)) continue;
        droppedAt.add(key);
        dropped.push({ rule: rule.id, line: lineAt(source, at), reason });
      }
      if (!kept.length) break;
      const edits = sorted(kept);
      pieces = applyToPieces(pieces, edits);
      text = applyToText(text, edits);
      count += kept.length;
    }
    if (count) applied.push({ rule: rule.id, count });
  }
  dropped.sort((a, b) => a.line - b.line);
  return { edits: applied.length ? editsFromPieces(pieces, source.length) : [], text, applied, dropped };
}
