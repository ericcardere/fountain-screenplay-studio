/**
 * "Review Scene Headings": the scene headings one by one, each with its formatting problems
 * and their fixes. The problems are those of the heading checks of the linter, run whatever
 * the settings say (the writer asked for the review), plus every time of day that could
 * complete a heading without one. Lines that look like headings but are not read as such
 * (a blank line missing, a typo in INT/EXT) are stops too.
 *
 * Nothing here changes the text on its own: the review offers, the writer picks.
 */

import type { SceneHeading, Script } from '../ast';
import { DEFAULT_LINT_CONFIG, lint, RULES } from '../lint/engine';
import { applyToText, fixInPasses, preferredEdits, type ObviousFixes, type OffsetEdit } from '../lint/obvious';
import type { LintConfig, LintDiagnostic, Locale, SeveritySetting } from '../lint/types';
import { parse } from '../parser/parse';
import { missingTimesOfDay, type MissingTime, type TimeSuggestion } from './timesOfDay';

/** What a problem is about, in the order a stop shows them. */
export type HeadingProblemKind = 'typo' | 'blankLines' | 'prefix' | 'capitals' | 'separator' | 'time' | 'place' | 'number';

/** The checks the review runs, and what each one is about. */
export const HEADING_REVIEW_RULES: Readonly<Record<string, HeadingProblemKind>> = {
  'scene-heading-typo': 'typo',
  'scene-heading-spacing': 'blankLines',
  'scene-heading-prefix': 'prefix',
  'scene-heading-case': 'capitals',
  'scene-heading-separator': 'separator',
  'scene-heading-time': 'time',
  'scene-heading-place-variant': 'place',
  'scene-number-duplicate': 'number',
  'scene-number-partial': 'number',
};

const KIND_ORDER: readonly HeadingProblemKind[] = ['typo', 'blankLines', 'prefix', 'capitals', 'separator', 'time', 'place', 'number'];

/**
 * Checks whose preferred fix is certain enough to go into "fix everything" and to be done in
 * every heading at once. Not the time of day (a guess), the place (which spelling is right?) nor
 * a typo in INT/EXT (which prefix was meant?): those the writer picks.
 */
const CERTAIN = new Set(['scene-heading-spacing', 'scene-heading-prefix', 'scene-heading-case', 'scene-heading-separator', 'scene-number-duplicate', 'scene-number-partial']);

export const canFixEverywhere = (ruleId: string): boolean => CERTAIN.has(ruleId);

export interface HeadingFix {
  /** In the interface language ("Write "INT.""); for a time of day, the time itself. */
  readonly title: string;
  /** Against the text the review was made from. */
  readonly edits: readonly OffsetEdit[];
  readonly preferred: boolean;
  /** The line once fixed, when the fix changes only that line. */
  readonly result?: string;
  /** For a time of day: why it is offered. */
  readonly suggestion?: TimeSuggestion;
}

export interface HeadingProblem {
  readonly ruleId: string;
  readonly kind: HeadingProblemKind;
  readonly message: string;
  readonly fixes: readonly HeadingFix[];
  /** Its preferred fix goes into "fix everything". */
  readonly certain: boolean;
  /** For a missing time of day: where it goes and what is offered. */
  readonly time?: MissingTime;
}

export interface HeadingStop {
  /** Position among all the stops, from 0. Fixing a stop does not change it. */
  readonly ordinal: number;
  /** Zero-based line. */
  readonly line: number;
  /** Position among the scene headings, from 1; null for a line not read as a heading. */
  readonly scene: number | null;
  /** The line as written, without the spaces around. */
  readonly text: string;
  readonly problems: readonly HeadingProblem[];
}

export interface HeadingReviewOptions {
  /** The linter settings (times of day, severities). Checks turned off still run. */
  readonly config?: Partial<LintConfig>;
  readonly locale?: Locale;
  /** Times of day offered after those of the script. */
  readonly offeredTimes?: readonly string[];
}

/** The settings with every check of the review on, and every other one off (faster). */
function reviewConfig(config: Partial<LintConfig> = {}): Partial<LintConfig> {
  const rules: Record<string, SeveritySetting> = {};
  for (const rule of RULES) {
    const own = config.rules?.[rule.id] ?? rule.defaultSeverity;
    rules[rule.id] = rule.id in HEADING_REVIEW_RULES ? (own === 'off' ? 'info' : own) : 'off';
  }
  return { ...config, rules };
}

interface Line {
  readonly start: number;
  readonly end: number;
}

function lineAt(source: string, offset: number): Line {
  let start = offset;
  while (start > 0 && source[start - 1] !== '\n' && source[start - 1] !== '\r') start--;
  let end = offset;
  while (end < source.length && source[end] !== '\n' && source[end] !== '\r') end++;
  return { start, end };
}

/** The line once the edits are made, when they all fall inside it. */
function fixedLine(source: string, line: Line, edits: readonly OffsetEdit[]): string | undefined {
  if (edits.length === 0 || edits.some((e) => e.start < line.start || e.end > line.end || /[\r\n]/.test(e.newText))) return undefined;
  const shifted = edits.map((e) => ({ start: e.start - line.start, end: e.end - line.start, newText: e.newText })).sort((a, b) => a.start - b.start);
  return applyToText(source.slice(line.start, line.end), shifted).trim();
}

const offsetEdits = (d: LintDiagnostic['fixes'][number]): OffsetEdit[] =>
  d.edits.map((e) => ({ start: e.range.start.offset, end: e.range.end.offset, newText: e.newText }));

export function reviewHeadings(source: string, options: HeadingReviewOptions = {}, script: Script = parse(source)): HeadingStop[] {
  const config = reviewConfig(options.config);
  const diagnostics = lint(script, source, { config, locale: options.locale ?? 'en' }).filter((d) => d.ruleId in HEADING_REVIEW_RULES);
  const headings = script.elements.filter((e): e is SceneHeading => e.kind === 'sceneHeading');
  const times = new Map(missingTimesOfDay(script, config.timesOfDay ?? DEFAULT_LINT_CONFIG.timesOfDay, options.offeredTimes ?? []).map((m) => [m.line, m]));

  // The stops: every heading, and every line that looks like one.
  type Draft = { line: number; lastLine: number; scene: number | null; offset: number; diagnostics: LintDiagnostic[] };
  const drafts: Draft[] = headings.map((h, i) => ({ line: h.range.start.line, lastLine: h.range.end.line, scene: i + 1, offset: h.range.start.offset, diagnostics: [] }));
  // Lines not read as headings: a blank line missing, or a typo (never both on one line).
  const notRead = (d: LintDiagnostic): boolean => d.ruleId === 'scene-heading-spacing' || d.ruleId === 'scene-heading-typo';
  for (const d of diagnostics) {
    if (notRead(d)) drafts.push({ line: d.range.start.line, lastLine: d.range.start.line, scene: null, offset: d.range.start.offset, diagnostics: [d] });
  }
  drafts.sort((a, b) => a.line - b.line);
  for (const d of diagnostics) {
    if (notRead(d)) continue;
    drafts.find((s) => s.scene !== null && s.line <= d.range.start.line && d.range.start.line <= s.lastLine)?.diagnostics.push(d);
  }

  return drafts.map((draft, ordinal) => {
    const line = lineAt(source, draft.offset);
    const problems = draft.diagnostics.map((d): HeadingProblem => {
      const kind = HEADING_REVIEW_RULES[d.ruleId]!;
      const time = kind === 'time' ? times.get(draft.line) : undefined;
      const fixes: HeadingFix[] = time
        ? time.suggestions.map((s, i) => {
            const edits = [{ start: time.at.offset, end: time.at.offset, newText: time.separator + s.time }];
            return { title: s.time, edits, preferred: i === 0, result: fixedLine(source, line, edits), suggestion: s };
          })
        : d.fixes.map((f) => {
            const edits = offsetEdits(f);
            const result = fixedLine(source, line, edits);
            return { title: f.title, edits, preferred: f.preferred === true, ...(result === undefined ? {} : { result }) };
          });
      return { ruleId: d.ruleId, kind, message: d.message, fixes, certain: CERTAIN.has(d.ruleId) && preferredEdits(d).length > 0, ...(time ? { time } : {}) };
    });
    problems.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
    return { ordinal, line: draft.line, scene: draft.scene, text: source.slice(line.start, line.end).trim(), problems };
  });
}

/** The edits of the preferred fix of each problem, from a fresh review of the text. */
function certainEdits(text: string, options: HeadingReviewOptions, keep: (stop: HeadingStop, problem: HeadingProblem) => boolean): OffsetEdit[][] {
  return reviewHeadings(text, options).flatMap((stop) =>
    stop.problems.filter((p) => p.certain && keep(stop, p)).map((p) => [...(p.fixes.find((f) => f.preferred) ?? p.fixes[0])!.edits]),
  );
}

export interface FixedHeading extends ObviousFixes {
  /** The heading once fixed. */
  readonly heading: string | undefined;
}

/** Makes every certain fix of one stop (a fix can reveal another: done in passes). */
export function fixHeading(source: string, ordinal: number, options: HeadingReviewOptions = {}): FixedHeading {
  const result = fixInPasses(source, (text) => certainEdits(text, options, (stop) => stop.ordinal === ordinal));
  return { ...result, heading: result.count ? reviewHeadings(result.text, options)[ordinal]?.text : undefined };
}

/** Makes the preferred fix of one check in every heading. Only for checks that `canFixEverywhere`. */
export function fixEverywhere(source: string, ruleId: string, options: HeadingReviewOptions = {}): ObviousFixes {
  if (!CERTAIN.has(ruleId)) return { edits: [], count: 0, text: source };
  return fixInPasses(source, (text) => certainEdits(text, options, (_, p) => p.ruleId === ruleId));
}
