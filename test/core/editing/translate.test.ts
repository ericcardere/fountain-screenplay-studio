import { describe, expect, it } from 'vitest';
import { addTranslation, layout, misplacedMarks, parse, type TranslationVersion } from '../../../src/core';

const script = (...lines: string[]): string => lines.join('\n') + '\n';

/** The text with the edits applied, and the cursor as an offset in it. */
function applied(input: string): { text: string; cursor: number | null; problem?: string } {
  let source = '';
  let anchor = -1;
  let active = -1;
  for (const c of input) {
    if (c === '|') anchor = active = source.length;
    else if (c === '{') anchor = source.length;
    else if (c === '}') active = source.length;
    else source += c;
  }
  const r = addTranslation(source, parse(source), { anchor, active });
  let text = '';
  let last = 0;
  for (const e of r.edits) {
    expect(e.start).toBeGreaterThanOrEqual(last);
    // Nothing is ever taken out.
    expect(e.end).toBe(e.start);
    text += source.slice(last, e.start) + e.newText;
    last = e.end;
  }
  text += source.slice(last);
  return { text, cursor: r.cursor, ...(r.problem ? { problem: r.problem } : {}) };
}

/**
 * Runs the command on text where "|" is the cursor and "{…}" the selection; gives the new
 * text with the cursor as "|", or the text as it was and why nothing was added.
 */
function run(input: string): string {
  const { text, cursor, problem } = applied(input);
  if (problem) return `${text}(${problem})`;
  return text.slice(0, cursor!) + '|' + text.slice(cursor!);
}

/** The pages once a translation is typed where the cursor is: rows as kind|text, italics as /…/. */
function printed(input: string, translation: string, version: TranslationVersion): string[] {
  const { text, cursor } = applied(input);
  const typed = text.slice(0, cursor!) + translation + text.slice(cursor!);
  expect(misplacedMarks(parse(typed)), typed).toEqual([]);
  return layout(parse(typed), { translations: version }).pages.flatMap((p) =>
    p.entries.flatMap((e) => (e.type === 'row' && e.row.items.length ? [e.row.items.map((it) => `${it.kind}|${it.runs.map((r) => (r.italic && r.text ? `/${r.text}/` : r.text)).join('')}`).join(' + ')] : [])),
  );
}

describe('Add Translation: in action, centred lines and lyrics', () => {
  it('puts an opening mark before the words selected and a mark after them, the cursor inside', () => {
    expect(run('The minister: {"Nein."} He leaves.\n')).toBe('The minister: [[tr]]"Nein."[[tr: |]] He leaves.\n');
    expect(printed('The minister: {"Nein."} He leaves.\n', '"No."', 'only')).toEqual(['action|The minister: /"No."/ He leaves.']);
    expect(printed('The minister: {"Nein."} He leaves.\n', '"No."', 'side')).toEqual(['action|The minister: "Nein."', 'translation|/"No."/', 'action|He leaves.']);
  });

  it('works whichever way the selection was made, and leaves out the spaces and line breaks at its ends', () => {
    const backwards = addTranslation('Say nein now.\n', parse('Say nein now.\n'), { anchor: 8, active: 4 });
    expect(backwards.edits).toEqual([{ start: 4, end: 4, newText: '[[tr]]' }, { start: 8, end: 8, newText: '[[tr: ]]' }]);
    expect(run('Say{ nein }now.\n')).toBe('Say [[tr]]nein[[tr: |]] now.\n');
    // A whole line selected with its line break.
    expect(run('{"Nein."\n}')).toBe('[[tr]]"Nein."[[tr: |]]\n');
    expect(run('Before.\n{"Nein."\n}After.\n')).toBe('Before.\n[[tr]]"Nein."[[tr: |]]\nAfter.\n');
  });

  it('takes words over several lines of one paragraph', () => {
    expect(run('He reads: {"Eins.\n"Zwei."} Then stops.\n')).toBe('He reads: [[tr]]"Eins.\n"Zwei."[[tr: |]] Then stops.\n');
    expect(printed('He reads: {"Eins.\n"Zwei."} Then stops.\n', 'One, two.', 'only')).toEqual(['action|He reads: /One, two./ Then stops.']);
  });

  it('keeps the marks around emphasis selected with its asterisks, and inside it otherwise', () => {
    expect(run('He says {*"Nein."*} and leaves.\n')).toBe('He says [[tr]]*"Nein."*[[tr: |]] and leaves.\n');
    expect(run('He says *{"Nein."}* and leaves.\n')).toBe('He says *[[tr]]"Nein."[[tr: |]]* and leaves.\n');
    expect(printed('He says *{"Nein."}* and leaves.\n', '"No."', 'none')).toEqual(['action|He says /"Nein."/ and leaves.']);
    expect(printed('He says *{"Nein."}* and leaves.\n', '"No."', 'only')).toEqual(['action|He says /"No."/ and leaves.']);
    // Never between the two asterisks of bold, nor between a backslash and its character.
    expect(run('He says *{*"Nein."*}* and leaves.\n')).toBe('He says [[tr]]**"Nein."**[[tr: |]] and leaves.\n');
    expect(run('He says \\{*nein\\}* twice.\n')).toBe('He says [[tr]]\\*nein\\*[[tr: |]] twice.\n');
  });

  it('never puts a mark inside a note', () => {
    expect(run('He says [[lo{ud]] nein [[so}ft]] twice.\n')).toBe('He says [[loud]] [[tr]]nein[[tr: |]] [[soft]] twice.\n');
  });

  it('without a selection, adds a mark at the end of the line: it translates everything before it', () => {
    expect(run('"Wir schaffen| das."\n')).toBe('"Wir schaffen das." [[tr: |]]\n');
    expect(run('|!"WIR SCHAFFEN DAS."   \n')).toBe('!"WIR SCHAFFEN DAS." [[tr: |]]   \n');
    expect(printed('!"WIR SCHAFFEN| DAS."\n', '"WE CAN DO THIS."', 'side')).toEqual(['action|"WIR SCHAFFEN DAS."', 'translation|/"WE CAN DO THIS."/']);
    expect(run('Eins.\nZw|ei.\nDrei.\n')).toBe('Eins.\nZwei. [[tr: |]]\nDrei.\n');
  });

  it('keeps a centred line centred: the marks go between the angle brackets', () => {
    expect(run('> TI|TEL <\n')).toBe('> TITEL [[tr: |]] <\n');
    expect(run('{> TITEL <}\n')).toBe('> [[tr]]TITEL[[tr: |]] <\n');
    expect(run('> TITEL <|\n')).toBe('> TITEL [[tr: |]] <\n');
    expect(printed('{> TITEL <}\n', 'TITLE', 'only')).toEqual(['centered|/TITLE/']);
    expect(printed('> TI|TEL <\n', 'TITLE', 'side')).toEqual(['centered|TITEL', 'translation|/TITLE/']);
  });

  it('keeps lyrics lyrics: the marks go after the tilde', () => {
    expect(run('|~Ein Lied\n')).toBe('~Ein Lied [[tr: |]]\n');
    expect(run('{~Ein Lied\n~Zwei}\n')).toBe('~[[tr]]Ein Lied\n~Zwei[[tr: |]]\n');
    expect(run('~Ein Lied\n{~Zwei}\n')).toBe('~Ein Lied\n~[[tr]]Zwei[[tr: |]]\n');
    expect(printed('{~Ein Lied\n~Zwei}\n', 'A song', 'side')).toEqual(['lyrics|♫ /Ein Lied/', 'lyrics|♫ /Zwei/', 'translation|♫ A song']);
    expect(printed('~Ein Lied\n{~Zwei}\n', 'Two', 'only')).toEqual(['lyrics|♫ /Ein Lied/', 'lyrics|♫ /Two/']);
  });

  it('keeps the indent of an indented line', () => {
    expect(run('{   Eingerückt.}\n')).toBe('   [[tr]]Eingerückt.[[tr: |]]\n');
  });
});

describe('Add Translation: in a speech', () => {
  const SPEECH = ['HANS', '(low)', 'Eins.', 'Zwei.', '(beat)', 'Drei.'];

  it('adds the mark on a line of its own under the line of the cursor', () => {
    expect(run(script('HANS', 'Wo ist| er?', 'Hier.'))).toBe(script('HANS', 'Wo ist er?', '[[tr: |]]', 'Hier.'));
    expect(printed(script('HANS', 'Wo ist| er?', 'Hier.'), 'Where is he?', 'only')).toEqual(['character|HANS', 'translation|/Where is he?/', 'dialogue|Hier.']);
  });

  it('adds it under the last line selected, whatever part of the lines is selected', () => {
    expect(run(script('HANS', '(low)', 'Ei{ns.', 'Zw}ei.', '(beat)', 'Drei.'))).toBe(script('HANS', '(low)', 'Eins.', 'Zwei.', '[[tr: |]]', '(beat)', 'Drei.'));
    // Whole lines selected, the line break of the last one with them.
    expect(run(['HANS', '(low)', '{Eins.', 'Zwei.', '}(beat)', 'Drei.'].join('\n') + '\n')).toBe(script('HANS', '(low)', 'Eins.', 'Zwei.', '[[tr: |]]', '(beat)', 'Drei.'));
    expect(run(script(...SPEECH.slice(0, 5), 'Dr|ei.'))).toBe(script(...SPEECH, '[[tr: |]]'));
  });

  it('works at the end of the file, with Windows line ends, and keeps the indent of the line', () => {
    expect(run('HANS\nEins.|')).toBe('HANS\nEins.\n[[tr: |]]');
    expect(run('HANS\r\nEin|s.\r\nZwei.\r\n')).toBe('HANS\r\nEins.\r\n[[tr: |]]\r\nZwei.\r\n');
    expect(run('HANS\n    Ein|s.\n    Zwei.\n')).toBe('HANS\n    Eins.\n    [[tr: |]]\n    Zwei.\n');
  });

  it('translates lyrics inside a speech, and both sides of a dual dialogue', () => {
    expect(run(script('HANS', '~La la', '~Lo| lo'))).toBe(script('HANS', '~La la', '~Lo lo', '[[tr: |]]'));
    expect(run(script('HANS', 'Eins.', '', 'GRETA ^', 'Zw|ei.'))).toBe(script('HANS', 'Eins.', '', 'GRETA ^', 'Zwei.', '[[tr: |]]'));
    expect(run(script('HANS', 'Ei|ns.', '', 'GRETA ^', 'Zwei.'))).toBe(script('HANS', 'Eins.', '[[tr: |]]', '', 'GRETA ^', 'Zwei.'));
  });

  it('adds nothing on the name or on a parenthetical: they are not spoken', () => {
    expect(run(script('HA|NS', 'Eins.'))).toBe(script('HANS', 'Eins.') + '(notDialogue)');
    expect(run(script('HANS', '(lo|w)', 'Eins.'))).toBe(script('HANS', '(low)', 'Eins.') + '(notDialogue)');
    expect(run(script('HANS', 'Eins.', '{(low)}', 'Zwei.'))).toBe(script('HANS', 'Eins.', '(low)', 'Zwei.') + '(notDialogue)');
  });
});

describe('Add Translation: where there is nothing to translate', () => {
  it('adds nothing in a scene heading, a transition, a section, a note alone, an empty line or the title page', () => {
    for (const input of ['INT. STA|TION - NIGHT\n\nHe waits.\n', 'He waits.\n\nCUT |TO:\n\nEnd.\n', '# Ac|t one\n', 'He waits.\n\n[[a |note]]\n\nEnd.\n', 'He waits.\n|\nEnd.\n', 'Title: Ni|ght\n\nHe waits.\n']) {
      const { text, problem } = applied(input);
      expect(problem, input).toBe('where');
      expect(text).toBe(input.replace('|', ''));
    }
  });

  it('adds nothing for a selection over two paragraphs, or over two speeches', () => {
    expect(run('Ei{ns.\n\nZw}ei.\n')).toBe('Eins.\n\nZwei.\n(where)');
    expect(run(script('HANS', 'Ei{ns.', '', 'GRETA', 'Zw}ei.'))).toBe(script('HANS', 'Eins.', '', 'GRETA', 'Zwei.') + '(where)');
    expect(run(script('HANS', 'Ei{ns.', '', 'GRETA ^', 'Zw}ei.'))).toBe(script('HANS', 'Eins.', '', 'GRETA ^', 'Zwei.') + '(where)');
  });
});
