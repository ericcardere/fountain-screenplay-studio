/**
 * Formatting commands, computed from the text and its syntax tree (no editor API):
 * bold, italics and underline, notes, boneyard (scene numbers: sceneNumbers.ts).
 *
 * Each command returns edits against the current text, applied by the editor as one
 * step, and where the selections go afterwards (offsets in the new text).
 *
 * Toggles read the syntax tree, so they know what Fountain sees: Cmd+B inside a bold
 * passage removes that bold, wherever the cursor is in it.
 */

import type { Boneyard, Emphasis, EmphasisStyle, Note, Script } from '../ast';
import type { OffsetEdit } from '../lint/obvious';

/** A selection as offsets in the text; `anchor` is where it started, `active` where the cursor is. */
export interface TextSelection {
  readonly anchor: number;
  readonly active: number;
}

export type FormatProblem = 'noteBlankLine' | 'boneyardOverlap';

export interface FormatResult {
  readonly edits: readonly OffsetEdit[];
  /** Selections after the edits, as offsets in the new text. */
  readonly selections: readonly TextSelection[];
  /** Why a selection was left alone. */
  readonly problem?: FormatProblem;
}

const MARKER: Record<EmphasisStyle, string> = { bold: '**', italic: '*', underline: '_' };

/** Every node of a kind in the tree (emphasis, notes…). */
function collect<T>(node: unknown, kind: string, out: T[] = []): T[] {
  if (Array.isArray(node)) {
    for (const n of node) collect(n, kind, out);
  } else if (node !== null && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (o['kind'] === kind) out.push(o as T);
    for (const [k, v] of Object.entries(o)) if (k !== 'range' && typeof v === 'object') collect(v, kind, out);
  }
  return out;
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}'\u2019-]/u.test(c);
const isSpace = (c: string | undefined): boolean => c !== undefined && /[ \t\u00a0\u202f]/.test(c);

/** Where an offset of the old text ends up; `after` puts it after text inserted exactly there. */
function mapOffset(edits: readonly OffsetEdit[], p: number, after: boolean): number {
  let delta = 0;
  for (const e of edits) {
    if (e.end < p || (e.end === p && (e.start < p || after))) delta += e.newText.length - (e.end - e.start);
    else if (e.start < p && p < e.end) return e.start + delta + (after ? e.newText.length : 0);
  }
  return p + delta;
}

const ordered = (s: TextSelection): [number, number] => [Math.min(s.anchor, s.active), Math.max(s.anchor, s.active)];

interface Change {
  readonly edits: OffsetEdit[];
  /** The selection after the change: offsets in the OLD text, and which side of insertions they take. */
  readonly from: number;
  readonly to: number;
  readonly fromAfter: boolean;
  readonly toAfter: boolean;
  /** Extra shift for a cursor placed between inserted markers. */
  readonly shift?: number;
}

/** Applies one change per selection, skipping changes that overlap an earlier one. */
function combine(selections: readonly TextSelection[], changes: readonly (Change | FormatProblem)[]): FormatResult {
  const edits: OffsetEdit[] = [];
  const kept: { change: Change; selection: TextSelection }[] = [];
  let problem: FormatProblem | undefined;
  changes.forEach((c, i) => {
    const selection = selections[i]!;
    if (typeof c === 'string') {
      problem ??= c;
      const [a, b] = ordered(selection);
      kept.push({ change: keepSelection(a, b, []), selection });
      return;
    }
    // Two selections in the same word, or overlapping: the first one wins.
    const clash = c.edits.some((e) => edits.some((o) => (e.start < o.end && o.start < e.end) || (e.start === o.start && e.end === o.end)));
    if (clash) return;
    edits.push(...c.edits);
    kept.push({ change: c, selection });
  });
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  const result = kept.map(({ change, selection }) => {
    const from = mapOffset(edits, change.from, change.fromAfter) + (change.shift ?? 0);
    const to = change.from === change.to && change.shift !== undefined ? from : mapOffset(edits, change.to, change.toAfter);
    return selection.anchor <= selection.active ? { anchor: from, active: to } : { anchor: to, active: from };
  });
  return { edits, selections: result, ...(problem ? { problem } : {}) };
}

/** Unchanged selections, for changes that only remove characters. */
function keepSelection(a: number, b: number, edits: OffsetEdit[]): Change {
  return { edits, from: a, to: b, fromAfter: false, toAfter: false };
}

/** The innermost node whose range holds the selection (strictly, for a cursor). */
function innermost<T extends { range: { start: { offset: number }; end: { offset: number } } }>(nodes: readonly T[], a: number, b: number, edgesCount = false): T | undefined {
  return nodes
    .filter((n) => {
      const s = n.range.start.offset;
      const e = n.range.end.offset;
      if (a === b && !edgesCount) return s < a && a < e;
      return s <= a && b <= e;
    })
    .sort((x, y) => x.range.end.offset - x.range.start.offset - (y.range.end.offset - y.range.start.offset))[0];
}

/** Line segments of [a, b), without the spaces at their ends. */
function segments(source: string, a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  let start = a;
  for (let i = a; i <= b; i++) {
    const c = source[i];
    if (i === b || c === '\n' || c === '\r') {
      let s = start;
      let e = i;
      while (s < e && isSpace(source[s])) s++;
      while (e > s && isSpace(source[e - 1])) e--;
      if (e > s) out.push([s, e]);
      start = i + 1;
    }
  }
  return out;
}

/**
 * Toggles bold, italics or underline. Inside text with that emphasis: removes it.
 * Otherwise: puts it on the selection (line by line, since emphasis never crosses a
 * line break), on the word under the cursor, or inserts the markers around the cursor.
 */
export function toggleEmphasis(source: string, script: Script, selections: readonly TextSelection[], style: EmphasisStyle): FormatResult {
  const marker = MARKER[style];
  const m = marker.length;
  const nodes = collect<Emphasis>(script, 'emphasis').filter((n) => n.style === style);
  const changes = selections.map((sel): Change => {
    const [a, b] = ordered(sel);
    const inside = innermost(nodes, a, b);
    if (inside) {
      const s = inside.range.start.offset;
      const e = inside.range.end.offset;
      return keepSelection(a, b, [
        { start: s, end: s + m, newText: '' },
        { start: e - m, end: e, newText: '' },
      ]);
    }
    if (a === b) {
      let ws = a;
      let we = a;
      while (ws > 0 && isWordChar(source[ws - 1])) ws--;
      while (we < source.length && isWordChar(source[we])) we++;
      if (ws === we) return { edits: [{ start: a, end: a, newText: marker + marker }], from: a, to: a, fromAfter: false, toAfter: false, shift: m };
      return {
        edits: [
          { start: ws, end: ws, newText: marker },
          { start: we, end: we, newText: marker },
        ],
        from: a,
        to: a,
        fromAfter: a !== we,
        toAfter: a !== we,
      };
    }
    const parts = segments(source, a, b).map(([s, e]): [number, number] => {
      if (style !== 'underline') return [s, e];
      // "_" does not open or close inside a word: underline whole words.
      let ws = s;
      let we = e;
      while (ws > 0 && isWordChar(source[ws - 1])) ws--;
      while (we < source.length && isWordChar(source[we])) we++;
      return [ws, we];
    });
    if (parts.length === 0) return keepSelection(a, b, []);
    const edits = parts.flatMap(([s, e]) => [
      { start: s, end: s, newText: marker },
      { start: e, end: e, newText: marker },
    ]);
    return { edits, from: parts[0]![0], to: parts[parts.length - 1]![1], fromAfter: true, toAfter: false };
  });
  return combine(selections, changes);
}

/** Inside a note: removes its brackets. Otherwise turns the selection into a note, or inserts an empty one. */
export function toggleNote(source: string, script: Script, selections: readonly TextSelection[]): FormatResult {
  const notes = collect<Note>(script, 'note');
  const changes = selections.map((sel): Change | FormatProblem => {
    const [a, b] = ordered(sel);
    const inside = innermost(notes, a, b);
    if (inside) {
      const s = inside.range.start.offset;
      const e = inside.range.end.offset;
      return keepSelection(a, b, [
        { start: s, end: s + 2, newText: '' },
        { start: e - 2, end: e, newText: '' },
      ]);
    }
    if (a === b) return { edits: [{ start: a, end: a, newText: '[[]]' }], from: a, to: a, fromAfter: false, toAfter: false, shift: 2 };
    if (/(\r\n|\r|\n)[ \t]*(\r\n|\r|\n)/.test(source.slice(a, b))) return 'noteBlankLine';
    let s = a;
    let e = b;
    while (s < e && /\s/.test(source[s]!)) s++;
    while (e > s && /\s/.test(source[e - 1]!)) e--;
    if (e === s) return keepSelection(a, b, []);
    return {
      edits: [
        { start: s, end: s, newText: '[[' },
        { start: e, end: e, newText: ']]' },
      ],
      from: s,
      to: e,
      fromAfter: true,
      toAfter: false,
    };
  });
  return combine(selections, changes);
}

/**
 * Inside boneyard: shows the text again (removes the markers). Otherwise hides the
 * selection, or the cursor's line, in boneyard.
 */
export function toggleBoneyard(source: string, script: Script, selections: readonly TextSelection[]): FormatResult {
  const boneyards: readonly Boneyard[] = script.boneyards;
  const changes = selections.map((sel): Change | FormatProblem => {
    const [a, b] = ordered(sel);
    const inside = innermost(boneyards, a, b, true);
    if (inside) {
      const s = inside.range.start.offset;
      const e = inside.range.end.offset;
      const edits: OffsetEdit[] = [{ start: s, end: s + 2, newText: '' }];
      if (e - s >= 4 && source.slice(e - 2, e) === '*/') edits.push({ start: e - 2, end: e, newText: '' });
      return keepSelection(a, b, edits);
    }
    let s = a;
    let e = b;
    if (a === b) {
      while (s > 0 && source[s - 1] !== '\n' && source[s - 1] !== '\r') s--;
      while (e < source.length && source[e] !== '\n' && source[e] !== '\r') e++;
    } else if (e > s && source[e - 1] === '\n') {
      e -= source[e - 2] === '\r' ? 2 : 1; // a whole-line selection: keep its line break visible
    } else if (e > s && source[e - 1] === '\r') e--;
    while (s < e && isSpace(source[s])) s++;
    while (e > s && isSpace(source[e - 1])) e--;
    if (boneyards.some((y) => y.range.start.offset < e && s < y.range.end.offset)) return 'boneyardOverlap';
    if (e === s) return { edits: [{ start: a, end: a, newText: '/**/' }], from: a, to: a, fromAfter: false, toAfter: false, shift: 2 };
    return {
      edits: [
        { start: s, end: s, newText: '/*' },
        { start: e, end: e, newText: '*/' },
      ],
      from: a === b ? a : s,
      to: a === b ? a : e,
      fromAfter: true,
      toAfter: a === b,
    };
  });
  return combine(selections, changes);
}
