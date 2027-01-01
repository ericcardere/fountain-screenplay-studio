import { describe, expect, it } from 'vitest';
import { parse, type SceneHeading } from '../../../src/core';
import { summarize } from '../helpers';

const read = (src: string): string[] => summarize(parse(src));
const issues = (src: string): string[] => parse(src).issues.map((i) => i.code);
const heading = (src: string): SceneHeading => {
  const el = parse(src).elements[0];
  if (el?.kind !== 'sceneHeading') throw new Error(`not a heading: ${el?.kind}`);
  return el;
};

describe('scene headings', () => {
  it('needs a blank line after it (otherwise the spec reads a character or action)', () => {
    expect(read('INT. HOUSE - DAY\nBob enters.')).toEqual(['character: INT. HOUSE - DAY', '  dialogue: Bob enters.']);
    expect(read('int. house - day\nBob enters.')).toEqual(['action: int. house - day⏎Bob enters.']);
  });

  it('needs a blank line before it', () => {
    expect(read('Bob waits.\nINT. HOUSE - DAY\n\nBob enters.')).toEqual([
      'action: Bob waits.⏎INT. HOUSE - DAY',
      'action: Bob enters.',
    ]);
  });

  it('is recognised at the end of the document', () => {
    expect(read('Bob waits.\n\nEXT. STREET - NIGHT')).toEqual(['action: Bob waits.', 'sceneHeading: EXT. STREET - NIGHT']);
  });

  it('does not take words that only start like a prefix', () => {
    expect(read('INTERIOR OF THE CAR\n\nx')[0]).toBe('action: INTERIOR OF THE CAR');
    expect(read('EXT\n\nx')[0]).toBe('action: EXT');
    expect(read('ESTATE AGENT\n\nx')[0]).toBe('action: ESTATE AGENT');
  });

  it('accepts a prefix glued to the location by its dot', () => {
    expect(heading('INT.HOUSE - DAY').parts.segments.map((s) => s.text)).toEqual(['HOUSE', 'DAY']);
  });

  it('splits heading parts on dashes surrounded by spaces only', () => {
    const h = heading("INT. JEAN-PIERRE'S HOUSE – KITCHEN - NIGHT");
    expect(h.parts.prefix?.text).toBe('INT.');
    expect(h.parts.segments.map((s) => s.text)).toEqual(["JEAN-PIERRE'S HOUSE", 'KITCHEN', 'NIGHT']);
    expect(h.parts.separators.map((s) => s.text)).toEqual([' – ', ' - ']);
  });

  it('splits combined prefixes', () => {
    expect(heading('INT./EXT. CAR - MOVING - DAY').parts.prefix?.text).toBe('INT./EXT.');
    expect(heading('I/E CAR - DAY').parts.prefix?.text).toBe('I/E');
    expect(heading('EXT./INT. CAR - DAY').parts.prefix?.text).toBe('EXT./INT.');
  });

  it('gives forced headings no prefix', () => {
    const h = heading('.FLASHBACK - 1985');
    expect(h.forceMarker).not.toBeNull();
    expect(h.parts.prefix).toBeNull();
    expect(h.parts.segments.map((s) => s.text)).toEqual(['FLASHBACK', '1985']);
  });

  it('forces a heading even without blank lines around (single period + letter or digit)', () => {
    expect(read('Bob waits.\n.FLASHBACK\nYoung Bob runs.')).toEqual([
      'action: Bob waits.',
      'sceneHeading: .FLASHBACK',
      'action: Young Bob runs.',
    ]);
    // Spec-literal: a period followed by a digit forces a heading too.
    expect(read('.5 seconds later')[0]).toBe('sceneHeading: .5 seconds later');
  });

  it('keeps a note in a heading out of the parts split', () => {
    const h = heading('INT. HOUSE [[check - maybe garage]] - DAY');
    expect(h.parts.segments.map((s) => s.text)).toEqual(['HOUSE [[check - maybe garage]]', 'DAY']);
  });

  it('reads a scene number on a forced heading', () => {
    const h = heading('.SNIPER SCOPE POV #12#');
    expect(h.sceneNumber?.text).toBe('12');
    expect(read('.SNIPER SCOPE POV #12#')[0]).toBe('sceneHeading: .SNIPER SCOPE POV #12#');
  });
});

describe('characters', () => {
  it('recognises accented uppercase names', () => {
    expect(read('ÉLODIE\nBonjour.')).toEqual(['character: ÉLODIE', '  dialogue: Bonjour.']);
    expect(read('JEAN-FRANÇOIS (OFF)\nOui.')).toEqual(['character: JEAN-FRANÇOIS (OFF)', '  dialogue: Oui.']);
  });

  it('accepts digits with at least one letter', () => {
    expect(read('R2D2\nBeep.')[0]).toBe('character: R2D2');
    expect(read('23\nBeep.')[0]).toBe('action: 23⏎Beep.');
  });

  it('does not take scripts without letter case for uppercase', () => {
    expect(read('東京\n台詞')[0]).toBe('action: 東京⏎台詞');
  });

  it('requires uppercase text outside the parentheses', () => {
    expect(read('BOB (V.O.) says\nHi.')[0]).toBe('action: BOB (V.O.) says⏎Hi.');
    expect(read('BOB (V.O.) (CONT’D)\nHi.')[0]).toBe('character: BOB (V.O.) (CONT’D)');
  });

  it('is not a character when followed by a blank line or the end', () => {
    expect(read('BOB\n\nHi.')).toEqual(['action: BOB', 'action: Hi.']);
    expect(read('Something.\n\nBOB')).toEqual(['action: Something.', 'action: BOB']);
  });

  it('treats a line of two spaces after the name as blank', () => {
    expect(read('BOB\n  \nHi.')).toEqual(['action: BOB', 'action: Hi.']);
  });

  it('keeps an unclosed extension as an extension', () => {
    const el = parse('BOB (V.O.\nHi.').elements[0];
    expect(el?.kind).toBe('dialogueBlock');
    if (el?.kind === 'dialogueBlock') expect(el.character.extensions.map((e) => e.text)).toEqual(['(V.O.']);
  });

  it('reads a forced character with no dialogue', () => {
    expect(read('@Bob\n\nHe leaves.')).toEqual(['character: @Bob', 'action: He leaves.']);
  });

  it('needs a blank line before a natural cue', () => {
    expect(read('He turns.\nBOB\nHi.')).toEqual(['action: He turns.⏎BOB⏎Hi.']);
  });
});

describe('dialogue blocks', () => {
  it('reads lyrics inside dialogue', () => {
    expect(read('BOB\n~La la la\nHe sings.')).toEqual(['character: BOB', '  lyrics: La la la', '  dialogue: He sings.']);
  });

  it('treats section and synopsis markers inside dialogue as dialogue text', () => {
    expect(read('BOB\n#1 fan!\n= yes')).toEqual(['character: BOB', '  dialogue: #1 fan!⏎= yes']);
  });

  it('ends a dialogue block at a page break', () => {
    expect(read('BOB\nHi.\n===\nAfter.')).toEqual(['character: BOB', '  dialogue: Hi.', 'pageBreak', 'action: After.']);
  });

  it('reads a parenthetical in the middle and keeps an unclosed one as dialogue', () => {
    expect(read('BOB\nHi.\n(beat)\nBye.\n(sighs')).toEqual([
      'character: BOB',
      '  dialogue: Hi.',
      '  parenthetical: (beat)',
      '  dialogue: Bye.⏎(sighs',
    ]);
  });
});

describe('dual dialogue', () => {
  it('reports a caret without a dialogue block before it', () => {
    const src = 'He waits.\n\nBOB ^\nHi.';
    expect(read(src)).toEqual(['action: He waits.', 'character: BOB ^', '  dialogue: Hi.']);
    expect(issues(src)).toEqual(['orphan-dual-marker']);
  });

  it('does not chain a third speaker', () => {
    const src = 'A\nOne.\n\nB ^\nTwo.\n\nC ^\nThree.';
    expect(read(src)[0]).toBe('dualDialogue:');
    expect(read(src).slice(-2)).toEqual(['character: C ^', '  dialogue: Three.']);
    expect(issues(src)).toEqual(['orphan-dual-marker']);
  });

  it('accepts spaces before the caret and parentheticals on both sides', () => {
    expect(read('A\n(quietly)\nOne.\n\nB (V.O.)   ^\n(loudly)\nTwo.')).toEqual([
      'dualDialogue:',
      '  character: A',
      '    parenthetical: (quietly)',
      '    dialogue: One.',
      '  character: B (V.O.) ^',
      '    parenthetical: (loudly)',
      '    dialogue: Two.',
    ]);
  });
});

describe('transitions and centered text', () => {
  it('needs blank lines around a natural transition', () => {
    expect(read('He leaves.\nCUT TO:\n\nx')[0]).toBe('action: He leaves.⏎CUT TO:');
    expect(read('CUT TO:\nINT. HOUSE - DAY')).toEqual(['character: CUT TO:', '  dialogue: INT. HOUSE - DAY']);
  });

  it('does not take French typography or other endings as transitions', () => {
    expect(read('CUT TO :\n\nx')[0]).toBe('action: CUT TO :');
    expect(read('FONDU AU NOIR.\n\nx')[0]).toBe('action: FONDU AU NOIR.');
    expect(read('cut to:\n\nx')[0]).toBe('action: cut to:');
  });

  it('distinguishes forced transition from centered text', () => {
    expect(read('> FIN')).toEqual(['transition: >FIN']);
    expect(read('> FIN <')).toEqual(['centered: FIN']);
    expect(read('><')).toEqual(['centered: ']);
  });

  it('groups consecutive centered lines and lyrics', () => {
    expect(read('> A <\n> B <\n\n> C <')).toEqual(['centered: A⏎B', 'centered: C']);
  });
});

describe('sections, synopses and page breaks', () => {
  it('interrupts action', () => {
    expect(read('He runs.\n= He escapes\nHe hides.')).toEqual(['action: He runs.', 'synopsis: He escapes', 'action: He hides.']);
    expect(read('He runs.\n## Chase\nHe hides.')).toEqual(['action: He runs.', 'section(2): Chase', 'action: He hides.']);
  });

  it('keeps "==" as action and accepts long page breaks', () => {
    expect(read('==')).toEqual(['action: ==']);
    expect(read('  ======  ')).toEqual(['pageBreak']);
  });
});

describe('notes', () => {
  it('reports a note broken by a truly empty line', () => {
    const src = 'He waits. [[This note\n\ncontinues here]] and ends.';
    expect(read(src)).toEqual(['action: He waits. [[This note', 'action: continues here]] and ends.']);
    expect(issues(src)).toEqual(['unclosed-note', 'unopened-note']);
  });

  it('does not make a forced action into a note block', () => {
    expect(read('![[just a note]]')).toEqual(['action: ![[just a note]]']);
  });

  it('reads several notes as one note block', () => {
    expect(read('[[one]] [[two]]')).toEqual(['noteBlock: [[one]] [[two]]']);
  });

  it('keeps a note-only line before a cue as action (as other Fountain tools do)', () => {
    expect(read('[[note]]\nBOB\nHi.')).toEqual(['action: [[note]]⏎BOB⏎Hi.']);
  });
});

describe('boneyard', () => {
  it('removes inline boneyard', () => {
    expect(read('He walks /* slowly */away.')).toEqual(['action: He walks away.']);
  });

  it('turns a character into action when a boneyard line separates it from its dialogue', () => {
    expect(read('BOB\n/* old line */\nNew line.')).toEqual(['action: BOB', 'action: New line.']);
  });

  it('keeps an unclosed boneyard as text and reports it', () => {
    const src = 'He waits. /* forgot to close';
    expect(read(src)).toEqual(['action: He waits. /* forgot to close']);
    expect(issues(src)).toEqual(['unclosed-boneyard']);
  });

  it('reports a closing marker without an opening one', () => {
    expect(issues('He waits. */')).toEqual(['unopened-boneyard']);
  });

  it('can join two lines when it spans them', () => {
    expect(read('He /* a\nb */ waits.')).toEqual(['action: He  waits.']);
  });
});

describe('degenerate documents', () => {
  it.each(['', '\n', '   \n\t\n', '/* everything is boneyard */', '\r\n\r\n'])('parses %j to an empty tree', (src) => {
    const s = parse(src);
    expect(s.elements).toEqual([]);
    expect(s.titlePage).toBeNull();
  });
});
