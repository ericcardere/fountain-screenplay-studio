/**
 * Characters: who is under the cursor, renaming one through the script, and their
 * speeches.
 *
 * A character is identified by the name of their cues, extensions and emphasis marks
 * left out, case ignored ("*ANNA (V.O.)*" is ANNA). Renaming changes every cue for
 * sure; the name written elsewhere (action, dialogue, headings, notes, other cues
 * such as "JOSÉ/ANNA") is offered separately, since it can be a different word.
 */

import type { DialogueBlock, Inline, Script, SceneHeading } from '../ast';
import type { OffsetEdit } from '../lint/obvious';
import { inlineToPlainText } from '../parser/inline';

/** The key that identifies a character: no emphasis marks, single spaces, capitals. */
export function characterKey(name: string): string {
  return name.replace(/[*_]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();
}

interface Cue {
  readonly block: DialogueBlock;
  readonly key: string;
  /** The name's letters in the source (emphasis marks around it excluded). */
  readonly start: number;
  readonly end: number;
  readonly dual: boolean;
}

function cues(script: Script): Cue[] {
  const out: Cue[] = [];
  const add = (block: DialogueBlock, dual: boolean): void => {
    const span = block.character.name;
    const lead = span.text.length - span.text.replace(/^[*_\s]+/, '').length;
    const trail = span.text.length - span.text.replace(/[*_\s]+$/, '').length;
    const start = span.range.start.offset + lead;
    const end = Math.max(start, span.range.end.offset - trail);
    const key = characterKey(span.text);
    if (key) out.push({ block, key, start, end, dual });
  };
  for (const el of script.elements) {
    if (el.kind === 'dialogueBlock') add(el, false);
    else if (el.kind === 'dualDialogue') {
      add(el.left, true);
      add(el.right, true);
    }
  }
  return out;
}

export interface CharacterSummary {
  readonly name: string;
  readonly speeches: number;
  /** Line of the first speech. */
  readonly line: number;
}

/** Characters who speak, most speeches first. */
export function characterList(script: Script): CharacterSummary[] {
  const map = new Map<string, { speeches: number; line: number }>();
  for (const c of cues(script)) {
    const e = map.get(c.key);
    if (e) e.speeches++;
    else map.set(c.key, { speeches: 1, line: c.block.range.start.line });
  }
  return [...map.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.speeches - a.speeches || a.line - b.line);
}

/** Where a character's name is in the source: [start, end) offsets. */
export interface NameRange {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function namePattern(key: string): RegExp {
  const words = key.split(' ').map(escapeRegExp).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'giu');
}

/** The cue names of a character. */
export function cueRanges(script: Script, name: string): NameRange[] {
  const key = characterKey(name);
  return cues(script)
    .filter((c) => c.key === key)
    .map((c) => ({ name: key, start: c.start, end: c.end }));
}

/** Where printable or annotated text is, by kind, as [start, end) source ranges. */
export type MentionPlace = 'action' | 'dialogue' | 'heading' | 'note' | 'otherCue';

function textRanges(script: Script): { place: MentionPlace; start: number; end: number }[] {
  const out: { place: MentionPlace; start: number; end: number }[] = [];
  const inline = (nodes: readonly Inline[], place: MentionPlace): void => {
    for (const n of nodes) {
      if (n.kind === 'text') out.push({ place, start: n.range.start.offset, end: n.range.end.offset });
      else if (n.kind === 'emphasis') inline(n.children, place);
      else if (n.kind === 'note') out.push({ place: 'note', start: n.range.start.offset + 2, end: n.range.end.offset - 2 });
    }
  };
  const block = (b: DialogueBlock): void => {
    for (const c of b.children) inline(c.content, 'dialogue');
  };
  for (const el of script.elements) {
    switch (el.kind) {
      case 'action':
      case 'centered':
      case 'lyrics':
        inline(el.content, 'action');
        break;
      case 'sceneHeading':
        inline(el.content, 'heading');
        break;
      case 'dialogueBlock':
        block(el);
        break;
      case 'dualDialogue':
        block(el.left);
        block(el.right);
        break;
      case 'synopsis':
        inline(el.content, 'note');
        break;
      case 'section':
        out.push({ place: 'note', start: el.title.range.start.offset, end: el.title.range.end.offset });
        break;
      case 'noteBlock':
        for (const n of el.notes) out.push({ place: 'note', start: n.range.start.offset + 2, end: n.range.end.offset - 2 });
        break;
      default:
        break;
    }
  }
  return out;
}

/** The character whose name is under the cursor: on a cue, or written in the text. */
export function characterAt(script: Script, source: string, offset: number): NameRange | null {
  const all = cues(script);
  const onCue = all.find((c) => c.start <= offset && offset <= c.end);
  if (onCue) return { name: onCue.key, start: onCue.start, end: onCue.end };
  const keys = [...new Set(all.map((c) => c.key))].sort((a, b) => b.length - a.length);
  const ranges = textRanges(script).filter((r) => r.start <= offset && offset <= r.end);
  for (const r of ranges) {
    const text = source.slice(r.start, r.end);
    for (const key of keys) {
      for (const m of text.matchAll(namePattern(key))) {
        const s = r.start + m.index;
        if (s <= offset && offset <= s + m[0].length) return { name: key, start: s, end: s + m[0].length };
      }
    }
  }
  return null;
}

export type RenameProblem = 'empty' | 'invalid';

export interface RenameResult {
  /** Every cue of the character: certain. */
  readonly cues: readonly OffsetEdit[];
  /** The name written elsewhere: to confirm, since it may be another word. */
  readonly mentions: readonly { readonly edit: OffsetEdit; readonly place: MentionPlace }[];
}

/** "Dupont" for "DUPONT" or "dupont"; a name typed with mixed case is kept as typed. */
function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s\-'\u2019])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toUpperCase());
}

/** The new name in the case of the text it replaces. */
function inCaseOf(found: string, newName: string): string {
  if (found === found.toUpperCase()) return newName.toUpperCase();
  if (found === found.toLowerCase()) return newName.toLowerCase();
  return /\p{Ll}/u.test(newName) ? newName : titleCase(newName);
}

/** Why a new name cannot be used, or null. */
export function renameProblem(newName: string): RenameProblem | null {
  const n = newName.trim();
  if (!n) return 'empty';
  if (!/\p{L}/u.test(n) || /[()^[\]#\r\n]/.test(n) || /^[@!.>~=]/.test(n)) return 'invalid';
  return null;
}

/** Renames a character in every cue, and lists the other places where their name is written. */
export function renameCharacter(script: Script, source: string, name: string, newName: string): RenameResult | RenameProblem {
  const problem = renameProblem(newName);
  if (problem) return problem;
  const wanted = newName.trim().replace(/\s+/g, ' ');
  const key = characterKey(name);
  const all = cues(script);
  const cueEdits: OffsetEdit[] = all
    .filter((c) => c.key === key)
    .map((c) => ({ start: c.start, end: c.end, newText: c.block.character.forceMarker ? wanted : wanted.toUpperCase() }));
  const mentions: { edit: OffsetEdit; place: MentionPlace }[] = [];
  const search = (start: number, end: number, place: MentionPlace): void => {
    for (const m of source.slice(start, end).matchAll(namePattern(key))) {
      const s = start + m.index;
      mentions.push({ edit: { start: s, end: s + m[0].length, newText: inCaseOf(m[0], wanted) }, place });
    }
  };
  for (const r of textRanges(script)) search(r.start, r.end, r.place);
  for (const c of all) if (c.key !== key) search(c.start, c.end, 'otherCue');
  mentions.sort((a, b) => a.edit.start - b.edit.start);
  return { cues: cueEdits, mentions };
}

export interface Speech {
  readonly name: string;
  /** Line of the cue. */
  readonly line: number;
  /** Scene index, or -1 before the first scene. */
  readonly scene: number;
  readonly heading: string | null;
  readonly sceneNumber: string | null;
  /** Dialogue as plain text, parentheticals included, on one line. */
  readonly text: string;
  /** The speech as written (cue and lines), for a document of speeches. */
  readonly fountain: string;
  /** The scene heading as written. */
  readonly headingSource: string | null;
  /** The speech just before, by someone else in the same scene: the actor's cue. */
  readonly cue: { readonly name: string; readonly fountain: string } | null;
}

/** Every speech of a character, in script order. */
export function speechesOf(script: Script, source: string, name: string): Speech[] {
  const key = characterKey(name);
  const out: Speech[] = [];
  let heading: SceneHeading | null = null;
  let scene = -1;
  let previous: { name: string; fountain: string } | null = null;
  const asWritten = (b: DialogueBlock, dual: boolean): string => {
    const text = source.slice(b.range.start.offset, b.range.end.offset).replace(/\r\n?/g, '\n').trimEnd();
    return dual ? text.replace(/^([^\n]*?)\s*\^\s*(\n|$)/, '$1$2') : text;
  };
  const take = (b: DialogueBlock, dual: boolean): void => {
    const name = characterKey(b.character.name.text);
    const fountain = asWritten(b, dual);
    const cue = previous && previous.name !== key ? previous : null;
    previous = { name, fountain };
    if (name !== key) return;
    out.push({
      name: key,
      line: b.range.start.line,
      scene,
      heading: heading ? inlineToPlainText(heading.content).replace(/\s+/g, ' ').trim() : null,
      sceneNumber: heading?.sceneNumber?.text ?? null,
      text: b.children
        .map((c) => inlineToPlainText(c.content))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
      fountain,
      headingSource: heading ? source.slice(heading.range.start.offset, heading.range.end.offset).split(/\r\n?|\n/)[0]!.trim() : null,
      cue,
    });
  };
  for (const el of script.elements) {
    if (el.kind === 'sceneHeading') {
      heading = el;
      scene++;
      previous = null;
    } else if (el.kind === 'dialogueBlock') take(el, false);
    else if (el.kind === 'dualDialogue') {
      take(el.left, true);
      take(el.right, true);
    }
  }
  return out;
}

/**
 * A Fountain document of a character's speeches, grouped under their scene headings,
 * each preceded by the speech that cues it (by default), as actors' sides do.
 */
export function speechesDocument(speeches: readonly Speech[], options: { cues?: boolean } = {}): string {
  const cues = options.cues ?? true;
  const parts: string[] = [];
  let lastScene: number | null = null;
  for (const s of speeches) {
    if (s.scene !== lastScene) {
      if (s.headingSource) parts.push(s.headingSource.startsWith('.') || /^(INT|EXT|EST|I\/E)/i.test(s.headingSource) ? s.headingSource : `.${s.headingSource}`);
      lastScene = s.scene;
    }
    if (cues && s.cue) parts.push(s.cue.fountain);
    parts.push(s.fountain);
  }
  return `${parts.join('\n\n')}\n`;
}
