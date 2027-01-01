import type { Script } from '../ast';
import { LintContext } from './context';
import { DEFAULT_CHARACTER_EXTENSIONS, DEFAULT_TIMES_OF_DAY, DEFAULT_TRANSITIONS } from './defaults';
import { isSuppressed, readDirectives } from './directives';
import { characterRules } from './rules/characters';
import { headingRules } from './rules/headings';
import { markupRules } from './rules/markup';
import { titlePageRules } from './rules/titlePage';
import { fontMarker } from './rules/fonts';
import { translationMark } from './rules/translations';
import { transitionRules } from './rules/transitions';
import { typographyRules } from './rules/typography';
import { whitespaceRules } from './rules/whitespace';
import { format } from './text';
import type { Fix, LintConfig, LintDiagnostic, LintRule, Locale, Report, Severity } from './types';

/** Reports unknown rule names in lint-ignore / lint-disable / lint-enable comments. */
export const lintDirective: LintRule = {
  id: 'lint-directive',
  defaultSeverity: 'warning',
  ignorable: false,
  fixable: false,
  description: {
    en: 'An unknown rule name in a /* lint-ignore … */, /* lint-disable … */ or /* lint-enable … */ comment.',
    fr: 'Nom de règle inconnu dans un commentaire /* lint-ignore … */, /* lint-disable … */ ou /* lint-enable … */.',
  },
  texts: {
    unknown: { en: 'Unknown rule "{name}".', fr: 'Règle inconnue « {name} ».' },
  },
  check() {
    // Handled by the engine, which knows every rule.
  },
};

/** Rules by theme, in the order of the documentation. */
export const RULE_GROUPS: readonly { readonly title: string; readonly rules: readonly LintRule[] }[] = [
  { title: 'Scene headings and scene numbers', rules: headingRules },
  { title: 'Transitions and centered text', rules: transitionRules },
  { title: 'Characters, parentheticals and dual dialogue', rules: characterRules },
  { title: 'Notes, hidden text, bold, italics and other marks', rules: [...markupRules, fontMarker, translationMark] },
  { title: 'Title page', rules: titlePageRules },
  { title: 'Spaces, tabs and blank lines', rules: whitespaceRules },
  { title: 'Invisible and special characters', rules: typographyRules },
  { title: 'Local switches', rules: [lintDirective] },
];

/** Every rule, in the order of the documentation. */
export const RULES: readonly LintRule[] = RULE_GROUPS.flatMap((g) => g.rules);

export const DEFAULT_LINT_CONFIG: LintConfig = {
  rules: {},
  timesOfDay: DEFAULT_TIMES_OF_DAY,
  characterExtensions: DEFAULT_CHARACTER_EXTENSIONS,
  transitions: DEFAULT_TRANSITIONS,
};

export interface LintOptions {
  readonly config?: Partial<LintConfig>;
  readonly locale?: Locale;
  /** Let a failing rule throw (tests); otherwise the rule is skipped. */
  readonly throwOnRuleError?: boolean;
}

export function lint(script: Script, source: string, options: LintOptions = {}): LintDiagnostic[] {
  const config: LintConfig = { ...DEFAULT_LINT_CONFIG, ...options.config };
  const locale: Locale = options.locale ?? 'en';
  const ctx = new LintContext(script, source, config);
  const known = new Set(RULES.map((r) => r.id));
  const { suppressions, unknown } = readDirectives(ctx, known);
  const out: LintDiagnostic[] = [];

  const severityOf = (rule: LintRule): Severity | null => {
    const s = config.rules[rule.id] ?? rule.defaultSeverity;
    return s === 'off' ? null : s;
  };

  const emit = (rule: LintRule, severity: Severity, r: Report): void => {
    if (rule.ignorable !== false && isSuppressed(suppressions, rule.id, r.range.start.line)) return;
    const text = (key: string): string => rule.texts[key]?.[locale] ?? key;
    const fixes: Fix[] = (r.fixes ?? []).map((f) => ({
      title: format(text(f.title), f.data),
      edits: f.edits,
      ...(f.preferred ? { preferred: true } : {}),
    }));
    out.push({ ruleId: rule.id, severity, range: r.range, message: format(text(r.message), r.data), fixes });
  };

  for (const rule of RULES) {
    const severity = severityOf(rule);
    if (!severity) continue;
    try {
      rule.check(ctx, (r) => emit(rule, severity, r));
    } catch (e) {
      if (options.throwOnRuleError) throw e;
    }
  }

  const directiveSeverity = severityOf(lintDirective);
  if (directiveSeverity) {
    for (const u of unknown) {
      emit(lintDirective, directiveSeverity, { range: ctx.range(u.startOffset, u.endOffset), message: 'unknown', data: { name: u.name } });
    }
  }

  return out.sort(
    (a, b) => a.range.start.offset - b.range.start.offset || a.range.end.offset - b.range.end.offset || a.ruleId.localeCompare(b.ruleId),
  );
}
