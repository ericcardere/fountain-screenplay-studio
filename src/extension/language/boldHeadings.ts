import * as vscode from 'vscode';
import { highlights, type Script } from '../../core';
import { layoutOptions, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';

const DELAY_MS = 100;

/** Scene headings and their numbers, as found by the parser (single-line, never in boneyard). */
export function headingRanges(script: Script): vscode.Range[] {
  return highlights(script)
    .filter((h) => h.kind === 'sceneHeading' || h.kind === 'sceneNumber')
    .map((h) => new vscode.Range(h.range.start.line, h.range.start.character, h.range.end.line, h.range.end.character));
}

/**
 * Shows scene headings in bold in the editor, like the preview and the exports
 * (setting "Page: Bold Scene Headings"). A decoration, so it works with any theme
 * and leaves the writer's colour settings alone.
 */
export class BoldHeadings implements vscode.Disposable {
  private readonly decoration = vscode.window.createTextEditorDecorationType({ fontWeight: 'bold' });
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly cache: DocumentCache) {
    this.disposables.push(
      this.decoration,
      vscode.window.onDidChangeVisibleTextEditors(() => this.updateAll()),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.page.boldSceneHeadings`)) this.updateAll();
      }),
    );
    this.updateAll();
  }

  /** The ranges shown in bold for a document (none when the setting is off). */
  rangesFor(document: vscode.TextDocument): vscode.Range[] {
    if (document.languageId !== 'fountain' || !layoutOptions().boldSceneHeadings) return [];
    return headingRanges(this.cache.get(document));
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const d of this.disposables) d.dispose();
  }

  private updateAll(): void {
    for (const editor of vscode.window.visibleTextEditors) this.update(editor);
  }

  private update(editor: vscode.TextEditor): void {
    if (editor.document.languageId !== 'fountain') return;
    editor.setDecorations(this.decoration, this.rangesFor(editor.document));
  }

  private schedule(document: vscode.TextDocument): void {
    if (document.languageId !== 'fountain') return;
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        for (const editor of vscode.window.visibleTextEditors) if (editor.document === document) this.update(editor);
      }, DELAY_MS),
    );
  }
}
