import * as vscode from 'vscode';
import { RULES } from '../../core';
import type { DocumentCache } from '../documentCache';
import { FIX_OBVIOUS_COMMAND } from './fixObvious';
import { DIAGNOSTIC_SOURCE, toVsRange, type LintManager } from './lintManager';

export const DISABLE_RULE_COMMAND = 'fountainScreenplayStudio.lint.disableRule';

const ignorable = new Map(RULES.map((r) => [r.id, r.ignorable !== false]));
const obvious = new Set(RULES.filter((r) => r.obviousFix).map((r) => r.id));

/**
 * Quick fixes from the linter, plus "fix all obvious problems in the file", "ignore
 * here" and "turn off everywhere". Every one of them is applied only when chosen.
 */
export class LintCodeActionProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  constructor(
    private readonly lint: LintManager,
    private readonly cache: DocumentCache,
  ) {}

  provideCodeActions(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    if (context.only && !context.only.intersects(vscode.CodeActionKind.QuickFix)) return [];
    const results = this.lint.resultsFor(document);
    const fixes: vscode.CodeAction[] = [];
    const others: vscode.CodeAction[] = [];
    const seenRules = new Set<string>();
    const obviousHere: vscode.Diagnostic[] = [];
    for (const diag of this.diagnosticsAround(document, range, context)) {
      const ruleId = String(diag.code);
      const match = results.find((r) => r.ruleId === ruleId && toVsRange(r.range).isEqual(diag.range));
      for (const fix of match?.fixes ?? []) {
        const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
        const edit = new vscode.WorkspaceEdit();
        for (const e of fix.edits) edit.replace(document.uri, toVsRange(e.range), e.newText);
        action.edit = edit;
        action.diagnostics = [diag];
        action.isPreferred = fix.preferred === true;
        fixes.push(action);
      }
      if (obvious.has(ruleId) && match?.fixes.length) obviousHere.push(diag);
      if (seenRules.has(ruleId)) continue;
      seenRules.add(ruleId);
      if (ignorable.get(ruleId)) others.push(this.ignoreHere(document, diag, ruleId));
      const off = new vscode.CodeAction(vscode.l10n.t('Turn off this check everywhere ({0})', ruleId), vscode.CodeActionKind.QuickFix);
      off.command = { command: DISABLE_RULE_COMMAND, title: off.title, arguments: [ruleId] };
      off.diagnostics = [diag];
      others.push(off);
    }
    // Worth offering only when the file has other obvious problems than this one.
    if (obviousHere.length > 0 && results.filter((r) => obvious.has(r.ruleId) && r.fixes.length > 0).length > 1) {
      const all = new vscode.CodeAction(vscode.l10n.t('Fix all obvious problems in the file'), vscode.CodeActionKind.QuickFix);
      all.command = { command: FIX_OBVIOUS_COMMAND, title: all.title, arguments: [document.uri] };
      // VS Code moves actions without diagnostics to the end of the list.
      all.diagnostics = obviousHere;
      fixes.push(all);
    }
    return [...fixes, ...others];
  }

  /**
   * The checks under the cursor first, then the others on the same lines. VS Code only passes
   * those that touch the cursor, and many are hard to reach: a "*", a space, an empty line.
   */
  private diagnosticsAround(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.Diagnostic[] {
    const ours = (d: vscode.Diagnostic): boolean => d.source === DIAGNOSTIC_SOURCE;
    const touching = context.diagnostics.filter(ours);
    const same = (a: vscode.Diagnostic, b: vscode.Diagnostic): boolean => a.code === b.code && a.range.isEqual(b.range);
    const onLines = vscode.languages
      .getDiagnostics(document.uri)
      .filter((d) => ours(d) && d.range.start.line <= range.end.line && d.range.end.line >= range.start.line)
      .filter((d) => !touching.some((t) => same(t, d)))
      .sort((a, b) => a.range.start.compareTo(b.range.start));
    return [...touching, ...onLines];
  }

  /** Adds "/* lint-ignore rule *\/" at the end of the first line of the element. */
  private ignoreHere(document: vscode.TextDocument, diag: vscode.Diagnostic, ruleId: string): vscode.CodeAction {
    const script = this.cache.get(document);
    const line = diag.range.start.line;
    const el = script.elements.find((e) => e.range.start.line <= line && line <= e.range.end.line);
    const target = document.lineAt(el ? el.range.start.line : line);
    const action = new vscode.CodeAction(vscode.l10n.t('Ignore this check here ({0})', ruleId), vscode.CodeActionKind.QuickFix);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, target.range.end, `/* lint-ignore ${ruleId} */`);
    action.edit = edit;
    action.diagnostics = [diag];
    return action;
  }
}

export async function disableRule(ruleId: unknown): Promise<void> {
  if (typeof ruleId !== 'string' || !ignorable.has(ruleId)) return;
  const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
  const rules = { ...(config.get<Record<string, string>>('checks.rules') ?? {}), [ruleId]: 'off' };
  await config.update('checks.rules', rules, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(
    vscode.l10n.t('This check is turned off ({0}). You can turn it back on in the settings (Fountain Screenplay Studio › Checks: Rules).', ruleId),
  );
}
