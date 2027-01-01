import { lint, parse, type LintDiagnostic, type LintOptions, type TextEdit } from '../../../src/core';

export function diagnostics(src: string, rule?: string, options: LintOptions = {}): LintDiagnostic[] {
  const all = lint(parse(src), src, { throwOnRuleError: true, ...options });
  return rule ? all.filter((d) => d.ruleId === rule) : all;
}

/** "line:start-end" (zero-based line, character range) of each diagnostic of a rule. */
export function at(src: string, rule: string, options: LintOptions = {}): string[] {
  return diagnostics(src, rule, options).map((d) => {
    const { start, end } = d.range;
    return start.line === end.line ? `${start.line}:${start.character}-${end.character}` : `${start.line}:${start.character}-${end.line}:${end.character}`;
  });
}

/**
 * Applies edits as VS Code does: all against the original text, in order of start then end,
 * edits at the same place in the order given (an insertion before a replacement there).
 */
export function applyEdits(src: string, edits: readonly TextEdit[]): string {
  const sorted = edits
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.range.start.offset - b.e.range.start.offset || a.e.range.end.offset - b.e.range.end.offset || a.i - b.i)
    .map((x) => x.e);
  let out = '';
  let last = 0;
  for (const e of sorted) {
    if (e.range.start.offset < last) throw new Error('overlapping edits');
    out += src.slice(last, e.range.start.offset) + e.newText;
    last = e.range.end.offset;
  }
  return out + src.slice(last);
}

/** Applies fix `fixIndex` of diagnostic `index` of a rule. */
export function fixed(src: string, rule: string, index = 0, fixIndex = 0, options: LintOptions = {}): string {
  const d = diagnostics(src, rule, options)[index];
  if (!d) throw new Error(`no ${rule} diagnostic #${index}`);
  const f = d.fixes[fixIndex];
  if (!f) throw new Error(`no fix #${fixIndex} for ${rule}`);
  return applyEdits(src, f.edits);
}

export function messages(src: string, rule: string, locale: 'en' | 'fr' = 'en'): string[] {
  return diagnostics(src, rule, { locale }).map((d) => d.message);
}
