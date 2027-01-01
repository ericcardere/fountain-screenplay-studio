/**
 * A script as the list of paragraphs a word processor for screenplays holds (Final Draft,
 * Fade In): one paragraph per element, with its styled text, and what Fountain keeps apart
 * (sections, synopses, notes, boneyard) attached to a paragraph or left out, as the
 * options say. The exports write this list in their own format.
 */

import type { Character, DialogueBlock, Element, Inline, KnownTitleKey, Note, Script, TitlePage } from '../ast';
import { inlineToPlainText } from '../parser/inline';
import { FORMAT, pageGeometry } from '../layout/geometry';
import { flatten, runsFor, wrap } from '../layout/text';
import { withoutFontMarkers, wrapInFont } from '../layout/fontLines';
import { centeredFont, fontRows, isFontMarker, type FontSpec } from '../fonts';
import { BEAMED_NOTES, isMusicalNote } from '../notes';
import { marksUnder, paragraphParts, paragraphPieces, printedContent, speechParts, type ParagraphParts, type Passage } from '../translation';

/** What to do with the things of Fountain these formats have no element for. */
export interface ParagraphOptions {
  /** Sections (#): a script note on the next paragraph, the next scene's summary, or left out. */
  readonly sections: 'note' | 'summary' | 'omit';
  /** Synopses (=): the scene's summary, a script note, or left out. */
  readonly synopses: 'summary' | 'note' | 'omit';
  /** Notes ([[…]]): script notes, or left out. */
  readonly notes: 'note' | 'omit';
  /** Boneyard (/* … *\/): left out, or kept as script notes. */
  readonly boneyard: 'omit' | 'note';
  /** Lyrics (~) outside a speech: dialogue paragraphs or action paragraphs (in italics either way). */
  readonly lyrics: 'dialogue' | 'action';
  /**
   * Bilingual scripts, what a speech with translations becomes: a dual dialogue with the same
   * name on both sides (the speech on the left, its translation on the right in italics);
   * the translation under the lines it translates, in italics; the speech without its
   * translations; or the translation in place of the lines it translates.
   *
   * Outside a speech (action, centred lines, lyrics) there is no second column: `dual` and
   * `under` both write the translation under the words it translates, in the same paragraph.
   */
  readonly translationsAs: TranslationForm;
  /**
   * The symbol written before each line of lyrics and of their translation, as on the page
   * (the layout's option of the same name); empty or absent for none. It takes the style of
   * the line (italics for lyrics), and the import takes it out again.
   */
  readonly lyricsSymbol?: string;
}

export type TranslationForm = 'dual' | 'under' | 'none' | 'only';

export const DEFAULT_PARAGRAPH_OPTIONS: ParagraphOptions = {
  sections: 'note',
  synopses: 'summary',
  notes: 'note',
  boneyard: 'omit',
  lyrics: 'dialogue',
  translationsAs: 'dual',
  lyricsSymbol: BEAMED_NOTES,
};

export type ParagraphType = 'Scene Heading' | 'Action' | 'Character' | 'Parenthetical' | 'Dialogue' | 'Transition' | 'General';

export interface Run {
  text: string;
  style: string;
}

export interface Para {
  type: ParagraphType;
  runs: Run[];
  number?: string;
  center?: boolean;
  /** A centred line in a font the writer chose (`[[font: …]]`). */
  font?: FontSpec;
  startsNewPage?: boolean;
  notes: string[];
  summary?: string[];
  scene?: { length: string; page: number };
  dual?: Para[];
  /** Source line, to find scene lengths in the layout. */
  line: number;
}

const BOLD = 1;
const ITALIC = 2;
const UNDERLINE = 4;

function styleName(bits: number): string {
  return [bits & BOLD ? 'Bold' : '', bits & ITALIC ? 'Italic' : '', bits & UNDERLINE ? 'Underline' : ''].filter(Boolean).join('+');
}

/**
 * Converts inline content to styled runs; notes are collected separately, font markers left
 * out (they choose a font). `invertItalic`: the text is in italics by nature (a translation),
 * so italic markup makes a word upright, as `\emph` does in LaTeX.
 */
function runs(nodes: readonly Inline[], notes: string[] | null, baseStyle = 0, invertItalic = false): Run[] {
  const out: Run[] = [];
  const push = (text: string, style: number): void => {
    const name = styleName(style);
    const last = out[out.length - 1];
    if (last && last.style === name) last.text += text;
    else out.push({ text, style: name });
  };
  const visit = (list: readonly Inline[], style: number): void => {
    for (const n of list) {
      if (n.kind === 'text') push(n.value.replace(/\t/g, '    '), style);
      else if (n.kind === 'lineBreak') push('\n', style);
      else if (n.kind === 'note') {
        if (!isFontMarker(n.text)) notes?.push(n.text);
      }
      else if (n.style === 'italic' && invertItalic) visit(n.children, style ^ ITALIC);
      else visit(n.children, style | (n.style === 'bold' ? BOLD : n.style === 'italic' ? ITALIC : UNDERLINE));
    }
  };
  visit(nodes, baseStyle);
  return out.filter((r) => r.text.length > 0);
}

/** Removes the spaces at both ends of a paragraph's runs (not its empty lines). */
function trimRuns(r: Run[]): void {
  if (r[0]) r[0].text = r[0].text.replace(/^[ \t]+/, '');
  const last = r[r.length - 1];
  if (last) last.text = last.text.replace(/[ \t]+$/, '');
  while (r.length && !r[r.length - 1]!.text) r.pop();
  while (r.length && !r[0]!.text) r.shift();
}

/** Lines of runs as the runs of one paragraph, a line break between them. */
function joinLines(lines: readonly Run[][]): Run[] {
  const out: Run[] = [];
  lines.forEach((line, i) => {
    for (const r of i > 0 ? [{ text: '\n', style: line[0]?.style ?? out[out.length - 1]?.style ?? '' }, ...line] : line) {
      const last = out[out.length - 1];
      if (last && last.style === r.style) last.text += r.text;
      else out.push({ ...r });
    }
  });
  return out;
}

/** The runs of a paragraph cut at its line breaks. */
function splitLines(all: readonly Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const r of all) {
    r.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, style: r.style });
    });
  }
  return lines;
}

/**
 * Lines of lyrics, or of their translation, with the symbol of lyrics before each: the symbol,
 * a space, the words, as on the page. The symbol is in italics when the words after it are
 * (inside their run, so that a program shows one stretch of italics), never bold or underlined.
 * A line that starts with a musical note the writer typed gets no second one, and an empty
 * line stays empty. `continues`: the first line goes on with a line begun above (see
 * `ParagraphPiece.continues`) and gets none.
 */
function withSymbol(all: Run[], symbol: string, continues = false): Run[] {
  if (!symbol) return all;
  const lines = splitLines(all).map((line, i) => {
    const text = line.map((r) => r.text).join('');
    const words = text.trimStart();
    if (!words || (i === 0 && continues) || isMusicalNote(words[0])) return line;
    // The spaces typed before the words are not kept between the symbol and the words.
    let spaces = text.length - words.length;
    const out: Run[] = [];
    for (const r of line) {
      const cut = Math.min(spaces, r.text.length);
      spaces -= cut;
      if (cut < r.text.length) out.push({ text: r.text.slice(cut), style: r.style });
    }
    // In italics when the words are, and never in bold or underlined: it is not one of the words.
    const first = out[0]!;
    const style = first.style.split('+').includes('Italic') ? styleName(ITALIC) : '';
    if (style === first.style) out[0] = { text: `${symbol} ${first.text}`, style };
    else out.unshift({ text: `${symbol} `, style });
    return out;
  });
  return joinLines(lines);
}

/** The ordinary notes typed in a line, in order. */
function notesIn(nodes: readonly Inline[], out: Note[] = []): Note[] {
  for (const n of nodes) {
    if (n.kind === 'note') out.push(n);
    else if (n.kind === 'emphasis') notesIn(n.children, out);
  }
  return out;
}

function cueText(c: Character): string {
  return [c.name.text, ...c.extensions.map((e) => e.text)].join(' ');
}


class Builder {
  readonly paras: Para[] = [];
  private pendingNotes: string[] = [];
  private pendingSummary: string[] = [];
  private pendingPageBreak = false;
  /** The current scene: synopses inside it go to its summary. */
  private currentHeading: Para | null = null;
  /** A section just written: synopses right after it describe the section, not a scene. */
  private openSection: { kind: 'note'; index: number } | { kind: 'summary' } | null = null;

  constructor(
    private readonly options: ParagraphOptions,
    private readonly script: Script,
  ) {}

  private newPara(type: ParagraphType, r: Run[], line: number, extra: Partial<Para> = {}): Para {
    const p: Para = { type, runs: r, notes: [], line, ...extra };
    if (this.pendingNotes.length) {
      p.notes.unshift(...this.pendingNotes);
      this.pendingNotes = [];
    }
    if (this.pendingPageBreak) {
      p.startsNewPage = true;
      this.pendingPageBreak = false;
    }
    return p;
  }

  add(p: Para): void {
    this.paras.push(p);
    if (p.type === 'Scene Heading') this.currentHeading = p;
  }

  note(text: string): void {
    this.pendingNotes.push(text);
  }

  pageBreak(): void {
    this.pendingPageBreak = true;
  }

  section(depth: number, title: string): void {
    const text = `${'#'.repeat(depth)} ${title}`;
    this.currentHeading = null;
    if (this.options.sections === 'note') {
      this.note(text);
      this.openSection = { kind: 'note', index: this.pendingNotes.length - 1 };
    } else if (this.options.sections === 'summary') {
      this.pendingSummary.push(text);
      this.openSection = { kind: 'summary' };
    } else {
      this.openSection = null;
    }
  }

  /**
   * A synopsis right after a section describes the section: it goes with it.
   * Otherwise it describes the current scene (or the next one, before any scene).
   */
  synopsis(text: string): void {
    const section = this.openSection;
    if (section?.kind === 'note') {
      this.pendingNotes[section.index] += `\n= ${text}`;
      return;
    }
    if (section?.kind === 'summary') {
      this.pendingSummary.push(`= ${text}`);
      return;
    }
    if (this.options.synopses === 'note') this.note(text);
    else if (this.options.synopses === 'summary') {
      if (this.currentHeading) (this.currentHeading.summary ??= []).push(text);
      else this.pendingSummary.push(text);
    }
  }

  /**
   * The text of a paragraph that has translation marks, in the form asked for, and its
   * ordinary notes: the marks are never notes. `base`: the style of the paragraph's own text.
   *
   * A translation is in italics, a word stressed in it upright; under lyrics, themselves in
   * italics, it is the translation that is upright (as on the page).
   *
   * `symbol`: the paragraph is lyrics, and each of its lines and of the lines of its
   * translations starts with the symbol of lyrics.
   */
  private translatedParagraph(parts: ParagraphParts, base: number, notes: string[] | null, symbol = ''): Run[] {
    const form = this.options.translationsAs;
    // Stretches of lines: the paragraph's own text (with the translations printed in place of
    // their words), and each translation printed under its words.
    const out: { runs: Run[]; continues: boolean }[] = [{ runs: [], continues: false }];
    for (const piece of paragraphPieces(parts, form === 'none' || form === 'only' ? form : 'side')) {
      const upright = piece.ownLines && (base & ITALIC) !== 0;
      const r = piece.kind === 'own' ? runs(piece.content, null, base) : upright ? runs(piece.content, null, 0) : runs(piece.content, null, base | ITALIC, true);
      const last = out[out.length - 1]!;
      if (!piece.ownLines) {
        if (last.runs.length === 0) last.continues = piece.continues === true;
        last.runs.push(...r);
        continue;
      }
      // Under the words it translates, and what follows on a new line under it.
      if (last.runs.length === 0) out.pop();
      out.push({ runs: r, continues: false }, { runs: [], continues: false });
    }
    if (out.length > 1 && out[out.length - 1]!.runs.length === 0) out.pop();
    notes?.push(...parts.notes.map((n) => n.text).filter((t) => !isFontMarker(t)));
    return joinLines(out.map((stretch) => withSymbol(stretch.runs, symbol, stretch.continues)));
  }

  /** `under`: the translation marks on the line under the element that are its own (see `marksUnder`). */
  element(el: Element, under: readonly Note[] = []): void {
    if (el.kind !== 'section' && el.kind !== 'synopsis' && el.kind !== 'noteBlock') this.openSection = null;
    const notes = this.options.notes === 'note' ? [] : null;
    const line = el.range.start.line;
    const parts = el.kind === 'action' || el.kind === 'centered' || el.kind === 'lyrics' ? paragraphParts(el.content, under) : null;
    switch (el.kind) {
      case 'sceneHeading': {
        // Bold headings are an element style (Bold+AllCaps), as Final Draft writes them: never on the text.
        const p = this.newPara('Scene Heading', runs(el.content, notes), line, el.sceneNumber ? { number: el.sceneNumber.text } : {});
        if (this.pendingSummary.length) {
          p.summary = this.pendingSummary;
          this.pendingSummary = [];
        }
        p.notes.push(...(notes ?? []));
        this.add(p);
        return;
      }
      case 'action':
      case 'centered':
      case 'transition': {
        const type: ParagraphType = el.kind === 'transition' ? 'Transition' : 'Action';
        const font = centeredFont(el, this.script);
        const r = parts ? this.translatedParagraph(parts, 0, notes) : runs(el.content, notes);
        // The space before a font marker is not part of the line: it would move it off centre.
        if (font) trimRuns(r);
        const p = this.newPara(type, r, line, el.kind === 'centered' ? { center: true, ...(font ? { font } : {}) } : {});
        p.notes.push(...(notes ?? []));
        this.add(p);
        return;
      }
      case 'lyrics': {
        const symbol = this.options.lyricsSymbol ?? '';
        const text = parts ? this.translatedParagraph(parts, ITALIC, notes, symbol) : withSymbol(runs(el.content, notes, ITALIC), symbol);
        const p = this.newPara(this.options.lyrics === 'action' ? 'Action' : 'Dialogue', text, line);
        p.notes.push(...(notes ?? []));
        this.add(p);
        return;
      }
      case 'dialogueBlock':
        for (const p of this.dialogue(el)) this.add(p);
        return;
      case 'dualDialogue': {
        const container = this.newPara('General', [], line);
        container.dual = [...this.dialogue(el.left, true), ...this.dialogue(el.right, true)];
        this.add(container);
        return;
      }
      case 'noteBlock':
        if (this.options.notes === 'note') for (const n of el.notes) this.note(n.text);
        return;
      case 'section':
        this.section(el.depth, el.title.text);
        return;
      case 'synopsis':
        this.synopsis(inlineToPlainText(el.content).trim());
        return;
      case 'pageBreak':
        this.pageBreak();
        return;
    }
  }

  /** `inDual`: one side of a dual dialogue, where a translation cannot be a dual dialogue of its own. */
  private dialogue(block: DialogueBlock, inDual = false): Para[] {
    const form = this.options.translationsAs;
    const translated = form === 'none' ? null : this.translated(block, form === 'dual' && inDual ? 'under' : form);
    if (translated) return translated;
    const out: Para[] = [this.newPara('Character', [{ text: cueText(block.character), style: '' }], block.character.range.start.line)];
    for (const child of block.children) {
      // Translation marks are not notes, and a line of notes alone is not an empty line of dialogue.
      const printed = printedContent(child.content, child.range.start.line);
      const notes = this.options.notes === 'note' ? printed.notes.map((n) => n.text).filter((t) => !isFontMarker(t)) : [];
      if (!printed.content) {
        // Nothing of this line is spoken: its notes go on the paragraph above (the name at least).
        out[out.length - 1]?.notes.push(...notes);
        continue;
      }
      const type: ParagraphType = child.kind === 'parenthetical' ? 'Parenthetical' : 'Dialogue';
      const text = child.kind === 'lyrics' ? withSymbol(runs(printed.content, null, ITALIC), this.options.lyricsSymbol ?? '') : runs(printed.content, null);
      const p = this.newPara(type, text, child.range.start.line);
      p.notes.push(...notes);
      out.push(p);
    }
    return out;
  }

  /**
   * A speech that has translations, in one of the forms that keep them; null when it has none.
   * Each passage (the lines a mark translates) is a paragraph of its own, and so is its
   * translation: in the two columns of the `dual` form, the paragraphs of both sides then
   * follow each other one for one between two parentheticals, and the import can put the
   * marks back.
   */
  private translated(block: DialogueBlock, form: Exclude<TranslationForm, 'none'>): Para[] | null {
    const { parts, notes: all } = speechParts(block);
    if (!parts.some((p) => p.kind === 'passage' && p.translation)) return null;
    const keepNotes = this.options.notes === 'note';
    const placed = new Set<Note>();
    const noteTexts = (notes: readonly Note[]): string[] => {
      for (const n of notes) placed.add(n);
      return keepNotes ? notes.map((n) => n.text).filter((t) => !isFontMarker(t)) : [];
    };
    const cue = block.character.range.start.line;
    const symbol = this.options.lyricsSymbol ?? '';
    // What comes before the speech (notes, a page break) goes on the pair when there is one.
    const container = form === 'dual' ? this.newPara('General', [], block.range.start.line) : null;
    const name = (): Para => ({ type: 'Character', runs: [{ text: cueText(block.character), style: '' }], notes: [], line: cue });
    const left: Para[] = [container ? name() : this.newPara('Character', name().runs, cue)];
    const right: Para[] = [];
    const spoken = (part: Passage): Para => ({
      type: 'Dialogue',
      runs: joinLines(part.lines.map((l) => (l.kind === 'lyrics' ? withSymbol(runs(l.content, null, ITALIC), symbol) : runs(l.content, null)))),
      notes: noteTexts(part.lines.flatMap((l) => notesIn(l.content))),
      line: part.lines[0]?.line ?? cue,
    });
    parts.forEach((part, i) => {
      if (part.kind === 'parenthetical') {
        const line = part.node.range.start.line;
        const printed = printedContent(part.node.content, line);
        const notes = noteTexts(printed.notes);
        if (!printed.content) {
          left[left.length - 1]!.notes.push(...notes);
          return;
        }
        left.push({ type: 'Parenthetical', runs: runs(printed.content, null), notes, line });
        // Repeated on the right: it keeps each translation beside the lines it translates.
        right.push({ type: 'Parenthetical', runs: runs(printed.content, null), notes: [], line });
        return;
      }
      // Under lyrics, themselves in italics, it is the translation that is upright (as on the page).
      // The translation of lyrics has their symbol before each of its lines, wherever it stands.
      const sung = part.lines.every((l) => l.kind === 'lyrics');
      const upright = form === 'under' && sung;
      const translated = part.translation ? (upright ? runs(part.translation, null, 0) : runs(part.translation, null, ITALIC, true)) : null;
      const translation: Para | null = translated
        ? { type: 'Dialogue', runs: sung ? withSymbol(translated, symbol) : translated, notes: [], line: part.marks[0]?.range.start.line ?? cue }
        : null;
      if (form === 'only') {
        const p = spoken(part);
        left.push(translation ? { ...translation, notes: p.notes } : p);
      } else if (form === 'under') {
        left.push(spoken(part));
        if (translation) left.push(translation);
      } else {
        left.push(spoken(part));
        if (translation) right.push(translation);
        else {
          // Lines without a translation leave the right side empty. When a translation follows
          // before the next parenthetical, an empty paragraph keeps its place.
          const next = parts.slice(i + 1);
          const end = next.findIndex((p) => p.kind === 'parenthetical');
          const follows = (end < 0 ? next : next.slice(0, end)).some((p) => p.kind === 'passage' && p.translation);
          if (follows) right.push({ type: 'Dialogue', runs: [], notes: [], line: part.lines[0]?.line ?? cue });
        }
      }
    });
    // Notes alone on a line of the speech: on its last paragraph.
    left[left.length - 1]!.notes.push(...noteTexts(all.filter((n) => !placed.has(n))));
    if (!container) return left;
    // Nothing is said on the right after the last translation: no parenthetical left alone there.
    const column = [...right];
    while (column.length && (column[column.length - 1]!.type === 'Parenthetical' || column[column.length - 1]!.runs.length === 0)) column.pop();
    container.dual = [...left, name(), ...column];
    return [container];
  }

  /** Notes left at the end go on the last paragraph. */
  finish(): void {
    if (this.pendingNotes.length === 0) return;
    const last = this.paras[this.paras.length - 1];
    if (last) last.notes.push(...this.pendingNotes);
    else this.paras.push({ type: 'General', runs: [], notes: this.pendingNotes, line: 0 });
    this.pendingNotes = [];
  }
}

/** The paragraphs of a script, in order. */
export function paragraphsOf(script: Script, options: ParagraphOptions): Para[] {
  const builder = new Builder(options, script);
  // Boneyard kept as notes go with the element that follows (or contains) them.
  const boneyards = options.boneyard === 'note' ? [...script.boneyards] : [];
  for (let i = 0; i < script.elements.length; i++) {
    const el = script.elements[i]!;
    while (boneyards.length && (boneyards[0]?.range.start.offset ?? Infinity) < el.range.end.offset) {
      builder.note(boneyards.shift()!.text.trim());
    }
    // Marks on the line under centred lines or lyrics are theirs, not a block of notes.
    const under = marksUnder(el, script.elements[i + 1]);
    builder.element(el, under);
    if (under.length) i++;
  }
  for (const b of boneyards) builder.note(b.text.trim());
  builder.finish();
  return builder.paras;
}

// ---------------------------------------------------------------------------
// Title page

const TITLE_CENTER: KnownTitleKey[] = ['title', 'credit', 'author', 'source'];
const TITLE_LEFT: KnownTitleKey[] = ['draftDate', 'contact'];
const TITLE_RIGHT: KnownTitleKey[] = ['copyright', 'revision', 'notes'];

/**
 * Lines of a title page block, wrapped the way the preview wraps them (full width
 * for the centred block, half width for the corner blocks), so that Final Draft
 * never has to wrap them itself and every line takes exactly one row.
 */
function titleLines(tp: TitlePage, keys: KnownTitleKey[], width: number, blankBetween: boolean, titleFont: FontSpec | null = null): TitleLine[] {
  const out: TitleLine[] = [];
  for (const key of keys) {
    const font = key === 'title' ? titleFont : null;
    for (const entry of tp.entries.filter((e) => e.knownKey === key)) {
      if (blankBetween && out.length > 0) out.push({ runs: null });
      for (const value of entry.values) {
        for (const line of flatten(value)) {
          const styled = font ? withoutFontMarkers(line) : line;
          const slices = font ? wrapInFont(styled, font) : wrap(styled.text, width);
          slices.forEach((slice, k) => {
            const line: Run[] = [];
            for (const r of runsFor(styled, slice, slices[k + 1]?.start ?? Number.POSITIVE_INFINITY)) {
              if (r.note !== undefined || r.text === '') continue;
              const style = styleName((r.bold ? BOLD : 0) | (r.italic ? ITALIC : 0) | (r.underline ? UNDERLINE : 0));
              const last = line[line.length - 1];
              if (last && last.style === style) last.text += r.text;
              else line.push({ text: r.text, style });
            }
            out.push(font ? { runs: line, font } : { runs: line });
          });
        }
      }
    }
  }
  return out;
}

/**
 * Rows used on the title page: one fewer than a US Letter page holds (the smaller
 * paper), so the page never spills over whatever paper Final Draft is set to.
 */
const TITLE_PAGE_ROWS = pageGeometry('letter').linesPerPage - 1;

interface TitleLine {
  readonly runs: Run[] | null;
  readonly font?: FontSpec;
}

/** Rows a line of the title page takes: more than one in a large font. */
const rowsOf = (lines: readonly TitleLine[]): number => lines.reduce((n, l) => n + (l.font ? fontRows(l.font) : 1), 0);

export interface TitleRow {
  readonly align: 'Left' | 'Center' | 'Right';
  /** Null or empty: an empty row. */
  readonly runs: readonly Run[] | null;
  /** The title in the font of the title page (`Title Font`). */
  readonly font?: FontSpec;
}

/**
 * The title page as these programs store it: one paragraph per row, empty rows placing
 * the blocks vertically (centred block a third of the way down, the others at the bottom).
 */
export function titlePageRows(tp: TitlePage | null, titleFont: FontSpec | null = null): TitleRow[] {
  if (!tp) return [];
  const lpp = TITLE_PAGE_ROWS;
  const full = FORMAT.action.right - FORMAT.action.left;
  const center = titleLines(tp, TITLE_CENTER, full, true, titleFont);
  const left = titleLines(tp, TITLE_LEFT, Math.floor(full / 2), false);
  const right = titleLines(tp, TITLE_RIGHT, Math.floor(full / 2), false);
  const bottom: TitleRow[] = [...left.map((l): TitleRow => ({ runs: l.runs, align: 'Left' })), ...right.map((l): TitleRow => ({ runs: l.runs, align: 'Right' }))];
  // A line in a large font is one paragraph, as high as several rows.
  const centerRows = rowsOf(center);
  const centerStart = Math.max(0, Math.min(Math.round(lpp / 3), lpp - centerRows - bottom.length));
  const gap = Math.max(1, lpp - centerStart - centerRows - bottom.length);
  const out: TitleRow[] = [];
  const empty = (count: number): void => {
    for (let i = 0; i < count; i++) out.push({ align: 'Left', runs: null });
  };
  if (center.length > 0) {
    empty(centerStart);
    for (const l of center) out.push(l.font ? { align: 'Center', runs: l.runs, font: l.font } : { align: 'Center', runs: l.runs });
  }
  if (bottom.length > 0) {
    empty(center.length > 0 ? gap : lpp - bottom.length);
    out.push(...bottom);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Auto-completion lists

function unique(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.trim();
    if (t && !seen.has(t.toUpperCase())) {
      seen.add(t.toUpperCase());
      out.push(t);
    }
  }
  return out;
}

export interface CompletionLists {
  readonly characters: string[];
  readonly extensions: string[];
  /** Without their final period: "INT", "EXT", "INT./EXT". */
  readonly sceneIntros: string[];
  readonly locations: string[];
  readonly timesOfDay: string[];
  readonly transitions: string[];
}

/** The lists these programs complete from as one types, filled from the script. */
export function completionLists(script: Script): CompletionLists {
  const blocks = script.elements.flatMap((e) => (e.kind === 'dialogueBlock' ? [e] : e.kind === 'dualDialogue' ? [e.left, e.right] : []));
  const headings = script.elements.filter((e) => e.kind === 'sceneHeading');
  return {
    characters: unique(blocks.map((b) => b.character.name.text)),
    extensions: unique(['(V.O.)', '(O.S.)', '(O.C.)', "(CONT'D)", ...blocks.flatMap((b) => b.character.extensions.map((x) => x.text))]),
    sceneIntros: unique(['INT', 'EXT', 'INT./EXT', ...headings.flatMap((h) => (h.parts.prefix ? [h.parts.prefix.text.replace(/\.$/, '')] : []))]),
    locations: unique(headings.flatMap((h) => (h.parts.prefix && h.parts.segments[0] ? [h.parts.segments[0].text] : []))),
    timesOfDay: unique(['DAY', 'NIGHT', ...headings.flatMap((h) => (h.parts.prefix && h.parts.segments.length > 1 ? [h.parts.segments[h.parts.segments.length - 1]!.text] : []))]),
    transitions: unique(['CUT TO:', 'FADE IN:', 'FADE OUT.', 'DISSOLVE TO:', ...script.elements.flatMap((e) => (e.kind === 'transition' ? [inlineToPlainText(e.content)] : []))]),
  };
}
