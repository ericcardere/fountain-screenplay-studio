/**
 * "Add Translation": the marks of a bilingual script, typed for the writer (no editor API).
 *
 * - In action, a centred line or lyrics, the words selected get an opening mark before them
 *   and a mark after them: `[[tr]]words[[tr: ]]`. Without a selection, the mark goes at the
 *   end of the line of the cursor: it then translates everything before it (translation.ts).
 * - In a speech a mark translates whole lines: it goes on a line of its own under the last
 *   line selected.
 *
 * The cursor ends inside the mark, where the translation is typed. Nothing else is changed:
 * the edits only insert.
 */

import type { DialogueBlock, Inline, Range, Script } from '../ast';
import type { OffsetEdit } from '../lint/obvious';
import { isParagraph, type Paragraph } from '../translation';
import type { TextSelection } from './format';

/** Why nothing was added: no text to translate there, or a line of a speech that is not spoken. */
export type TranslateProblem = 'where' | 'notDialogue';

export interface TranslateResult {
  /** Sorted, against the current text; empty when there is a problem. */
  readonly edits: readonly OffsetEdit[];
  /** Where the cursor goes, as an offset in the new text: inside the new mark. */
  readonly cursor: number | null;
  readonly problem?: TranslateProblem;
}

const OPENING = '[[tr]]';
const MARK = '[[tr: ';
const CLOSE = ']]';

const fail = (problem: TranslateProblem): TranslateResult => ({ edits: [], cursor: null, problem });
const isBlank = (c: string | undefined): boolean => c === ' ' || c === '\t';

/** Every node of the content, those inside emphasis included. */
function walk(nodes: readonly Inline[], visit: (n: Inline) => void): void {
  for (const n of nodes) {
    visit(n);
    if (n.kind === 'emphasis') walk(n.children, visit);
  }
}

/**
 * The text of each line of a paragraph, as offsets: what stands between two line breaks,
 * without the markers of the element (`!`, `~`, `>` and `<`), which belong to no node.
 */
function linesOf(el: Paragraph): [number, number][] {
  const out: [number, number][] = [];
  let open = false;
  for (const n of el.content) {
    if (n.kind === 'lineBreak') {
      open = false;
      continue;
    }
    const last = out[out.length - 1];
    if (open && last) last[1] = n.range.end.offset;
    else out.push([n.range.start.offset, n.range.end.offset]);
    open = true;
  }
  return out;
}

function inParagraph(source: string, el: Paragraph, start: number, end: number): TranslateResult {
  const lines = linesOf(el);
  if (start === end) {
    // No selection: a mark at the end of the line, after its last word.
    const line = lines.find(([a, b]) => a <= start && start <= b) ?? lines.find(([a, b]) => !source.slice(Math.min(a, start), Math.max(b, start)).includes('\n'));
    if (!line) return fail('where');
    let at = line[1];
    while (at > line[0] && isBlank(source[at - 1])) at--;
    if (at === line[0]) return fail('where');
    return { edits: [{ start: at, end: at, newText: ` ${MARK}${CLOSE}` }], cursor: at + 1 + MARK.length };
  }

  let from = start;
  let to = end;
  // A mark is typed in the text of a line: not in what makes the line lyrics or centred.
  if (!lines.some(([a, b]) => a <= from && from < b)) from = lines.find(([a]) => a >= from)?.[0] ?? Infinity;
  if (!lines.some(([a, b]) => a < to && to <= b)) to = [...lines].reverse().find(([, b]) => b <= to)?.[1] ?? -Infinity;
  walk(el.content, (n) => {
    const a = n.range.start.offset;
    const b = n.range.end.offset;
    if (n.kind === 'note') {
      // Not inside a note.
      if (a < from && from < b) from = b;
      if (a < to && to < b) to = a;
    } else if (n.kind === 'emphasis' && n.children.length) {
      // Not inside `**`: a mark between the two asterisks would undo the bold.
      const inner = n.children[0]!.range.start.offset;
      const innerEnd = n.children[n.children.length - 1]!.range.end.offset;
      if (a < from && from < inner) from = a;
      if (innerEnd < from && from < b) from = b;
      if (a < to && to < inner) to = a;
      if (innerEnd < to && to < b) to = b;
    } else if (n.kind === 'text') {
      // Not between a backslash and the character it escapes.
      if (a < from && from < b && source[from - 1] === '\\' && source[from - 2] !== '\\') from--;
      if (a < to && to < b && source[to - 1] === '\\' && source[to - 2] !== '\\') to++;
    }
  });
  while (from < to && isBlank(source[from])) from++;
  while (to > from && isBlank(source[to - 1])) to--;
  if (!(from < to)) return fail('where');
  return {
    edits: [
      { start: from, end: from, newText: OPENING },
      { start: to, end: to, newText: `${MARK}${CLOSE}` },
    ],
    cursor: to + OPENING.length + MARK.length,
  };
}

function inSpeech(source: string, block: DialogueBlock, end: number): TranslateResult {
  const child = block.children.find((c) => c.range.start.offset <= end && end <= c.range.end.offset);
  if (!child || child.kind === 'parenthetical') return fail('notDialogue');
  // Under the line, on a line of its own, at the same indent.
  const lineStart = source.lastIndexOf('\n', end - 1) + 1;
  let lineEnd = source.indexOf('\n', end);
  if (lineEnd < 0) lineEnd = source.length;
  const eol = source[lineEnd - 1] === '\r' ? '\r\n' : '\n';
  if (eol === '\r\n') lineEnd--;
  const indent = /^[ \t]*/.exec(source.slice(lineStart, lineEnd))![0];
  const before = `${eol}${indent}${MARK}`;
  return { edits: [{ start: lineEnd, end: lineEnd, newText: `${before}${CLOSE}` }], cursor: lineEnd + before.length };
}

/**
 * The edits that add a translation mark for the selection, and where the cursor goes.
 * The spaces and line breaks at both ends of a selection are not part of it.
 */
export function addTranslation(source: string, script: Script, selection: TextSelection): TranslateResult {
  let from = Math.min(selection.anchor, selection.active);
  let to = Math.max(selection.anchor, selection.active);
  while (from < to && /\s/.test(source[from]!)) from++;
  while (to > from && /\s/.test(source[to - 1]!)) to--;
  const holds = (r: Range): boolean => r.start.offset <= from && to <= r.end.offset;
  const el = script.elements.find((e) => holds(e.range));
  if (!el) return fail('where');
  if (isParagraph(el)) return inParagraph(source, el, from, to);
  const block = el.kind === 'dialogueBlock' ? el : el.kind === 'dualDialogue' ? [el.left, el.right].find((b) => holds(b.range)) : undefined;
  if (!block) return fail('where');
  // The name of the character is no line of the speech.
  if (to <= block.character.range.end.offset) return fail('notDialogue');
  return inSpeech(source, block, to);
}
