/**
 * Scene headings without a time of day, with suggestions to complete them
 * (offered by "Review Scene Headings" and the check scene-heading-time).
 */

import type { Pos, SceneHeading, Script } from '../ast';
import { inlineToPlainText } from '../parser/inline';
import { RELATIVE_TIMES } from '../lint/defaults';
import { normalizeWord } from '../lint/text';

export type TimeReason = 'previous' | 'next' | 'used' | 'list';

export interface TimeSuggestion {
  /** As it will be written ("JOUR"). */
  readonly time: string;
  /** Why it is offered: the nearest scene before or after with a time, used in the script, or from the list. */
  readonly reason: TimeReason;
  /** Zero-based line of that scene (previous, next). */
  readonly line?: number;
  /** That scene is the one right before or right after (previous, next). */
  readonly adjacent?: boolean;
  /** Number of scenes that use it (used). */
  readonly count?: number;
}

export interface MissingTime {
  /** Zero-based line of the heading. */
  readonly line: number;
  /** Position of the heading among all scene headings, from 1. */
  readonly scene: number;
  /** The heading as written, without its scene number. */
  readonly heading: string;
  /** Where the separator and the time go: right after the place. */
  readonly at: Pos;
  /** " - " or " – ", as in the nearest scene with a time. */
  readonly separator: string;
  readonly suggestions: readonly TimeSuggestion[];
}

const RELATIVE = new Set(RELATIVE_TIMES.map(normalizeWord));

/** The time of day as written, without a note in brackets or final punctuation. */
export const timeText = (segment: string): string => segment.replace(/\(.*?\)/g, '').replace(/[.:;,!]+$/, '').trim();

interface HeadingTime {
  readonly time: string;
  readonly separator: string;
  readonly relative: boolean;
}

/** A time of day after the place, but not separated from it as Fountain apps expect. */
export interface BadTimeSeparator {
  /** Offsets of what stands between the place and the time (", ", "-"). */
  readonly start: number;
  readonly end: number;
  /** The mark used: ",", ".", ";", "/", or a dash without spaces around it. */
  readonly mark: string;
  readonly time: string;
}

/**
 * "KITCHEN, DAY", "KITCHEN. DAY", "KITCHEN-DAY": a known time of day after a mark that does
 * not separate it (only a dash with spaces around does), in a heading with no separator.
 */
export function badTimeSeparator(h: SceneHeading, known: ReadonlySet<string>): BadTimeSeparator | null {
  const place = h.parts.segments[0];
  if (!h.parts.prefix || h.parts.separators.length > 0 || !place) return null;
  const text = place.text;
  // From the left: the longest time wins (APRÈS-MIDI, not MIDI).
  for (let i = 1; i < text.length; i++) {
    if (!/[,;./\-\u2013\u2014]/u.test(text[i] ?? '')) continue;
    const time = timeText(text.slice(i + 1));
    if (!time || !known.has(normalizeWord(time))) continue;
    let from = i;
    while (from > 0 && /\s/.test(text[from - 1] ?? '')) from--;
    if (from === 0) return null;
    let to = i + 1;
    while (to < text.length && /\s/.test(text[to] ?? '')) to++;
    return { start: place.range.start.offset + from, end: place.range.start.offset + to, mark: text[i] ?? '', time };
  }
  return null;
}

/** The known time of day of a heading (one of `known`, normalised), or null. */
export function headingTime(h: SceneHeading, known: ReadonlySet<string>): HeadingTime | null {
  const after = h.parts.segments.slice(1);
  const i = after.findIndex((s) => known.has(normalizeWord(timeText(s.text))));
  const segment = after[i];
  if (!segment) {
    const bad = badTimeSeparator(h, known);
    // Its separator is not one to copy.
    return bad ? { time: bad.time, separator: '', relative: RELATIVE.has(normalizeWord(bad.time)) } : null;
  }
  const time = timeText(segment.text);
  return { time, separator: h.parts.separators[i]?.text ?? ' - ', relative: RELATIVE.has(normalizeWord(time)) };
}

/** A heading with INT./EXT. and a place, and nothing after the place. */
export function lacksTime(h: SceneHeading): boolean {
  return h.parts.prefix !== null && h.parts.segments.length === 1;
}

/**
 * @param known every time of day recognised in headings (setting "Times Of Day").
 * @param offered the times offered after those of the script (the list in the interface language, or the user's).
 */
export function missingTimesOfDay(script: Script, known: readonly string[], offered: readonly string[]): MissingTime[] {
  const knownSet = new Set(known.map(normalizeWord));
  const headings = script.elements.filter((e): e is SceneHeading => e.kind === 'sceneHeading');
  const times = headings.map((h) => headingTime(h, knownSet));

  const used = new Map<string, { time: string; count: number }>();
  for (const t of times) {
    if (!t) continue;
    const key = normalizeWord(t.time);
    const entry = used.get(key);
    if (entry) entry.count++;
    else used.set(key, { time: t.time, count: 1 });
  }
  const byUse = [...used.values()].sort((a, b) => b.count - a.count);

  const out: MissingTime[] = [];
  headings.forEach((h, index) => {
    const place = h.parts.segments[0];
    // A time badly separated is a separator problem, not a missing time.
    if (!lacksTime(h) || !place || badTimeSeparator(h, knownSet)) return;
    const absolute = (k: number): boolean => {
      const t = times[k];
      return t !== null && t !== undefined && !t.relative;
    };
    let p = index - 1;
    while (p >= 0 && !absolute(p)) p--;
    let n = index + 1;
    while (n < headings.length && !absolute(n)) n++;
    const previous = p >= 0 ? times[p] : null;
    const next = n < headings.length ? times[n] : null;

    const suggestions: TimeSuggestion[] = [];
    const seen = new Set<string>();
    const add = (s: TimeSuggestion): void => {
      const key = normalizeWord(s.time);
      if (key === '' || seen.has(key)) return;
      seen.add(key);
      suggestions.push(s);
    };
    const previousHeading = headings[p];
    const nextHeading = headings[n];
    if (previous && previousHeading) add({ time: previous.time, reason: 'previous', line: previousHeading.range.start.line, adjacent: p === index - 1 });
    if (next && nextHeading) add({ time: next.time, reason: 'next', line: nextHeading.range.start.line, adjacent: n === index + 1 });
    for (const u of byUse) add({ time: u.time, reason: 'used', count: u.count });
    for (const time of offered) add({ time, reason: 'list' });

    out.push({
      line: h.range.start.line,
      scene: index + 1,
      heading: inlineToPlainText(h.content).trim(),
      at: place.range.end,
      separator: previous?.separator || next?.separator || ' - ',
      suggestions,
    });
  });
  return out;
}
