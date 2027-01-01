/**
 * The parser must never throw and must always produce consistent ranges.
 * Random documents are built from Fountain-significant fragments.
 */
import { describe, expect, it } from 'vitest';
import { highlights, parse, type Inline, type Range, type Script } from '../../../src/core';
import { expectedPos } from '../helpers';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FRAGMENTS = [
  'INT. HOUSE - DAY', 'EXT', '.', '..', '.FLASH', 'BOB', 'ÉLODIE (OFF)', ' ^', '(beat)', '(', ')',
  'Hello', ' there', '*', '**', '***', '_', '\\', '\\*', '[[', ']]', '/*', '*/', '>', '<', '~', '@',
  '!', '#', '##', '=', '===', 'TO:', 'CUT TO:', 'Title:', 'Author: X', '   ', '  ', '\t', '#1A#',
  ' - ', ' – ', '🎬', '東京', 'é', ':', '',
];
const EOLS = ['\n', '\n', '\n', '\r\n', '\r'];

function randomDoc(next: () => number): string {
  const lines = Math.floor(next() * 30);
  let s = '';
  for (let i = 0; i < lines; i++) {
    const parts = Math.floor(next() * 4);
    for (let j = 0; j < parts; j++) s += FRAGMENTS[Math.floor(next() * FRAGMENTS.length)];
    s += EOLS[Math.floor(next() * EOLS.length)];
  }
  return s;
}

function checkRange(src: string, r: Range, where: string): void {
  if (!(r.start.offset >= 0 && r.start.offset <= r.end.offset && r.end.offset <= src.length)) {
    throw new Error(`${where}: bad range ${JSON.stringify(r)} (length ${src.length})`);
  }
  for (const p of [r.start, r.end]) {
    const e = expectedPos(src, p.offset);
    if (e.line !== p.line || e.character !== p.character) {
      throw new Error(`${where}: position ${JSON.stringify(p)} should be ${JSON.stringify(e)}`);
    }
  }
}

function within(inner: Range, outer: Range, where: string): void {
  if (inner.start.offset < outer.start.offset || inner.end.offset > outer.end.offset) {
    throw new Error(`${where}: ${JSON.stringify(inner)} outside ${JSON.stringify(outer)}`);
  }
}

function checkInline(src: string, nodes: readonly Inline[], parent: Range, where: string): void {
  let prevEnd = -1;
  for (const n of nodes) {
    checkRange(src, n.range, where);
    within(n.range, parent, where);
    if (n.range.start.offset < prevEnd) throw new Error(`${where}: overlapping inline nodes`);
    prevEnd = n.range.end.offset;
    if (n.kind === 'emphasis') checkInline(src, n.children, n.range, where);
  }
}

function checkScript(src: string, s: Script): void {
  checkRange(src, s.range, 'script');
  for (const b of s.boneyards) checkRange(src, b.range, 'boneyard');
  for (const i of s.issues) checkRange(src, i.range, `issue ${i.code}`);
  if (s.titlePage) {
    checkRange(src, s.titlePage.range, 'titlePage');
    for (const e of s.titlePage.entries) {
      within(e.range, s.titlePage.range, 'titleEntry');
      checkRange(src, e.key.range, 'titleKey');
      for (const v of e.values) checkInline(src, v, e.range, 'titleValue');
    }
  }
  let prevEnd = s.titlePage ? s.titlePage.range.end.offset : 0;
  for (const el of s.elements) {
    checkRange(src, el.range, el.kind);
    if (el.range.start.offset < prevEnd) throw new Error(`${el.kind} overlaps the previous element`);
    prevEnd = el.range.end.offset;
    const blocks = el.kind === 'dualDialogue' ? [el.left, el.right] : el.kind === 'dialogueBlock' ? [el] : [];
    for (const b of blocks) {
      within(b.range, el.range, 'dialogueBlock');
      within(b.character.range, b.range, 'character');
      within(b.character.name.range, b.character.range, 'character name');
      for (const c of b.children) {
        within(c.range, b.range, c.kind);
        checkInline(src, c.content, c.range, c.kind);
      }
    }
    if ('content' in el) checkInline(src, el.content, el.range, el.kind);
    if (el.kind === 'sceneHeading') {
      for (const p of [el.parts.prefix, ...el.parts.segments, ...el.parts.separators]) {
        if (p) within(p.range, el.range, 'heading part');
      }
      if (el.sceneNumber) within(el.sceneNumber.range, el.range, 'scene number');
    }
  }
  let hlEnd = -1;
  for (const h of highlights(s)) {
    checkRange(src, h.range, `highlight ${h.kind}`);
    if (h.range.start.line !== h.range.end.line) throw new Error(`highlight ${h.kind} spans lines`);
    if (h.range.start.offset < hlEnd) throw new Error(`highlight ${h.kind} overlaps`);
    if (h.range.end.offset <= h.range.start.offset) throw new Error(`empty highlight ${h.kind}`);
    hlEnd = h.range.end.offset;
  }
}

describe('robustness', () => {
  it.each([20261107, 1, 42])('never throws and keeps every range consistent (seed %i, 2000 documents)', (seed) => {
    const next = rng(seed);
    for (let i = 0; i < 2000; i++) {
      const src = randomDoc(next);
      let s: Script;
      try {
        s = parse(src);
        checkScript(src, s);
      } catch (e) {
        throw new Error(`document #${i} ${JSON.stringify(src)}: ${(e as Error).message}`);
      }
    }
    expect(true).toBe(true);
  });
});
