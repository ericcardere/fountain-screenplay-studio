/**
 * Body parser: turns lines into elements.
 *
 * Context rules from the spec:
 * - Scene heading (natural): blank line before AND after, starts with INT/EXT/…
 * - Transition (natural): blank line before and after, uppercase, ends with "TO:".
 * - Character (natural): blank line before, NO blank line after, uppercase.
 * - Forced markers (. ! @ > ~ = #) and page breaks are recognised on any line
 *   outside a dialogue block.
 * - Inside a dialogue block, lines are parentheticals, lyrics or dialogue,
 *   until a blank line. A line of exactly two spaces keeps the block going.
 * - A line of exactly two spaces also keeps a paragraph going while a note `[[` is open.
 * See docs/parser.md for every decision.
 */

import type {
  Action,
  Centered,
  Character,
  Dialogue,
  DialogueBlock,
  Element,
  Inline,
  Lyrics,
  Note,
  NoteBlock,
  Parenthetical,
  Range,
  SceneHeading,
  SceneHeadingParts,
  Span,
  Transition,
} from '../ast';
import { leadingWhitespace, trimmedEnd, trimmedSegment, type ParseContext } from './context';
import type { Segment } from './inline';
import {
  HEADING_PARTS_PREFIX,
  HEADING_SEPARATOR,
  SCENE_NUMBER,
  hasSceneHeadingPrefix,
  isForcedAction,
  isForcedCharacter,
  isForcedSceneHeading,
  isForcedTransition,
  isLyrics,
  isNaturalCharacterCue,
  isNaturalTransition,
  isPageBreak,
  isParenthetical,
  isTwoSpaceLine,
  isWhitespaceOnly,
  matchCentered,
  matchSection,
  matchSynopsis,
  splitCue,
} from './patterns';

type DialogueChild =
  | { kind: 'parenthetical'; seg: Segment }
  | { kind: 'lyrics'; seg: Segment; start: number }
  | { kind: 'dialogue'; segs: Segment[] };

type Open =
  | { type: 'action'; start: number; forceMarker: Range | null; segs: Segment[] }
  | { type: 'centered'; start: number; end: number; segs: Segment[] }
  | { type: 'lyrics'; start: number; segs: Segment[] }
  | { type: 'dialogue'; start: number; character: Character; children: DialogueChild[] };

/** Tracks whether a `[[` is still open after reading `text`. */
function noteStateAfter(open: boolean, text: string): boolean {
  let state = open;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
    } else if (c === '[' && text[i + 1] === '[') {
      state = true;
      i++;
    } else if (c === ']' && text[i + 1] === ']') {
      state = false;
      i++;
    }
  }
  return state;
}

function segEnd(seg: Segment): number {
  return seg.start + seg.text.length;
}

export function parseBody(ctx: ParseContext, startLine: number): Element[] {
  const lines = ctx.lines;
  const elements: Element[] = [];
  let open: Open | null = null;
  let noteOpen = false;
  let prevBlank = true;

  const close = (): void => {
    if (open) emit(ctx, elements, open);
    open = null;
    noteOpen = false;
  };

  for (let i = startLine; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const text = line.text;

    if (isWhitespaceOnly(text)) {
      const current: Open | null = open;
      const continues =
        isTwoSpaceLine(text) && current !== null && (current.type === 'dialogue' || noteOpen);
      if (!continues || current === null) {
        close();
        prevBlank = true;
        continue;
      }
      const empty: Segment = { text: '', start: line.start };
      if (current.type === 'dialogue') {
        const last = current.children[current.children.length - 1];
        if (last && last.kind === 'dialogue') last.segs.push(empty);
        else current.children.push({ kind: 'dialogue', segs: [empty] });
      } else {
        current.segs.push(empty);
      }
      continue;
    }

    const lead = leadingWhitespace(text);
    const end = trimmedEnd(text);
    const t = text.slice(lead, end);
    const tStart = line.start + lead;
    const tEnd = line.start + end;

    // --- Inside a dialogue block -------------------------------------------
    const current: Open | null = open;
    if (current !== null && current.type === 'dialogue') {
      if (isPageBreak(t)) {
        close();
        elements.push({ kind: 'pageBreak', range: ctx.range(tStart, tEnd) });
        prevBlank = false;
        continue;
      }
      if (isParenthetical(t)) {
        current.children.push({ kind: 'parenthetical', seg: { text: t, start: tStart } });
      } else if (isLyrics(t)) {
        current.children.push({ kind: 'lyrics', seg: trimmedSegment(t, tStart, 1), start: tStart });
      } else {
        const seg: Segment = { text: t, start: tStart };
        const last = current.children[current.children.length - 1];
        if (last && last.kind === 'dialogue') last.segs.push(seg);
        else current.children.push({ kind: 'dialogue', segs: [seg] });
      }
      noteOpen = noteStateAfter(noteOpen, t);
      continue;
    }

    const atParagraphStart = prevBlank;
    prevBlank = false;
    const nextLine = lines[i + 1];
    const nextBlank = nextLine === undefined || isWhitespaceOnly(nextLine.text);

    // --- Elements recognised on any line ------------------------------------
    if (isPageBreak(t)) {
      close();
      elements.push({ kind: 'pageBreak', range: ctx.range(tStart, tEnd) });
      continue;
    }
    const section = matchSection(t);
    if (section) {
      close();
      const title = trimmedSegment(t, tStart, section.titleOffset);
      elements.push({
        kind: 'section',
        depth: section.depth,
        title: ctx.span(title.start, segEnd(title)),
        range: ctx.range(tStart, tEnd),
      });
      continue;
    }
    const synopsis = matchSynopsis(t);
    if (synopsis) {
      close();
      const seg = trimmedSegment(t, tStart, synopsis.contentOffset);
      elements.push({ kind: 'synopsis', content: ctx.inline([seg]), range: ctx.range(tStart, tEnd) });
      continue;
    }
    if (isForcedAction(t)) {
      close();
      const forced: Open = {
        type: 'action',
        start: tStart,
        forceMarker: ctx.range(tStart, tStart + 1),
        segs: [{ text: t.slice(1), start: tStart + 1 }],
      };
      open = forced;
      noteOpen = noteStateAfter(false, t);
      continue;
    }
    if (isForcedSceneHeading(t)) {
      close();
      elements.push(buildHeading(ctx, t, tStart, true));
      continue;
    }
    const centered = matchCentered(t);
    if (centered) {
      const seg = trimmedSegment(t, tStart, centered.contentStart, centered.contentEnd);
      if (current !== null && current.type === 'centered') {
        current.segs.push(seg);
        current.end = tEnd;
      } else {
        close();
        open = { type: 'centered', start: tStart, end: tEnd, segs: [seg] };
      }
      continue;
    }
    if (isForcedTransition(t)) {
      close();
      const seg = trimmedSegment(t, tStart, 1);
      elements.push({
        kind: 'transition',
        forceMarker: ctx.range(tStart, tStart + 1),
        content: ctx.inline([seg]),
        range: ctx.range(tStart, tEnd),
      } satisfies Transition);
      continue;
    }
    if (isLyrics(t)) {
      const seg = trimmedSegment(t, tStart, 1);
      if (current !== null && current.type === 'lyrics') {
        current.segs.push(seg);
      } else {
        close();
        open = { type: 'lyrics', start: tStart, segs: [seg] };
      }
      continue;
    }
    if (isForcedCharacter(t)) {
      close();
      open = { type: 'dialogue', start: tStart, character: buildCharacter(ctx, t, tStart, true), children: [] };
      continue;
    }

    // --- Elements that need blank lines around them ------------------------
    if (atParagraphStart) {
      if (nextBlank && hasSceneHeadingPrefix(t)) {
        close();
        elements.push(buildHeading(ctx, t, tStart, false));
        continue;
      }
      if (nextBlank && isNaturalTransition(t)) {
        close();
        elements.push({
          kind: 'transition',
          forceMarker: null,
          content: ctx.inline([{ text: t, start: tStart }]),
          range: ctx.range(tStart, tEnd),
        } satisfies Transition);
        continue;
      }
      if (!nextBlank && isNaturalCharacterCue(t)) {
        close();
        open = { type: 'dialogue', start: tStart, character: buildCharacter(ctx, t, tStart, false), children: [] };
        continue;
      }
    }

    // --- Action (indentation kept) ------------------------------------------
    const seg: Segment = { text: text.slice(0, end), start: line.start };
    const cur: Open | null = open;
    if (cur !== null && cur.type === 'action') {
      cur.segs.push(seg);
    } else {
      close();
      open = { type: 'action', start: line.start, forceMarker: null, segs: [seg] };
    }
    noteOpen = noteStateAfter(noteOpen, text);
  }
  close();
  return elements;
}

function lastSegEnd(segs: readonly Segment[], fallback: number): number {
  const last = segs[segs.length - 1];
  return last ? segEnd(last) : fallback;
}

function emit(ctx: ParseContext, elements: Element[], open: Open): void {
  switch (open.type) {
    case 'action': {
      const content = ctx.inline(open.segs);
      const range = ctx.range(open.start, lastSegEnd(open.segs, open.start));
      const notes = notesOnly(content);
      if (notes && open.forceMarker === null) {
        elements.push({ kind: 'noteBlock', notes, range } satisfies NoteBlock);
      } else {
        elements.push({ kind: 'action', forceMarker: open.forceMarker, content, range } satisfies Action);
      }
      return;
    }
    case 'centered':
      elements.push({
        kind: 'centered',
        content: ctx.inline(open.segs),
        range: ctx.range(open.start, open.end),
      } satisfies Centered);
      return;
    case 'lyrics':
      elements.push({
        kind: 'lyrics',
        content: ctx.inline(open.segs),
        range: ctx.range(open.start, lastSegEnd(open.segs, open.start)),
      } satisfies Lyrics);
      return;
    case 'dialogue': {
      const children: (Parenthetical | Dialogue | Lyrics)[] = [];
      let cleanEnd = -1;
      for (const child of open.children) {
        if (child.kind === 'parenthetical') {
          children.push({
            kind: 'parenthetical',
            content: ctx.inline([child.seg]),
            range: ctx.range(child.seg.start, segEnd(child.seg)),
          });
          cleanEnd = segEnd(child.seg);
        } else if (child.kind === 'lyrics') {
          children.push({
            kind: 'lyrics',
            content: ctx.inline([child.seg]),
            range: ctx.range(child.start, segEnd(child.seg)),
          });
          cleanEnd = segEnd(child.seg);
        } else {
          const first = child.segs[0];
          const s = first ? first.start : open.start;
          const e = lastSegEnd(child.segs, s);
          children.push({ kind: 'dialogue', content: ctx.inline(child.segs), range: ctx.range(s, e) });
          cleanEnd = e;
        }
      }
      const range: Range =
        cleanEnd >= 0
          ? { start: open.character.range.start, end: ctx.range(cleanEnd, cleanEnd).end }
          : open.character.range;
      const block: DialogueBlock = { kind: 'dialogueBlock', character: open.character, children, range };
      if (block.character.dualMarker) {
        const prev = elements[elements.length - 1];
        if (prev && prev.kind === 'dialogueBlock') {
          elements.pop();
          elements.push({
            kind: 'dualDialogue',
            left: prev,
            right: block,
            range: { start: prev.range.start, end: block.range.end },
          });
          return;
        }
        ctx.issues.push({ code: 'orphan-dual-marker', range: block.character.dualMarker });
      }
      elements.push(block);
      return;
    }
  }
}

/** Returns the notes if the content is made only of notes and whitespace. */
function notesOnly(content: readonly Inline[]): Note[] | null {
  const notes: Note[] = [];
  for (const n of content) {
    if (n.kind === 'note') notes.push(n);
    else if (n.kind === 'lineBreak') continue;
    else if (n.kind === 'text' && n.value.trim() === '') continue;
    else return null;
  }
  return notes.length > 0 ? notes : null;
}

function buildHeading(ctx: ParseContext, t: string, tStart: number, forced: boolean): SceneHeading {
  let body = t;
  let bodyStart = tStart;
  let forceMarker: Range | null = null;
  if (forced) {
    forceMarker = ctx.range(tStart, tStart + 1);
    body = t.slice(1);
    bodyStart = tStart + 1;
  }
  let sceneNumber: Span | null = null;
  const m = SCENE_NUMBER.exec(body);
  if (m && m[1] !== undefined) {
    const valueStart = bodyStart + m.index + m[0].indexOf('#') + 1;
    sceneNumber = ctx.span(valueStart, valueStart + m[1].length);
    body = body.slice(0, m.index);
  }
  const seg = trimmedSegment(body, bodyStart);
  return {
    kind: 'sceneHeading',
    forceMarker,
    content: ctx.inline([seg]),
    sceneNumber,
    parts: headingParts(ctx, seg),
    range: ctx.range(tStart, tStart + t.length),
  };
}

function headingParts(ctx: ParseContext, seg: Segment): SceneHeadingParts {
  // Notes are masked (same length, no whitespace) so that a dash inside a note
  // does not split the heading.
  const masked = seg.text.replace(/\[\[[\s\S]*?\]\]/g, (n) => 'x'.repeat(n.length));
  const pm = HEADING_PARTS_PREFIX.exec(masked);
  const prefix = pm ? ctx.span(seg.start, seg.start + pm[0].length) : null;
  let p = pm ? pm[0].length : 0;
  while (p < masked.length && /[\s.]/.test(masked[p] ?? '') && pm) p++;

  const segments: Span[] = [];
  const separators: Span[] = [];
  const re = new RegExp(HEADING_SEPARATOR.source, 'g');
  re.lastIndex = p;
  let pieceStart = p;
  let sm: RegExpExecArray | null;
  const pushPiece = (from: number, to: number): void => {
    const piece = trimmedSegment(seg.text, seg.start, from, to);
    segments.push(ctx.span(piece.start, segEnd(piece)));
  };
  while ((sm = re.exec(masked)) !== null) {
    pushPiece(pieceStart, sm.index);
    separators.push(ctx.span(seg.start + sm.index, seg.start + sm.index + sm[0].length));
    pieceStart = sm.index + sm[0].length;
  }
  if (pieceStart < masked.length || segments.length > 0) pushPiece(pieceStart, masked.length);
  return { prefix, segments, separators };
}

function buildCharacter(ctx: ParseContext, t: string, tStart: number, forced: boolean): Character {
  let body = t;
  let bodyStart = tStart;
  let forceMarker: Range | null = null;
  if (forced) {
    forceMarker = ctx.range(tStart, tStart + 1);
    body = t.slice(1);
    bodyStart = tStart + 1;
  }
  const parts = splitCue(body);
  return {
    kind: 'character',
    forceMarker,
    name: ctx.span(bodyStart + parts.nameStart, bodyStart + parts.nameEnd),
    extensions: parts.extensions.map((e) => ctx.span(bodyStart + e.start, bodyStart + e.end)),
    dualMarker: parts.dual !== null ? ctx.range(bodyStart + parts.dual, bodyStart + parts.dual + 1) : null,
    range: ctx.range(tStart, tStart + t.length),
  };
}
