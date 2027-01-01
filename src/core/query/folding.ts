/**
 * Foldable regions: sections, scenes, the title page, and boneyard or notes
 * spanning several lines.
 */

import type { Script } from '../ast';
import { outline, type OutlineNode } from './outline';

export interface FoldingRegion {
  readonly startLine: number;
  readonly endLine: number;
  /** 'comment' for boneyard and notes. */
  readonly kind: 'region' | 'comment';
}

export function foldingRegions(script: Script): FoldingRegion[] {
  const out: FoldingRegion[] = [];
  const add = (startLine: number, endLine: number, kind: FoldingRegion['kind']): void => {
    if (endLine > startLine) out.push({ startLine, endLine, kind });
  };
  const visit = (nodes: readonly OutlineNode[]): void => {
    for (const n of nodes) {
      add(n.range.start.line, n.range.end.line, 'region');
      visit(n.children);
    }
  };
  const o = outline(script);
  if (o.titlePage) add(o.titlePage.start.line, o.titlePage.end.line, 'region');
  visit(o.nodes);
  for (const b of script.boneyards) add(b.range.start.line, b.range.end.line, 'comment');
  for (const el of script.elements) {
    if (el.kind === 'noteBlock') add(el.range.start.line, el.range.end.line, 'comment');
  }
  return out.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);
}
