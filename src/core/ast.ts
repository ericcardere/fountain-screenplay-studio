/**
 * Typed syntax tree produced by the Fountain parser.
 *
 * Every node carries its exact location in the ORIGINAL source text (boneyard
 * included), so editors can map any node back to the text the writer typed.
 */

/** Zero-based position. `character` counts UTF-16 code units, exactly like VS Code. */
export interface Pos {
  readonly line: number;
  readonly character: number;
  /** Zero-based offset in the original source string. */
  readonly offset: number;
}

export interface Range {
  readonly start: Pos;
  readonly end: Pos;
}

export interface NodeBase {
  readonly range: Range;
}

/** A piece of raw source text with its location. */
export interface Span extends NodeBase {
  readonly text: string;
}

export interface Script extends NodeBase {
  readonly kind: 'script';
  readonly titlePage: TitlePage | null;
  /** Flat list of body elements, in document order. */
  readonly elements: readonly Element[];
  /** Boneyard regions (`/* … *\/`). They are removed before parsing but kept here. */
  readonly boneyards: readonly Boneyard[];
  /** Ambiguities and unclosed constructs found while parsing (used by the linter). */
  readonly issues: readonly ParseIssue[];
}

export type Element =
  | SceneHeading
  | Action
  | Centered
  | Transition
  | DialogueBlock
  | DualDialogue
  | Lyrics
  | Section
  | Synopsis
  | NoteBlock
  | PageBreak;

export type ElementKind = Element['kind'];

// ---------------------------------------------------------------------------
// Title page

export interface TitlePage extends NodeBase {
  readonly kind: 'titlePage';
  readonly entries: readonly TitleEntry[];
}

export interface TitleEntry extends NodeBase {
  readonly kind: 'titleEntry';
  /** Key as written, without the colon (e.g. "Draft date"). */
  readonly key: Span;
  /** Recognised key, or null for a key Fountain does not define. */
  readonly knownKey: KnownTitleKey | null;
  /** One inline list per value line (inline value and/or indented lines). */
  readonly values: readonly (readonly Inline[])[];
}

export type KnownTitleKey =
  | 'title'
  | 'credit'
  | 'author'
  | 'source'
  | 'draftDate'
  | 'contact'
  | 'copyright'
  | 'notes'
  | 'revision'
  /** Printed around the script, on its pages (see pageTexts.ts). */
  | 'header'
  | 'footer'
  | 'watermark'
  /** Not printed: the font of the title (see fonts.ts). */
  | 'titleFont';

// ---------------------------------------------------------------------------
// Body elements

export interface SceneHeading extends NodeBase {
  readonly kind: 'sceneHeading';
  /** Range of the leading "." when the heading is forced. */
  readonly forceMarker: Range | null;
  /** Heading text, without the force marker and without the scene number. */
  readonly content: readonly Inline[];
  /** Scene number written as `#1A#` at the end of the line ("1A"). */
  readonly sceneNumber: Span | null;
  readonly parts: SceneHeadingParts;
}

/**
 * Best-effort split of a scene heading. Fountain does not define these parts;
 * they exist for checks and completion only.
 *   "INT. HOUSE - KITCHEN - DAY" → prefix "INT.", segments ["HOUSE", "KITCHEN", "DAY"]
 */
export interface SceneHeadingParts {
  /** "INT.", "EXT", "INT./EXT.", "I/E"… or null (forced headings may have none). */
  readonly prefix: Span | null;
  /** Text pieces separated by a dash surrounded by spaces. The first is the location. */
  readonly segments: readonly Span[];
  /** The separators themselves (" - ", " – "…), one fewer than segments. */
  readonly separators: readonly Span[];
}

export interface Action extends NodeBase {
  readonly kind: 'action';
  /** Range of the leading "!" when the action is forced. */
  readonly forceMarker: Range | null;
  /** Leading spaces and tabs are kept: they are meaningful in action. */
  readonly content: readonly Inline[];
}

export interface Centered extends NodeBase {
  readonly kind: 'centered';
  readonly content: readonly Inline[];
}

export interface Transition extends NodeBase {
  readonly kind: 'transition';
  /** Range of the leading ">" when the transition is forced. */
  readonly forceMarker: Range | null;
  readonly content: readonly Inline[];
}

export interface Lyrics extends NodeBase {
  readonly kind: 'lyrics';
  readonly content: readonly Inline[];
}

export interface Section extends NodeBase {
  readonly kind: 'section';
  /** Number of "#" characters (1 = top level). */
  readonly depth: number;
  readonly title: Span;
}

export interface Synopsis extends NodeBase {
  readonly kind: 'synopsis';
  readonly content: readonly Inline[];
}

/** A paragraph made only of notes (`[[…]]`). */
export interface NoteBlock extends NodeBase {
  readonly kind: 'noteBlock';
  readonly notes: readonly Note[];
}

export interface PageBreak extends NodeBase {
  readonly kind: 'pageBreak';
}

export interface DialogueBlock extends NodeBase {
  readonly kind: 'dialogueBlock';
  readonly character: Character;
  readonly children: readonly (Parenthetical | Dialogue | Lyrics)[];
}

export interface Character extends NodeBase {
  readonly kind: 'character';
  /** Range of the leading "@" when the character is forced. */
  readonly forceMarker: Range | null;
  /** Name without extensions, e.g. "JEAN-PIERRE". */
  readonly name: Span;
  /** Extensions as written, parentheses included: "(V.O.)", "(CONT'D)". */
  readonly extensions: readonly Span[];
  /** Range of the trailing "^" (dual dialogue marker). */
  readonly dualMarker: Range | null;
}

export interface Parenthetical extends NodeBase {
  readonly kind: 'parenthetical';
  /** Text including the parentheses. */
  readonly content: readonly Inline[];
}

export interface Dialogue extends NodeBase {
  readonly kind: 'dialogue';
  readonly content: readonly Inline[];
}

export interface DualDialogue extends NodeBase {
  readonly kind: 'dualDialogue';
  readonly left: DialogueBlock;
  readonly right: DialogueBlock;
}

// ---------------------------------------------------------------------------
// Inline content

export type Inline = Text | Emphasis | Note | LineBreak;

export interface Text extends NodeBase {
  readonly kind: 'text';
  /** Text with escapes resolved (`\*` → `*`). */
  readonly value: string;
}

export type EmphasisStyle = 'bold' | 'italic' | 'underline';

export interface Emphasis extends NodeBase {
  readonly kind: 'emphasis';
  readonly style: EmphasisStyle;
  /** `***x***` is a bold node containing an italic node. */
  readonly children: readonly Inline[];
}

export interface Note extends NodeBase {
  readonly kind: 'note';
  /** Text between `[[` and `]]`, line breaks normalised to "\n". */
  readonly text: string;
  /**
   * For a translation mark (`[[tr: …]]`) only: what it says, read like lines of dialogue
   * (emphasis, line breaks). Empty when the mark says nothing. A mark translates something
   * inside a speech, an action paragraph, centred lines or lyrics (see translation.ts);
   * anywhere else it is an ordinary note.
   */
  readonly translation?: readonly Inline[];
}

export interface LineBreak extends NodeBase {
  readonly kind: 'lineBreak';
}

export interface Boneyard extends NodeBase {
  readonly kind: 'boneyard';
  /** Text between `/*` and `*\/`. */
  readonly text: string;
}

// ---------------------------------------------------------------------------
// Parse issues

export type ParseIssueCode =
  /** `/*` without a matching `*\/`: the text is kept as normal text. */
  | 'unclosed-boneyard'
  /** `*\/` without a matching `/*`. */
  | 'unopened-boneyard'
  /** `[[` without a matching `]]` in the same paragraph. */
  | 'unclosed-note'
  /** `]]` without a matching `[[`. */
  | 'unopened-note'
  /** An emphasis marker that opens but is never closed on its line. */
  | 'unclosed-emphasis'
  /** An emphasis marker that closes but was never opened on its line. */
  | 'unopened-emphasis'
  /** A line in the title page that is neither `Key: value` nor an indented value. */
  | 'title-page-stray-line'
  /** A "^" that could not be paired with a preceding dialogue block. */
  | 'orphan-dual-marker';

export interface ParseIssue {
  readonly code: ParseIssueCode;
  readonly range: Range;
  readonly data?: Readonly<Record<string, string>>;
}
