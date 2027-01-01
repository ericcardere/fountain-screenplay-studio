import type { Element, Inline, Range, Text } from '../../ast';
import type { LintContext, SourceLine } from '../context';
import type { TextEdit } from '../types';

/** A line Fountain treats as blank (whitespace only, or only boneyard), or outside the document. */
export function blankAt(ctx: LintContext, index: number): boolean {
  if (index < 0 || index >= ctx.lines.length) return true;
  const role = ctx.roles[index];
  return role === 'blank' || role === 'boneyard';
}

export function trimmed(line: SourceLine): { text: string; from: number; to: number } {
  const from = line.text.length - line.text.trimStart().length;
  const to = Math.max(from, line.text.trimEnd().length);
  return { text: line.text.slice(from, to), from, to };
}

export function insertAt(ctx: LintContext, offset: number, text: string): TextEdit {
  return { range: ctx.range(offset, offset), newText: text };
}

export function replace(range: Range, text: string): TextEdit {
  return { range, newText: text };
}

/** Edits adding a blank line before and/or after a line, as needed. */
export function blankLinesAround(ctx: LintContext, line: SourceLine): TextEdit[] {
  const edits: TextEdit[] = [];
  if (!blankAt(ctx, line.index - 1)) edits.push(insertAt(ctx, line.start, ctx.eol));
  if (!blankAt(ctx, line.index + 1)) edits.push(insertAt(ctx, line.end, ctx.eol));
  return edits;
}

/** Deletes the blank lines strictly between two lines. */
export function deleteLinesBetween(ctx: LintContext, before: SourceLine, after: SourceLine): TextEdit | null {
  if (after.index - before.index < 2) return null;
  const first = ctx.lines[before.index + 1];
  if (!first) return null;
  return { range: ctx.range(first.start, after.start), newText: '' };
}

export function textNodes(nodes: readonly Inline[], out: Text[] = []): Text[] {
  for (const n of nodes) {
    if (n.kind === 'text') out.push(n);
    else if (n.kind === 'emphasis') textNodes(n.children, out);
  }
  return out;
}

export function lineOf(ctx: LintContext, index: number): SourceLine | undefined {
  return ctx.lines[index];
}

/** Elements between two indexes of script.elements. */
export function nextElement(ctx: LintContext, el: Element): Element | undefined {
  const i = ctx.script.elements.indexOf(el);
  return i >= 0 ? ctx.script.elements[i + 1] : undefined;
}

export function previousElement(ctx: LintContext, el: Element): Element | undefined {
  const i = ctx.script.elements.indexOf(el);
  return i > 0 ? ctx.script.elements[i - 1] : undefined;
}
