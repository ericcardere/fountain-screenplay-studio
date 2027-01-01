/**
 * The title page as a form: its fields read as the writer typed them, and the edit that writes
 * back the ones they changed (no editor API).
 *
 * - A field that is not changed keeps every character it has: its key ("Titre", "Authors"),
 *   its spaces, its lines. So does a line whose key the form does not know.
 * - A field emptied goes away with its key (but for an empty `Header:`, which says that the
 *   script has no header, whatever the settings: see `noHeader`). Keys that are added are in English in every
 *   language, as in a new script: this is how other Fountain programs know them.
 * - The result is read again before it is given: when what was typed would change anything else
 *   in the script (a "/*" that hides what follows), nothing is written.
 */

import type { KnownTitleKey, Script, TitleEntry } from '../ast';
import { formatFontSpec, parseFontSpec, sameFont, type FontSpec } from '../fonts';
import type { OffsetEdit } from '../lint/obvious';
import { parse } from '../parser/parse';

/** The fields of the form, in the order of the page; the last three print around the script, on its pages. */
export const TITLE_FIELDS = ['title', 'credit', 'author', 'source', 'draftDate', 'contact', 'copyright', 'revision', 'notes', 'header', 'footer', 'watermark'] as const;
export type TitleField = (typeof TITLE_FIELDS)[number];

export interface TitlePageForm {
  /** The text of each field as typed, one line per line of the page; empty when it is not there. */
  readonly fields: Readonly<Record<TitleField, string>>;
  /** The font of the title; null when it has none, or one that cannot be read. */
  readonly font: FontSpec | null;
  /** The font as typed, when it cannot be read ("Arial 900"). */
  readonly unreadFont: string | null;
  /** The line `Header:` is there, and empty: no header in this script, whatever the settings. */
  readonly noHeader: boolean;
  /** The keys the form does not know, as typed: their lines are left alone. */
  readonly others: readonly string[];
}

/** Only what the writer changed; what is not named stays as it is. */
export interface TitlePageChanges {
  readonly fields?: Readonly<Partial<Record<TitleField, string>>>;
  readonly font?: FontSpec | null;
  /** An empty `Header:` line, in place of the one there is. */
  readonly noHeader?: true;
}

export interface TitlePageResult {
  /** The text to replace, or null when nothing changes. */
  readonly edit: OffsetEdit | null;
  /** What was typed cannot be written without changing something else: nothing is to be done. */
  readonly problem?: 'unsafe';
}

/** The keys as they are written, in the order of a title page. */
const KEYS: Readonly<Record<KnownTitleKey, string>> = {
  title: 'Title',
  titleFont: 'Title Font',
  credit: 'Credit',
  author: 'Author',
  source: 'Source',
  draftDate: 'Draft date',
  contact: 'Contact',
  copyright: 'Copyright',
  revision: 'Revision',
  notes: 'Notes',
  header: 'Header',
  footer: 'Footer',
  watermark: 'Watermark',
};
const ORDER = Object.keys(KEYS) as KnownTitleKey[];

const EOL = /\r\n|\r|\n/;
/** Lines under a key that has several (three spaces or more, or a tab). */
const INDENT = '    ';

/** The lines of a text, without the spaces around them nor the empty ones, which would end the title page. */
const linesOf = (text: string): string[] => text.split(EOL).map((l) => l.trim()).filter(Boolean);

/** An entry of the title page with its place in the source, whole lines. */
interface Entry {
  readonly known: KnownTitleKey | null;
  readonly key: string;
  readonly start: number;
  /** Where the value starts on the line of the key, after the colon and the spaces. */
  readonly valueStart: number;
  /** End of the last line, before its line ending. */
  readonly end: number;
  readonly lines: readonly string[];
}

/** The end of the line `offset` is on; a line that ends inside hidden text goes on after it. */
function endOfLine(source: string, script: Script, offset: number): number {
  let at = offset;
  for (;;) {
    const m = EOL.exec(source.slice(at));
    const end = m ? at + m.index : source.length;
    const hidden = script.boneyards.find((b) => b.range.start.offset <= end && end < b.range.end.offset);
    if (!hidden) return end;
    at = hidden.range.end.offset;
  }
}

function entriesOf(source: string, script: Script): Entry[] {
  return (script.titlePage?.entries ?? []).map((e: TitleEntry) => {
    const end = endOfLine(source, script, e.range.end.offset);
    const colon = source.indexOf(':', e.key.range.end.offset) + 1;
    const valueStart = colon + (/^[ \t]*/.exec(source.slice(colon, end))?.[0].length ?? 0);
    return { known: e.knownKey, key: e.key.text, start: e.range.start.offset, valueStart, end, lines: linesOf(source.slice(valueStart, end)) };
  });
}

const typed = (entries: readonly Entry[], key: KnownTitleKey): string[] => entries.filter((e) => e.known === key).flatMap((e) => e.lines);

function formOf(entries: readonly Entry[]): TitlePageForm {
  const fields = Object.fromEntries(TITLE_FIELDS.map((f) => [f, typed(entries, f).join('\n')])) as Record<TitleField, string>;
  const fontText = typed(entries, 'titleFont').join(' ');
  const font = parseFontSpec(fontText);
  const noHeader = !fields.header && entries.some((e) => e.known === 'header');
  return { fields, font, unreadFont: fontText && !font ? fontText : null, noHeader, others: entries.filter((e) => e.known === null).map((e) => e.key) };
}

/** The title page of a script, as the form shows it. */
export function readTitlePage(source: string, script: Script): TitlePageForm {
  return formOf(entriesOf(source, script));
}

/** An entry with other lines, written the way it was: on the line of its key or under it, with its indent. */
function rewritten(source: string, entry: Entry, lines: readonly string[], eol: string): string {
  const raw = source.slice(entry.valueStart, entry.end);
  const besideKey = !EOL.test(raw.slice(0, raw.length - raw.trimStart().length));
  const indent = /(?:\r\n|\r|\n)((?: {3,}|\t)[ \t]*)\S/.exec(raw)?.[1] ?? INDENT;
  const head = source.slice(entry.start, entry.valueStart);
  // One line stays where the first one was; several go under the key, unless the first already was beside it.
  const beside = lines.length === 1 ? entry.lines.length === 0 || besideKey : entry.lines.length > 1 && besideKey;
  const under = beside ? lines.slice(1) : lines;
  const first = beside ? `${/\s$/.test(head) ? head : `${head} `}${lines[0]}` : head.trimEnd();
  return [first, ...under.map((l) => `${indent}${l}`)].join(eol);
}

function written(key: KnownTitleKey, lines: readonly string[], eol: string): string {
  return lines.length === 1 ? `${KEYS[key]}: ${lines[0]}` : [`${KEYS[key]}:`, ...lines.map((l) => `${INDENT}${l}`)].join(eol);
}

/** The font as written on the title page; its style in French when it was. */
function fontText(font: FontSpec, before: string): string {
  if (!/\b(?:gras|italique)\b/i.test(before)) return formatFontSpec(font);
  return [formatFontSpec({ ...font, bold: false, italic: false }), font.bold ? 'gras' : '', font.italic ? 'italique' : ''].filter(Boolean).join(' ');
}

/** The new lines of each key that changes. */
function changedLines(entries: readonly Entry[], changes: TitlePageChanges): Map<KnownTitleKey, string[]> {
  const out = new Map<KnownTitleKey, string[]>();
  for (const f of TITLE_FIELDS) {
    const text = changes.fields?.[f];
    if (text === undefined) continue;
    const lines = linesOf(text);
    if (lines.join('\n') !== typed(entries, f).join('\n')) out.set(f, lines);
  }
  // An empty `Header:` line is there when asked for, and goes away with an empty text.
  const { noHeader } = formOf(entries);
  if (changes.noHeader ? !noHeader : noHeader && changes.fields?.header?.trim() === '') out.set('header', []);
  if (changes.font !== undefined) {
    const before = typed(entries, 'titleFont').join(' ');
    const now = parseFontSpec(before);
    const same = changes.font && now ? sameFont(changes.font, now) : !changes.font && !before;
    if (!same) out.set('titleFont', changes.font ? [fontText(changes.font, before)] : []);
  }
  return out;
}

/** Where every element of the script stands, `shift` characters away: what must not change after the title page. */
const placesOf = (script: Script, shift: number): string =>
  [...script.elements, ...script.boneyards]
    .map((e) => `${e.kind} ${e.range.start.offset + shift} ${e.range.end.offset + shift}`)
    .join('\n');

/** The edit that writes the changes in the script. */
export function titlePageEdit(source: string, script: Script, changes: TitlePageChanges): TitlePageResult {
  const entries = entriesOf(source, script);
  const changed = changedLines(entries, changes);
  if (!changed.size) return { edit: null };
  const eol = EOL.exec(source)?.[0] ?? '\n';

  // The entries that stay, as blocks of whole lines; the first of its key takes the new lines.
  interface Block {
    readonly known: KnownTitleKey | null;
    readonly text: string;
  }
  const blocks: Block[] = [];
  const done = new Set<KnownTitleKey>();
  const isWritten = (key: KnownTitleKey, lines: readonly string[]): boolean => lines.length > 0 || (key === 'header' && !!changes.noHeader);
  for (const e of entries) {
    const lines = e.known === null ? undefined : changed.get(e.known);
    if (!lines) {
      blocks.push({ known: e.known, text: source.slice(e.start, e.end) });
    } else if (isWritten(e.known!, lines) && !done.has(e.known!)) {
      blocks.push({ known: e.known, text: rewritten(source, e, lines, eol) });
      done.add(e.known!);
    }
  }
  for (const key of ORDER) {
    const lines = changed.get(key);
    if (!lines || !isWritten(key, lines) || done.has(key)) continue;
    let at = 0;
    blocks.forEach((b, i) => {
      if (b.known !== null && ORDER.indexOf(b.known) < ORDER.indexOf(key)) at = i + 1;
    });
    blocks.splice(at, 0, { known: key, text: written(key, lines, eol) });
  }
  // A title page is known by its first key: when only a key of the writer's own would come
  // first, the one before it stays, empty.
  const first = entries[0];
  if (first && blocks.length && blocks[0]!.known === null) blocks.unshift({ known: first.known, text: source.slice(first.start, first.valueStart).trimEnd() });

  const start = first?.start ?? 0;
  let end = entries[entries.length - 1]?.end ?? 0;
  let text = blocks.map((b) => b.text).join(eol);
  if (!first) {
    // A blank line ends the title page; the script may start with one already.
    text += eol + (/^[ \t]*(?:\r\n|\r|\n)/.test(source) ? '' : eol);
  } else if (!blocks.length) {
    // The whole title page goes, with its line ending and the blank line under it.
    end += /^(?:\r\n|\r|\n)?(?:[ \t]*(?:\r\n|\r|\n))?/.exec(source.slice(end))?.[0].length ?? 0;
  }

  const newSource = source.slice(0, start) + text + source.slice(end);
  const after = parse(newSource);
  if (!asWanted(formOf(entriesOf(newSource, after)), formOf(entries), changed, !!changes.noHeader) || !sameBody(script, after, end, start + text.length)) return { edit: null, problem: 'unsafe' };
  return { edit: smallest(source, { start, end, newText: text }) };
}

/** The new title page has the fields asked for, and all the others as they were. */
function asWanted(now: TitlePageForm, before: TitlePageForm, changed: ReadonlyMap<KnownTitleKey, readonly string[]>, noHeader: boolean): boolean {
  const fields = TITLE_FIELDS.every((f) => now.fields[f] === (changed.get(f)?.join('\n') ?? before.fields[f]));
  const font = changed.get('titleFont');
  const wanted = font ? parseFontSpec(font.join(' ')) : before.font;
  const sameSpec = now.font && wanted ? sameFont(now.font, wanted) : now.font === wanted;
  const sameHeader = now.noHeader === (changed.has('header') ? noHeader && !now.fields.header : before.noHeader);
  return fields && sameSpec && sameHeader && now.others.join('\n') === before.others.join('\n');
}

/** Everything after the title page is read as before. */
function sameBody(before: Script, after: Script, end: number, newEnd: number): boolean {
  const body = (s: Script, from: number): Script => ({ ...s, boneyards: s.boneyards.filter((b) => b.range.start.offset >= from) });
  return placesOf(body(before, end), newEnd - end) === placesOf(body(after, newEnd), 0);
}

/** Whether a text may be cut there: not inside a line ending nor inside a character written as two units. */
const cuts = (text: string, at: number): boolean => !/^(?:\r\n|[\ud800-\udbff][\udc00-\udfff])$/.test(text.slice(at - 1, at + 1));

/** The same edit without the characters at both ends that it does not change. */
function smallest(source: string, edit: OffsetEdit): OffsetEdit {
  const old = source.slice(edit.start, edit.end);
  const { newText } = edit;
  const most = Math.min(old.length, newText.length);
  let head = 0;
  while (head < most && old[head] === newText[head]) head++;
  while (!cuts(old, head) || !cuts(newText, head)) head--;
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail] === newText[newText.length - 1 - tail]) tail++;
  while (!cuts(old, old.length - tail) || !cuts(newText, newText.length - tail)) tail--;
  return { start: edit.start + head, end: edit.end - tail, newText: newText.slice(head, newText.length - tail) };
}

/** The part of the source that holds the title page: enough to draw it. */
export function titlePageSource(source: string, script: Script): string {
  const entries = entriesOf(source, script);
  return source.slice(0, entries[entries.length - 1]?.end ?? 0);
}
