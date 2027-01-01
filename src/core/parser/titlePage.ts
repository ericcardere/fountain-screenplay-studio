/**
 * Title page: `Key: value` lines at the very start of the document, ending at
 * the first blank line. Values may continue on following lines indented by
 * three or more spaces or a tab.
 *
 * To avoid mistaking an opening line such as "EXT. BEACH: DAY" for a title
 * page, the FIRST key must be a recognised one (Title, Credit, Author…).
 * Later keys may be anything.
 */

import type { Inline, TitleEntry, TitlePage } from '../ast';
import { trimmedSegment, type ParseContext } from './context';
import type { Segment } from './inline';
import { isTitleContinuation, isWhitespaceOnly, knownTitleKey, matchTitleKey } from './patterns';

interface EntryBuilder {
  keyStart: number;
  keyEnd: number;
  end: number;
  values: Segment[];
}

export function parseTitlePage(ctx: ParseContext): { titlePage: TitlePage | null; bodyStart: number } {
  const lines = ctx.lines;
  let first = 0;
  while (first < lines.length && isWhitespaceOnly(lines[first]?.text ?? '')) first++;
  const firstLine = lines[first];
  if (!firstLine) return { titlePage: null, bodyStart: 0 };
  const m = matchTitleKey(firstLine.text);
  if (!m || knownTitleKey(firstLine.text.slice(0, m.keyEnd)) === null) {
    return { titlePage: null, bodyStart: 0 };
  }

  const builders: EntryBuilder[] = [];
  let i = first;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line || isWhitespaceOnly(line.text)) break;
    const current = builders[builders.length - 1];

    if (isTitleContinuation(line.text) && current) {
      const seg = trimmedSegment(line.text, line.start);
      current.values.push(seg);
      current.end = seg.start + seg.text.length;
      continue;
    }

    const km = matchTitleKey(line.text);
    if (km) {
      const seg = trimmedSegment(line.text, line.start, km.valueStart);
      builders.push({
        keyStart: line.start,
        keyEnd: line.start + km.keyEnd,
        end: seg.text.length > 0 ? seg.start + seg.text.length : line.start + km.valueStart,
        values: seg.text.length > 0 ? [seg] : [],
      });
      continue;
    }

    // Neither a key nor an indented value: keep it as a value, but report it.
    const seg = trimmedSegment(line.text, line.start);
    ctx.issues.push({
      code: 'title-page-stray-line',
      range: ctx.range(seg.start, seg.start + seg.text.length),
    });
    if (current) {
      current.values.push(seg);
      current.end = seg.start + seg.text.length;
    }
  }

  const entries: TitleEntry[] = builders.map((b) => {
    const key = ctx.span(b.keyStart, b.keyEnd);
    const values: Inline[][] = b.values.map((seg) => ctx.inline([seg]));
    return {
      kind: 'titleEntry',
      key,
      knownKey: knownTitleKey(key.text),
      values,
      range: ctx.range(b.keyStart, b.end),
    };
  });
  const firstEntry = entries[0];
  const lastEntry = entries[entries.length - 1];
  const titlePage: TitlePage | null =
    firstEntry && lastEntry
      ? { kind: 'titlePage', entries, range: { start: firstEntry.range.start, end: lastEntry.range.end } }
      : null;
  return { titlePage, bodyStart: i };
}
