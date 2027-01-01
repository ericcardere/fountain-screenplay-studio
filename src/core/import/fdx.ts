/**
 * Import from Final Draft (.fdx) to Fountain.
 *
 * Each Final Draft paragraph becomes the Fountain element of the same kind, written
 * so that Fountain reads it back as that kind: forcing marks (".", "!", "@", ">")
 * where the text alone would be read differently, a backslash before a character
 * that would otherwise mean something at the start of a line, emphasis markers for
 * bold, italics and underline (never across a line break), escapes for literal
 * "*", "_", "\", "[[" and "/*".
 *
 * Final Draft has no sections or synopses; our export stores them in script notes ("# Act
 * One", "= …") and scene summaries, and the import puts them back. Other script notes become
 * Fountain notes. Struck-out and hidden text (cut by the writer but kept) goes to boneyard:
 * kept, not printed. The title page is free text in Final Draft: its lines are matched to
 * Fountain keys by their place and content (see docs/fdx-import.md). The header and the footer
 * of the pages become two more of its lines, without the page number (see pageTexts.ts).
 * Things Fountain cannot hold (revisions, colours, tags, page layout) are left out.
 */

import { hasSceneHeadingPrefix, isNaturalCharacterCue, isNaturalTransition, knownTitleKey, matchTitleKey } from '../parser/patterns';
import { wrap } from '../layout/text';
import { formatFontSpec, FONT_SIZE_RANGE, sameFont, type FontSpec } from '../fonts';
import { BEAMED_NOTES, isMusicalNote } from '../notes';
import { LEFT_OUT, NUMBER, pageText, withoutBraces } from './pageTexts';
import { elements, parseXml, textContent, XmlError, type XmlElement } from './xml';

export interface FdxImportResult {
  readonly fountain: string;
  /** Paragraph types Final Draft has and Fountain has not, imported as action, with their count. */
  readonly unknownTypes: readonly { readonly type: string; readonly count: number }[];
  /** Dual dialogues with the same name on both sides (see `ImportedTranslations`). */
  readonly translations: ImportedTranslations;
}

/**
 * Nobody talks over their own voice: a dual dialogue with the same name on both sides is a
 * speech and its translation (our export writes a bilingual script that way).
 */
export interface ImportedTranslations {
  /** Those read as one speech with translation marks. */
  readonly read: number;
  /** Those whose two sides could not be matched, left as dual dialogues. */
  readonly kept: number;
}

export interface FdxImportOptions {
  /**
   * The symbol the page prints before each line of lyrics (the layout's option of the same
   * name; two beamed notes when absent). Our export writes it at the start of those lines, and
   * the page will print it again: the import takes it out. Empty: nothing is taken out.
   */
  readonly lyricsSymbol?: string;
}

export class FdxImportError extends Error {
  constructor(readonly reason: 'notXml' | 'notFinalDraft' | 'noScript', detail = '') {
    super(`${reason}${detail ? `: ${detail}` : ''}`);
  }
}

interface Run {
  readonly text: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  /** Struck out or hidden in Final Draft: cut by the writer, kept. */
  readonly hidden: boolean;
  /** Written as is (boneyard markers), never escaped. */
  readonly raw?: boolean;
  /** Font and size of its own (Text Font, Size), when the file says. */
  readonly font?: string;
  readonly size?: number;
}

type Block = string[];

/** An empty action paragraph: the space an empty Final Draft paragraph takes. */
const SPACER = '!';

// ---------------------------------------------------------------------------
// Text

const styleSet = (style: string): ReadonlySet<string> => new Set(style.split('+').map((s) => s.trim().toLowerCase()));

/**
 * The styled runs of a paragraph. A text without a Style attribute takes the style of its
 * element (`elementStyle`, from the file's element settings), as in Final Draft; a Style
 * attribute gives the whole style of the text. Capitals of the element apply either way.
 */
function runsOf(p: XmlElement, elementStyle: ReadonlySet<string> = new Set()): Run[] {
  return elements(p, 'Text').map((t) => {
    // A run with a style of its own takes only that one (Final Draft prints "WALTER (cont'd)"
    // when "(cont'd)" has Style="" in a character paragraph, whose element is in capitals).
    const own = t.attrs['Style'];
    const style = own === undefined ? elementStyle : styleSet(own);
    const raw = textContent(t).replace(/\r\n?/g, '\n');
    const font = t.attrs['Font']?.trim();
    const size = Number(t.attrs['Size']);
    return {
      text: style.has('allcaps') ? raw.toUpperCase() : raw,
      bold: style.has('bold'),
      italic: style.has('italic'),
      underline: style.has('underline'),
      hidden: style.has('strikeout') || style.has('hiddentext'),
      ...(font ? { font } : {}),
      ...(size > 0 ? { size } : {}),
    };
  });
}

/**
 * The font a writer chose for a line (a title in Arial 72): that of its first text, when it
 * is not the script's (Courier at 12 pt). Bold or italic when all of its text is.
 */
function chosenFont(runs: readonly Run[]): FontSpec | null {
  const visible = runs.filter((r) => r.text.trim() && !r.hidden && !r.raw);
  const first = visible[0];
  if (!first || (!first.font && !first.size)) return null;
  const family = first.font ?? 'Courier';
  const size = Math.round((first.size ?? 12) * 100) / 100;
  if (/courier/i.test(family) && size === 12) return null;
  if (size < FONT_SIZE_RANGE.min || size > FONT_SIZE_RANGE.max) return null;
  return { family, size, bold: visible.every((r) => r.bold), italic: visible.every((r) => r.italic) };
}

/** Runs in a chosen font without the style the font already says (no "**" around a bold title). */
function withoutFontStyle(runs: Run[], font: FontSpec | null): Run[] {
  if (!font || (!font.bold && !font.italic)) return runs;
  return runs.map((r) => ({ ...r, bold: font.bold ? false : r.bold, italic: font.italic ? false : r.italic }));
}

/** Boneyard text: "*" "/" would close it early. */
const boneyardSafe = (s: string): string => s.replace(/\*\//g, '* /');

/** Every run with text is struck out or hidden: the whole paragraph was cut. */
function wholeParagraphHidden(p: XmlElement, elementStyle: ReadonlySet<string>): boolean {
  const runs = runsOf(p, elementStyle).filter((r) => r.text.trim());
  return runs.length > 0 && runs.every((r) => r.hidden);
}

const plainOf = (runs: readonly Run[]): string => runs.map((r) => r.text).join('');

/** Splits runs into lines (Final Draft keeps line breaks inside a paragraph's text). */
function lineRuns(runs: readonly Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const r of runs) {
    r.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ ...r, text: part });
    });
  }
  return lines;
}

/** One line of runs cut into the rows it takes when printed `width` characters wide. */
function wrapRuns(runs: readonly Run[], width: number): Run[][] {
  const slices = wrap(plainOf(runs), width);
  if (slices.length <= 1) return [[...runs]];
  return slices.map(({ start, end }) => {
    const row: Run[] = [];
    let at = 0;
    for (const r of runs) {
      const from = Math.max(start, at) - at;
      const to = Math.min(end, at + r.text.length) - at;
      if (to > from) row.push({ ...r, text: r.text.slice(from, to) });
      at += r.text.length;
    }
    return row;
  });
}

const PLAIN: Run = { text: '', bold: false, italic: false, underline: false, hidden: false };

/**
 * A line of lyrics as our export writes it inside a speech: all in italics, a musical note
 * first (the symbol of lyrics, or a note the writer typed). The programs have no lyrics
 * element: this is what tells a sung line from a spoken one in italics.
 */
function sungLine(line: readonly Run[]): boolean {
  const visible = line.filter((r) => r.text.trim());
  return visible.length > 0 && visible.every((r) => r.italic && !r.raw && !r.hidden) && isMusicalNote(plainOf(line).trimStart()[0]);
}

/**
 * A line of lyrics without the symbol of lyrics at its start (and the space after it), which
 * the page prints again. Only "symbol, space, words" is the symbol: a note alone on its line,
 * or stuck to the first word, was typed by the writer and stays.
 */
function withoutSymbol(line: readonly Run[], symbol: string): Run[] {
  const plain = plainOf(line);
  const start = plain.length - plain.trimStart().length;
  const after = plain.slice(start + symbol.length);
  if (!symbol || !plain.startsWith(symbol, start) || !/^[ \t]+\S/.test(after)) return [...line];
  let cut = start + symbol.length + (after.length - after.trimStart().length);
  const out: Run[] = [];
  for (const r of line) {
    const n = Math.min(cut, r.text.length);
    cut -= n;
    if (n < r.text.length) out.push({ ...r, text: r.text.slice(n) });
  }
  return out;
}

/**
 * The runs of a parenthetical without the parentheses around it, if it has them (Final
 * Draft keeps them in the text, Fade In adds them itself).
 */
function withoutParentheses(runs: readonly Run[]): Run[] {
  const out = runs.map((r) => ({ ...r }));
  const first = out.find((r) => r.text.trim());
  if (first && !first.raw && first.text.trimStart().startsWith('(')) first.text = first.text.replace(/^\s*\(/, '');
  const last = [...out].reverse().find((r) => r.text.trim());
  if (last && !last.raw && last.text.trimEnd().endsWith(')')) last.text = last.text.replace(/\)\s*$/, '');
  return out;
}

/** Escapes what Fountain would read as markup inside a line. */
function escapeInline(s: string): string {
  return s
    .replace(/[\\*_]/g, (c) => `\\${c}`)
    .replace(/\[\[/g, '[\\[')
    .replace(/\]\]/g, ']\\]');
}

type Style = 'bold' | 'italic' | 'underline';
const MARK: Record<Style, string> = { bold: '**', italic: '*', underline: '_' };
const ORDER: readonly Style[] = ['underline', 'bold', 'italic'];

/**
 * One line of styled runs as Fountain text. Emphasis markers must touch the text
 * they wrap, so spaces at the edge of a styled stretch stay outside its markers.
 */
function inlineLine(runs: readonly Run[]): string {
  const chars: { c: string; s: Set<Style> }[] = [];
  for (const r of runs) {
    const s = new Set<Style>(r.raw ? [] : ORDER.filter((k) => r[k]));
    for (const c of (r.raw ? r.text : escapeInline(r.text)).match(r.raw ? /[\s\S]/gu : /\\.|[\s\S]/gu) ?? []) chars.push({ c, s });
  }
  // Spaces take the style of nothing: markers then never touch a space.
  for (const ch of chars) if (/^\s$/.test(ch.c)) ch.s = new Set();
  let out = '';
  const open: Style[] = [];
  let pendingSpace = '';
  for (let i = 0; i < chars.length; i++) {
    const { c, s } = chars[i]!;
    if (/^\s$/.test(c)) {
      pendingSpace += c;
      continue;
    }
    // Close what this character does not have (and what was opened after it, to keep nesting).
    const firstToClose = open.findIndex((k) => !s.has(k));
    if (firstToClose >= 0) {
      for (let k = open.length - 1; k >= firstToClose; k--) out += MARK[open[k]!];
      open.length = firstToClose;
    }
    out += pendingSpace;
    pendingSpace = '';
    for (const k of ORDER) {
      if (s.has(k) && !open.includes(k)) {
        out += MARK[k];
        open.push(k);
      }
    }
    out += c;
  }
  for (let k = open.length - 1; k >= 0; k--) out += MARK[open[k]!];
  return out + pendingSpace;
}

/** A backslash before a character that would mean something at the start of a line. */
function escapeLineStart(line: string, inDialogue: boolean): string {
  // "." only before something other than a period: an ellipsis is not a forced heading.
  if (/^(?:[!@#~=>]|\.(?!\.)|\[\\?\[|===)/.test(line) || (inDialogue && line.startsWith('('))) return `\\${line}`;
  return line;
}

// ---------------------------------------------------------------------------
// Elements

/** What a paragraph of one type looks like when it does not say otherwise (Final Draft's element settings). */
interface ElementDefaults {
  /** Style of its text: bold, italic, underline, allcaps, hiddentext… (lower case). */
  readonly style: ReadonlySet<string>;
  readonly alignment?: string;
  readonly startsNewPage?: string;
  /** Left edge, in inches from the edge of the paper. */
  readonly leftIndent?: number;
  /** Right edge, in inches from the left edge of the paper. */
  readonly rightIndent?: number;
}

interface Settings {
  readonly elements: ReadonlyMap<string, ElementDefaults>;
}

function readSettings(root: XmlElement): Settings {
  const map = new Map<string, ElementDefaults>();
  for (const e of elements(root, 'ElementSettings')) {
    const font = elements(e, 'FontSpec')[0];
    const spec = elements(e, 'ParagraphSpec')[0];
    map.set(e.attrs['Type'] ?? '', {
      style: styleSet(font?.attrs['Style'] ?? ''),
      alignment: spec?.attrs['Alignment'],
      startsNewPage: spec?.attrs['StartsNewPage'],
      ...(spec?.attrs['LeftIndent'] !== undefined ? { leftIndent: Number(spec.attrs['LeftIndent']) } : {}),
      ...(spec?.attrs['RightIndent'] !== undefined ? { rightIndent: Number(spec.attrs['RightIndent']) } : {}),
    });
  }
  return { elements: map };
}

/** Lines of a script note or a summary, as plain text (only the Text elements: the rest is layout of the file). */
function paragraphLines(container: XmlElement): string[] {
  return elements(container, 'Paragraph').map((p) =>
    elements(p, 'Text')
      .map(textContent)
      .join('')
      .replace(/\r\n?|\n/g, ' ')
      .trimEnd(),
  );
}

const STRUCTURE = /^(?:#{1,6}\s+\S|=\s*\S)/;

/** A note: sections and synopses written by our export come back as such; others are Fountain notes. */
function readNote(note: XmlElement): { structure: Block[] } | { note: string } {
  const lines = paragraphLines(note);
  const filled = lines.filter((l) => l.trim());
  if (filled.length && filled.every((l) => STRUCTURE.test(l.trim()))) return { structure: filled.map((l) => [escapeStructure(l.trim())]) };
  const text = lines.map((l) => (l.trim() ? l.replace(/\]\]/g, '] ]') : '  ')).join('\n');
  return { note: `[[${text.replace(/^\s+|\s+$/g, '')}]]` };
}

function escapeStructure(line: string): string {
  return line.startsWith('=') ? `= ${line.slice(1).trim()}` : line;
}

const NO_DEFAULTS: ElementDefaults = { style: new Set() };

/** Elements Fountain places itself: a centre alignment in Final Draft cannot be kept for them. */
const NEVER_CENTERED: ReadonlySet<string> = new Set(['Scene Heading', 'Character', 'Parenthetical', 'Dialogue', 'Lyrics', 'Transition']);

/** "(CONT'D)" after a name, as the programs add it and as writers type it. */
const CONTINUED = /\((?:cont(?:['\u2019]d|inued|\.)?|suite|\u00e0 suivre)\)/gi;

/** One paragraph of a side of a dual dialogue, for matching the two sides. */
interface SidePart {
  readonly kind: 'parenthetical' | 'dialogue';
  /** Its place in the side (the name is 0). */
  readonly index: number;
  readonly runs: readonly Run[];
  /** A parenthetical: its words, to compare. A dialogue paragraph: empty when it holds nothing. */
  readonly text: string;
  readonly notes: readonly string[];
}

/** The parts of a side cut at its parentheticals: the runs of dialogue paragraphs between them. */
function segmentsOf(parts: readonly SidePart[]): { segments: SidePart[][]; parentheticals: SidePart[] } {
  const segments: SidePart[][] = [[]];
  const parentheticals: SidePart[] = [];
  for (const p of parts) {
    if (p.kind === 'parenthetical') {
      parentheticals.push(p);
      segments.push([]);
    } else segments[segments.length - 1]!.push(p);
  }
  return { segments, parentheticals };
}

/** A translation as a mark: one line of the mark for each line of the translation. */
function translationMark(lines: readonly string[], notes: readonly string[]): string[] {
  const text = lines.map((l) => l.trim());
  while (text.length && !text[0]) text.shift();
  while (text.length && !text[text.length - 1]) text.pop();
  const out = text.map((l, i) => {
    // Inside the mark, a line left empty needs its two spaces, and a line must not be read as lyrics or a page break.
    if (!l) return '  ';
    return i > 0 && /^(?:~|===)/.test(l) ? `\\${l}` : l;
  });
  if (!out.length) out.push('');
  out[0] = out[0] ? `[[tr: ${out[0]}` : '[[tr:';
  // "]" at the end of the translation would close the mark one character early.
  const last = out.length - 1;
  out[last] = `${out[last]}${out[last]!.endsWith(']') ? ' ' : ''}]]${notes.length ? ` ${notes.join(' ')}` : ''}`;
  return out;
}

class Converter {
  readonly blocks: Block[] = [];
  readonly unknown = new Map<string, number>();
  /** Dual dialogues with the same name on both sides: read as a translation, or kept. */
  readonly translations = { read: 0, kept: 0 };
  private dialogue: Block | null = null;
  /** Consecutive paragraphs cut by the writer, waiting to go to boneyard together. */
  private cut: XmlElement[] = [];

  /** `keepCut`: write cut text as normal text (inside a boneyard block being built). */
  constructor(
    private readonly settings: Settings,
    private readonly keepCut = false,
    /** The font of the title page's title: a centred line in it says `[[font: title]]`. */
    private readonly titleFont: FontSpec | null = null,
    /** The symbol the page prints before lyrics, taken out of the lines that start with it. */
    private readonly symbol = '',
  ) {}

  /** Writes the paragraphs cut by the writer as one boneyard block: kept, not printed. */
  flushCut(): void {
    if (!this.cut.length) return;
    const inner = new Converter(this.settings, true, this.titleFont, this.symbol);
    for (const p of this.cut) inner.paragraph(p);
    this.cut = [];
    for (const [k, v] of inner.unknown) this.unknown.set(k, (this.unknown.get(k) ?? 0) + v);
    const text = inner.blocks.filter((b) => b.length).map((b) => b.join('\n')).join('\n\n');
    if (text.trim()) this.push(['/*', ...boneyardSafe(text).split('\n'), '*/']);
  }

  private defaults(type: string): ElementDefaults {
    return this.settings.elements.get(type) ?? NO_DEFAULTS;
  }

  private push(block: Block): void {
    this.dialogue = null;
    if (block.length) this.blocks.push(block);
  }

  /** Appends notes to the last line of a block (inline notes). */
  private withNotes(block: Block, notes: readonly string[]): Block {
    if (notes.length && block.length) block[block.length - 1] = `${block[block.length - 1]!.trimEnd()} ${notes.join(' ')}`.trim();
    return block;
  }

  paragraph(p: XmlElement, dualSide: 'left' | 'right' | null = null): void {
    const type = p.attrs['Type'] ?? 'General';
    const dual = elements(p, 'DualDialogue')[0];
    const defaults = this.defaults(type);
    if (!this.keepCut && !dual && wholeParagraphHidden(p, defaults.style)) {
      // A cut line inside a speech stays on its last line: a line of its own would end the speech.
      if (this.dialogue && (type === 'Dialogue' || type === 'Parenthetical') && !this.cut.length) {
        const cutText = runsOf(p, defaults.style).map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
        this.dialogue[this.dialogue.length - 1] = `${this.dialogue[this.dialogue.length - 1]} /*${boneyardSafe(cutText)}*/`;
        return;
      }
      this.cut.push(p);
      return;
    }
    if (dualSide === null) this.flushCut();
    // Layout the paragraph does not give is the element's.
    if ((p.attrs['StartsNewPage'] ?? defaults.startsNewPage) === 'Yes') this.push(['===']);
    const notes: string[] = [];
    for (const n of elements(p, 'ScriptNote')) {
      const r = readNote(n);
      if ('structure' in r) for (const b of r.structure) this.push(b);
      else notes.push(r.note);
    }
    if (dual) {
      this.dualDialogue(dual);
      if (notes.length) this.push([notes.join(' ')]);
      return;
    }
    let runs = runsOf(p, defaults.style).map((r): Run =>
      r.hidden && !this.keepCut ? { ...r, text: `/*${boneyardSafe(r.text.replace(/\s+/g, ' '))}*/`, raw: true, bold: false, italic: false, underline: false } : r,
    );
    // A heading the paragraph itself centres is a title (THE END), printed centred: centred text.
    const centeredHeading = type === 'Scene Heading' && p.attrs['Alignment'] === 'Center';
    // Bold over a whole heading is the element's style (headings are bold here too): not markup.
    if (type === 'Scene Heading' && !centeredHeading && runs.some((r) => r.text.trim()) && runs.every((r) => r.bold || !r.text.trim())) runs = runs.map((r) => ({ ...r, bold: false }));
    const centered = centeredHeading || ((p.attrs['Alignment'] ?? defaults.alignment) === 'Center' && !NEVER_CENTERED.has(type));
    // A centred line in a font of its own keeps it as a marker (see fonts.ts); nowhere else.
    const font = centered ? chosenFont(runs) : null;
    runs = withoutFontStyle(runs, font);
    const lines = lineRuns(runs).map(inlineLine);
    const plain = plainOf(runs);
    if (font) notes.push(`[[font: ${this.titleFont && sameFont(font, this.titleFont) ? 'title' : formatFontSpec(font)}]]`);
    /** Notes inside the closing mark of an element ("(… [[note]])", "> … [[note]] <"), so Fountain still recognises it. */
    const inside = (text: string, close: string): string => (notes.length ? `${text.slice(0, -close.length).trimEnd()} ${notes.join(' ')}${close}` : text);
    // An act gives a section too, for the outline (not printed).
    if (type === 'New Act' && plain.trim()) this.push([`# ${plain.trim()}`]);
    switch (centered ? 'Centered' : type) {
      case 'Scene Heading':
        this.sceneHeading(p, lines.join(' ').trim(), notes);
        return;
      case 'Character': {
        // Fountain reads a character name as written (no markup inside): plain text, no escapes.
        let cue = plain.replace(/\s+/g, ' ').trim();
        if (!cue) return;
        if (!isNaturalCharacterCue(cue) || /^[!@#~=.>[(\\]/.test(cue)) cue = `@${cue}`;
        if (dualSide === 'right') cue += ' ^';
        // A note on the cue line would stop Fountain reading it as a character: it goes just before.
        if (notes.length && dualSide === null) this.push([notes.join(' ')]);
        this.dialogue = [cue];
        this.blocks.push(this.dialogue);
        return;
      }
      case 'Parenthetical': {
        if (!plain.trim()) return;
        // The parentheses go outside any emphasis: Fountain knows a parenthetical by its first character.
        const bare = withoutParentheses(runs);
        if (!this.dialogue) {
          const rows = this.setApart(bare, type, '(');
          rows[rows.length - 1] = inside(`${rows[rows.length - 1]!})`, ')');
          this.action(rows, []);
          return;
        }
        this.dialogueLines([inside(`(${lineRuns(bare).map(inlineLine).join(' ').trim()})`, ')')], []);
        return;
      }
      case 'Dialogue':
      case 'Lyrics': {
        if (!this.dialogue && !plain.trim()) {
          // Empty, outside a speech: prints as space in Final Draft, as an empty action paragraph does.
          this.push(notes.length ? [notes.join(' ')] : [SPACER]);
          return;
        }
        const isLyrics = type === 'Lyrics' || (runs.length > 0 && runs.every((r) => r.italic || !r.text.trim()) && !this.dialogue);
        if (!this.dialogue && isLyrics) {
          const text = lineRuns(runs.map((r) => ({ ...r, italic: false }))).map((l) => inlineLine(withoutSymbol(l, this.symbol)));
          this.push(this.withNotes(text.map((l) => `~${l}`), notes));
          return;
        }
        if (!this.dialogue) {
          this.action(this.setApart(runs, type), notes);
          return;
        }
        // An empty line inside a speech is kept with two spaces, as Fountain wants. A line in
        // italics that starts with a musical note is sung: lyrics, which print the same.
        this.dialogueLines(
          lineRuns(runs).map((line, i) => {
            if (type === 'Dialogue' && sungLine(line)) return `~${inlineLine(withoutSymbol(line.map((r) => ({ ...r, italic: false })), this.symbol))}`;
            const l = lines[i] ?? '';
            return l.trim() ? escapeLineStart(l, true) : '  ';
          }),
          notes,
        );
        return;
      }
      case 'Transition': {
        const t = lines.join(' ').trim();
        if (!t) return;
        // A note after "TO:" would stop Fountain reading a transition: it goes on its own line before.
        if (notes.length) this.push([notes.join(' ')]);
        this.push([isNaturalTransition(t) ? t : `> ${t}`]);
        return;
      }
      case 'Centered': {
        // Empty lines inside a centred paragraph print as such: "> <" keeps them.
        const kept = lines.slice(lines.findIndex((l) => l.trim()) < 0 ? lines.length : 0);
        while (kept.length && !kept[kept.length - 1]!.trim()) kept.pop();
        const centeredLines = kept.map((l) => (l.trim() ? `> ${l.trim()} <` : '> <'));
        if (!centeredLines.length) {
          this.push([SPACER]);
          return;
        }
        if (centeredLines.length) centeredLines[centeredLines.length - 1] = inside(centeredLines[centeredLines.length - 1]!, ' <');
        this.push(centeredLines);
        return;
      }
      case 'Action':
      case 'New Act':
      case 'General':
      case 'Shot':
      case 'Cast List':
      case 'End of Act':
        if (!plain.trim() && !notes.length) {
          // An empty paragraph prints as space in Final Draft: an empty action paragraph ("!") does the same.
          this.push([SPACER]);
          return;
        }
        this.action(lines, notes);
        return;
      default:
        this.unknown.set(type, (this.unknown.get(type) ?? 0) + 1);
        if (plain.trim() || notes.length) this.action(lines, notes);
    }
  }

  /**
   * The text of an element printed outside a speech (dialogue with no character before it:
   * a card, a quotation), as action that prints the same: each row the element takes at
   * its own width, indented with spaces to where the program prints it. Fountain keeps
   * the spaces at the start of action lines (10 to an inch).
   */
  private setApart(runs: readonly Run[], type: string, opening = ''): string[] {
    const fallback = type === 'Parenthetical' ? { left: 3, right: 5.5 } : { left: 2.5, right: 6 };
    const action = this.defaults('Action').leftIndent ?? 1.5;
    const left = this.defaults(type).leftIndent ?? fallback.left;
    const right = this.defaults(type).rightIndent ?? fallback.right;
    const spaces = ' '.repeat(Math.max(0, Math.round((left - action) * 10)));
    const width = Math.round((right - left) * 10);
    // The opening parenthesis of a parenthetical takes the first column of its first row.
    const rows = lineRuns(runs).flatMap((line, i) => (width >= 10 ? wrapRuns(i === 0 && opening ? [{ ...PLAIN, text: opening }, ...line] : line, width) : [line]));
    if (opening && rows[0]?.[0]?.text === opening) rows[0] = rows[0].slice(1);
    return rows.map(inlineLine).map((l, i) => (l.trim() || (i === 0 && opening) ? spaces + (i === 0 ? opening : '') + l.trimStart() : l));
  }

  private dialogueLines(lines: readonly string[], notes: readonly string[]): void {
    if (!this.dialogue) {
      // A parenthetical without a character: keep it as action.
      this.action([...lines], notes);
      return;
    }
    this.dialogue.push(...lines);
    // After a line left empty on purpose, the notes take a line of their own (which prints
    // nothing): put on the empty line, they would make it disappear.
    if (notes.length && !this.dialogue[this.dialogue.length - 1]!.trim()) this.dialogue.push(notes.join(' '));
    else this.withNotes(this.dialogue, notes);
  }

  private sceneHeading(p: XmlElement, text: string, notes: readonly string[]): void {
    const summary = elements(elements(p, 'SceneProperties')[0] ?? { name: '', attrs: {}, children: [] }, 'Summary')[0];
    const after: Block[] = [];
    if (summary) {
      for (const line of paragraphLines(summary)) {
        const l = line.trim();
        if (!l) continue;
        if (/^#{1,6}\s+\S/.test(l)) this.push([l]);
        else after.push([l.startsWith('=') ? escapeStructure(l) : `= ${l}`]);
      }
    }
    if (!text) return;
    const number = p.attrs['Number'];
    const heading = hasSceneHeadingPrefix(text) && !text.startsWith('.') ? text : `.${text}`;
    // Notes cannot sit on a heading line without risk: they go just before, where the export took them from.
    if (notes.length) this.push([notes.join(' ')]);
    this.push([`${heading}${number ? ` #${number}#` : ''}`]);
    for (const b of after) this.push(b);
  }

  private action(lines: readonly string[], notes: readonly string[]): void {
    // A paragraph that starts with a line break prints an empty first row: "!" alone on the first line.
    const leadingBreak = lines.length > 1 && !lines[0]!.trim();
    // After a lone "!", the next line is already inside the action paragraph: it only needs the usual escapes.
    const out = (leadingBreak ? lines.slice(1) : lines).map((l, i) => (i === 0 && !leadingBreak ? l : escapeLineStart(l, false)));
    // The first line is checked as Fountain will read it (markers and escapes included).
    let head = out[0] ?? '';
    const first = head.trim();
    const special = /^(?:[!@#~=>]|\.(?!\.)|\[\[|===)/.test(head.trimStart());
    if (leadingBreak) {
      // Escaped above.
    } else if (special) head = head.replace(/^(\s*)/, '$1\\');
    else if (hasSceneHeadingPrefix(first) || (out.length === 1 && isNaturalTransition(first)) || (out.length > 1 && isNaturalCharacterCue(first) && out[1]?.trim())) {
      head = `!${head}`;
    }
    out[0] = head;
    if (leadingBreak) out.unshift('!');
    // Split at empty lines: Fountain ends a paragraph there, and prints the same blank line.
    const blocks: Block[] = [[]];
    for (const l of out) {
      if (!l.trim()) {
        if (blocks[blocks.length - 1]!.length) blocks.push([]);
        continue;
      }
      blocks[blocks.length - 1]!.push(l);
    }
    const filled = blocks.filter((b) => b.length);
    if (!filled.length) filled.push([]);
    this.withNotes(filled[filled.length - 1]!, notes);
    for (const b of filled) {
      // A new paragraph after an empty line starts again: check its own first line.
      if (b !== filled[0] && b[0]) b[0] = this.firstLine(b);
      this.push(b);
    }
  }

  private firstLine(b: Block): string {
    const first = b[0]!;
    const plain = first.replace(/^\\/, '');
    if (first.startsWith('\\')) return first;
    if (hasSceneHeadingPrefix(plain) || (b.length === 1 && isNaturalTransition(plain)) || (b.length > 1 && isNaturalCharacterCue(plain))) return `!${first}`;
    return first;
  }

  /** The name of a speech without "(CONT'D)", to compare the two sides of a dual dialogue. */
  private speaker(p: XmlElement): string {
    return plainOf(runsOf(p, this.defaults('Character').style)).replace(CONTINUED, '').replace(/\s+/g, ' ').trim().toUpperCase();
  }

  /**
   * The paragraphs of one side of a dual dialogue, the name aside. Null when the side holds
   * something a speech and its translation do not: another kind of paragraph, a paragraph
   * the writer cut, a note that is a section or a synopsis (it would end the speech), and on
   * the right side any cut text.
   */
  private sideParts(side: readonly XmlElement[], right: boolean): SidePart[] | null {
    const out: SidePart[] = [];
    for (let index = 1; index < side.length; index++) {
      const p = side[index]!;
      const type = p.attrs['Type'] ?? 'General';
      const kind = type === 'Parenthetical' ? 'parenthetical' : type === 'Dialogue' || type === 'Lyrics' ? 'dialogue' : null;
      if (!kind) return null;
      const style = this.defaults(type).style;
      const runs = runsOf(p, style);
      if (wholeParagraphHidden(p, style) || (right && runs.some((r) => r.hidden && r.text.trim()))) return null;
      const notes: string[] = [];
      for (const n of elements(p, 'ScriptNote')) {
        const r = readNote(n);
        if ('structure' in r) return null;
        // The notes of the left side are written with their paragraph, as for any speech.
        if (right) notes.push(r.note);
      }
      const plain = plainOf(kind === 'parenthetical' ? withoutParentheses(runs) : runs).replace(/\s+/g, ' ').trim();
      // A parenthetical that says nothing is not imported.
      if (kind === 'parenthetical' && !plain) continue;
      out.push({ kind, index, runs, text: kind === 'parenthetical' ? plain.toLowerCase() : plain, notes });
    }
    return out;
  }

  /**
   * The two sides of a dual dialogue with the same name, read as a speech (left) and its
   * translation (right): the marks to write under paragraphs of the left side, by their
   * place in it. Null when the sides do not match up: nothing is guessed.
   *
   * The paragraphs of the right side translate those of the left side one for one, in
   * order, between the same parentheticals. The right side may stop early (the end of the
   * speech has no translation), and an empty paragraph there translates nothing. A right
   * side without any parenthetical is matched paragraph for paragraph when both sides have
   * as many.
   */
  private translationMarks(left: readonly XmlElement[], right: readonly XmlElement[]): Map<number, string[]> | null {
    const spoken = this.sideParts(left, false);
    const translated = this.sideParts(right, true);
    if (!spoken || !translated || elements(right[0]!, 'ScriptNote').length) return null;
    const l = segmentsOf(spoken);
    const r = segmentsOf(translated);
    /** Each translated paragraph with the spoken one it translates, and the run of dialogue that one is in. */
    const pairs: { spoken: SidePart; translation: SidePart; segment: number }[] = [];
    if (r.parentheticals.length <= l.parentheticals.length && r.parentheticals.every((p, k) => p.text === l.parentheticals[k]!.text) && r.segments.every((seg, k) => seg.length <= l.segments[k]!.length)) {
      r.segments.forEach((seg, k) => seg.forEach((translation, j) => pairs.push({ spoken: l.segments[k]![j]!, translation, segment: k })));
    } else if (r.parentheticals.length === 0 && r.segments[0]!.length === l.segments.reduce((n, seg) => n + seg.length, 0)) {
      const all = l.segments.flatMap((seg, k) => seg.map((part) => ({ part, segment: k })));
      r.segments[0]!.forEach((translation, j) => pairs.push({ spoken: all[j]!.part, translation, segment: all[j]!.segment }));
    } else return null;
    if (!pairs.some((p) => p.translation.text)) return null;
    // A translation is in italics by nature: on a right side that has italics, they are
    // dropped, and what is upright there is stressed.
    const italics = translated.some((p) => p.kind === 'dialogue' && p.runs.some((run) => run.italic && run.text.trim()));
    const marks = new Map<number, string[]>();
    pairs.forEach((pair, i) => {
      if (pair.translation.text) {
        const runs = italics ? pair.translation.runs.map((run) => ({ ...run, italic: !run.italic })) : pair.translation.runs;
        // The translation of lyrics is written with their symbol before each line, as on the page.
        const sung = lineRuns(pair.spoken.runs).filter((line) => plainOf(line).trim()).every(sungLine);
        marks.set(pair.spoken.index, translationMark(lineRuns(runs).map((line) => inlineLine(sung ? withoutSymbol(line, this.symbol) : line)), pair.translation.notes));
        return;
      }
      // Nothing translates these lines. When a translation follows in the same run of dialogue,
      // an empty mark keeps them apart from the lines it translates.
      const follows = pairs.slice(i + 1).some((next) => next.segment === pair.segment && next.translation.text);
      if (follows || pair.translation.notes.length) marks.set(pair.spoken.index, follows ? translationMark([], pair.translation.notes) : [pair.translation.notes.join(' ')]);
    });
    return marks;
  }

  private dualDialogue(dual: XmlElement): void {
    const paragraphs = elements(dual, 'Paragraph');
    const second = paragraphs.findIndex((p, i) => i > 0 && p.attrs['Type'] === 'Character');
    if (!this.keepCut && second > 0 && paragraphs[0]!.attrs['Type'] === 'Character') {
      const left = paragraphs.slice(0, second);
      const right = paragraphs.slice(second);
      const name = this.speaker(left[0]!);
      if (name && name === this.speaker(right[0]!)) {
        const marks = this.translationMarks(left, right);
        if (marks) {
          // One speech: the left side as it is, each translation under the lines it translates.
          left.forEach((p, i) => {
            this.paragraph(p);
            const mark = marks.get(i);
            if (mark) this.dialogueLines(mark, []);
          });
          this.dialogue = null;
          this.translations.read++;
          return;
        }
        this.translations.kept++;
      }
    }
    let side: 'left' | 'right' = 'left';
    let seenCharacter = false;
    for (const p of paragraphs) {
      if (p.attrs['Type'] === 'Character') {
        if (seenCharacter) side = 'right';
        seenCharacter = true;
      }
      this.paragraph(p, side);
    }
    this.dialogue = null;
  }
}

// ---------------------------------------------------------------------------
// Title page

const CREDIT = /^(?:(?:written|screenplay|story|teleplay|script|adapted|created)\b.*\bby|by|écrit\s+par|scénario(?:\s+de)?|un\s+film\s+de|réalisé\s+par|de|par)\s*$/i;
const SOURCE = /^(?:based\s+on|d['\u2019]après|adapted\s+from|from\s+the)/i;
const DATE = /\b(?:19|20)\d{2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/;
const COPYRIGHT = /^(?:\(c\)|©|copyright)/i;
const CONTACT = /@|\d{6,}|\+\d|\d{2}[ .]\d{2}[ .]\d{2}/;

interface TitleLine {
  readonly text: string;
  readonly plain: string;
  readonly align: 'center' | 'left' | 'right';
  readonly paragraph: number;
  /** A font of its own (centred lines only). */
  readonly font: FontSpec | null;
}

/** The lines of the title page, and the font of its title when the writer chose one. */
function titlePage(root: XmlElement): { lines: string[]; font: FontSpec | null } {
  const content = elements(elements(root, 'TitlePage')[0] ?? { name: '', attrs: {}, children: [] }, 'Content')[0];
  if (!content) return { lines: [], font: null };
  const lines: TitleLine[] = [];
  elements(content, 'Paragraph').forEach((p, index) => {
    const a = (p.attrs['Alignment'] ?? 'Left').toLowerCase();
    const align = a === 'center' ? 'center' : a === 'right' ? 'right' : 'left';
    let runs = runsOf(p);
    const font = align === 'center' ? chosenFont(runs) : null;
    runs = withoutFontStyle(runs, font);
    const texts = lineRuns(runs);
    texts.forEach((r) => {
      const plain = plainOf(r).trim();
      if (plain) lines.push({ text: inlineLine(r).trim(), plain, align, paragraph: index, font });
    });
  });
  if (!lines.length) return { lines: [], font: null };
  let font: FontSpec | null = null;
  const values = new Map<string, string[]>();
  const add = (key: string, ...v: string[]): void => {
    values.set(key, [...(values.get(key) ?? []), ...v]);
  };

  const centered = lines.filter((l) => l.align === 'center');
  const creditAt = centered.findIndex((l) => CREDIT.test(l.plain));
  const addTitle = (title: readonly TitleLine[]): void => {
    add('Title', ...title.map((l) => l.text));
    font = title.find((l) => l.font)?.font ?? null;
    if (font) add('Title Font', formatFontSpec(font));
  };
  if (creditAt >= 0) {
    addTitle(centered.slice(0, creditAt));
    add('Credit', centered[creditAt]!.text);
    const rest = centered.slice(creditAt + 1);
    const sourceAt = rest.findIndex((l) => SOURCE.test(l.plain));
    add('Author', ...(sourceAt >= 0 ? rest.slice(0, sourceAt) : rest).map((l) => l.text));
    if (sourceAt >= 0) add('Source', ...rest.slice(sourceAt).map((l) => l.text));
  } else if (centered.length) {
    // No credit line on its own: the first block of centred lines is the title (lines at most one
    // blank paragraph apart); the centred lines after it, in their order, are the credits.
    // A title in a font of its own ends with the last line in that font.
    const firstFont = centered[0]!.font;
    const sameBlock = (l: TitleLine): boolean => (firstFont ? !!l.font && sameFont(l.font, firstFont) : true);
    let end = 1;
    while (end < centered.length && centered[end]!.paragraph - centered[end - 1]!.paragraph <= 2 && sameBlock(centered[end]!)) end++;
    addTitle(centered.slice(0, end));
    const rest = centered.slice(end);
    if (rest.length) add('Author', ...rest.map((l) => l.text));
  }

  const corners = lines.filter((l) => l.align !== 'center');
  const groups = new Map<number, TitleLine[]>();
  for (const l of corners) groups.set(l.paragraph, [...(groups.get(l.paragraph) ?? []), l]);
  let notes: string[] = [];
  for (const group of groups.values()) {
    const plain = group.map((l) => l.plain).join(' ');
    if (COPYRIGHT.test(plain)) add('Copyright', group.map((l) => l.text).join(' '));
    else if (group.length === 1 && DATE.test(plain) && plain.length <= 40) add('Draft date', group[0]!.text);
    else if (group[0]!.align === 'left' || group.some((l) => CONTACT.test(l.plain))) add('Contact', ...group.map((l) => l.text));
    else notes = [...notes, ...group.map((l) => l.text)];
  }
  if (notes.length) add('Notes', notes.join(' '));

  const out: string[] = [];
  for (const key of ['Title', 'Title Font', 'Credit', 'Author', 'Source', 'Draft date', 'Contact', 'Copyright', 'Notes']) {
    const v = values.get(key);
    if (!v?.length) continue;
    if (v.length === 1) out.push(`${key}: ${v[0]}`);
    else out.push(`${key}:`, ...v.map((l) => `    ${l}`));
  }
  return { lines: out, font };
}

/**
 * What the program fills in and our pages can too, by the name of its label. The first three
 * are Final Draft's; the Fade In import gives the others, from the title page.
 */
const PLACE_OF_LABEL: ReadonlyMap<string, string> = new Map([
  ['Page #', NUMBER],
  ['Date', '{date}'],
  ['File Name', '{file}'],
  ['Title', '{title}'],
  ['Author', '{author}'],
  ['Draft date', '{draft date}'],
  ['Contact', '{contact}'],
  ['Copyright', '{copyright}'],
]);

/** The header and the footer of the pages, as lines of the title page: those the file prints, and that say something. */
function pageTextLines(root: XmlElement): string[] {
  const around = elements(root, 'HeaderAndFooter')[0];
  if (!around) return [];
  return (['Header', 'Footer'] as const).flatMap((which) => {
    if (around.attrs[`${which}Visible`] === 'No') return [];
    const raw = elements(elements(around, which)[0] ?? { name: '', attrs: {}, children: [] }, 'Paragraph').map((p) =>
      elements(p)
        .map((part) => {
          if (part.name === 'DynamicLabel') return PLACE_OF_LABEL.get(part.attrs['Type'] ?? '') ?? LEFT_OUT;
          const runs = part.name === 'Text' ? runsOf({ name: '', attrs: {}, children: [part] }) : [];
          return withoutBraces(plainOf(runs.filter((r) => !r.hidden)));
        })
        .join(''),
    );
    const text = pageText(raw.join('\n'));
    return text ? [`${which}: ${escapeInline(text)}`] : [];
  });
}

// ---------------------------------------------------------------------------

export function fromFdx(xml: string, options: FdxImportOptions = {}): FdxImportResult {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch (e) {
    throw new FdxImportError('notXml', e instanceof XmlError ? e.message : String(e));
  }
  if (root.name !== 'FinalDraft') throw new FdxImportError('notFinalDraft', root.name);
  return fountainFromFdxTree(root, options);
}

/**
 * The Fountain text of a Final Draft document already read as a tree. Other formats built
 * on the same kinds of paragraphs (Fade In) are imported by putting them in this shape.
 */
export function fountainFromFdxTree(root: XmlElement, options: FdxImportOptions = {}): FdxImportResult {
  const content = elements(root, 'Content')[0];
  if (!content) throw new FdxImportError('noScript');
  const title = titlePage(root);
  const titleLines = [...title.lines, ...pageTextLines(root)];
  const converter = new Converter(readSettings(root), false, title.font, options.lyricsSymbol ?? BEAMED_NOTES);
  for (const p of elements(content, 'Paragraph')) converter.paragraph(p);
  converter.flushCut();
  // Empty paragraphs before the first printed element or after the last are page layout, not content.
  const isSpacer = (b: Block): boolean => b.length === 1 && b[0] === SPACER;
  const prints = (b: Block): boolean => !isSpacer(b) && !/^(?:\[\[|#|=(?!==)|\/\*)/.test(b[0] ?? '');
  const firstPrinted = converter.blocks.findIndex(prints);
  const lastPrinted = converter.blocks.length - 1 - [...converter.blocks].reverse().findIndex(prints);
  converter.blocks.splice(
    0,
    converter.blocks.length,
    ...converter.blocks.filter((b, i) => !isSpacer(b) || (firstPrinted >= 0 && i > firstPrinted && i < lastPrinted)),
  );
  // Without a title page, a first line such as "Notes: …" would be read as one: "!" keeps it as action.
  const first = converter.blocks.find((b) => b.length);
  const key = first ? matchTitleKey(first[0]!) : null;
  if (!titleLines.length && first && key && knownTitleKey(first[0]!.slice(0, key.keyEnd))) first[0] = `!${first[0]}`;
  const body = converter.blocks.filter((b) => b.length).map((b) => b.join('\n')).join('\n\n');
  return {
    fountain: `${titleLines.length ? `${titleLines.join('\n')}\n\n` : ''}${body}\n`,
    unknownTypes: [...converter.unknown.entries()].map(([type, count]) => ({ type, count })),
    translations: { ...converter.translations },
  };
}
