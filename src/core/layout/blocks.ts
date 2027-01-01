/**
 * Turns body elements into blocks of rows, ready to be paginated.
 */

import type { Character, DialogueBlock, Element, Inline, Script } from '../ast';
import { inlineToPlainText } from '../parser/inline';
import { DUAL, FORMAT, SCENE_NUMBER_LEFT_END, SCENE_NUMBER_RIGHT, CENTER, type ElementFormat } from './geometry';
import { appendStyled, BOLD, dropStart, flatten, ITALIC, linesFor, plainStyled, runsFor, textWidth, wrap, type FlattenOptions, type StyledLine } from './text';
import type { Annotation, ItemKind, LayoutItem, LayoutOptions } from './types';
import { centeredFont, isFontMarker } from '../fonts';
import { fontLineRows, withoutFontMarkers } from './fontLines';
import { isMusicalNote } from '../notes';
import { marksUnder, paragraphParts, paragraphPieces, printedContent, speechParts, type ParagraphParts } from '../translation';

export type LineRole = 'heading' | 'action' | 'cue' | 'parenthetical' | 'dialogue' | 'lyrics' | 'other';

export interface BlockLine {
  readonly items: LayoutItem[];
  readonly role: LineRole;
  /** The text on this row ends a sentence (a good place to break a page). */
  readonly sentenceEnd: boolean;
  /**
   * A speech in two columns (spoken lines and their translation): how good a place to break
   * the page after this row is. Absent on any other row.
   * - 1: between two passages, both columns whole;
   * - 2: both columns at the end of a sentence;
   * - 3: the spoken column at the end of a sentence, the translation cut where it is.
   */
  readonly cutRank?: 1 | 2 | 3;
}

export interface Block {
  readonly kind: Element['kind'];
  spaceBefore: number;
  readonly lines: BlockLine[];
  /** How the block may be split across pages. */
  readonly split: 'none' | 'lines' | 'dialogue';
  /** Must stay on the same page as the beginning of the next block (scene headings). */
  readonly keepWithNext: boolean;
  pageBreakBefore: boolean;
  annotationsBefore: Annotation[];
  readonly annotationsAfter: Annotation[];
  /** For dialogue: the cue repeated at the top of the next page, and its source line. */
  readonly continuedCue?: string;
  readonly cueLine?: number;
  /** Column of (MORE) and of the repeated cue, when it is not that of a normal speech (two columns). */
  readonly cueCol?: number;
}

const SENTENCE_END = /[.!?…:;"”»)]$/;

function item(kind: ItemKind, col: number, t: StyledLine, slice: { start: number; end: number }, nextStart: number, fallbackLine: number): LayoutItem {
  const runs = runsFor(t, slice, nextStart);
  const { line, endLine } = linesFor(t, slice, fallbackLine);
  return { kind, col, runs, width: runs.reduce((w, r) => w + textWidth(r.text), 0), line, endLine };
}

/**
 * A line of lyrics as it is printed: the symbol, a space, the words, and the rows of a line
 * that wraps under the words. `first` and `rest` are the columns the first row and the others
 * stand in from the left of the lyrics.
 *
 * - A line that starts with a note the writer typed gets no second one; its rows go on under
 *   its words all the same.
 * - `continues`: the line goes on with one begun above (a translation stands between them):
 *   no symbol, and every row under the words.
 * - An empty line stays empty.
 */
function lyricLine(source: StyledLine, symbol: string, continues: boolean, fallbackLine: number): { line: StyledLine; first: number; rest: number } {
  const indent = textWidth(symbol) + 1;
  const spaces = source.text.length - source.text.trimStart().length;
  const t = dropStart(source, spaces);
  if (t.text === '') return { line: t, first: 0, rest: 0 };
  if (continues) return { line: t, first: indent, rest: indent };
  if (isMusicalNote(t.text[0])) {
    const words = t.text.slice(1);
    const typed = 1 + words.length - words.trimStart().length;
    return { line: t, first: 0, rest: typed < t.text.length ? typed : 0 };
  }
  const line = appendStyled([plainStyled(`${symbol} `, -1, t.line[0] ?? fallbackLine)], [t])[0]!;
  return { line, first: 0, rest: indent };
}

/** Wraps styled lines into rows at a fixed column. */
function rows(
  kind: ItemKind,
  role: LineRole,
  lines: StyledLine[],
  format: { left: number; right: number },
  options: {
    keepIndent?: boolean;
    align?: 'left' | 'right' | 'center';
    hangFirst?: number;
    fallbackLine: number;
    /** Lyrics: the symbol printed before each line (see `lyricLine`). */
    symbol?: string;
    /** Lyrics: the first line goes on with a line begun above its translation. */
    continues?: boolean;
  },
): BlockLine[] {
  const out: BlockLine[] = [];
  const width = format.right - format.left;
  lines.forEach((source, n) => {
    const hang = options.hangFirst ?? 0;
    const lyric = options.symbol ? lyricLine(source, options.symbol, n === 0 && !!options.continues, options.fallbackLine) : null;
    const t = lyric?.line ?? source;
    const first = lyric?.first ?? 0;
    const rest = lyric?.rest ?? 0;
    const slices = wrap(t.text, width - rest, options.keepIndent ?? false, width + hang - first);
    slices.forEach((slice, k) => {
      const next = slices[k + 1]?.start ?? Number.POSITIVE_INFINITY;
      let col = format.left + (k === 0 ? first - hang : rest);
      const it = item(kind, col, t, slice, next, options.fallbackLine);
      if (options.align === 'right') col = format.right - it.width;
      else if (options.align === 'center') col = CENTER - Math.floor(it.width / 2);
      const text = t.text.slice(slice.start, slice.end);
      out.push({ items: [{ ...it, col }], role, sentenceEnd: SENTENCE_END.test(text.trimEnd()) });
    });
  });
  return out;
}

function notesOf(lines: StyledLine[]): Annotation[] {
  return lines.flatMap((l) => l.notes.map((n): Annotation => ({ kind: 'note', text: n.text, line: n.line })));
}

/** The cue as printed: name and extensions, without "@" and "^". */
function cueLine(c: Character): StyledLine {
  const text = [c.name.text, ...c.extensions.map((e) => e.text)].join(' ');
  return plainStyled(text, c.name.range.start.offset, c.range.start.line);
}

function continuedCue(c: Character, label: string): string {
  const keep = c.extensions.map((e) => e.text).filter((e) => e.toUpperCase() !== label.toUpperCase());
  return [c.name.text, ...keep, label].join(' ');
}

/** Rows of a dialogue block placed at `offsets` (normal or one side of a dual dialogue). */
function dialogueRows(
  block: DialogueBlock,
  layout: DialogueColumns,
  symbol: string,
): { lines: BlockLine[]; notes: Annotation[] } {
  const line = block.character.range.start.line;
  const lines: BlockLine[] = rows('character', 'cue', [cueLine(block.character)], { left: layout.cueCol, right: layout.cueRight }, { fallbackLine: line });
  const notes: Annotation[] = [];
  for (const child of block.children) {
    const fallbackLine = child.range.start.line;
    // Translation marks are not printed here, and a line of notes alone leaves no gap.
    const printed = printedContent(child.content, fallbackLine);
    notes.push(...printed.notes.map((n): Annotation => ({ kind: 'note', text: n.text, line: n.range.start.line })));
    if (!printed.content) continue;
    const styled = flatten(printed.content, { italic: child.kind === 'lyrics' });
    if (child.kind === 'parenthetical') {
      lines.push(...rows('parenthetical', 'parenthetical', styled, { left: layout.parenLeft, right: layout.parenRight }, { hangFirst: 1, fallbackLine }));
    } else {
      const sung = child.kind === 'lyrics';
      lines.push(...rows(sung ? 'lyrics' : 'dialogue', sung ? 'lyrics' : 'dialogue', styled, { left: layout.textLeft, right: layout.textRight }, { fallbackLine, symbol: sung ? symbol : '' }));
    }
  }
  return { lines, notes };
}

/** A translation is in italics, and a word stressed in it is upright. */
const TRANSLATION: FlattenOptions = { italic: true, emphasisInverts: true };
/** Under lyrics, which are in italics, it is the translation that is upright. */
const UNDER_LYRICS: FlattenOptions = {};

/** The translations of a speech: beside the lines they translate (a second column), under them, or in their place. */
type TranslationPlace = { readonly left: number; readonly right: number } | 'under' | 'instead';

/**
 * Rows of a speech that has translations, for the versions that print them. Each passage
 * puts its translation, in italics, level with its first line (beside), right after its last
 * (under), or where its lines would be (instead). Null when the speech has no translation:
 * it then prints as usual.
 *
 * Under lyrics, themselves in italics, a translation is upright: two italic lines one under
 * the other could not be told apart.
 *
 * The translation of lyrics (every line it translates is sung) has the symbol of lyrics before
 * each of its lines, wherever it stands.
 */
function translatedRows(block: DialogueBlock, layout: DialogueColumns, place: TranslationPlace, symbol: string): { lines: BlockLine[]; notes: Annotation[] } | null {
  const { parts, notes } = speechParts(block);
  if (!parts.some((p) => p.kind === 'passage' && p.translation)) return null;
  const cue = block.character.range.start.line;
  const lines: BlockLine[] = rows('character', 'cue', [cueLine(block.character)], { left: layout.cueCol, right: layout.cueRight }, { fallbackLine: cue });
  const text = { left: layout.textLeft, right: layout.textRight };
  for (const part of parts) {
    if (part.kind === 'parenthetical') {
      const fallbackLine = part.node.range.start.line;
      const printed = printedContent(part.node.content, fallbackLine);
      if (printed.content) lines.push(...rows('parenthetical', 'parenthetical', flatten(printed.content), { left: layout.parenLeft, right: layout.parenRight }, { hangFirst: 1, fallbackLine }));
      continue;
    }
    const spoken = part.lines.flatMap((l) => rows(l.kind, l.kind, flatten(l.content, { italic: l.kind === 'lyrics' }), text, { fallbackLine: l.line, symbol: l.kind === 'lyrics' ? symbol : '' }));
    const fallbackLine = part.marks[0]?.range.start.line ?? cue;
    const sung = part.lines.every((l) => l.kind === 'lyrics');
    const upright = place === 'under' && sung;
    const translation = part.translation
      ? rows('translation', 'dialogue', flatten(part.translation, upright ? UNDER_LYRICS : TRANSLATION), typeof place === 'string' ? text : place, { fallbackLine, symbol: sung ? symbol : '' })
      : [];
    if (place === 'under') {
      lines.push(...spoken, ...translation);
      continue;
    }
    if (place === 'instead') {
      lines.push(...(part.translation ? translation : spoken));
      continue;
    }
    const n = Math.max(spoken.length, translation.length);
    for (let i = 0; i < n; i++) {
      const left = spoken[i];
      const right = translation[i];
      // A column is whole after its last row, and otherwise at the end of a sentence.
      const leftWhole = i >= spoken.length - 1 || left!.sentenceEnd;
      const rightWhole = i >= translation.length - 1 || right!.sentenceEnd;
      const cutRank = i === n - 1 ? 1 : leftWhole && rightWhole ? 2 : leftWhole ? 3 : undefined;
      lines.push({ items: [...(left?.items ?? []), ...(right?.items ?? [])], role: left?.role ?? 'dialogue', sentenceEnd: cutRank !== undefined, ...(cutRank ? { cutRank } : {}) });
    }
  }
  return { lines, notes: notes.map((n): Annotation => ({ kind: 'note', text: n.text, line: n.range.start.line })) };
}

/**
 * Rows of a paragraph that has translation marks (action, centred lines, lyrics), in the
 * version asked for. `make` wraps styled lines into the rows of the element.
 *
 * With translations on the side there is no second column outside a speech: each translation
 * goes under the words it translates, in italics, and the rest of the paragraph on a new row
 * under it. A page is not cut between the words and their translation, nor inside the
 * translation.
 *
 * `under`: how a translation under its words is set (upright under lyrics). In place of its
 * words it is in italics whatever the element.
 */
function translatedParagraphRows(
  parts: ParagraphParts,
  version: NonNullable<LayoutOptions['translations']>,
  base: FlattenOptions,
  under: FlattenOptions,
  make: (kind: 'own' | 'translation', lines: StyledLine[], fallbackLine: number, continues: boolean) => BlockLine[],
  fallbackLine: number,
): BlockLine[] {
  const out: BlockLine[] = [];
  let current: StyledLine[] | null = null;
  // The words under a translation on lines of its own go on with the line above it (the mark
  // stands inside the line).
  let continues = false;
  const flush = (translationFollows: boolean): void => {
    if (!current) return;
    const made = make('own', current, fallbackLine, continues);
    const last = made[made.length - 1];
    if (translationFollows && last) made[made.length - 1] = { ...last, sentenceEnd: false };
    out.push(...made);
    current = null;
    continues = false;
  };
  for (const piece of paragraphPieces(parts, version)) {
    const styled = flatten(piece.content, piece.kind !== 'translation' ? base : piece.ownLines ? under : { ...base, ...TRANSLATION });
    if (!piece.ownLines) {
      if (!current) continues = piece.continues === true;
      current = current ? appendStyled(current, styled) : styled;
      continue;
    }
    flush(true);
    const made = make('translation', styled, piece.mark?.range.start.line ?? fallbackLine, false);
    out.push(...made.map((l, i): BlockLine => ({ ...l, sentenceEnd: i === made.length - 1 })));
  }
  flush(false);
  return out;
}

interface DialogueColumns {
  cueCol: number;
  cueRight: number;
  parenLeft: number;
  parenRight: number;
  textLeft: number;
  textRight: number;
}

const SINGLE_DIALOGUE: DialogueColumns = {
  cueCol: FORMAT.character.left,
  cueRight: FORMAT.character.right,
  parenLeft: FORMAT.parenthetical.left,
  parenRight: FORMAT.parenthetical.right,
  textLeft: FORMAT.dialogue.left,
  textRight: FORMAT.dialogue.right,
};

function dualLayout(x: number): DialogueColumns {
  return {
    cueCol: x + DUAL.characterOffset,
    cueRight: x + DUAL.width,
    parenLeft: x + DUAL.parentheticalOffset,
    parenRight: x + DUAL.parentheticalOffset + DUAL.parentheticalWidth,
    textLeft: x,
    textRight: x + DUAL.width,
  };
}

function simple(kind: Element['kind'], format: ElementFormat, lines: BlockLine[], extra: Partial<Block> = {}): Block {
  return {
    kind,
    spaceBefore: format.spaceBefore,
    lines,
    split: 'lines',
    keepWithNext: false,
    pageBreakBefore: false,
    annotationsBefore: [],
    annotationsAfter: [],
    ...extra,
  };
}

function plain(nodes: readonly Inline[]): string {
  return inlineToPlainText(nodes).replace(/\s+/g, ' ').trim();
}

/** A note printed as italic rows at the action indent (option printNotes). */
function noteBlock(a: Annotation & { kind: 'note' }): Block {
  const styled = a.text.split('\n').map((t, i) => plainStyled(t, -1, a.line + i, ITALIC));
  return simple('noteBlock', FORMAT.action, rows('note', 'action', styled, FORMAT.action, { fallbackLine: a.line }));
}

/** Turns note annotations into printed blocks, before or after the block they were attached to. */
function printNotes(blocks: Block[], trailing: Annotation[]): { blocks: Block[]; trailing: Annotation[] } {
  const isNote = (a: Annotation): a is Annotation & { kind: 'note' } => a.kind === 'note';
  const out: Block[] = [];
  for (const b of blocks) {
    const before = b.annotationsBefore.filter(isNote).map(noteBlock);
    b.annotationsBefore = b.annotationsBefore.filter((a) => !isNote(a));
    if (before.length && b.pageBreakBefore) {
      before[0]!.pageBreakBefore = true;
      b.pageBreakBefore = false;
    }
    const after = b.annotationsAfter.filter(isNote).map(noteBlock);
    b.annotationsAfter.splice(0, b.annotationsAfter.length, ...b.annotationsAfter.filter((a) => !isNote(a)));
    out.push(...before, b, ...after);
  }
  out.push(...trailing.filter(isNote).map(noteBlock));
  return { blocks: out, trailing: trailing.filter((a) => !isNote(a)) };
}

export function buildBlocks(script: Script, options: LayoutOptions): { blocks: Block[]; trailing: Annotation[] } {
  const blocks: Block[] = [];
  let pending: Annotation[] = [];
  let pageBreak = false;
  let prev: Element | null = null;
  // Lines that print nothing: boneyard, and notes, sections and synopses on their own lines.
  const hidden = new Set<number>();
  for (const b of script.boneyards) for (let l = b.range.start.line; l <= b.range.end.line; l++) hidden.add(l);
  const hide = (el: Element): void => {
    for (let l = el.range.start.line; l <= el.range.end.line; l++) hidden.add(l);
  };

  /**
   * Blank rows between two action paragraphs: the blank lines typed between them, less one
   * for each stretch of lines that print nothing (a note or a hidden paragraph between two
   * blank lines must not leave a gap, as if it took room).
   */
  const blankRows = (from: number, to: number): number => {
    let blanks = 0;
    let stretches = 0;
    let inHidden = false;
    for (let l = from + 1; l < to; l++) {
      if (hidden.has(l)) {
        if (!inHidden) stretches++;
        inHidden = true;
      } else {
        blanks++;
        inHidden = false;
      }
    }
    return Math.max(1, blanks - stretches);
  };

  const push = (b: Block, el: Element): void => {
    b.annotationsBefore = pending;
    pending = [];
    b.pageBreakBefore = pageBreak;
    pageBreak = false;
    // "Fountain takes every carriage return as intent": extra blank lines between
    // action paragraphs are kept.
    if (b.kind === 'action' && prev?.kind === 'action') {
      b.spaceBefore = blankRows(prev.range.end.line, el.range.start.line);
    }
    blocks.push(b);
    prev = el;
  };

  /** Annotations for the ordinary notes of a paragraph cut into parts (its marks are not notes). */
  const noteAnnotations = (parts: ParagraphParts, fontMarkers = true): Annotation[] =>
    parts.notes.filter((n) => fontMarkers || !isFontMarker(n.text)).map((n): Annotation => ({ kind: 'note', text: n.text, line: n.range.start.line }));
  const version = options.translations ?? 'none';
  const symbol = options.lyricsSymbol ?? '';

  for (let index = 0; index < script.elements.length; index++) {
    const el = script.elements[index]!;
    // Marks on the line under centred lines or lyrics are theirs, not a block of notes.
    const under = marksUnder(el, script.elements[index + 1]);
    const parts = el.kind === 'action' || el.kind === 'centered' || el.kind === 'lyrics' ? paragraphParts(el.content, under) : null;
    if (under.length) {
      hide(script.elements[index + 1]!);
      index++;
    }
    switch (el.kind) {
      case 'section':
        hide(el);
        pending.push({ kind: 'section', depth: el.depth, text: el.title.text, line: el.range.start.line });
        continue;
      case 'synopsis':
        hide(el);
        pending.push({ kind: 'synopsis', text: plain(el.content), line: el.range.start.line });
        continue;
      case 'noteBlock':
        hide(el);
        for (const n of el.notes) pending.push({ kind: 'note', text: n.text, line: n.range.start.line });
        continue;
      case 'pageBreak':
        pageBreak = true;
        prev = null;
        continue;
      case 'sceneHeading': {
        const bold = options.boldSceneHeadings;
        const styled = flatten(el.content, { uppercase: true, bold });
        const lines = rows('sceneHeading', 'heading', styled, FORMAT.sceneHeading, { fallbackLine: el.range.start.line });
        const first = lines[0];
        if (el.sceneNumber && first) {
          const n = el.sceneNumber;
          const t = plainStyled(n.text, n.range.start.offset, n.range.start.line, bold ? BOLD : 0);
          const w = textWidth(n.text);
          const mk = (col: number): LayoutItem => ({ ...item('sceneNumber', col, t, { start: 0, end: n.text.length }, Infinity, n.range.start.line) });
          first.items.unshift(mk(SCENE_NUMBER_LEFT_END - w));
          first.items.push(mk(SCENE_NUMBER_RIGHT));
        }
        push(simple('sceneHeading', FORMAT.sceneHeading, lines, { split: 'none', keepWithNext: true, annotationsAfter: notesOf(styled) }), el);
        continue;
      }
      case 'action': {
        if (parts) {
          const lines = translatedParagraphRows(parts, version, {}, TRANSLATION, (kind, styled, fallbackLine) => rows(kind === 'own' ? 'action' : 'translation', 'action', styled, FORMAT.action, { keepIndent: kind === 'own', fallbackLine }), el.range.start.line);
          push(simple('action', FORMAT.action, lines, { annotationsAfter: noteAnnotations(parts) }), el);
          continue;
        }
        const styled = flatten(el.content);
        const lines = rows('action', 'action', styled, FORMAT.action, { keepIndent: true, fallbackLine: el.range.start.line });
        push(simple('action', FORMAT.action, lines, { annotationsAfter: notesOf(styled) }), el);
        continue;
      }
      case 'centered': {
        const font = centeredFont(el, script);
        if (parts) {
          // In a font the writer chose, a translation is a line in that font like the others.
          const lines = translatedParagraphRows(
            parts,
            version,
            {},
            TRANSLATION,
            (kind, styled, fallbackLine) =>
              font
                ? fontLineRows('centered', styled, font, fallbackLine).map((items): BlockLine => ({ items, role: 'other', sentenceEnd: false }))
                : rows(kind === 'own' ? 'centered' : 'translation', 'other', styled.map(withoutFontMarkers), FORMAT.centered, { align: 'center', fallbackLine }),
            el.range.start.line,
          );
          push(simple('centered', FORMAT.centered, lines, { ...(font ? { split: 'none' as const } : {}), annotationsAfter: noteAnnotations(parts, false) }), el);
          continue;
        }
        // Font markers choose a font; they are neither printed nor shown as notes.
        const styled = flatten(el.content).map(withoutFontMarkers);
        if (font) {
          // A line in a large font stays whole on one page.
          const lines = fontLineRows('centered', styled, font, el.range.start.line).map((items): BlockLine => ({ items, role: 'other', sentenceEnd: false }));
          push(simple('centered', FORMAT.centered, lines, { split: 'none', annotationsAfter: notesOf(styled) }), el);
          continue;
        }
        const lines = rows('centered', 'other', styled, FORMAT.centered, { align: 'center', fallbackLine: el.range.start.line });
        push(simple('centered', FORMAT.centered, lines, { annotationsAfter: notesOf(styled) }), el);
        continue;
      }
      case 'transition': {
        const styled = flatten(el.content);
        const lines = rows('transition', 'other', styled, FORMAT.transition, { align: 'right', fallbackLine: el.range.start.line });
        push(simple('transition', FORMAT.transition, lines, { split: 'none', annotationsAfter: notesOf(styled) }), el);
        continue;
      }
      case 'lyrics': {
        if (parts) {
          // Every printed line of a song has the symbol, its translation too.
          const lines = translatedParagraphRows(
            parts,
            version,
            { italic: true },
            UNDER_LYRICS,
            (kind, styled, fallbackLine, continues) => rows(kind === 'own' ? 'lyrics' : 'translation', 'lyrics', styled, FORMAT.lyrics, { fallbackLine, symbol, continues }),
            el.range.start.line,
          );
          push(simple('lyrics', { ...FORMAT.lyrics, spaceBefore: 1 }, lines, { annotationsAfter: noteAnnotations(parts) }), el);
          continue;
        }
        const styled = flatten(el.content, { italic: true });
        const lines = rows('lyrics', 'lyrics', styled, FORMAT.lyrics, { fallbackLine: el.range.start.line, symbol });
        push(simple('lyrics', { ...FORMAT.lyrics, spaceBefore: 1 }, lines, { annotationsAfter: notesOf(styled) }), el);
        continue;
      }
      case 'dialogueBlock': {
        // Bilingual: the speech in the left column, its translation in the right one.
        const columns = dualLayout(DUAL.columns[0]);
        const bilingual = options.translations === 'side' ? translatedRows(el, columns, { left: DUAL.columns[1], right: DUAL.columns[1] + DUAL.width }, symbol) : null;
        if (bilingual) {
          push(
            simple('dialogueBlock', FORMAT.character, bilingual.lines, {
              split: bilingual.lines.length > 1 ? 'dialogue' : 'none',
              annotationsAfter: bilingual.notes,
              continuedCue: continuedCue(el.character, options.continuedLabel),
              cueLine: el.character.range.start.line,
              cueCol: columns.cueCol,
            }),
            el,
          );
          continue;
        }
        // Translation only: a normal speech, each translated passage replaced by its translation.
        const { lines, notes } = (options.translations === 'only' ? translatedRows(el, SINGLE_DIALOGUE, 'instead', symbol) : null) ?? dialogueRows(el, SINGLE_DIALOGUE, symbol);
        push(
          simple('dialogueBlock', FORMAT.character, lines, {
            split: lines.length > 1 ? 'dialogue' : 'none',
            annotationsAfter: notes,
            continuedCue: continuedCue(el.character, options.continuedLabel),
            cueLine: el.character.range.start.line,
          }),
          el,
        );
        continue;
      }
      case 'dualDialogue': {
        // Bilingual: no room for four columns, so each side has its translations under its lines.
        const place = options.translations === 'side' ? 'under' : options.translations === 'only' ? 'instead' : null;
        const side = (block: DialogueBlock, columns: DialogueColumns): { lines: BlockLine[]; notes: Annotation[] } =>
          (place ? translatedRows(block, columns, place, symbol) : null) ?? dialogueRows(block, columns, symbol);
        const left = side(el.left, dualLayout(DUAL.columns[0]));
        const right = side(el.right, dualLayout(DUAL.columns[1]));
        const n = Math.max(left.lines.length, right.lines.length);
        const lines: BlockLine[] = [];
        for (let i = 0; i < n; i++) {
          const items = [...(left.lines[i]?.items ?? []), ...(right.lines[i]?.items ?? [])];
          lines.push({ items, role: 'other', sentenceEnd: false });
        }
        push(simple('dualDialogue', FORMAT.character, lines, { split: 'none', annotationsAfter: [...left.notes, ...right.notes] }), el);
        continue;
      }
    }
  }
  return options.printNotes ? printNotes(blocks, pending) : { blocks, trailing: pending };
}
