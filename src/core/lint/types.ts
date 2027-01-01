/**
 * Linter types. The linter reports places where Fountain's reading probably
 * differs from what the writer meant, plus typographic traps for other software.
 */

import type { Range, Script } from '../ast';
import type { LintContext } from './context';

export type Severity = 'error' | 'warning' | 'info';
export type SeveritySetting = Severity | 'off';
export type Locale = 'en' | 'fr';

/** A text in both interface languages. */
export interface Text2 {
  readonly en: string;
  readonly fr: string;
}

export interface TextEdit {
  readonly range: Range;
  readonly newText: string;
}

export interface Fix {
  readonly title: string;
  readonly edits: readonly TextEdit[];
  /** The fix to apply first when several are offered. */
  readonly preferred?: boolean;
}

export interface LintDiagnostic {
  readonly ruleId: string;
  readonly severity: Severity;
  readonly range: Range;
  readonly message: string;
  readonly fixes: readonly Fix[];
}

/** What a rule reports; texts are looked up by key and formatted by the engine. */
export interface Report {
  readonly range: Range;
  readonly message: string;
  readonly data?: Readonly<Record<string, string | number>>;
  readonly fixes?: readonly { readonly title: string; readonly data?: Readonly<Record<string, string | number>>; readonly edits: readonly TextEdit[]; readonly preferred?: boolean }[];
}

export interface LintRule {
  readonly id: string;
  readonly defaultSeverity: SeveritySetting;
  /** One sentence for settings and documentation. */
  readonly description: Text2;
  /** Message and fix texts, by key. Placeholders: {name}. */
  readonly texts: Readonly<Record<string, Text2>>;
  /** Whether "ignore here" makes sense (not for rules about blank lines). */
  readonly ignorable?: boolean;
  /** Whether the rule offers a quick fix (default: yes). */
  readonly fixable?: boolean;
  /**
   * The preferred fix is certain: it cannot go against what the writer meant (an
   * invisible or misleading character, spaces with no effect). Such fixes can be
   * applied all at once, when the writer asks for it ("Fix obvious problems").
   */
  readonly obviousFix?: boolean;
  check(ctx: LintContext, report: (r: Report) => void): void;
}

export interface LintConfig {
  /** Severity overrides by rule id. */
  readonly rules: Readonly<Record<string, SeveritySetting>>;
  /** Accepted times of day in scene headings. */
  readonly timesOfDay: readonly string[];
  /** Accepted character extensions (uppercase ones are checked). */
  readonly characterExtensions: readonly string[];
  /** Lines that are probably meant as transitions although Fountain does not see them as such. */
  readonly transitions: readonly string[];
}

export interface LintInput {
  readonly script: Script;
  readonly source: string;
}
