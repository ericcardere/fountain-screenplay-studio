import * as vscode from 'vscode';
import { lint, type LintDiagnostic, type Range } from '../../core';
import { lintSettings, locale, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';

const DELAY_MS = 300;

export function toVsRange(r: Range): vscode.Range {
  return new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);
}

const SEVERITY: Record<LintDiagnostic['severity'], vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

export const DIAGNOSTIC_SOURCE = 'Fountain Screenplay Studio';

/** Runs the linter on open Fountain documents (debounced while typing) and publishes diagnostics. */
export class LintManager implements vscode.Disposable {
  private readonly collection = vscode.languages.createDiagnosticCollection('fountainScreenplayStudio');
  private readonly results = new Map<string, { version: number; diagnostics: LintDiagnostic[] }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly cache: DocumentCache) {
    this.disposables.push(
      this.collection,
      vscode.workspace.onDidOpenTextDocument((d) => this.run(d)),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document)),
      vscode.workspace.onDidCloseTextDocument((d) => this.forget(d)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.checks`)) this.runAll();
      }),
    );
    this.runAll();
  }

  /** Latest results for a document, recomputed if it changed since. */
  resultsFor(document: vscode.TextDocument): LintDiagnostic[] {
    const cached = this.results.get(document.uri.toString());
    if (cached && cached.version === document.version) return cached.diagnostics;
    this.run(document);
    return this.results.get(document.uri.toString())?.diagnostics ?? [];
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const d of this.disposables) d.dispose();
  }

  private runAll(): void {
    for (const doc of vscode.workspace.textDocuments) this.run(doc);
  }

  private schedule(document: vscode.TextDocument): void {
    if (document.languageId !== 'fountain') return;
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => this.run(document), DELAY_MS));
  }

  private forget(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    this.results.delete(key);
    this.collection.delete(document.uri);
  }

  private run(document: vscode.TextDocument): void {
    if (document.languageId !== 'fountain') return;
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    const settings = lintSettings();
    if (!settings.enabled) {
      this.results.set(key, { version: document.version, diagnostics: [] });
      this.collection.delete(document.uri);
      return;
    }
    const diagnostics = lint(this.cache.get(document), document.getText(), { config: settings.config, locale: locale() });
    this.results.set(key, { version: document.version, diagnostics });
    this.collection.set(
      document.uri,
      diagnostics.map((d) => {
        const v = new vscode.Diagnostic(toVsRange(d.range), d.message, SEVERITY[d.severity]);
        v.source = DIAGNOSTIC_SOURCE;
        v.code = d.ruleId;
        return v;
      }),
    );
  }
}
