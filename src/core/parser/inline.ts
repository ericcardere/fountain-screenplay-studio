/**
 * Inline parsing: escapes, notes and emphasis.
 *
 * - Notes `[[…]]` may span several lines of the same paragraph.
 * - Emphasis never crosses a line break (spec: "emphasis is not carried across line breaks").
 * - Like Markdown, the spaces around emphasis markers matter, and "_" does not
 *   open or close emphasis inside a word (so "snake_case_name" stays literal).
 * - One leniency: a marker after a space, at the end of a word group ("*Attends. *"),
 *   still closes an emphasis opened earlier on the line, provided no later marker on
 *   the line could close it the strict way. Such markers are flagged in `loose`.
 */

import type { Emphasis, EmphasisStyle, Inline, Note, ParseIssue, Range } from '../ast';

/** One line of text to parse, as a slice of the clean text. */
export interface Segment {
  readonly text: string;
  /** Clean-text offset of `text[0]`. */
  readonly start: number;
}

export type RangeFn = (cleanStart: number, cleanEnd: number) => Range;

type Token =
  | { t: 'text'; value: string; start: number; end: number }
  | { t: 'delim'; ch: '*' | '_'; start: number; end: number; canOpen: boolean; canClose: boolean; loose: boolean }
  | { t: 'noteOpen'; start: number; end: number }
  | { t: 'noteClose'; start: number; end: number }
  | { t: 'lb'; start: number; end: number }
  | { t: 'note'; text: string; start: number; end: number; multiline: boolean; translation?: Inline[] };

const ASCII_PUNCT = /[!-/:-@[-`{-~]/;
const PUNCT = /[\p{P}\p{S}]/u;
const WS = /\s/;
const ALNUM = /[\p{L}\p{N}]/u;

function tokenizeSegment(seg: Segment, out: Token[]): void {
  const s = seg.text;
  const base = seg.start;
  let textStart = -1;
  let textValue = '';
  const flush = (end: number): void => {
    if (textStart >= 0) {
      out.push({ t: 'text', value: textValue, start: base + textStart, end: base + end });
      textStart = -1;
      textValue = '';
    }
  };
  const addText = (from: number, value: string): void => {
    if (textStart < 0) textStart = from;
    textValue += value;
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i] ?? '';
    const next = s[i + 1] ?? '';
    if (c === '\\' && next !== '' && ASCII_PUNCT.test(next)) {
      addText(i, next);
      i += 2;
      continue;
    }
    // Leftover boneyard markers are plain text (already reported as boneyard issues).
    if (c === '/' && next === '*') {
      addText(i, '/*');
      i += 2;
      continue;
    }
    if (c === '[' && next === '[') {
      flush(i);
      out.push({ t: 'noteOpen', start: base + i, end: base + i + 2 });
      i += 2;
      continue;
    }
    if (c === ']' && next === ']') {
      flush(i);
      out.push({ t: 'noteClose', start: base + i, end: base + i + 2 });
      i += 2;
      continue;
    }
    if (c === '*' || c === '_') {
      let j = i;
      while (s[j] === c) j++;
      if (c === '*' && s[j] === '/') j--; // "*/" is a boneyard marker, not emphasis
      if (j === i) {
        addText(i, '*/');
        i += 2;
        continue;
      }
      const before = i > 0 ? (s[i - 1] ?? ' ') : ' ';
      const after = j < s.length ? (s[j] ?? ' ') : ' ';
      let canOpen = !WS.test(after);
      let canClose = !WS.test(before);
      if (c === '_') {
        canOpen = canOpen && !ALNUM.test(before);
        canClose = canClose && !ALNUM.test(after);
      }
      // After a space and before a space, the end of the line or punctuation: may close loosely.
      const loose = WS.test(before) && (WS.test(after) || PUNCT.test(after));
      if (!canOpen && !canClose && !loose) {
        addText(i, s.slice(i, j));
      } else {
        flush(i);
        // One delimiter token per character run; '_' runs are split one by one.
        if (c === '_') {
          for (let k = i; k < j; k++) {
            out.push({ t: 'delim', ch: '_', start: base + k, end: base + k + 1, canOpen, canClose, loose });
          }
        } else {
          out.push({ t: 'delim', ch: '*', start: base + i, end: base + j, canOpen, canClose, loose });
        }
      }
      i = j;
      continue;
    }
    addText(i, c);
    i++;
  }
  flush(s.length);
}

/** Pairs `[[` with the next `]]` (possibly on a later line). */
function pairNotes(tokens: Token[], clean: string, issues: ParseIssue[], range: RangeFn): Token[] {
  const out: Token[] = [];
  let openIndex = -1;
  for (const tok of tokens) {
    if (tok.t === 'noteOpen') {
      if (openIndex < 0) {
        openIndex = out.length;
        out.push(tok);
      } else {
        out.push({ t: 'text', value: '[[', start: tok.start, end: tok.end });
      }
      continue;
    }
    if (tok.t === 'noteClose') {
      if (openIndex >= 0) {
        const open = out[openIndex];
        if (open) {
          const raw = clean.slice(open.end, tok.start);
          const multiline = /[\r\n]/.test(raw);
          out.length = openIndex;
          out.push({
            t: 'note',
            text: raw.replace(/\r\n?/g, '\n'),
            start: open.start,
            end: tok.end,
            multiline,
            ...translationOf(raw, open.end, range, issues),
          });
        }
        openIndex = -1;
      } else {
        issues.push({ code: 'unopened-note', range: range(tok.start, tok.end) });
        out.push({ t: 'text', value: ']]', start: tok.start, end: tok.end });
      }
      continue;
    }
    out.push(tok);
  }
  if (openIndex >= 0) {
    const open = out[openIndex];
    if (open) {
      issues.push({ code: 'unclosed-note', range: range(open.start, open.end) });
      out[openIndex] = { t: 'text', value: '[[', start: open.start, end: open.end };
    }
  }
  return out;
}

function noteNode(tok: Token & { t: 'note' }, range: RangeFn): Note {
  return { kind: 'note', text: tok.text, range: range(tok.start, tok.end), ...(tok.translation ? { translation: tok.translation } : {}) };
}

const TRANSLATION_MARK = /^\s*(?:tr|translation|traduction)\s*:/i;

const OPENING_MARK = /^\s*(?:tr|translation|traduction)\s*$/i;

/**
 * Whether a note is the mark that opens a translated passage outside a speech (`[[tr]]`,
 * `[[translation]]`, `[[traduction]]`): the same words as a translation mark, with nothing said.
 */
export function isOpeningMarkText(note: string): boolean {
  return OPENING_MARK.test(note);
}

/** Length of what makes a note a translation mark ("tr:", "translation:", "traduction:"), or -1 for any other note. */
export function translationPrefix(note: string): number {
  return TRANSLATION_MARK.exec(note)?.[0].length ?? -1;
}

/**
 * What a translation mark says, read like lines of dialogue: each line trimmed, emphasis
 * inside a line, the blank lines at both ends dropped.
 * @param raw the text between `[[` and `]]`, as in the clean text
 * @param base clean-text offset of `raw[0]`
 */
function translationOf(raw: string, base: number, range: RangeFn, issues: ParseIssue[]): { translation?: Inline[] } {
  const prefix = translationPrefix(raw);
  if (prefix < 0) return {};
  const segments: Segment[] = [];
  const eol = /\r\n?|\n/g;
  let from = prefix;
  for (;;) {
    eol.lastIndex = from;
    const m = eol.exec(raw);
    const text = raw.slice(from, m ? m.index : raw.length);
    segments.push({ text: text.trim(), start: base + from + (text.length - text.trimStart().length) });
    if (!m) break;
    from = m.index + m[0].length;
  }
  while (segments[0]?.text === '') segments.shift();
  while (segments[segments.length - 1]?.text === '') segments.pop();
  const out: Inline[] = [];
  segments.forEach((seg, i) => {
    const prev = segments[i - 1];
    if (prev) out.push({ kind: 'lineBreak', range: range(prev.start + prev.text.length, seg.start) });
    const tokens: Token[] = [];
    tokenizeSegment(seg, tokens);
    // "[[" inside a note is text: notes do not nest.
    const plain = tokens.map((t): Token => (t.t === 'noteOpen' ? { t: 'text', value: '[[', start: t.start, end: t.end } : t));
    out.push(...parseEmphasisRun(plain, range, issues));
  });
  return { translation: mergeText(out) };
}

type Work =
  | Inline
  | {
      kind: 'delim';
      ch: '*' | '_';
      start: number;
      end: number;
      canOpen: boolean;
      canClose: boolean;
    };

/** Builds emphasis inside one line (a run of tokens without line breaks). */
function parseEmphasisRun(tokens: Token[], range: RangeFn, issues: ParseIssue[]): Inline[] {
  const nodes: Work[] = [];
  /** Indices (in `nodes`) of delimiters that may still open emphasis. */
  const stack: number[] = [];
  const push = (w: Work): void => {
    nodes.push(w);
  };

  for (let ti = 0; ti < tokens.length; ti++) {
    const tok = tokens[ti];
    if (!tok) continue;
    if (tok.t === 'text') {
      push({ kind: 'text', value: tok.value, range: range(tok.start, tok.end) });
      continue;
    }
    if (tok.t === 'note') {
      push(noteNode(tok, range));
      continue;
    }
    if (tok.t !== 'delim') continue;

    const closer = { kind: 'delim' as const, ch: tok.ch, start: tok.start, end: tok.end, canOpen: tok.canOpen, canClose: tok.canClose };
    const open = tok.loose ? innermostOpener(nodes, stack, tok.ch) : 0;
    if (open > 0 && !strictCloserLater(tokens, ti, tok.ch, open)) {
      closer.canClose = true;
      closer.canOpen = false;
    }
    if (closer.canClose) {
      while (closer.end > closer.start) {
        let si = stack.length - 1;
        while (si >= 0) {
          const o = nodes[stack[si] ?? -1];
          if (o && o.kind === 'delim' && o.ch === closer.ch && o.end > o.start) break;
          si--;
        }
        if (si < 0) break;
        const openerIndex = stack[si] ?? -1;
        const opener = nodes[openerIndex];
        if (!opener || opener.kind !== 'delim') break;
        const oCount = opener.end - opener.start;
        const cCount = closer.end - closer.start;
        const use = closer.ch === '_' ? 1 : oCount >= 3 && cCount >= 3 ? 3 : oCount >= 2 && cCount >= 2 ? 2 : 1;

        const inner = nodes.splice(openerIndex + 1).map((w) => toInline(w, range, issues));
        stack.length = si + 1;
        opener.end -= use;
        const emStart = opener.end;
        const emEnd = closer.start + use;
        closer.start += use;
        const em = makeEmphasis(closer.ch, use, inner, emStart, emEnd, range);
        if (opener.end === opener.start) {
          nodes.splice(openerIndex, 1);
          stack.length = si;
        }
        push(em);
      }
    }
    if (closer.end > closer.start) {
      push(closer);
      if (closer.canOpen) stack.push(nodes.length - 1);
    }
  }
  return nodes.map((w) => toInline(w, range, issues));
}

/** Length of the innermost still-open marker made of `ch` (0 if none). */
function innermostOpener(nodes: readonly Work[], stack: readonly number[], ch: '*' | '_'): number {
  for (let si = stack.length - 1; si >= 0; si--) {
    const o = nodes[stack[si] ?? -1];
    if (o && o.kind === 'delim' && o.ch === ch && o.end > o.start) return o.end - o.start;
  }
  return 0;
}

/**
 * True when a later marker of the line, of the same length, would close the innermost
 * open emphasis the strict way: then a loose marker before it stays literal
 * ("*2 * 3 = 6*"). A longer or shorter one closes something else ("**a *b * c**").
 */
function strictCloserLater(tokens: readonly Token[], from: number, ch: '*' | '_', length: number): boolean {
  let depth = 0;
  for (let k = from + 1; k < tokens.length; k++) {
    const t = tokens[k];
    if (!t || t.t !== 'delim' || t.ch !== ch) continue;
    if (t.canClose) {
      if (depth === 0) return t.end - t.start === length;
      depth--;
    } else if (t.canOpen) {
      depth++;
    }
  }
  return false;
}

function makeEmphasis(
  ch: '*' | '_',
  use: number,
  children: Inline[],
  start: number,
  end: number,
  range: RangeFn,
): Emphasis {
  if (ch === '_') return { kind: 'emphasis', style: 'underline', children, range: range(start, end) };
  if (use === 3) {
    const italic: Emphasis = { kind: 'emphasis', style: 'italic', children, range: range(start + 2, end - 2) };
    return { kind: 'emphasis', style: 'bold', children: [italic], range: range(start, end) };
  }
  const style: EmphasisStyle = use === 2 ? 'bold' : 'italic';
  return { kind: 'emphasis', style, children, range: range(start, end) };
}

/** Turns a leftover delimiter into literal text and reports it. */
function toInline(w: Work, range: RangeFn, issues: ParseIssue[]): Inline {
  if (w.kind !== 'delim') return w;
  const marker = w.ch.repeat(w.end - w.start);
  if (w.canOpen || w.canClose) {
    issues.push({
      code: w.canOpen ? 'unclosed-emphasis' : 'unopened-emphasis',
      range: range(w.start, w.end),
      data: { marker },
    });
  }
  return { kind: 'text', value: marker, range: range(w.start, w.end) };
}

/** Merges adjacent text nodes (recursively inside emphasis). */
function mergeText(nodes: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (n.kind === 'text' && prev && prev.kind === 'text') {
      out[out.length - 1] = {
        kind: 'text',
        value: prev.value + n.value,
        range: { start: prev.range.start, end: n.range.end },
      };
    } else if (n.kind === 'emphasis') {
      out.push({ ...n, children: mergeText(n.children) });
    } else {
      out.push(n);
    }
  }
  return out;
}

/**
 * Parses inline content made of one or more lines.
 * @param clean the clean text (needed to extract multi-line note text)
 */
export function parseInline(
  segments: readonly Segment[],
  clean: string,
  range: RangeFn,
  issues: ParseIssue[],
): Inline[] {
  const tokens: Token[] = [];
  segments.forEach((seg, i) => {
    if (i > 0) {
      const prev = segments[i - 1];
      const lbStart = prev ? prev.start + prev.text.length : seg.start;
      tokens.push({ t: 'lb', start: lbStart, end: seg.start });
    }
    tokenizeSegment(seg, tokens);
  });

  const paired = pairNotes(tokens, clean, issues, range);

  // Emphasis is parsed between barriers: line breaks and notes that span lines.
  const result: Inline[] = [];
  let run: Token[] = [];
  const flushRun = (): void => {
    if (run.length > 0) result.push(...parseEmphasisRun(run, range, issues));
    run = [];
  };
  for (const tok of paired) {
    if (tok.t === 'lb') {
      flushRun();
      result.push({ kind: 'lineBreak', range: range(tok.start, tok.end) });
    } else if (tok.t === 'note' && tok.multiline) {
      flushRun();
      result.push(noteNode(tok, range));
    } else {
      run.push(tok);
    }
  }
  flushRun();
  return mergeText(result);
}

/** Plain text of inline content (notes omitted, line breaks as "\n"). */
export function inlineToPlainText(nodes: readonly Inline[]): string {
  let s = '';
  for (const n of nodes) {
    if (n.kind === 'text') s += n.value;
    else if (n.kind === 'lineBreak') s += '\n';
    else if (n.kind === 'emphasis') s += inlineToPlainText(n.children);
  }
  return s;
}
