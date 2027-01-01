import * as vscode from 'vscode';
import { foldingRegions } from '../../core';
import type { DocumentCache } from '../documentCache';

/** Folding by section and scene, plus title page, boneyard and notes. */
export class FountainFoldingRangeProvider implements vscode.FoldingRangeProvider {
  constructor(private readonly cache: DocumentCache) {}

  provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    return foldingRegions(this.cache.get(document)).map(
      (r) =>
        new vscode.FoldingRange(
          r.startLine,
          r.endLine,
          r.kind === 'comment' ? vscode.FoldingRangeKind.Comment : vscode.FoldingRangeKind.Region,
        ),
    );
  }
}
