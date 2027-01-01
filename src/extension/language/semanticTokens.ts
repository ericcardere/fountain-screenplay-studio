import * as vscode from 'vscode';
import { highlights, type HighlightKind } from '../../core';
import type { DocumentCache } from '../documentCache';

/** Token type names, declared in package.json ("semanticTokenTypes"). */
const TOKEN_TYPES: Record<HighlightKind, string> = {
  sceneHeading: 'fountainSceneHeading',
  sceneNumber: 'fountainSceneNumber',
  character: 'fountainCharacter',
  characterExtension: 'fountainCharacterExtension',
  parenthetical: 'fountainParenthetical',
  dialogue: 'fountainDialogue',
  transition: 'fountainTransition',
  titleKey: 'fountainTitleKey',
  titleValue: 'fountainTitleValue',
};

const typeList = Object.values(TOKEN_TYPES);
export const semanticTokensLegend = new vscode.SemanticTokensLegend(typeList, []);
const typeIndex = new Map(typeList.map((t, i) => [t, i]));

/**
 * Colours what a line-by-line grammar cannot know (a character name needs the
 * lines around it). Everything else is coloured by the TextMate grammar.
 */
export class FountainSemanticTokensProvider implements vscode.DocumentSemanticTokensProvider {
  constructor(private readonly cache: DocumentCache) {}

  provideDocumentSemanticTokens(document: vscode.TextDocument): vscode.SemanticTokens {
    const builder = new vscode.SemanticTokensBuilder(semanticTokensLegend);
    for (const h of highlights(this.cache.get(document))) {
      const index = typeIndex.get(TOKEN_TYPES[h.kind]);
      if (index === undefined) continue;
      const { start, end } = h.range;
      builder.push(start.line, start.character, end.character - start.character, index, 0);
    }
    return builder.build();
  }
}
