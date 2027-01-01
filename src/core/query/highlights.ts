/**
 * Context-dependent highlight ranges (what a line-by-line grammar cannot know).
 * Every range is on a single line, sorted, and never overlaps another.
 * The editor turns them into semantic tokens.
 */

import type { DialogueBlock, Element, Inline, Range, Script } from '../ast';

export type HighlightKind =
  | 'sceneHeading'
  | 'sceneNumber'
  | 'character'
  | 'characterExtension'
  | 'parenthetical'
  | 'dialogue'
  | 'transition'
  | 'titleKey'
  | 'titleValue';

export interface Highlight {
  readonly kind: HighlightKind;
  readonly range: Range;
}

/** Ranges of single-line inline runs (one per line; multi-line notes are skipped). */
function lineRuns(nodes: readonly Inline[]): Range[] {
  const runs: Range[] = [];
  let start: Range['start'] | null = null;
  let end: Range['end'] | null = null;
  const flush = (): void => {
    if (start && end && end.offset > start.offset) runs.push({ start, end });
    start = null;
    end = null;
  };
  for (const n of nodes) {
    if (n.kind === 'lineBreak') {
      flush();
      continue;
    }
    if (n.range.start.line !== n.range.end.line) {
      // A note spanning lines: leave it to the grammar.
      flush();
      continue;
    }
    if (start === null) start = n.range.start;
    end = n.range.end;
  }
  flush();
  return runs;
}

function pushRuns(out: Highlight[], kind: HighlightKind, nodes: readonly Inline[]): void {
  for (const range of lineRuns(nodes)) out.push({ kind, range });
}

function pushDialogueBlock(out: Highlight[], block: DialogueBlock): void {
  const c = block.character;
  if (c.name.range.end.offset > c.name.range.start.offset) out.push({ kind: 'character', range: c.name.range });
  for (const ext of c.extensions) out.push({ kind: 'characterExtension', range: ext.range });
  for (const child of block.children) {
    if (child.kind === 'parenthetical') pushRuns(out, 'parenthetical', child.content);
    else if (child.kind === 'dialogue') pushRuns(out, 'dialogue', child.content);
  }
}

function pushElement(out: Highlight[], el: Element): void {
  switch (el.kind) {
    case 'sceneHeading':
      pushRuns(out, 'sceneHeading', el.content);
      if (el.sceneNumber) out.push({ kind: 'sceneNumber', range: el.sceneNumber.range });
      return;
    case 'transition':
      pushRuns(out, 'transition', el.content);
      return;
    case 'dialogueBlock':
      pushDialogueBlock(out, el);
      return;
    case 'dualDialogue':
      pushDialogueBlock(out, el.left);
      pushDialogueBlock(out, el.right);
      return;
    default:
      return;
  }
}

/**
 * Removes boneyard regions from highlights: boneyard keeps its own colour, and a
 * boneyard spanning lines would otherwise make a highlight span lines too.
 */
function subtractBoneyards(list: Highlight[], boneyards: Script['boneyards']): Highlight[] {
  if (boneyards.length === 0) return list;
  const out: Highlight[] = [];
  let b = 0;
  for (const h of list) {
    let start = h.range.start;
    const end = h.range.end;
    while (b > 0 && (boneyards[b - 1]?.range.end.offset ?? 0) > start.offset) b--;
    for (let k = b; k < boneyards.length; k++) {
      const by = boneyards[k]!.range;
      if (by.start.offset >= end.offset) break;
      if (by.end.offset <= start.offset) {
        b = k + 1;
        continue;
      }
      if (by.start.offset > start.offset) out.push({ kind: h.kind, range: { start, end: by.start } });
      start = by.end.offset > start.offset ? by.end : start;
    }
    if (end.offset > start.offset) out.push({ kind: h.kind, range: { start, end } });
  }
  return out.filter((h) => h.range.start.line === h.range.end.line);
}

export function highlights(script: Script): Highlight[] {
  const out: Highlight[] = [];
  if (script.titlePage) {
    for (const entry of script.titlePage.entries) {
      out.push({ kind: 'titleKey', range: entry.key.range });
      for (const value of entry.values) pushRuns(out, 'titleValue', value);
    }
  }
  for (const el of script.elements) pushElement(out, el);
  out.sort((a, b) => a.range.start.offset - b.range.start.offset);
  return subtractBoneyards(out, script.boneyards);
}
