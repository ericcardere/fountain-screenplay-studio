import * as vscode from 'vscode';
import { completions, type SuggestionKind } from '../../core';
import { editorSettings, locale, suggestionLists } from '../config';
import type { DocumentCache } from '../documentCache';

const KINDS: Record<SuggestionKind, vscode.CompletionItemKind> = {
  character: vscode.CompletionItemKind.User,
  extension: vscode.CompletionItemKind.Property,
  prefix: vscode.CompletionItemKind.Keyword,
  location: vscode.CompletionItemKind.Module,
  time: vscode.CompletionItemKind.Constant,
  transition: vscode.CompletionItemKind.Event,
  snippet: vscode.CompletionItemKind.Snippet,
};

/** Characters, places, times, extensions, transitions and snippets (see core/editing/completion.ts). */
export class FountainCompletionProvider implements vscode.CompletionItemProvider {
  static readonly triggerCharacters = [' ', '(', '-'];

  constructor(private readonly cache: DocumentCache) {}

  provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] {
    if (!editorSettings().completion) return [];
    const line = document.lineAt(position.line);
    let atDocumentStart = true;
    for (let l = 0; l < position.line && atDocumentStart; l++) atDocumentStart = document.lineAt(l).isEmptyOrWhitespace;
    const before = line.text.slice(0, position.character);
    const suggestions = completions(
      this.cache.get(document),
      {
        lineText: line.text,
        line: position.line,
        character: position.character,
        previousLineBlank: position.line === 0 || document.lineAt(position.line - 1).isEmptyOrWhitespace,
        atDocumentStart,
        // Nothing typed yet: completion was asked for with Ctrl+Space.
        explicit: before.trim() === '',
      },
      suggestionLists(),
      locale(),
    );
    return suggestions.map((s) => {
      const item = new vscode.CompletionItem(s.label, KINDS[s.kind]);
      item.insertText = s.snippet ? new vscode.SnippetString(s.insertText) : s.insertText;
      item.range = new vscode.Range(position.line, s.from, position.line, s.to);
      item.sortText = s.sortText;
      item.filterText = s.label;
      if (s.detail) item.detail = s.detail;
      if (s.retrigger) item.command = { command: 'editor.action.triggerSuggest', title: '' };
      return item;
    });
  }
}
