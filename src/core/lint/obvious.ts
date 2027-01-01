/**
 * "Fix obvious problems": applies, in one go, the preferred fixes of the rules marked
 * `obviousFix`, the only ones whose correction is certain. It runs only when the
 * writer asks for it; nothing calls it on its own.
 *
 * A fix can reveal another one (spaces left at the end of a line once a line
 * separator becomes a real line break), and two fixes can touch the same characters.
 * So the text is fixed in passes, each one applying the fixes that do not overlap,
 * until nothing obvious is left (at most MAX_PASSES). The edits returned describe the
 * whole change against the original text, so an editor applies them in one step.
 */

import { parse } from '../parser/parse';
import { lint, RULES, type LintOptions } from './engine';
import type { Fix, LintDiagnostic } from './types';

/** A replacement of the original text [start, end) (UTF-16 offsets). */
export interface OffsetEdit {
  readonly start: number;
  readonly end: number;
  readonly newText: string;
}

export interface ObviousFixes {
  /** Sorted and non-overlapping, against the original text. Empty when there is nothing to fix. */
  readonly edits: readonly OffsetEdit[];
  /** Number of problems fixed. */
  readonly count: number;
  /** The text once fixed. */
  readonly text: string;
}

const MAX_PASSES = 10;

const OBVIOUS = new Set(RULES.filter((r) => r.obviousFix).map((r) => r.id));

/** The current text as pieces of the original text and of inserted text. */
export type Piece = { readonly from: number; readonly to: number } | { readonly text: string };

const pieceLength = (p: Piece): number => ('text' in p ? p.text.length : p.to - p.from);

function subPiece(p: Piece, a: number, b: number): Piece {
  return 'text' in p ? { text: p.text.slice(a, b) } : { from: p.from + a, to: p.from + b };
}

/** Applies sorted, non-overlapping edits (offsets in the current text) to the pieces. */
export function applyToPieces(pieces: readonly Piece[], edits: readonly OffsetEdit[]): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  let pos = 0; // offset in the current text where pieces[i] starts
  const copy = (from: number, to: number): void => {
    while (i < pieces.length) {
      const p = pieces[i]!;
      const end = pos + pieceLength(p);
      if (end <= from) {
        pos = end;
        i++;
        continue;
      }
      if (pos >= to) return;
      const a = Math.max(from, pos) - pos;
      const b = Math.min(to, end) - pos;
      if (b > a) out.push(subPiece(p, a, b));
      if (end > to) return;
      pos = end;
      i++;
    }
  };
  let last = 0;
  for (const e of edits) {
    copy(last, e.start);
    if (e.newText) out.push({ text: e.newText });
    last = e.end;
  }
  copy(last, Infinity);
  return out;
}

/** The edits that turn the original text into the text the pieces describe. */
export function editsFromPieces(pieces: readonly Piece[], originalLength: number): OffsetEdit[] {
  const edits: OffsetEdit[] = [];
  let o = 0;
  let inserted = '';
  for (const p of pieces) {
    if ('text' in p) {
      inserted += p.text;
      continue;
    }
    if (p.from !== o || inserted) edits.push({ start: o, end: p.from, newText: inserted });
    inserted = '';
    o = p.to;
  }
  if (o !== originalLength || inserted) edits.push({ start: o, end: originalLength, newText: inserted });
  return edits;
}

export function applyToText(text: string, edits: readonly OffsetEdit[]): string {
  let out = '';
  let last = 0;
  for (const e of edits) {
    out += text.slice(last, e.start) + e.newText;
    last = e.end;
  }
  return out + text.slice(last);
}

/** Two edits that cannot be applied together: overlapping, or starting at the same place. */
export function conflict(a: OffsetEdit, b: OffsetEdit): boolean {
  return a.start === b.start || (a.start < b.end && b.start < a.end);
}

/** One pass: the groups of edits (one group per problem) that do not overlap. */
function onePass(groups: readonly (readonly OffsetEdit[])[]): { edits: OffsetEdit[]; count: number } {
  const chosen: OffsetEdit[] = [];
  let count = 0;
  for (const edits of groups) {
    if (edits.length === 0) continue;
    if (edits.some((e) => chosen.some((c) => conflict(e, c)))) continue; // next pass
    chosen.push(...edits);
    count++;
  }
  chosen.sort((a, b) => a.start - b.start || a.end - b.end);
  return { edits: chosen, count };
}

/**
 * Applies fixes in passes until `choose` finds none left (at most MAX_PASSES). `choose` reads
 * the current text and gives the edits of each problem to fix, against that text.
 */
export function fixInPasses(source: string, choose: (text: string) => readonly (readonly OffsetEdit[])[]): ObviousFixes {
  let text = source;
  let pieces: Piece[] = [{ from: 0, to: source.length }];
  let count = 0;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const step = onePass(choose(text));
    if (step.count === 0) break;
    pieces = applyToPieces(pieces, step.edits);
    text = applyToText(text, step.edits);
    count += step.count;
  }
  return { edits: count ? editsFromPieces(pieces, source.length) : [], count, text };
}

/** The edits of the fix to apply for a problem: its preferred one, or its only one. */
export function preferredEdits(d: LintDiagnostic): OffsetEdit[] {
  const fix: Fix | undefined = d.fixes.find((f) => f.preferred) ?? (d.fixes.length === 1 ? d.fixes[0] : undefined);
  return (fix?.edits ?? []).map((e) => ({ start: e.range.start.offset, end: e.range.end.offset, newText: e.newText }));
}

export function fixObvious(source: string, options: LintOptions = {}): ObviousFixes {
  return fixInPasses(source, (text) =>
    lint(parse(text), text, options)
      .filter((d) => OBVIOUS.has(d.ruleId))
      .map(preferredEdits),
  );
}
