import type * as vscode from 'vscode';
import { parse, type Script } from '../core';

/**
 * One syntax tree per open document, rebuilt only when the document version changes.
 * Every editor feature reads the tree from here; none parses the text itself.
 */
export class DocumentCache {
  private readonly entries = new Map<string, { version: number; script: Script }>();

  get(document: vscode.TextDocument): Script {
    const key = document.uri.toString();
    const cached = this.entries.get(key);
    if (cached && cached.version === document.version) return cached.script;
    const script = parse(document.getText());
    this.entries.set(key, { version: document.version, script });
    return script;
  }

  delete(uri: vscode.Uri): void {
    this.entries.delete(uri.toString());
  }
}
