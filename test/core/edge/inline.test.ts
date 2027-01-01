import { describe, expect, it } from 'vitest';
import { parse } from '../../../src/core';
import { summarize } from '../helpers';

const read = (src: string): string => summarize(parse(src))[0] ?? '';
const issues = (src: string): string[] => parse(src).issues.map((i) => i.code);

describe('emphasis', () => {
  it.each([
    ['_**bold underline**_', 'action: <u><b>bold underline</b></u>'],
    ['**_bold underline_**', 'action: <b><u>bold underline</u></b>'],
    ['*_italic underline_*', 'action: <i><u>italic underline</u></i>'],
    ['**bold *and italic* inside**', 'action: <b>bold <i>and italic</i> inside</b>'],
    ['***all three*** then plain', 'action: <b><i>all three</i></b> then plain'],
    ['a **b** c **d** e', 'action: a <b>b</b> c <b>d</b> e'],
  ])('reads %s', (src, expected) => {
    expect(read(src)).toBe(expected);
    expect(issues(src)).toEqual([]);
  });

  it('does not treat underscores inside words as emphasis', () => {
    expect(read('Send it to john_doe_smith@mail.com now')).toBe('action: Send it to john_doe_smith@mail.com now');
    expect(issues('Send it to john_doe_smith@mail.com now')).toEqual([]);
  });

  it('allows asterisks inside words', () => {
    expect(read('un*believ*able')).toBe('action: un<i>believ</i>able');
  });

  it('leaves isolated asterisks alone without reporting them', () => {
    expect(read('5 * 3 = 15')).toBe('action: 5 * 3 = 15');
    expect(issues('5 * 3 = 15')).toEqual([]);
  });

  describe('a closing marker after a space (leniency)', () => {
    it.each([
      ['*Attends. *', 'action: <i>Attends. </i>'],
      ['**Non **', 'action: <b>Non </b>'],
      ['_Dehors _', 'action: <u>Dehors </u>'],
      ['***Tout ***', 'action: <b><i>Tout </i></b>'],
      ['*Attends. * Il part.', 'action: <i>Attends. </i> Il part.'],
      ['*Attends *, dit-il.', 'action: <i>Attends </i>, dit-il.'],
      ['*Attends. * Il part. *Vite*.', 'action: <i>Attends. </i> Il part. <i>Vite</i>.'],
      ['**Il dit *non * et part**', 'action: <b>Il dit <i>non </i> et part</b>'],
    ])('reads %s', (src, expected) => {
      expect(read(src)).toBe(expected);
      expect(issues(src)).toEqual([]);
    });

    it('prefers a later closing marker without a space', () => {
      expect(read('*2 * 3 = 6*')).toBe('action: <i>2 * 3 = 6</i>');
      expect(read('*a * b* et *c *')).toBe('action: <i>a * b</i> et <i>c </i>');
      expect(issues('*2 * 3 = 6*')).toEqual([]);
    });

    it('does not close with a marker that opens the next word', () => {
      expect(read('He dialed *69 and then *23, and then hung up.')).toBe('action: He dialed *69 and then *23, and then hung up.');
    });

    it('leaves a lone marker between spaces alone', () => {
      expect(read('5 * 3 = 15 *')).toBe('action: 5 * 3 = 15 *');
      expect(issues('5 * 3 = 15 *')).toEqual([]);
    });

    it('never closes across lines', () => {
      expect(parse('*Attends.\n*').issues.map((i) => i.code)).toContain('unclosed-emphasis');
    });
  });

  it('reports a leftover marker when lengths do not match', () => {
    expect(read('***x**')).toBe('action: *<b>x</b>');
    expect(issues('***x**')).toEqual(['unclosed-emphasis']);
  });

  it('keeps the marker in the issue data', () => {
    const issue = parse('a **b').issues[0];
    expect(issue?.code).toBe('unclosed-emphasis');
    expect(issue?.data).toEqual({ marker: '**' });
  });

  it('resolves escapes of punctuation only', () => {
    expect(read('\\*not italic\\* and \\_not underlined\\_')).toBe('action: *not italic* and _not underlined_');
    expect(read('C:\\Users\\Bob')).toBe('action: C:\\Users\\Bob');
    expect(read('\\[[not a note]]')).toBe('action: [[not a note]]');
  });

  it('can contain a note on the same line', () => {
    expect(read('**bold [[note]] still bold**')).toBe('action: <b>bold [[note]] still bold</b>');
  });

  it('stops at a note that spans lines', () => {
    const src = '*a [[note\nmore]] b*';
    expect(read(src)).toBe('action: *a [[note\nmore]] b*');
    expect(issues(src)).toEqual(['unclosed-emphasis', 'unopened-emphasis']);
  });
});

describe('notes', () => {
  it('keeps an extra opening bracket inside the note as text', () => {
    expect(read('A [[x [[y]] z')).toBe('action: A [[x [[y]] z');
  });

  it('normalises line endings inside a multi-line note', () => {
    const el = parse('A [[one\r\ntwo]] B').elements[0];
    if (el?.kind !== 'action') throw new Error('expected action');
    const note = el.content.find((n) => n.kind === 'note');
    expect(note?.kind === 'note' && note.text).toBe('one\ntwo');
  });
});
