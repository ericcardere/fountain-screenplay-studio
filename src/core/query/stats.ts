/**
 * Script statistics: length, scenes, characters, places, structure.
 *
 * Lengths come from the layout engine, so they match the preview and the PDF:
 * - pages: body pages on the paper of the settings (the title page is not counted);
 * - estimated duration: one A4 page per minute, the French convention (decided with
 *   the writer); the script is laid out on A4 for this, whatever the paper setting;
 * - scene lengths in eighths of a page, like Final Draft.
 *
 * Words are counted in action and dialogue (not in headings, names, parentheticals
 * or transitions). Speaking time is estimated from the words spoken, at
 * WORDS_PER_MINUTE. A character "appears" in a scene when they speak in it; they
 * are also marked as "mentioned" when their name is written in the action of a
 * scene where they do not speak (an approximation: it can be a mere mention).
 */

import type { DialogueBlock, Inline, SceneHeading, Script } from '../ast';
import { layout } from '../layout';
import { eighthsOf, layoutPositions } from '../layout/positions';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutOptions } from '../layout/types';
import { inlineToPlainText } from '../parser/inline';
import { characterKey } from './characters';
import { DEFAULT_TIMES_OF_DAY } from '../lint/defaults';

export const WORDS_PER_MINUTE = 150;

export type Setting = 'int' | 'ext' | 'intExt' | 'other';

export interface SceneCast {
  readonly name: string;
  readonly speeches: number;
  readonly words: number;
  /** Named in the action without speaking. */
  readonly mentioned: boolean;
  /** Line of their first speech in the scene (the scene heading's line when only named). */
  readonly line: number;
}

export interface SceneStat {
  /** Position among the scenes, from 0. */
  readonly index: number;
  /** The number written in the script (#12#), if any. */
  readonly number: string | null;
  readonly heading: string;
  readonly line: number;
  /** Body page where the scene starts, from 1. */
  readonly page: number;
  readonly eighths: number;
  readonly setting: Setting;
  /** Main place: the first part of the heading after INT./EXT. */
  readonly location: string | null;
  /** Time of day, when the last part of the heading is a known one. */
  readonly time: string | null;
  readonly words: number;
  readonly dialogueWords: number;
  /** Characters who speak (by number of speeches), then those only mentioned. */
  readonly cast: readonly SceneCast[];
}

export interface CharacterStat {
  readonly name: string;
  readonly speeches: number;
  readonly words: number;
  /** Estimated speaking time. */
  readonly seconds: number;
  /** Share of all the words spoken, 0 to 1. */
  readonly dialogueShare: number;
  /** Scenes where they speak. */
  readonly scenes: number;
  /** Scenes where they are only mentioned in the action. */
  readonly mentions: number;
  /** First and last scene where they speak (indexes), or -1 if only before the first scene. */
  readonly first: number;
  readonly last: number;
  /** Line of their first speech. */
  readonly line: number;
}

export interface LocationStat {
  readonly name: string;
  readonly scenes: number;
  readonly eighths: number;
  readonly settings: readonly Setting[];
  /** Line of the first scene there. */
  readonly line: number;
}

export interface SectionStat {
  readonly title: string;
  readonly depth: number;
  readonly line: number;
  readonly page: number;
  /** Length until the next section of the same or a higher level, in pages. */
  readonly pages: number;
  readonly scenes: number;
}

export interface SpeechStat {
  readonly name: string;
  readonly words: number;
  /** Scene index, or -1 before the first scene. */
  readonly scene: number;
  readonly line: number;
}

export interface ScriptStats {
  readonly pages: number;
  readonly minutes: number;
  readonly scenes: readonly SceneStat[];
  /** In order of first speech. */
  readonly characters: readonly CharacterStat[];
  /** Most scenes first. */
  readonly locations: readonly LocationStat[];
  readonly words: { readonly total: number; readonly dialogue: number; readonly action: number };
  readonly speeches: number;
  readonly settings: Readonly<Record<Setting, number>>;
  /** Scenes by time of day, most frequent first; scenes without one are counted in `none`. */
  readonly times: readonly { readonly label: string; readonly scenes: number }[];
  readonly scenesWithoutTime: number;
  /** Sections of the first two levels. */
  readonly sections: readonly SectionStat[];
  /** The five longest speeches. */
  readonly longestSpeeches: readonly SpeechStat[];
  readonly wordsPerMinute: number;
}

export interface StatsOptions {
  readonly layout: Partial<LayoutOptions>;
  /** Known times of day (the linter's list). */
  readonly timesOfDay: readonly string[];
}

const WORD = /[\p{L}\p{N}]+(?:['\u2019\-][\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

const words = (nodes: readonly Inline[]): number => countWords(inlineToPlainText(nodes));

/** A character's name as one key: emphasis marks left out (a cue written "*ANNA (V.O.)*" is Anna), spaces and case unified. */
const normalizeName = characterKey;
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim();

function settingOf(h: SceneHeading): Setting {
  const p = h.parts.prefix?.text.toUpperCase().replace(/\s/g, '') ?? '';
  if (!p) return 'other';
  if (p.startsWith('I/E') || (p.includes('INT') && p.includes('EXT'))) return 'intExt';
  if (p.startsWith('INT')) return 'int';
  return 'ext'; // EXT., EST. (an establishing shot is outside)
}

function headingText(h: SceneHeading): string {
  return inlineToPlainText(h.content).replace(/\s+/g, ' ').trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface SceneBuild {
  index: number;
  heading: SceneHeading;
  words: number;
  dialogueWords: number;
  action: string[];
  speaking: Map<string, { speeches: number; words: number; line: number }>;
}

/**
 * Pages and estimated length only (what the status bar shows). The pages are those of the
 * layout asked for (in a bilingual script, the version on screen); the length is always that
 * of the script as it is spoken, as in scriptStats.
 */
export function scriptLength(script: Script, layoutOptions: Partial<LayoutOptions> = {}): { pages: number; minutes: number; scenes: number } {
  const m = measure(script, { ...DEFAULT_LAYOUT_OPTIONS, ...layoutOptions });
  return { pages: m.pages, minutes: m.minutes, scenes: m.positions.headings.size };
}

function measure(script: Script, layoutOptions: LayoutOptions): { pages: number; minutes: number; positions: ReturnType<typeof layoutPositions> } {
  const result = layout(script, layoutOptions);
  const positions = layoutPositions(result);
  // What is shot is what is spoken: translations printed beside the dialogue add no time.
  const spoken = (layoutOptions.translations ?? 'none') === 'none';
  const a4 = layoutOptions.paper === 'a4' && spoken ? positions : layoutPositions(layout(script, { ...layoutOptions, paper: 'a4', translations: 'none' }));
  return { pages: result.pages.filter((p) => p.kind === 'body').length, minutes: a4.totalRows / a4.linesPerPage, positions };
}

export function scriptStats(script: Script, options: Partial<StatsOptions> = {}): ScriptStats {
  // Statistics are those of the script as it is spoken, whatever version is on screen.
  const layoutOptions: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...options.layout, translations: 'none' };
  const known = new Set((options.timesOfDay ?? DEFAULT_TIMES_OF_DAY).map(fold));
  const measured = measure(script, layoutOptions);
  const positions = measured.positions;
  const lpp = positions.linesPerPage;

  // Walk the script once, scene by scene.
  const scenes: SceneBuild[] = [];
  const characters = new Map<string, { name: string; speeches: number; words: number; scenes: Set<number>; line: number }>();
  const speeches: SpeechStat[] = [];
  let current: SceneBuild | null = null;
  let actionWords = 0;
  let dialogueWords = 0;

  const speech = (block: DialogueBlock): void => {
    const key = normalizeName(block.character.name.text);
    if (!key) return;
    let w = 0;
    for (const c of block.children) if (c.kind !== 'parenthetical') w += words(c.content);
    dialogueWords += w;
    const index = current?.index ?? -1;
    let ch = characters.get(key);
    if (!ch) characters.set(key, (ch = { name: key, speeches: 0, words: 0, scenes: new Set(), line: block.range.start.line }));
    ch.speeches++;
    ch.words += w;
    if (index >= 0) ch.scenes.add(index);
    speeches.push({ name: key, words: w, scene: index, line: block.range.start.line });
    if (current) {
      const s = current.speaking.get(key) ?? { speeches: 0, words: 0, line: block.range.start.line };
      s.speeches++;
      s.words += w;
      current.speaking.set(key, s);
      current.words += w;
      current.dialogueWords += w;
    }
  };

  for (const el of script.elements) {
    switch (el.kind) {
      case 'sceneHeading':
        current = { index: scenes.length, heading: el, words: 0, dialogueWords: 0, action: [], speaking: new Map() };
        scenes.push(current);
        break;
      case 'action':
      case 'centered':
      case 'lyrics': {
        const text = inlineToPlainText(el.content);
        const w = countWords(text);
        actionWords += w;
        if (current) {
          current.words += w;
          if (el.kind === 'action') current.action.push(text);
        }
        break;
      }
      case 'dialogueBlock':
        speech(el);
        break;
      case 'dualDialogue':
        speech(el.left);
        speech(el.right);
        break;
      default:
        break;
    }
  }

  // Mentions: a speaking character's name written in the action of a scene where they are silent.
  const mentionPatterns = [...characters.keys()]
    .filter((name) => fold(name).replace(/[^A-Z0-9]/g, '').length >= 3)
    .map((name) => ({ name, re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'iu') }));

  const sceneStats: SceneStat[] = scenes.map((s) => {
    const from = positions.headings.get(s.heading.range.start.line) ?? 0;
    const next = scenes[s.index + 1];
    const to = next ? (positions.headings.get(next.heading.range.start.line) ?? positions.totalRows) : positions.totalRows;
    const segments = s.heading.parts.segments;
    const last = segments.length >= 2 ? segments[segments.length - 1]!.text.trim() : '';
    const time = last && known.has(fold(last)) ? last.toUpperCase() : null;
    const place = s.heading.parts.prefix && segments[0] ? segments[0].text.trim().toUpperCase() : null;
    const action = s.action.join('\n');
    const cast: SceneCast[] = [...s.speaking.entries()]
      .map(([name, v]) => ({ name, speeches: v.speeches, words: v.words, mentioned: false, line: v.line }))
      .sort((a, b) => b.speeches - a.speeches || b.words - a.words);
    for (const { name, re } of mentionPatterns) if (!s.speaking.has(name) && re.test(action)) cast.push({ name, speeches: 0, words: 0, mentioned: true, line: s.heading.range.start.line });
    return {
      index: s.index,
      number: s.heading.sceneNumber?.text ?? null,
      heading: headingText(s.heading),
      line: s.heading.range.start.line,
      page: Math.floor(from / lpp) + 1,
      eighths: eighthsOf(Math.max(1, to - from), lpp),
      setting: settingOf(s.heading),
      location: place || null,
      time,
      words: s.words,
      dialogueWords: s.dialogueWords,
      cast,
    };
  });

  const characterStats: CharacterStat[] = [...characters.values()]
    .sort((a, b) => a.line - b.line)
    .map((c) => {
      const scenesIn = [...c.scenes].sort((x, y) => x - y);
      return {
        name: c.name,
        speeches: c.speeches,
        words: c.words,
        seconds: Math.round((c.words / WORDS_PER_MINUTE) * 60),
        dialogueShare: dialogueWords ? c.words / dialogueWords : 0,
        scenes: scenesIn.length,
        mentions: sceneStats.filter((s) => s.cast.some((x) => x.mentioned && x.name === c.name)).length,
        first: scenesIn[0] ?? -1,
        last: scenesIn[scenesIn.length - 1] ?? -1,
        line: c.line,
      };
    });

  const locations = new Map<string, { scenes: number; eighths: number; settings: Set<Setting>; line: number }>();
  for (const s of sceneStats) {
    if (!s.location) continue;
    const l = locations.get(s.location) ?? { scenes: 0, eighths: 0, settings: new Set<Setting>(), line: s.line };
    l.scenes++;
    l.eighths += s.eighths;
    l.settings.add(s.setting);
    locations.set(s.location, l);
  }

  const settings: Record<Setting, number> = { int: 0, ext: 0, intExt: 0, other: 0 };
  const times = new Map<string, number>();
  let scenesWithoutTime = 0;
  for (const s of sceneStats) {
    settings[s.setting]++;
    if (s.time) times.set(s.time, (times.get(s.time) ?? 0) + 1);
    else scenesWithoutTime++;
  }

  // Sections of the first two levels, with their length up to the next one of the same or a higher level.
  const sectionEls = script.elements.flatMap((e) => (e.kind === 'section' && e.depth <= 2 ? [e] : []));
  const sections: SectionStat[] = sectionEls.map((sec, i) => {
    const start = positions.sections.get(sec.range.start.line) ?? 0;
    const end = sectionEls.slice(i + 1).find((o) => o.depth <= sec.depth);
    const endRow = end ? (positions.sections.get(end.range.start.line) ?? positions.totalRows) : positions.totalRows;
    const endLine = end ? end.range.start.line : Infinity;
    return {
      title: sec.title.text.trim(),
      depth: sec.depth,
      line: sec.range.start.line,
      page: Math.floor(start / lpp) + 1,
      pages: Math.max(0, endRow - start) / lpp,
      scenes: sceneStats.filter((s) => s.line > sec.range.start.line && s.line < endLine).length,
    };
  });

  return {
    pages: measured.pages,
    minutes: measured.minutes,
    scenes: sceneStats,
    characters: characterStats,
    locations: [...locations.entries()]
      .map(([name, l]) => ({ name, scenes: l.scenes, eighths: l.eighths, settings: [...l.settings], line: l.line }))
      .sort((a, b) => b.scenes - a.scenes || b.eighths - a.eighths || a.name.localeCompare(b.name)),
    words: { total: actionWords + dialogueWords, dialogue: dialogueWords, action: actionWords },
    speeches: speeches.length,
    settings,
    times: [...times.entries()].map(([label, n]) => ({ label, scenes: n })).sort((a, b) => b.scenes - a.scenes || a.label.localeCompare(b.label)),
    scenesWithoutTime,
    sections,
    longestSpeeches: [...speeches].sort((a, b) => b.words - a.words || a.line - b.line).slice(0, 5),
    wordsPerMinute: WORDS_PER_MINUTE,
  };
}
