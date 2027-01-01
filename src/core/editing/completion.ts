/**
 * Completion for screenwriting. Suggestions appear only where they help and never
 * while writing action or dialogue:
 * - at the start of a paragraph, while typing in capitals: character names, scene
 *   heading prefixes, transitions;
 * - after a scene heading prefix: places already used; after a dash: times of day;
 * - after "(" on a character line: extensions;
 * - snippets, when completion is asked for explicitly (Ctrl+Space) at the start of a paragraph.
 *
 * What the script already uses comes first. Then come the defaults of the interface
 * language: JOUR, NUIT… and FONDU AU NOIR in French, DAY, NIGHT… and FADE OUT in English.
 */

import type { Script } from '../ast';
import { CHARACTER_EXTENSIONS, TIMES_OF_DAY } from '../lint/defaults';
import type { Locale, Text2 } from '../lint/types';
import { inlineToPlainText } from '../parser/inline';

export type SuggestionKind = 'character' | 'extension' | 'prefix' | 'location' | 'time' | 'transition' | 'snippet';

export interface Suggestion {
  readonly kind: SuggestionKind;
  readonly label: string;
  /** Text to insert; snippet syntax when `snippet` is true. */
  readonly insertText: string;
  readonly snippet: boolean;
  readonly detail?: string;
  /** Character range on the cursor line that the suggestion replaces. */
  readonly from: number;
  readonly to: number;
  /** Lower sorts first. */
  readonly sortText: string;
  /** Ask the editor to show suggestions again after inserting (prefix → places). */
  readonly retrigger?: boolean;
}

export interface CompletionRequest {
  readonly lineText: string;
  readonly line: number;
  readonly character: number;
  /** The line above is blank (or there is none). */
  readonly previousLineBlank: boolean;
  /** Nothing but blank lines above the cursor line. */
  readonly atDocumentStart: boolean;
  /** Completion was asked for explicitly (Ctrl+Space). */
  readonly explicit: boolean;
}

/** Lists the writer set in the settings; when absent, those of the interface language. */
export interface CompletionConfig {
  readonly timesOfDay?: readonly string[];
  readonly characterExtensions?: readonly string[];
}

const PREFIXES = ['INT.', 'EXT.', 'INT./EXT.', 'I/E', 'EST.'];
/** Transitions Fountain recognises by themselves: they must end in "TO:", so they are English. */
const STANDARD_TRANSITIONS = ['CUT TO:', 'SMASH CUT TO:', 'DISSOLVE TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'FADE TO:', 'BACK TO:'];
/** Transitions that need ">" in front, by language. */
const FORCED_TRANSITIONS: Readonly<Record<Locale, readonly string[]>> = {
  en: ['FADE OUT.', 'FADE TO BLACK.', 'CUT TO BLACK.'],
  fr: ['FONDU AU NOIR.', 'FONDU ENCHAÎNÉ.', 'FERMETURE AU NOIR.', 'NOIR.'],
};

const PREFIX_PATTERN = '(?:INT\\.?\\s?\\/\\s?EXT\\.?|EXT\\.?\\s?\\/\\s?INT\\.?|I\\/E\\.?|INT\\.|EXT\\.|EST\\.|INT |EXT |EST )';
const LOCATION_CONTEXT = new RegExp(`^(\\.)?${PREFIX_PATTERN}\\s*([^-–—]*)$`, 'i');
const TIME_CONTEXT = new RegExp(`^(?:\\.|${PREFIX_PATTERN}).*?\\S\\s+(?:-{1,2}|–|—)\\s*([^-–—]*)$`, 'i');
const EXTENSION_CONTEXT = /^@?[^\p{Ll}(]*\p{Lu}[^\p{Ll}(]*\(\s*([^)]*)$/u;

const TEXTS: Readonly<Record<string, Text2>> = {
  speeches: { en: '{n} speeches', fr: '{n} répliques' },
  speech: { en: '1 speech', fr: '1 réplique' },
  scenes: { en: '{n} scenes', fr: '{n} scènes' },
  scene: { en: '1 scene', fr: '1 scène' },
  prefix: { en: 'Scene heading', fr: 'En-tête de scène' },
  transition: { en: 'Transition', fr: 'Transition' },
  forced: { en: 'Transition (marked with ">")', fr: 'Transition (marquée par « > »)' },
  time: { en: 'Time of day', fr: 'Moment de la journée' },
  extension: { en: 'Extension', fr: 'Extension' },
  'snippet.sceneHeading': { en: 'Scene heading', fr: 'En-tête de scène' },
  'snippet.dialogue': { en: 'Character and dialogue', fr: 'Personnage et réplique' },
  'snippet.parenthetical': { en: 'Character, parenthetical and dialogue', fr: 'Personnage, parenthèse et réplique' },
  'snippet.dual': { en: 'Dual dialogue', fr: 'Dialogue double' },
  'snippet.transition': { en: 'Transition', fr: 'Transition' },
  'snippet.centered': { en: 'Centered text', fr: 'Texte centré' },
  'snippet.pageBreak': { en: 'Page break', fr: 'Saut de page' },
  'snippet.section': { en: 'Section', fr: 'Section' },
  'snippet.synopsis': { en: 'Synopsis', fr: 'Synopsis' },
  'snippet.note': { en: 'Note', fr: 'Note' },
  'snippet.boneyard': { en: 'Hidden text', fr: 'Texte masqué' },
  'snippet.lyrics': { en: 'Lyrics', fr: 'Paroles' },
  'snippet.titlePage': { en: 'Title page', fr: 'Page de titre' },
  'placeholder.place': { en: 'PLACE', fr: 'LIEU' },
  'placeholder.name': { en: 'NAME', fr: 'NOM' },
  'placeholder.line': { en: 'Line of dialogue.', fr: 'Réplique.' },
  'placeholder.beat': { en: 'beat', fr: 'un temps' },
  'placeholder.end': { en: 'THE END', fr: 'FIN' },
  'placeholder.act': { en: 'Act', fr: 'Acte' },
  'placeholder.credit': { en: 'Written by', fr: 'Écrit par' },
  'placeholder.title': { en: 'Title', fr: 'Titre' },
  'placeholder.author': { en: 'Your Name', fr: 'Votre nom' },
};

function text(key: string, locale: Locale, n?: number): string {
  const t = TEXTS[key]?.[locale] ?? key;
  return n === undefined ? t : t.replace('{n}', String(n));
}

function count(map: Map<string, { label: string; n: number }>, value: string): void {
  const key = value.trim().toUpperCase();
  if (!key) return;
  const entry = map.get(key);
  if (entry) entry.n++;
  else map.set(key, { label: value.trim(), n: 1 });
}

/** Most frequent first, then alphabetical. */
function ranked(map: Map<string, { label: string; n: number }>): { label: string; n: number }[] {
  return [...map.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

function sortKey(group: number, index: number): string {
  return `${group}${String(index).padStart(5, '0')}`;
}

/** Escapes text placed inside snippet syntax. */
function escapeSnippet(s: string): string {
  return s.replace(/[$}\\]/g, (c) => `\\${c}`);
}

function choice(values: readonly string[]): string {
  return values.map((v) => v.replace(/[$}\\,|]/g, (c) => `\\${c}`)).join(',');
}

/** A transition to suggest; `forced` ones are inserted with ">" in front. */
interface TransitionChoice {
  readonly label: string;
  readonly forced: boolean;
}

interface Lists {
  readonly timesOfDay: readonly string[];
  readonly characterExtensions: readonly string[];
  /** Used by the script first, then the defaults of the language. */
  readonly transitions: readonly TransitionChoice[];
}

interface ScriptData {
  characters: { label: string; n: number }[];
  extensions: string[];
  locations: { label: string; n: number }[];
  times: string[];
  transitions: { label: string; forced: boolean }[];
}

function gather(script: Script, excludeLine: number): ScriptData {
  const characters = new Map<string, { label: string; n: number }>();
  const extensions = new Map<string, { label: string; n: number }>();
  const locations = new Map<string, { label: string; n: number }>();
  const times = new Map<string, { label: string; n: number }>();
  const transitions = new Map<string, { label: string; forced: boolean }>();
  // What is on the cursor line is being typed: it does not count.
  for (const el of script.elements) {
    if ((el.kind === 'sceneHeading' || el.kind === 'transition') && el.range.start.line === excludeLine) continue;
    if (el.kind === 'sceneHeading' && el.parts.prefix) {
      const [place, ...rest] = el.parts.segments;
      if (place) count(locations, place.text);
      const last = rest[rest.length - 1];
      if (last) count(times, last.text);
    } else if (el.kind === 'transition') {
      const t = inlineToPlainText(el.content).trim();
      if (t) transitions.set(t.toUpperCase(), { label: t, forced: el.forceMarker !== null });
    } else if (el.kind === 'dialogueBlock' || el.kind === 'dualDialogue') {
      for (const b of el.kind === 'dualDialogue' ? [el.left, el.right] : [el]) {
        if (b.character.range.start.line === excludeLine) continue;
        count(characters, b.character.name.text);
        for (const x of b.character.extensions) count(extensions, x.text.replace(/^\(/, '').replace(/\)$/, ''));
      }
    }
  }
  return {
    characters: ranked(characters),
    extensions: ranked(extensions).map((e) => e.label),
    locations: ranked(locations),
    times: ranked(times).map((t) => t.label),
    transitions: [...transitions.values()],
  };
}

function uniqueInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = v.toUpperCase();
    if (!v.trim() || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function resolveLists(data: ScriptData, config: CompletionConfig, locale: Locale): Lists {
  const used: TransitionChoice[] = data.transitions.map((t) => ({ label: t.label, forced: t.forced || !t.label.endsWith('TO:') }));
  const natural = STANDARD_TRANSITIONS.map((label) => ({ label, forced: false }));
  const forced = FORCED_TRANSITIONS[locale].map((label) => ({ label, forced: true }));
  const seen = new Set<string>();
  const transitions = [...used, ...(locale === 'fr' ? [...forced, ...natural] : [...natural, ...forced])].filter((t) => {
    const k = t.label.toUpperCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    timesOfDay: uniqueInsensitive([...data.times, ...(config.timesOfDay ?? TIMES_OF_DAY[locale])]),
    characterExtensions: uniqueInsensitive([...data.extensions, ...(config.characterExtensions ?? CHARACTER_EXTENSIONS[locale])]),
    transitions,
  };
}

function snippets(req: CompletionRequest, script: Script, lists: Lists, locale: Locale, from: number, to: number): Suggestion[] {
  const t = (k: string): string => escapeSnippet(text(k, locale));
  const times = lists.timesOfDay.slice(0, 8);
  const transitions = lists.transitions.slice(0, 8).map((x) => (x.forced ? `> ${x.label}` : x.label));
  const bodies: [string, string][] = [
    ['sceneHeading', `\${1|${choice(PREFIXES)}|} \${2:${t('placeholder.place')}} - \${3|${choice(times.length ? times : TIMES_OF_DAY[locale].slice(0, 2))}|}\n\n$0`],
    ['dialogue', `\${1:${t('placeholder.name')}}\n\${2:${t('placeholder.line')}}`],
    ['parenthetical', `\${1:${t('placeholder.name')}}\n(\${2:${t('placeholder.beat')}})\n\${3:${t('placeholder.line')}}`],
    ['dual', `\${1:${t('placeholder.name')}}\n\${2:${t('placeholder.line')}}\n\n\${3:${t('placeholder.name')}} ^\n\${4:${t('placeholder.line')}}`],
    ['transition', `\${1|${choice(transitions)}|}\n\n$0`],
    ['centered', `> \${1:${t('placeholder.end')}} <`],
    ['pageBreak', '===\n\n$0'],
    ['section', `# \${1:${t('placeholder.act')}}`],
    ['synopsis', '= ${1}'],
    ['note', '[[${1}]]'],
    ['boneyard', '/*\n${1}\n*/'],
    ['lyrics', '~${1}'],
  ];
  if (req.atDocumentStart && !script.titlePage) {
    bodies.unshift([
      'titlePage',
      `Title: \${1:${t('placeholder.title')}}\nCredit: ${t('placeholder.credit')}\nAuthor: \${2:${t('placeholder.author')}}\nDraft date: \${3:$CURRENT_DATE/$CURRENT_MONTH/$CURRENT_YEAR}\nContact:\n    \${4:email}\n\n$0`,
    ]);
  }
  return bodies.map(([key, body], i) => ({
    kind: 'snippet',
    label: text(`snippet.${key}`, locale),
    insertText: body,
    snippet: true,
    from,
    to,
    sortText: sortKey(9, i),
  }));
}

export function completions(script: Script, req: CompletionRequest, config: CompletionConfig, locale: Locale = 'en'): Suggestion[] {
  const before = req.lineText.slice(0, req.character);
  const after = req.lineText.slice(req.character);
  const lead = before.length - before.trimStart().length;
  const token = before.slice(lead);
  const data = gather(script, req.line);
  const lists = resolveLists(data, config, locale);
  const out: Suggestion[] = [];
  const typed = (from: number): string => before.slice(from).trim().toUpperCase();
  const notTyped = (label: string, from: number): boolean => label.trim().toUpperCase() !== typed(from);

  // After "(" on a character line: extensions.
  const ext = EXTENSION_CONTEXT.exec(token);
  if (ext && req.previousLineBlank) {
    const from = req.character - (ext[1]?.length ?? 0);
    const close = after.startsWith(')') ? '' : ')';
    lists.characterExtensions.forEach((e, i) => {
      if (notTyped(e, from)) out.push({ kind: 'extension', label: e, insertText: `${e}${close}`, snippet: false, detail: text('extension', locale), from, to: req.character, sortText: sortKey(1, i) });
    });
    return out;
  }

  // After a dash in a scene heading: times of day.
  const time = TIME_CONTEXT.exec(token);
  if (time) {
    const from = req.character - (time[1]?.length ?? 0);
    lists.timesOfDay.forEach((t, i) => {
      if (notTyped(t, from)) out.push({ kind: 'time', label: t, insertText: t, snippet: false, detail: text('time', locale), from, to: req.character, sortText: sortKey(1, i) });
    });
    return out;
  }

  // After a scene heading prefix: places already used.
  const place = LOCATION_CONTEXT.exec(token);
  if (place) {
    const from = req.character - (place[2]?.length ?? 0);
    data.locations.forEach((l, i) => {
      if (notTyped(l.label, from)) {
        out.push({ kind: 'location', label: l.label, insertText: l.label, snippet: false, detail: text(l.n === 1 ? 'scene' : 'scenes', locale, l.n), from, to: req.character, sortText: sortKey(1, i) });
      }
    });
    return out;
  }

  // Start of a paragraph, typing in capitals (or explicit request).
  if (!req.previousLineBlank) return out;
  if (!req.explicit && (token === '' || /\p{Ll}/u.test(token))) return out;
  if (/[()]/.test(token) || token.startsWith('.') || token.startsWith('!') || token.startsWith('>')) return out;
  const from = lead;
  const to = req.character;
  const typedText = token.trim().toUpperCase();
  const keep = (label: string): boolean => label.trim().toUpperCase() !== typedText;

  data.characters.forEach((c, i) => {
    if (keep(c.label)) out.push({ kind: 'character', label: c.label, insertText: c.label, snippet: false, detail: text(c.n === 1 ? 'speech' : 'speeches', locale, c.n), from, to, sortText: sortKey(1, i) });
  });
  if (!token.includes(' ') || token.startsWith('INT') || token.startsWith('EXT')) {
    PREFIXES.forEach((p, i) => {
      if (keep(p)) out.push({ kind: 'prefix', label: p, insertText: `${p} `, snippet: false, detail: text('prefix', locale), from, to, sortText: sortKey(2, i), retrigger: true });
    });
  }
  lists.transitions.forEach((t, i) => {
    if (keep(t.label)) {
      out.push({
        kind: 'transition',
        label: t.label,
        insertText: t.forced ? `> ${t.label}` : t.label,
        snippet: false,
        detail: text(t.forced ? 'forced' : 'transition', locale),
        from,
        to,
        sortText: sortKey(3, i),
      });
    }
  });
  if (req.explicit) out.push(...snippets(req, script, lists, locale, from, to));
  return out;
}
