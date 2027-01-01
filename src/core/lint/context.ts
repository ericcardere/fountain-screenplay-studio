/**
 * Everything rules need, computed once per run: source lines, what each line
 * is (according to the parser), boneyard and note regions, character names.
 */

import type { Character, DialogueBlock, Element, Inline, Note, Range, Script } from '../ast';
import { LineIndex } from '../parser/source';
import type { LintConfig } from './types';

export interface SourceLine {
  readonly index: number;
  readonly text: string;
  /** Offset of the first character. */
  readonly start: number;
  /** Offset just after the last character (before the line ending). */
  readonly end: number;
  /** The line ending: "\n", "\r\n", "\r" or "" for the last line. */
  readonly eol: string;
}

export type LineRole =
  | 'blank'
  | 'boneyard'
  | 'title'
  | 'heading'
  | 'action'
  | 'cue'
  | 'parenthetical'
  | 'dialogue'
  | 'lyrics'
  | 'transition'
  | 'centered'
  | 'section'
  | 'synopsis'
  | 'note'
  | 'pageBreak';

export interface CueInfo {
  readonly character: Character;
  readonly block: DialogueBlock;
}

function splitLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c === 10 || c === 13) {
      const eol = c === 13 && source.charCodeAt(i + 1) === 10 ? '\r\n' : source[i] ?? '\n';
      lines.push({ index: lines.length, text: source.slice(start, i), start, end: i, eol });
      i += eol.length - 1;
      start = i + 1;
    }
  }
  lines.push({ index: lines.length, text: source.slice(start), start, end: source.length, eol: '' });
  return lines;
}

function collectNotes(nodes: readonly Inline[], out: Note[]): void {
  for (const n of nodes) {
    if (n.kind === 'note') out.push(n);
    else if (n.kind === 'emphasis') collectNotes(n.children, out);
  }
}

function inRanges(sorted: readonly Range[], offset: number): boolean {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = sorted[mid];
    if (!r) return false;
    if (offset < r.start.offset) hi = mid - 1;
    else if (offset >= r.end.offset) lo = mid + 1;
    else return true;
  }
  return false;
}

export class LintContext {
  readonly lines: readonly SourceLine[];
  readonly roles: LineRole[];
  /** Top-level element covering each line (null for blank lines, boneyard, title page). */
  readonly elementOfLine: (Element | null)[];
  /** Every dialogue block, including both sides of dual dialogues, in order. */
  readonly dialogueBlocks: readonly DialogueBlock[];
  private readonly index: LineIndex;
  private readonly boneyardRanges: readonly Range[];
  private readonly noteRanges: readonly Range[];
  private cueCache: Map<string, CueInfo[]> | null = null;

  constructor(
    readonly script: Script,
    readonly source: string,
    readonly config: LintConfig,
  ) {
    this.index = new LineIndex(source);
    this.lines = splitLines(source);
    const n = this.lines.length;
    this.roles = Array.from({ length: n }, (_, i) => (/^\s*$/.test(this.lines[i]?.text ?? '') ? 'blank' : 'boneyard'));
    this.elementOfLine = Array.from({ length: n }, () => null);
    this.boneyardRanges = script.boneyards.map((b) => b.range);

    const notes: Note[] = [];
    const blocks: DialogueBlock[] = [];
    const mark = (r: Range, role: LineRole, el: Element | null): void => {
      for (let l = r.start.line; l <= r.end.line && l < n; l++) {
        this.roles[l] = role;
        if (el) this.elementOfLine[l] = el;
      }
    };
    if (script.titlePage) {
      mark(script.titlePage.range, 'title', null);
      for (const e of script.titlePage.entries) for (const v of e.values) collectNotes(v, notes);
    }
    const markBlock = (b: DialogueBlock, el: Element): void => {
      blocks.push(b);
      mark(b.range, 'dialogue', el);
      mark(b.character.range, 'cue', el);
      for (const c of b.children) {
        mark(c.range, c.kind === 'dialogue' ? 'dialogue' : c.kind, el);
        collectNotes(c.content, notes);
      }
    };
    for (const el of script.elements) {
      switch (el.kind) {
        case 'sceneHeading':
          mark(el.range, 'heading', el);
          collectNotes(el.content, notes);
          break;
        case 'noteBlock':
          mark(el.range, 'note', el);
          notes.push(...el.notes);
          break;
        case 'dialogueBlock':
          markBlock(el, el);
          break;
        case 'dualDialogue':
          markBlock(el.left, el);
          markBlock(el.right, el);
          break;
        case 'section':
          mark(el.range, 'section', el);
          break;
        case 'pageBreak':
          mark(el.range, 'pageBreak', el);
          break;
        default:
          mark(el.range, el.kind, el);
          collectNotes(el.content, notes);
      }
    }
    // Lines that only hold boneyard keep the 'boneyard' role; others not covered are blank.
    for (let l = 0; l < n; l++) {
      const line = this.lines[l];
      if (!line || this.roles[l] !== 'boneyard') continue;
      if (!this.lineFullyInBoneyard(line)) this.roles[l] = 'blank';
    }
    this.noteRanges = notes.map((x) => x.range).sort((a, b) => a.start.offset - b.start.offset);
    this.dialogueBlocks = blocks;
  }

  private lineFullyInBoneyard(line: SourceLine): boolean {
    for (let o = line.start; o < line.end; o++) {
      if (!/\s/.test(this.source[o] ?? '') && !this.inBoneyard(o)) return false;
    }
    return line.end > line.start;
  }

  range(start: number, end: number): Range {
    return { start: this.index.pos(start), end: this.index.pos(Math.max(start, end)) };
  }

  /** Range within a line, by character index. */
  lineRange(line: SourceLine, from = 0, to = line.text.length): Range {
    return this.range(line.start + from, line.start + to);
  }

  /** Range covering the line's text without surrounding whitespace. */
  trimmedLineRange(line: SourceLine): Range {
    const from = line.text.length - line.text.trimStart().length;
    const to = line.text.trimEnd().length;
    return this.lineRange(line, from, Math.max(from, to));
  }

  inBoneyard(offset: number): boolean {
    return inRanges(this.boneyardRanges, offset);
  }

  inNote(offset: number): boolean {
    return inRanges(this.noteRanges, offset);
  }

  /** Offset is plain script text: not in boneyard, not in a note. */
  isScriptText(offset: number): boolean {
    return !this.inBoneyard(offset) && !this.inNote(offset);
  }

  isBlank(index: number): boolean {
    const l = this.lines[index];
    return l === undefined || /^\s*$/.test(l.text);
  }

  /** Character cues grouped by name (uppercase, as written). */
  get cues(): Map<string, CueInfo[]> {
    if (!this.cueCache) {
      const map = new Map<string, CueInfo[]>();
      for (const block of this.dialogueBlocks) {
        const name = block.character.name.text.toUpperCase();
        if (!name) continue;
        const list = map.get(name) ?? [];
        list.push({ character: block.character, block });
        map.set(name, list);
      }
      this.cueCache = map;
    }
    return this.cueCache;
  }

  /** End-of-line sequence to use when inserting lines. */
  get eol(): string {
    return this.lines.find((l) => l.eol !== '')?.eol ?? '\n';
  }
}
