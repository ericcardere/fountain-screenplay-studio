/**
 * Scene numbers, as Final Draft gives them (numbers then letters): the first numbering
 * counts 1, 2, 3…; once scenes are numbered, the numbers stay and a new scene takes a
 * letter after the scene before it (12A, then 12B; 12AA between 12A and 12B), or before
 * the first scene's number (A1, B1). The numbers live in the text only (`#12#`): there is
 * no hidden state, and every change here is computed as edits for the writer to apply.
 */

import type { SceneHeading, Script } from '../ast';
import { naturalCompare } from '../lint/text';
import type { OffsetEdit } from '../lint/obvious';
import { inlineToPlainText } from '../parser/inline';

/**
 * "number" gives a number to the scenes without one and a new number to those whose
 * number was already used, keeping all the others (1, 2, 3… when none has a number);
 * "renumber" numbers every scene 1, 2, 3…; "remove" takes every number out.
 */
export type SceneNumbering = 'number' | 'renumber' | 'remove';

export interface SceneNumberChange {
  /** Position among the scene headings, from 0. */
  readonly index: number;
  readonly line: number;
  readonly heading: string;
  readonly from: string | null;
  readonly to: string | null;
}

export interface NumberingResult {
  readonly edits: readonly OffsetEdit[];
  /** The scenes whose number is added, changed or removed, in script order. */
  readonly changes: readonly SceneNumberChange[];
  /** Number of changes. */
  readonly count: number;
  /** Scene headings in the script. */
  readonly scenes: number;
}

export interface SceneNumberState {
  readonly scenes: number;
  /** Scenes with a number. */
  readonly numbered: number;
  /** Scenes without a number. */
  readonly missing: number;
  /** Scenes whose number an earlier scene already has. */
  readonly repeats: number;
  /** Numbers smaller than the one before (repeats aside). */
  readonly backwards: number;
}

/** What Fountain accepts between the two "#": letters, digits, "." and "-". */
export const SCENE_NUMBER_TEXT = /^[\p{L}\p{N}.-]+$/u;

export const isValidSceneNumber = (text: string): boolean => SCENE_NUMBER_TEXT.test(text);

const key = (n: string): string => n.toUpperCase();

const PARTS = /^([A-Z]*)(\d+)(.*)$/;

/**
 * Script order of two scene numbers: A1 < B1 < 1 < 1A < 1AA < 1B < 2 < 10. Numbers of
 * another form (I-1-A) are compared in natural order.
 */
export function compareSceneNumbers(a: string, b: string): number {
  const x = PARTS.exec(key(a));
  const y = PARTS.exec(key(b));
  if (!x || !y) return naturalCompare(a, b);
  const diff = Number(x[2]) - Number(y[2]);
  if (diff !== 0) return diff;
  if (x[1] !== y[1]) {
    if (!x[1]) return 1; // 1 comes after A1, B1, the scenes put before it
    if (!y[1]) return -1;
    return naturalCompare(x[1]!, y[1]!);
  }
  return x[3] === y[3] ? 0 : naturalCompare(x[3]!, y[3]!);
}

/** A, B… Z, AA, AB… for k = 0, 1, 2… */
function letters(k: number): string {
  let out = '';
  for (let n = k + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

const ALPHABET = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

/**
 * Numbers that come right after `p`, shortest first: the next letters (12A → 12B…12Z),
 * then one more letter (12 → 12A…12Z, 12A → 12AA…12AZ).
 */
function* after(p: string): Generator<string> {
  const last = p[p.length - 1] ?? '';
  const lower = /[a-z]/.test(last); // 12a goes on as 12b, 12aa
  const cased = (l: string): string => (lower ? l.toLowerCase() : l);
  if (/[A-Z]/i.test(last)) {
    const base = p.slice(0, -1);
    for (const l of ALPHABET.slice(ALPHABET.indexOf(last.toUpperCase()) + 1)) yield base + cased(l);
  }
  for (const l of ALPHABET) yield p + cased(l);
}

/** A number for a scene between `previous` and `next` (either may be missing), not in `used`. */
function fit(previous: string | null, next: string | null, used: ReadonlySet<string>): string {
  const free = (c: string): boolean => !used.has(key(c));
  const beforeNext = (c: string): boolean => next === null || compareSceneNumbers(c, next) < 0;
  if (previous === null) {
    // Before the first numbered scene: A1, B1, C1…
    const first = next ?? '1';
    for (let k = 0; k < 702; k++) {
      const c = letters(k) + first;
      if (free(c)) return c;
    }
    return unique(first, used);
  }
  if (next === null) {
    // After the last numbered scene: the count goes on.
    const digits = /^\d+/.exec(previous);
    if (digits) {
      for (let n = Number(digits[0]) + 1; ; n++) if (free(String(n))) return String(n);
    }
  }
  for (const c of after(previous)) if (free(c) && beforeNext(c)) return c;
  // No room in order (a scene between 12 and 12A): a free number all the same.
  for (const c of after(previous)) if (free(c)) return c;
  return unique(previous, used);
}

function unique(base: string, used: ReadonlySet<string>): string {
  for (let k = 26; ; k++) {
    const c = base + letters(k);
    if (!used.has(key(c))) return c;
  }
}

function headingsOf(script: Script): SceneHeading[] {
  return script.elements.filter((e): e is SceneHeading => e.kind === 'sceneHeading');
}

/** The numbers kept by "number": each scene's own, unless an earlier scene has it. */
function keptNumbers(headings: readonly SceneHeading[]): (string | null)[] {
  const seen = new Set<string>();
  return headings.map((h) => {
    const n = h.sceneNumber?.text;
    if (!n || seen.has(key(n))) return null;
    seen.add(key(n));
    return n;
  });
}

/** The number "number" gives each scene (its own when it keeps it). */
function completed(headings: readonly SceneHeading[]): string[] {
  const kept = keptNumbers(headings);
  if (kept.every((n) => n === null)) return headings.map((_, i) => String(i + 1));
  const used = new Set(kept.flatMap((n) => (n === null ? [] : [key(n)])));
  const out: string[] = [];
  let previous: string | null = null;
  for (let i = 0; i < headings.length; i++) {
    const own = kept[i];
    if (own) {
      out.push(own);
      previous = own;
      continue;
    }
    let j = i;
    while (j < headings.length && kept[j] === null) j++;
    const next = kept[j] ?? null;
    if (previous === null) {
      // A run before the first numbered scene: A1, B1… in order.
      for (let k = i; k < j; k++) {
        const c = fit(null, next, used);
        used.add(key(c));
        out.push(c);
      }
    } else {
      let p: string = previous;
      for (let k = i; k < j; k++) {
        p = fit(p, next, used);
        used.add(key(p));
        out.push(p);
      }
      previous = p;
    }
    i = j - 1;
  }
  return out;
}

/** Where " #12#" goes: right after the heading's text. */
function numberPosition(h: SceneHeading): number | null {
  const last = h.content[h.content.length - 1];
  return last ? last.range.end.offset : null;
}

const isSpace = (c: string | undefined): boolean => c !== undefined && /[ \t\u00a0\u202f]/.test(c);

/** The edit that gives a heading the number `to` (null: no number). */
function numberEdit(source: string, h: SceneHeading, to: string | null): OffsetEdit | null {
  const n = h.sceneNumber;
  if (n && to !== null) return n.text === to ? null : { start: n.range.start.offset, end: n.range.end.offset, newText: to };
  if (n) {
    let s = n.range.start.offset - 1; // the opening "#"
    let e = n.range.end.offset + 1; // after the closing "#"
    while (s > 0 && isSpace(source[s - 1])) s--;
    while (e < source.length && isSpace(source[e])) e++;
    return { start: s, end: e, newText: '' };
  }
  if (to === null) return null;
  const at = numberPosition(h);
  return at === null ? null : { start: at, end: at, newText: ` #${to}#` };
}

function result(source: string, headings: readonly SceneHeading[], wanted: readonly (string | null)[]): NumberingResult {
  const edits: OffsetEdit[] = [];
  const changes: SceneNumberChange[] = [];
  headings.forEach((h, index) => {
    const to = wanted[index] ?? null;
    const edit = numberEdit(source, h, to);
    if (!edit) return;
    edits.push(edit);
    changes.push({ index, line: h.range.start.line, heading: headingText(h), from: h.sceneNumber?.text ?? null, to });
  });
  edits.sort((a, b) => a.start - b.start);
  return { edits, changes, count: changes.length, scenes: headings.length };
}

export const headingText = (h: SceneHeading): string => inlineToPlainText(h.content).trim();

/** Numbers, renumbers or removes the scene numbers of the whole script. */
export function sceneNumbers(source: string, script: Script, mode: SceneNumbering): NumberingResult {
  const headings = headingsOf(script);
  const wanted = mode === 'remove' ? headings.map(() => null) : mode === 'renumber' ? headings.map((_, i) => String(i + 1)) : completed(headings);
  return result(source, headings, wanted);
}

/** For each scene heading, the number "number" gives it (its own when it keeps it). */
export function suggestedSceneNumbers(script: Script): string[] {
  return completed(headingsOf(script));
}

export function sceneNumberState(script: Script): SceneNumberState {
  const headings = headingsOf(script);
  const kept = keptNumbers(headings);
  let numbered = 0;
  let repeats = 0;
  let backwards = 0;
  let previous: string | null = null;
  headings.forEach((h, i) => {
    if (!h.sceneNumber) return;
    numbered++;
    const own = kept[i];
    if (!own) {
      repeats++;
      return;
    }
    if (previous !== null && compareSceneNumbers(own, previous) < 0) backwards++;
    previous = own;
  });
  return { scenes: headings.length, numbered, missing: headings.length - numbered, repeats, backwards };
}

export interface SceneAt {
  readonly index: number;
  readonly heading: SceneHeading;
  readonly text: string;
  /** The number "number" would give it: its own unless an earlier scene has it. */
  readonly suggested: string;
  /** Whether an earlier scene has the same number. */
  readonly repeat: boolean;
}

/** The scene a line belongs to: the last heading at or before it. */
export function sceneAt(script: Script, line: number): SceneAt | undefined {
  const headings = headingsOf(script);
  let index = -1;
  for (let i = 0; i < headings.length && headings[i]!.range.start.line <= line; i++) index = i;
  if (index < 0) return undefined;
  const heading = headings[index]!;
  return {
    index,
    heading,
    text: headingText(heading),
    suggested: completed(headings)[index]!,
    repeat: heading.sceneNumber !== null && keptNumbers(headings)[index] === null,
  };
}

/** The other scenes that have this number (case aside). */
export function scenesNumbered(script: Script, number: string, except?: number): SceneNumberChange[] {
  const out: SceneNumberChange[] = [];
  headingsOf(script).forEach((h, index) => {
    if (index !== except && h.sceneNumber && key(h.sceneNumber.text) === key(number)) {
      out.push({ index, line: h.range.start.line, heading: headingText(h), from: h.sceneNumber.text, to: h.sceneNumber.text });
    }
  });
  return out;
}

/** Gives one scene the number `to`, or takes its number out (null or empty). */
export function setSceneNumber(source: string, script: Script, index: number, to: string | null): NumberingResult {
  const headings = headingsOf(script);
  const n = to?.trim() || null;
  if (n !== null && !isValidSceneNumber(n)) return { edits: [], changes: [], count: 0, scenes: headings.length };
  const wanted = headings.map((h, i) => (i === index ? n : (h.sceneNumber?.text ?? null)));
  return result(source, headings, wanted);
}
