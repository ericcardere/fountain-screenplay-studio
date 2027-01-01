import * as vscode from 'vscode';
import { outline, type OutlineNode, type Range } from '../../core';
import type { DocumentCache } from '../documentCache';

export function toVsRange(r: Range): vscode.Range {
  return new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);
}

function toSymbol(node: OutlineNode): vscode.DocumentSymbol {
  const detail = [node.sceneNumber ? `#${node.sceneNumber}` : '', node.synopsis ?? ''].filter(Boolean).join('  ');
  const symbol = new vscode.DocumentSymbol(
    node.title || (node.kind === 'scene' ? vscode.l10n.t('Untitled scene') : vscode.l10n.t('Untitled section')),
    detail,
    node.kind === 'section' ? vscode.SymbolKind.Namespace : vscode.SymbolKind.Class,
    toVsRange(node.range),
    toVsRange(node.selectionRange),
  );
  symbol.children = node.children.map(toSymbol);
  return symbol;
}

/** Sections and scenes for the Outline view, breadcrumbs and "Go to Symbol". */
export class FountainDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
  constructor(private readonly cache: DocumentCache) {}

  provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const o = outline(this.cache.get(document));
    const symbols = o.nodes.map(toSymbol);
    if (o.titlePage) {
      const range = toVsRange(o.titlePage);
      symbols.unshift(new vscode.DocumentSymbol(vscode.l10n.t('Title page'), '', vscode.SymbolKind.File, range, range));
    }
    return symbols;
  }
}
