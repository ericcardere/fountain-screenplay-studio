import { describe, expect, it } from 'vitest';
import { parse, toggleBoneyard, toggleEmphasis, toggleNote, type FormatResult, type Script, type TextSelection } from '../../../src/core';

type Command = (source: string, script: Script, selections: readonly TextSelection[]) => FormatResult;

function applyEdits(src: string, edits: readonly { start: number; end: number; newText: string }[]): string {
  let out = src;
  // As VS Code does: against the original text, by start then end, ties in the order given.
  const sorted = edits.map((e, i) => ({ e, i })).sort((a, b) => a.e.start - b.e.start || a.e.end - b.e.end || a.i - b.i);
  let last = 0;
  out = '';
  for (const { e } of sorted) {
    if (e.start < last) throw new Error('overlapping edits');
    out += src.slice(last, e.start) + e.newText;
    last = e.end;
  }
  out += src.slice(last);
  return out;
}

/**
 * Runs a command on text where "|" marks a cursor and "{…}" a selection, and
 * returns the new text with the new cursors and selections marked the same way.
 */
function run(command: Command, input: string): string {
  let source = '';
  const selections: TextSelection[] = [];
  let anchor = -1;
  for (const c of input) {
    if (c === '|') selections.push({ anchor: source.length, active: source.length });
    else if (c === '{') anchor = source.length;
    else if (c === '}') selections.push({ anchor, active: source.length });
    else source += c;
  }
  const r = command(source, parse(source), selections);
  let out = applyEdits(source, r.edits);
  const marks = r.selections.flatMap((s) =>
    s.anchor === s.active ? [{ at: s.anchor, mark: '|' }] : [{ at: Math.min(s.anchor, s.active), mark: '{' }, { at: Math.max(s.anchor, s.active), mark: '}' }],
  );
  for (const m of marks.sort((a, b) => b.at - a.at || (a.mark === '{' ? 1 : -1))) out = out.slice(0, m.at) + m.mark + out.slice(m.at);
  return r.problem ? `${out} (${r.problem})` : out;
}

const bold = (s: string): string => run((src, sc, sel) => toggleEmphasis(src, sc, sel, 'bold'), s);
const italic = (s: string): string => run((src, sc, sel) => toggleEmphasis(src, sc, sel, 'italic'), s);
const underline = (s: string): string => run((src, sc, sel) => toggleEmphasis(src, sc, sel, 'underline'), s);
const note = (s: string): string => run(toggleNote, s);
const boneyard = (s: string): string => run(toggleBoneyard, s);

describe('bold, italics, underline', () => {
  it('puts the selection in bold, keeping the selection on the text', () => {
    expect(bold('Bob {waits} here.')).toBe('Bob **{waits}** here.');
    expect(italic('Bob {waits} here.')).toBe('Bob *{waits}* here.');
    expect(underline('Bob {waits} here.')).toBe('Bob _{waits}_ here.');
  });

  it('leaves the spaces around the selection outside the markers (Fountain needs it)', () => {
    expect(bold('Bob{ waits }here.')).toBe('Bob **{waits}** here.');
  });

  it('formats each line of a selection, since emphasis never crosses a line break', () => {
    expect(bold('{Line one\nLine two}')).toBe('**{Line one**\n**Line two}**');
    expect(italic('{One\n\nTwo}')).toBe('*{One*\n\n*Two}*');
  });

  it('formats the word under the cursor, or opens markers when there is none', () => {
    expect(bold('Bob wa|its.')).toBe('Bob **wa|its**.');
    expect(bold('Bob |waits.')).toBe('Bob **|waits**.');
    expect(bold('Bob waits|.')).toBe('Bob **waits|**.');
    expect(bold("l'e|au")).toBe("**l'e|au**");
    expect(bold('Bob | here')).toBe('Bob **|** here');
    expect(italic('|')).toBe('*|*');
  });

  it('removes the emphasis the cursor or the selection is in', () => {
    expect(bold('Bob **wa|its** here.')).toBe('Bob wa|its here.');
    expect(bold('Bob **{waits}** here.')).toBe('Bob {waits} here.');
    expect(bold('Bob {**waits**} here.')).toBe('Bob {waits} here.');
    expect(bold('**Bob {wai}ts here**')).toBe('Bob {wai}ts here');
    expect(underline('_und|er_')).toBe('und|er');
  });

  it('combines and separates bold and italics', () => {
    expect(italic('**{both}**')).toBe('***{both}***');
    expect(bold('*{both}*')).toBe('***{both}***');
    expect(italic('***{both}***')).toBe('**{both}**');
    expect(bold('***{both}***')).toBe('*{both}*');
  });

  it('underlines whole words, since "_" does not work inside a word', () => {
    expect(underline('un{der}line')).toBe('_{underline}_');
  });

  it('handles several cursors', () => {
    expect(bold('One| two thr|ee')).toBe('**One|** two **thr|ee**');
    expect(bold('tw|o|')).toBe('**tw|o**'); // two cursors in one word: once
  });

  it('gives text Fountain reads as emphasis', () => {
    for (const s of ['Bob {waits} here.', '{Line one\nLine two}', 'Bob wa|its.', 'un{der}line']) {
      const out = bold(s).replace(/[{}|]/g, '');
      expect(parse(out).issues.filter((i) => i.code.includes('emphasis'))).toEqual([]);
    }
  });
});

describe('notes', () => {
  it('turns the selection into a note, or inserts an empty one', () => {
    expect(note('Bob {waits}.')).toBe('Bob [[{waits}]].');
    expect(note('Bob waits. |')).toBe('Bob waits. [[|]]');
  });

  it('removes the brackets of the note the cursor is in', () => {
    expect(note('Bob waits. [[A no|te.]]')).toBe('Bob waits. A no|te.');
    expect(note('Bob waits.\n\n[[A long\nno|te.]]')).toBe('Bob waits.\n\nA long\nno|te.');
  });

  it('refuses a note across an empty line (Fountain would not see it)', () => {
    expect(note('{One\n\nTwo}')).toBe('{One\n\nTwo} (noteBlankLine)');
  });
});

describe('boneyard', () => {
  it('hides the selection, or the cursor line', () => {
    expect(boneyard('Bob {waits} here.')).toBe('Bob /*{waits}*/ here.');
    expect(boneyard('One.\nBob wa|its.\nTwo.')).toBe('One.\n/*Bob wa|its.*/\nTwo.');
    expect(boneyard('{One.\nTwo.\n}Three.')).toBe('/*{One.\nTwo.}*/\nThree.');
    expect(boneyard('A\n|\nB')).toBe('A\n/*|*/\nB');
  });

  it('shows hidden text again', () => {
    expect(boneyard('One.\n/*Bob wa|its.*/\nTwo.')).toBe('One.\nBob wa|its.\nTwo.');
    expect(boneyard('/*\nHidden\nscene.|\n*/')).toBe('\nHidden\nscene.|\n');
    // An unclosed "/*" is plain text to Fountain (and reported by the checks): the line gets hidden.
    expect(boneyard('Shown. /*Unclosed|')).toBe('/*Shown. /*Unclosed*/|');
  });

  it('refuses a selection that holds part of the boneyard', () => {
    expect(boneyard('{Bob /*x*/ waits}')).toBe('{Bob /*x*/ waits} (boneyardOverlap)');
  });
});
