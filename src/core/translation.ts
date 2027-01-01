/**
 * Bilingual scripts: a speech can carry its translation.
 *
 * In the file a translation is a mark inside the speech, under the lines it translates,
 * or at the end of the last one:
 *
 *     HANS
 *     Wo ist er?
 *     [[tr: Where is he?]]
 *     (beat)
 *     Ich habe dich was gefragt. [[tr: I asked you a question.]]
 *
 * A mark translates the lines of dialogue (or lyrics) just above it, back to the previous
 * mark, the previous parenthetical or the character's name: a passage. Other Fountain
 * programs read the mark as a note and hide it.
 *
 * Outside a speech, a line said in another language is part of a paragraph: a quote at the
 * end of a sentence of action, a title on the screen, a song. A mark there translates what
 * stands before it, back to the previous mark or the start of the paragraph, and an opening
 * mark (the same word, with nothing said) narrows that down to the exact words:
 *
 *     On the television, the minister is drowning: [[tr]]*"Das ist nicht mein Problem."*
 *     [[tr: "That is not my problem."]]
 *
 * That holds in action, centred lines and lyrics (see "Outside speeches" below). Anywhere
 * else (a scene heading, a transition, a note alone in its paragraph) a mark is an ordinary
 * note.
 */

import type { Action, Centered, DialogueBlock, Element, Emphasis, Inline, LineBreak, Lyrics, Note, Parenthetical, Range, Script, Text } from './ast';
import { isOpeningMarkText, translationPrefix } from './parser/inline';

/** What a translation mark says ("tr: Where is he?" → "Where is he?"), or null for any other note. */
export function translationValue(note: string): string | null {
  const prefix = translationPrefix(note);
  return prefix < 0 ? null : note.slice(prefix).trim();
}

/** A note that is a translation mark. */
export const isTranslationMark = (note: Note): boolean => note.translation !== undefined;

// ---------------------------------------------------------------------------
// Lines of a speech

/** One line of dialogue or lyrics as typed, its translation marks taken out. */
export interface SpeechLine {
  /** The line without its marks. Ordinary notes stay in. */
  readonly content: readonly Inline[];
  /** The translation marks of the line. */
  readonly marks: readonly Note[];
  /** The ordinary notes of the line. */
  readonly notes: readonly Note[];
  /**
   * The line holds nothing but notes or marks: it takes no room on the page. (A line left
   * blank on purpose, with two spaces, has no note and does take room.)
   */
  readonly noteOnly: boolean;
  /** Source line where the line starts. */
  readonly line: number;
  /** The line break that starts this line (none for the first). */
  readonly breakBefore: LineBreak | null;
}

function collectNotes(nodes: readonly Inline[], marks: Note[], notes: Note[]): void {
  for (const n of nodes) {
    if (n.kind === 'note') (isTranslationMark(n) ? marks : notes).push(n);
    else if (n.kind === 'emphasis') collectNotes(n.children, marks, notes);
  }
}

/** Shortens a text node by the spaces at its end (they are single characters on its last line). */
function trimmedEnd(n: Text): Text | null {
  const value = n.value.replace(/[ \t]+$/, '');
  const cut = n.value.length - value.length;
  if (cut === 0) return n;
  if (!value) return null;
  const end = n.range.end;
  return { ...n, value, range: { start: n.range.start, end: { line: end.line, character: end.character - cut, offset: end.offset - cut } } };
}

/**
 * Takes the marks out. The space typed before a mark goes with it: at the end of the line
 * ("Hier. [[tr: Here.]]"), or when a space or closing punctuation follows the mark.
 */
function withoutMarks(nodes: readonly Inline[], endOfLine: boolean): Inline[] {
  const out: Inline[] = [];
  nodes.forEach((n, i) => {
    if (n.kind === 'emphasis') {
      out.push({ ...n, children: withoutMarks(n.children, false) });
      return;
    }
    if (n.kind !== 'note' || !isTranslationMark(n)) {
      out.push(n);
      return;
    }
    const prev = out[out.length - 1];
    if (prev?.kind !== 'text') return;
    // What follows the mark, the other marks set aside.
    const next = nodes.slice(i + 1).find((x) => !(x.kind === 'note' && isTranslationMark(x)));
    if (next ? next.kind === 'text' && /^[ \t)\].,;:!?]/.test(next.value) : endOfLine) {
      const trimmed = trimmedEnd(prev);
      if (trimmed) out[out.length - 1] = trimmed;
      else out.pop();
    }
  });
  return out;
}

function hasMark(nodes: readonly Inline[]): boolean {
  return nodes.some((n) => (n.kind === 'note' ? isTranslationMark(n) : n.kind === 'emphasis' && hasMark(n.children)));
}

function hasText(nodes: readonly Inline[]): boolean {
  return nodes.some((n) => (n.kind === 'text' ? n.value.trim() !== '' : n.kind === 'emphasis' && hasText(n.children)));
}

/** Cuts the content of a dialogue, lyrics or parenthetical node into its lines. */
export function speechLines(content: readonly Inline[], startLine: number): SpeechLine[] {
  const out: SpeechLine[] = [];
  let current: Inline[] = [];
  let breakBefore: LineBreak | null = null;
  const flush = (): void => {
    const marks: Note[] = [];
    const notes: Note[] = [];
    collectNotes(current, marks, notes);
    out.push({
      content: marks.length ? withoutMarks(current, true) : current,
      marks,
      notes,
      noteOnly: marks.length + notes.length > 0 && !hasText(current),
      line: breakBefore ? breakBefore.range.end.line : startLine,
      breakBefore,
    });
  };
  for (const n of content) {
    if (n.kind !== 'lineBreak') {
      current.push(n);
      continue;
    }
    flush();
    current = [];
    breakBefore = n;
  }
  flush();
  return out;
}

/**
 * The content of a dialogue, lyrics or parenthetical node as it prints without
 * translations: the marks taken out, and the lines holding nothing but notes dropped (a
 * note is not printed, so its line must not leave a gap).
 * `content` is null when no line is left. `notes` has every ordinary note, dropped lines
 * included, in the order of the text.
 */
export function printedContent(content: readonly Inline[], startLine: number): { content: Inline[] | null; notes: Note[] } {
  const lines = speechLines(content, startLine);
  const notes = lines.flatMap((l) => l.notes);
  // Nothing to take out: the content as it is (the usual case).
  if (lines.every((l) => l.marks.length === 0 && !l.noteOnly)) return { content: [...content], notes };
  const out: Inline[] = [];
  let any = false;
  for (const l of lines) {
    if (l.noteOnly) continue;
    if (any && l.breakBefore) out.push(l.breakBefore);
    out.push(...l.content);
    any = true;
  }
  return { content: any ? out : null, notes };
}

// ---------------------------------------------------------------------------
// Passages

/** A line of a passage, as spoken. */
export interface SpokenLine {
  readonly kind: 'dialogue' | 'lyrics';
  /** Without translation marks; ordinary notes stay in. */
  readonly content: readonly Inline[];
  /** Source line. */
  readonly line: number;
}

/** Lines of a speech with, when they have one, their translation. */
export interface Passage {
  readonly kind: 'passage';
  readonly lines: readonly SpokenLine[];
  /** The marks that translate these lines (several in a row continue one another). */
  readonly marks: readonly Note[];
  /** What the marks say, or null when the lines are not translated. */
  readonly translation: readonly Inline[] | null;
}

export type SpeechPart = Passage | { readonly kind: 'parenthetical'; readonly node: Parenthetical };

export interface SpeechParts {
  /** The speech in order: parentheticals, and passages between them. */
  readonly parts: readonly SpeechPart[];
  /** Marks with no line to translate: right after the name or a parenthetical, or inside a parenthetical. */
  readonly stray: readonly Note[];
  /** The ordinary notes of the speech, in order. */
  readonly notes: readonly Note[];
}

interface OpenPassage {
  lines: SpokenLine[];
  marks: Note[];
}

function translationOf(marks: readonly Note[]): Inline[] | null {
  const out: Inline[] = [];
  let prev: Note | null = null;
  for (const m of marks) {
    if (!m.translation?.length) continue;
    // A second mark continues the first on a new line.
    if (prev) out.push({ kind: 'lineBreak', range: { start: prev.range.end, end: m.range.start } });
    out.push(...m.translation);
    prev = m;
  }
  return out.length ? out : null;
}

/** Cuts a speech into parentheticals and passages. */
export function speechParts(block: DialogueBlock): SpeechParts {
  // Passages get their translation at the end: a later mark may still continue it.
  const draft: (OpenPassage | Parenthetical)[] = [];
  const stray: Note[] = [];
  const notes: Note[] = [];
  let open: OpenPassage | null = null;
  /** The passage a mark has just closed: a mark right after it continues its translation. */
  let closed: OpenPassage | null = null;

  for (const child of block.children) {
    const lines = speechLines(child.content, child.range.start.line);
    if (child.kind === 'parenthetical') {
      open = null;
      closed = null;
      draft.push(child);
      for (const l of lines) {
        stray.push(...l.marks);
        notes.push(...l.notes);
      }
      continue;
    }
    for (const l of lines) {
      notes.push(...l.notes);
      if (!l.noteOnly) {
        if (!open) {
          open = { lines: [], marks: [] };
          draft.push(open);
        }
        open.lines.push({ kind: child.kind, content: l.content, line: l.line });
        closed = null;
      }
      if (l.marks.length === 0) continue;
      if (open) {
        open.marks.push(...l.marks);
        closed = open;
        open = null;
      } else if (closed) closed.marks.push(...l.marks);
      else stray.push(...l.marks);
    }
  }
  const parts = draft.map((d): SpeechPart => ('kind' in d ? { kind: 'parenthetical', node: d } : { kind: 'passage', lines: d.lines, marks: d.marks, translation: translationOf(d.marks) }));
  return { parts, stray, notes };
}

// ---------------------------------------------------------------------------
// Outside speeches: action, centred lines, lyrics

/** The elements, other than speeches, whose text can carry translations. */
export type Paragraph = Action | Centered | Lyrics;

export function isParagraph(el: Element): el is Paragraph {
  return el.kind === 'action' || el.kind === 'centered' || el.kind === 'lyrics';
}

/** A note that opens a translated passage (`[[tr]]`): it says where the words translated start. */
export const isOpeningMark = (note: Note): boolean => note.translation === undefined && isOpeningMarkText(note.text);

/**
 * The marks standing alone on the line right under centred lines or lyrics. The parser makes
 * them a block of notes of their own (the line has neither `> <` nor `~`), but they are
 * written there to translate what is above, as under a line of action or of dialogue.
 */
export function marksUnder(el: Element, next: Element | undefined): readonly Note[] {
  if ((el.kind !== 'centered' && el.kind !== 'lyrics') || next?.kind !== 'noteBlock') return [];
  if (next.range.start.line !== el.range.end.line + 1 || !next.notes.every(isTranslationMark)) return [];
  return next.notes;
}

/** Words of a paragraph that a mark translates. */
export interface ParagraphPassage {
  readonly kind: 'passage';
  /** The words as typed, without the spaces around them. Ordinary notes stay in. */
  readonly content: readonly Inline[];
  /** The mark that says where they start, when there is one. */
  readonly opener: Note | null;
  /** The marks that translate them (several in a row continue one another). */
  readonly marks: readonly Note[];
  /** What the marks say, or null when they say nothing. */
  readonly translation: readonly Inline[] | null;
  /** Where the words stand in the source, emphasis marks included. */
  readonly range: Range;
}

export type ParagraphPart = { readonly kind: 'text'; readonly content: readonly Inline[] } | ParagraphPassage;

export type StrayMark =
  /** A translation with nothing before it to translate. */
  | 'nothing'
  /** An opening mark with no translation after it in the paragraph, or followed by another one. */
  | 'opener';

export interface ParagraphParts {
  /** The paragraph in order: its own text, and the passages that marks translate. */
  readonly parts: readonly ParagraphPart[];
  /** Marks that do nothing. They are not printed, and they are not notes either. */
  readonly stray: readonly { readonly note: Note; readonly why: StrayMark }[];
  /** The ordinary notes of the paragraph, in order. */
  readonly notes: readonly Note[];
}

/** A piece of text, a note or a line break, with the emphasis around it (outermost first). */
interface Leaf {
  readonly node: Text | Note | LineBreak;
  readonly path: readonly Emphasis[];
}

function leavesOf(nodes: readonly Inline[], path: readonly Emphasis[], out: Leaf[]): void {
  for (const n of nodes) {
    if (n.kind === 'emphasis') leavesOf(n.children, [...path, n], out);
    else out.push({ node: n, path });
  }
}

/** Inline content again, from leaves in order: a run under the same emphasis is that emphasis. */
function rebuild(leaves: readonly Leaf[], depth = 0): Inline[] {
  const out: Inline[] = [];
  for (let i = 0; i < leaves.length; ) {
    const em = leaves[i]!.path[depth];
    if (!em) {
      out.push(leaves[i]!.node);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < leaves.length && leaves[j]!.path[depth] === em) j++;
    out.push({ ...em, children: rebuild(leaves.slice(i, j), depth + 1) });
    i = j;
  }
  return out;
}

const isBreak = (l: Leaf | undefined): boolean => l?.node.kind === 'lineBreak';
const isSpace = (l: Leaf | undefined): boolean => l?.node.kind === 'text' && l.node.value.trim() === '';
const isWords = (l: Leaf): boolean => l.node.kind === 'text' && l.node.value.trim() !== '';
const endsWithSpace = (l: Leaf | undefined): boolean => l?.node.kind === 'text' && /[ \t]$/.test(l.node.value);

/** The part of a text leaf from `from` to `to` (indices in its value, which is on one line). */
function sliceOf(l: Leaf, from: number, to: number): Leaf {
  const n = l.node as Text;
  const at = (i: number): Text['range']['start'] => ({ line: n.range.start.line, character: n.range.start.character + i, offset: n.range.start.offset + i });
  // Escapes make the value shorter than its source: the end of the node stays the end.
  const end = to >= n.value.length ? n.range.end : at(to);
  return { node: { ...n, value: n.value.slice(from, to), range: { start: at(from), end } }, path: l.path };
}

interface DraftPassage {
  readonly leaves: Leaf[];
  readonly opener: Note | null;
  readonly marks: Note[];
  /** Source offset of what stands just before the words: the opening mark, the previous mark, or -1. */
  readonly from: number;
}

/** Where the words of a passage stand: from the first to the last, with the emphasis wholly inside. */
function rangeOf(p: DraftPassage): Range {
  // Notes at the ends take no room: the words start and end with text.
  const text = p.leaves.filter((l) => l.node.kind !== 'note');
  const first = text[0]!;
  const last = text[text.length - 1]!;
  const to = p.marks[0]!.range.start.offset;
  const inside = (e: Emphasis): boolean => e.range.start.offset >= p.from && e.range.end.offset <= to;
  return { start: (first.path.find(inside) ?? first.node).range.start, end: (last.path.find(inside) ?? last.node).range.end };
}

function hasMarkOrOpener(nodes: readonly Inline[]): boolean {
  return nodes.some((n) => (n.kind === 'note' ? isTranslationMark(n) || isOpeningMark(n) : n.kind === 'emphasis' && hasMarkOrOpener(n.children)));
}

/**
 * Cuts a paragraph (action, centred lines, lyrics) into its own text and the passages its
 * marks translate. Null when it has no mark: it prints as it is.
 *
 * - A mark translates the words before it, back to the previous mark or to the start of the
 *   paragraph; after an opening mark, the words between the two.
 * - A mark right after another (nothing but spaces or a line break between) continues it.
 * - The spaces and the line break between the words and their mark go with the mark: a line
 *   that holds only marks leaves no gap.
 *
 * @param under marks on the line under the paragraph (see `marksUnder`)
 */
export function paragraphParts(content: readonly Inline[], under: readonly Note[] = []): ParagraphParts | null {
  if (under.length === 0 && !hasMarkOrOpener(content)) return null;
  const leaves: Leaf[] = [];
  leavesOf(content, [], leaves);
  const lastOwn = leaves[leaves.length - 1];
  if (under.length && lastOwn) {
    leaves.push({ node: { kind: 'lineBreak', range: { start: lastOwn.node.range.end, end: under[0]!.range.start } }, path: [] });
    for (const note of under) leaves.push({ node: note, path: [] });
  }

  const draft: (DraftPassage | { readonly text: Leaf[] })[] = [];
  const stray: { note: Note; why: StrayMark }[] = [];
  const notes: Note[] = [];
  /** What stands since the last passage: text of the paragraph, or the words of the next passage. */
  let buffer: Leaf[] = [];
  let opener: { note: Note; at: number } | null = null;
  /** The passage a mark has just closed: a mark right after it continues its translation. */
  let closed: DraftPassage | null = null;
  /** Spaces and a line break typed between the words and their mark, until what follows says whether they stay. */
  let pending: Leaf[] = [];
  /** Offset of the end of the last mark of either kind. */
  let boundary = -1;

  const pushText = (text: Leaf[]): void => {
    if (text.length === 0) return;
    const prev = draft[draft.length - 1];
    if (prev && 'text' in prev) prev.text.push(...text);
    else draft.push({ text: [...text] });
  };
  /**
   * The spaces before a mark stay when words follow it on its line, as they were typed
   * between words. True when the mark started its line and words follow it there: they
   * start the line now, without the spaces typed after the mark.
   */
  const settle = (next: Leaf | undefined): boolean => {
    if (pending.length === 0) return false;
    const kept = pending;
    pending = [];
    if (!next || isBreak(next)) return false; // the mark ended its line
    const breaks = kept.filter(isBreak);
    if (breaks.length) buffer.push(...breaks);
    else if (!(next.node.kind === 'text' && /^[ \t)\].,;:!?]/.test(next.node.value))) buffer.push(...kept);
    return breaks.length > 0;
  };
  /** A mark that does nothing is taken out; alone on its line, the line goes with it. */
  const dropped = (i: number): number => {
    const alone = (buffer.length === 0 || isBreak(buffer[buffer.length - 1])) && (i + 1 >= leaves.length || isBreak(leaves[i + 1]));
    if (!alone) return i;
    if (i + 1 < leaves.length) return i + 1;
    buffer.pop();
    return i;
  };

  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i]!;
    const node = leaf.node;
    if (node.kind === 'note' && isOpeningMark(node)) {
      settle(leaf);
      if (opener) stray.push({ note: opener.note, why: 'opener' });
      opener = { note: node, at: buffer.length };
      boundary = Math.max(boundary, node.range.end.offset);
      // Alone on its line, it takes the line with it.
      if ((buffer.length === 0 || isBreak(buffer[buffer.length - 1])) && isBreak(leaves[i + 1])) i++;
      continue;
    }
    if (node.kind !== 'note' || !isTranslationMark(node)) {
      if (node.kind === 'note') {
        notes.push(node);
        buffer.push(leaf);
        continue;
      }
      const startsLine = settle(leaf);
      const cut = startsLine && node.kind === 'text' ? node.value.length - node.value.trimStart().length : 0;
      if (cut === 0) buffer.push(leaf);
      else if (cut < (node as Text).value.length) buffer.push(sliceOf(leaf, cut, (node as Text).value.length));
      continue;
    }
    // A translation mark.
    if (!opener && closed && !buffer.some(isWords)) {
      closed.marks.push(node);
      // What stood between the two marks was only their spacing.
      pending.push(...buffer.filter((l) => l.node.kind !== 'note'));
      buffer = buffer.filter((l) => l.node.kind === 'note');
      boundary = node.range.end.offset;
      continue;
    }
    settle(leaf);
    const start = opener ? opener.at : 0;
    const body = buffer.slice(start);
    if (!body.some(isWords)) {
      stray.push({ note: node, why: 'nothing' });
      opener = null;
      i = dropped(i);
      continue;
    }
    const before = buffer.slice(0, start);
    // The spaces and line breaks at both ends are not part of the words. Ordinary notes take
    // no room: those at the ends stay with the words, and the spaces beyond them go all the same.
    const isNote = (l: Leaf | undefined): boolean => l?.node.kind === 'note';
    let a = 0;
    while (isBreak(body[a]) || isSpace(body[a]) || isNote(body[a])) a++;
    let b = body.length;
    while (b > a && (isBreak(body[b - 1]) || isSpace(body[b - 1]) || isNote(body[b - 1]))) b--;
    const lead = body.slice(0, a).filter((l) => !isNote(l));
    const trail = body.slice(b).filter((l) => !isNote(l));
    const middle = body.slice(a, b);
    const first = middle[0]!;
    if (first.node.kind === 'text') {
      const cut = first.node.value.length - first.node.value.trimStart().length;
      if (cut) {
        lead.push(sliceOf(first, 0, cut));
        middle[0] = sliceOf(first, cut, first.node.value.length);
      }
    }
    const last = middle[middle.length - 1]!;
    if (last.node.kind === 'text') {
      const kept = last.node.value.trimEnd().length;
      if (kept < last.node.value.length) {
        trail.unshift(sliceOf(last, kept, last.node.value.length));
        middle[middle.length - 1] = sliceOf(last, 0, kept);
      }
    }
    const words = [...body.slice(0, a).filter(isNote), ...middle, ...body.slice(b).filter(isNote)];
    // After an opening mark, the spaces typed on both sides of it are one space.
    const doubled = opener !== null && (before.length === 0 || isBreak(before[before.length - 1]) || endsWithSpace(before[before.length - 1]));
    pushText([...before, ...(doubled ? lead.filter(isBreak) : lead)]);
    closed = { leaves: words, opener: opener?.note ?? null, marks: [node], from: boundary };
    draft.push(closed);
    pending = trail;
    buffer = [];
    opener = null;
    boundary = node.range.end.offset;
  }
  if (opener) stray.push({ note: opener.note, why: 'opener' });
  pushText(buffer);

  const parts = draft.map(
    (d): ParagraphPart =>
      'text' in d ? { kind: 'text', content: rebuild(d.text) } : { kind: 'passage', content: rebuild(d.leaves), opener: d.opener, marks: d.marks, translation: translationOf(d.marks), range: rangeOf(d) },
  );
  return { parts, stray: stray.sort((x, y) => x.note.range.start.offset - y.note.range.start.offset), notes };
}

/** A paragraph as one version prints it, in pieces. */
export interface ParagraphPiece {
  /** The paragraph's own text, or a translation (which prints in italics). */
  readonly kind: 'own' | 'translation';
  readonly content: readonly Inline[];
  /** A translation printed under the words it translates: on lines of its own, and what follows starts a new line. */
  readonly ownLines: boolean;
  /** For a translation: its first mark. */
  readonly mark?: Note;
  /**
   * For the paragraph's own text after a translation on lines of its own: it goes on with the
   * line the translation was typed in (the mark stands inside the line), and does not start a
   * line of the paragraph.
   */
  readonly continues?: true;
}

/**
 * Takes out what starts the content when it comes after a translation on its own lines: spaces,
 * and one line break. `broke`: there was a line break, so the content starts a line of the paragraph.
 */
function fromNewLine(content: readonly Inline[]): { content: Inline[]; broke: boolean } {
  const leaves: Leaf[] = [];
  leavesOf(content, [], leaves);
  // Notes typed there print nothing: they are kept, and the words after them start the line.
  const notes: Leaf[] = [];
  let broke = false;
  let i = 0;
  for (; i < leaves.length; i++) {
    const leaf = leaves[i]!;
    if (isSpace(leaf)) continue;
    if (leaf.node.kind === 'note') {
      notes.push(leaf);
      continue;
    }
    if (isBreak(leaf)) {
      broke = true;
      i++;
    } else if (leaf.node.kind === 'text') leaves[i] = sliceOf(leaf, leaf.node.value.length - leaf.node.value.trimStart().length, leaf.node.value.length);
    break;
  }
  return { content: rebuild([...notes, ...leaves.slice(i)]), broke };
}

/** Closing punctuation typed right after a mark belongs with the words before it: "…Zitat"[[tr: …]], and on. */
const CLOSING = /^[)\].,;:!?\u2026\u00bb\u201d\u2019"']+/;

/** The closing punctuation that starts the content, and the rest. */
function closingPunctuation(content: readonly Inline[]): { closing: Inline[]; rest: Inline[] } {
  const leaves: Leaf[] = [];
  leavesOf(content, [], leaves);
  const first = leaves[0];
  const length = first?.node.kind === 'text' ? (CLOSING.exec(first.node.value)?.[0].length ?? 0) : 0;
  if (!first || length === 0) return { closing: [], rest: [...content] };
  const whole = length >= (first.node as Text).value.length;
  return { closing: rebuild([sliceOf(first, 0, length)]), rest: rebuild(whole ? leaves.slice(1) : [sliceOf(first, length, (first.node as Text).value.length), ...leaves.slice(1)]) };
}

/**
 * The pieces a version of the script prints for a paragraph:
 * - `none`: its own text, as if the marks were not there;
 * - `only`: each translation in place of the words it translates;
 * - `side`: each translation under the words it translates (action has no second column),
 *   and the rest of the paragraph on a new line under it.
 */
export function paragraphPieces(parts: ParagraphParts, version: 'none' | 'side' | 'only'): ParagraphPiece[] {
  const out: ParagraphPiece[] = [];
  let own: Inline[] = [];
  let afterTranslation = false;
  const flush = (): void => {
    const rest = afterTranslation ? fromNewLine(own) : null;
    const content = rest ? rest.content : own;
    if (content.length) out.push({ kind: 'own', content, ownLines: false, ...(rest && !rest.broke ? { continues: true as const } : {}) });
    own = [];
    afterTranslation = false;
  };
  /** Punctuation already printed before a translation: the text that follows starts after it. */
  let skip: readonly Inline[] | null = null;
  parts.parts.forEach((part, i) => {
    if (part.kind === 'text' || !part.translation || version === 'none') {
      own.push(...(skip ?? part.content));
      skip = null;
      return;
    }
    if (version === 'side') {
      own.push(...part.content);
      // "…Zitat"[[tr: …]], and on: the comma stays with the quote, above the translation.
      const next = parts.parts[i + 1];
      if (next?.kind === 'text') {
        const { closing, rest } = closingPunctuation(next.content);
        own.push(...closing);
        if (closing.length) skip = rest;
      }
    }
    flush();
    out.push({ kind: 'translation', content: part.translation, ownLines: version === 'side', mark: part.marks[0]! });
    afterTranslation = version === 'side';
  });
  flush();
  return out;
}

// ---------------------------------------------------------------------------
// The whole script

function speeches(el: Element): DialogueBlock[] {
  return el.kind === 'dialogueBlock' ? [el] : el.kind === 'dualDialogue' ? [el.left, el.right] : [];
}

/** The paragraphs that have marks, with the block of notes under them when its marks are theirs. */
function* markedParagraphs(script: Script): Generator<{ el: Paragraph; under: Element | null; parts: ParagraphParts }> {
  const els = script.elements;
  for (let i = 0; i < els.length; i++) {
    const el = els[i]!;
    if (!isParagraph(el)) continue;
    const under = marksUnder(el, els[i + 1]);
    const parts = paragraphParts(el.content, under);
    if (parts) yield { el, under: under.length ? els[i + 1]! : null, parts };
  }
}

/**
 * Every translation mark of the script, in order (those that translate nothing included):
 * the marks inside speeches, and in action, centred lines and lyrics, with their opening
 * marks.
 */
export function translationMarks(script: Script): Note[] {
  const out: Note[] = [];
  const els = script.elements;
  for (let i = 0; i < els.length; i++) {
    const el = els[i]!;
    for (const block of speeches(el)) {
      for (const child of block.children) collectNotes(child.content, out, []);
    }
    if (!isParagraph(el)) continue;
    const all: Note[] = [];
    collectNotes(el.content, all, all);
    out.push(...all.filter((n) => isTranslationMark(n) || isOpeningMark(n)), ...marksUnder(el, els[i + 1]));
  }
  return out;
}

/** Where the words that marks translate stand, outside speeches: what "translation only" takes out. */
export function translatedWords(script: Script): Range[] {
  const out: Range[] = [];
  for (const { parts } of markedParagraphs(script)) {
    for (const p of parts.parts) if (p.kind === 'passage' && p.translation) out.push(p.range);
  }
  return out;
}

/** Whether the script has at least one translation that prints. */
export function hasTranslations(script: Script): boolean {
  if (script.elements.some((el) => speeches(el).some((b) => b.children.some((c) => hasMark(c.content)) && speechParts(b).parts.some((p) => p.kind === 'passage' && p.translation !== null)))) return true;
  for (const { parts } of markedParagraphs(script)) {
    if (parts.parts.some((p) => p.kind === 'passage' && p.translation !== null)) return true;
  }
  return false;
}

export type MisplacedMark =
  /** Where marks mean nothing (a scene heading, a transition, a note alone): an ordinary note there. */
  | 'outside'
  /** Inside a speech, with no line of dialogue above it. */
  | 'noLine'
  /** In a paragraph, with nothing before it to translate. */
  | 'nothing'
  /** An opening mark with no translation after it in its paragraph, or followed by another one. */
  | 'opener'
  /** An opening mark where it means nothing: in a speech, a scene heading… */
  | 'openerOutside'
  /** Says nothing. */
  | 'empty';

function notesOutside(el: Element): Note[] {
  const out: Note[] = [];
  if (el.kind === 'noteBlock') out.push(...el.notes);
  else if ('content' in el) collectNotes(el.content, out, out);
  return out;
}

/** The marks that do nothing, in order: a translation that would never print, without a word. */
export function misplacedMarks(script: Script): { note: Note; why: MisplacedMark }[] {
  const out: { note: Note; why: MisplacedMark }[] = [];
  const outside = (notes: readonly Note[]): void => {
    for (const note of notes) {
      if (isTranslationMark(note)) out.push({ note, why: 'outside' });
      else if (isOpeningMark(note)) out.push({ note, why: 'openerOutside' });
    }
  };
  for (const entry of script.titlePage?.entries ?? []) {
    const notes: Note[] = [];
    for (const v of entry.values) collectNotes(v, notes, notes);
    outside(notes);
  }
  const els = script.elements;
  /** A block of notes whose marks belong to the centred lines or lyrics above it. */
  let taken: Element | null = null;
  for (let i = 0; i < els.length; i++) {
    const el = els[i]!;
    if (el === taken) continue;
    if (isParagraph(el)) {
      const under = marksUnder(el, els[i + 1]);
      const parts = paragraphParts(el.content, under);
      if (!parts) continue;
      if (under.length) taken = els[i + 1]!;
      const found: { note: Note; why: MisplacedMark }[] = [...parts.stray];
      for (const p of parts.parts) {
        if (p.kind !== 'passage') continue;
        for (const note of p.marks) if (!note.translation?.length) found.push({ note, why: 'empty' });
      }
      out.push(...found.sort((a, b) => a.note.range.start.offset - b.note.range.start.offset));
      continue;
    }
    const blocks = speeches(el);
    if (blocks.length === 0) {
      outside(notesOutside(el));
      continue;
    }
    for (const block of blocks) {
      const openers: Note[] = [];
      for (const child of [block.character, ...block.children]) {
        const notes: Note[] = [];
        if ('content' in child) collectNotes(child.content, [], notes);
        openers.push(...notes.filter(isOpeningMark));
      }
      const found: { note: Note; why: MisplacedMark }[] = openers.map((note) => ({ note, why: 'openerOutside' }));
      // Most speeches have no mark: nothing to cut.
      if (block.children.some((c) => hasMark(c.content))) {
        const { parts, stray } = speechParts(block);
        found.push(...stray.map((note): { note: Note; why: MisplacedMark } => ({ note, why: 'noLine' })));
        for (const p of parts) {
          if (p.kind !== 'passage') continue;
          for (const note of p.marks) if (!note.translation?.length) found.push({ note, why: 'empty' });
        }
      }
      out.push(...found.sort((a, b) => a.note.range.start.offset - b.note.range.start.offset));
    }
  }
  return out;
}
