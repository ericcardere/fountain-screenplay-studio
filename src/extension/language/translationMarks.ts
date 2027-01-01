import * as vscode from 'vscode';
import { translatedWords, translationMarks, type Script } from '../../core';
import type { DocumentCache } from '../documentCache';

const DELAY_MS = 100;

/**
 * The translation marks of a script (`[[tr: …]]`, and the opening marks `[[tr]]` of action,
 * centred lines and lyrics), brackets included. A mark may span lines.
 */
export function translationRanges(script: Script): vscode.Range[] {
  return translationMarks(script).map((n) => new vscode.Range(n.range.start.line, n.range.start.character, n.range.end.line, n.range.end.character));
}

/** The words that marks translate outside speeches: what "translation only" replaces. */
export function translatedWordRanges(script: Script): vscode.Range[] {
  return translatedWords(script).map((r) => new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character));
}

/**
 * Shows the translations of a bilingual script in italics and in a colour of their own,
 * so that they are not taken for ordinary notes. A decoration: the grammar cannot know
 * that a note is inside a speech. The colour can be changed in the settings
 * (workbench.colorCustomizations, "fountainScreenplayStudio.translation").
 *
 * Outside a speech a mark translates part of a paragraph: those words get a light tint
 * ("fountainScreenplayStudio.translatedWords"), so that what the version with the translation
 * only takes out is seen at a glance. In a speech a mark translates whole lines: no tint.
 */
export class TranslationMarks implements vscode.Disposable {
  private readonly decoration = vscode.window.createTextEditorDecorationType({
    fontStyle: 'italic',
    color: new vscode.ThemeColor('fountainScreenplayStudio.translation'),
  });
  private readonly words = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('fountainScreenplayStudio.translatedWords'),
    borderRadius: '2px',
  });
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly cache: DocumentCache) {
    this.disposables.push(
      this.decoration,
      this.words,
      vscode.window.onDidChangeVisibleTextEditors(() => this.updateAll()),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document)),
    );
    this.updateAll();
  }

  /** The ranges shown as translations for a document. */
  rangesFor(document: vscode.TextDocument): vscode.Range[] {
    return document.languageId === 'fountain' ? translationRanges(this.cache.get(document)) : [];
  }

  /** The ranges tinted as translated words for a document. */
  wordsFor(document: vscode.TextDocument): vscode.Range[] {
    return document.languageId === 'fountain' ? translatedWordRanges(this.cache.get(document)) : [];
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
    editor.setDecorations(this.words, this.wordsFor(editor.document));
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
