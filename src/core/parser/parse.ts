import type { ParseIssue, Script } from '../ast';
import { parseBody } from './blocks';
import { ParseContext } from './context';
import { prepareSource } from './source';
import { parseTitlePage } from './titlePage';

/**
 * Parses a Fountain document. Never throws: any input produces a tree,
 * and anything doubtful is reported in `issues`.
 */
export function parse(source: string): Script {
  const src = prepareSource(source);
  const ctx = new ParseContext(src);
  const { titlePage, bodyStart } = parseTitlePage(ctx);
  const elements = parseBody(ctx, bodyStart);
  const issues: ParseIssue[] = [...ctx.issues].sort((a, b) => a.range.start.offset - b.range.start.offset);
  return {
    kind: 'script',
    titlePage,
    elements,
    boneyards: src.boneyards,
    issues,
    range: src.originalRange(0, source.length),
  };
}
