/**
 * Local switches written as boneyard, so they never print and never reach exports:
 *   /* lint-ignore rule-a, rule-b *\/   the element it sits on, or the next one
 *   /* lint-disable rule *\/ … /* lint-enable rule *\/   a stretch of the script
 * Without rule names, they apply to every rule.
 */

import type { Element } from '../ast';
import type { LintContext } from './context';

export interface Suppression {
  /** Rule ids, or null for every rule. */
  readonly rules: ReadonlySet<string> | null;
  readonly fromLine: number;
  readonly toLine: number;
}

export interface DirectiveProblem {
  readonly name: string;
  readonly startOffset: number;
  readonly endOffset: number;
}

const DIRECTIVE = /^\s*lint-(ignore|disable|enable)\b([\s\S]*)$/;

function elementLines(el: Element): [number, number] {
  return [el.range.start.line, el.range.end.line];
}

export function readDirectives(ctx: LintContext, knownRules: ReadonlySet<string>): { suppressions: Suppression[]; unknown: DirectiveProblem[] } {
  const suppressions: Suppression[] = [];
  const unknown: DirectiveProblem[] = [];
  const open = new Map<string, number>(); // rule id ('*' = all) → first line
  const lastLine = ctx.lines.length - 1;

  for (const b of ctx.script.boneyards) {
    const m = DIRECTIVE.exec(b.text);
    if (!m) continue;
    const kind = m[1];
    const names = (m[2] ?? '').split(/[\s,]+/).filter(Boolean);
    const textStart = b.range.start.offset + 2;
    for (const name of names) {
      if (!knownRules.has(name)) {
        const at = b.text.indexOf(name);
        unknown.push({ name, startOffset: textStart + at, endOffset: textStart + at + name.length });
      }
    }
    const rules = names.length > 0 ? new Set(names) : null;
    const line = b.range.start.line;

    if (kind === 'ignore') {
      const sameLine = ctx.elementOfLine[b.range.end.line];
      const lineText = ctx.lines[b.range.end.line];
      const hasOtherText =
        lineText !== undefined &&
        [...lineText.text].some((ch, i) => !/\s/.test(ch) && !ctx.inBoneyard(lineText.start + i));
      if (hasOtherText && !sameLine) {
        // At the end of a line outside the body (title page): that line only.
        suppressions.push({ rules, fromLine: b.range.end.line, toLine: b.range.end.line });
        continue;
      }
      let target: Element | null = hasOtherText && sameLine ? sameLine : null;
      if (!target) {
        target = ctx.script.elements.find((el) => el.range.start.offset >= b.range.end.offset) ?? null;
      }
      if (target) {
        const [fromLine, toLine] = elementLines(target);
        suppressions.push({ rules, fromLine, toLine });
      }
    } else if (kind === 'disable') {
      for (const r of rules ?? ['*']) if (!open.has(r)) open.set(r, line);
    } else {
      for (const r of rules ?? [...open.keys()]) {
        const from = open.get(r);
        if (from === undefined) continue;
        suppressions.push({ rules: r === '*' ? null : new Set([r]), fromLine: from, toLine: line });
        open.delete(r);
      }
    }
  }
  for (const [r, from] of open) suppressions.push({ rules: r === '*' ? null : new Set([r]), fromLine: from, toLine: lastLine });
  return { suppressions, unknown };
}

export function isSuppressed(suppressions: readonly Suppression[], ruleId: string, line: number): boolean {
  return suppressions.some((s) => line >= s.fromLine && line <= s.toLine && (s.rules === null || s.rules.has(ruleId)));
}
