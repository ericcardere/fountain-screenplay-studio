/**
 * The font of the musical notes (preview and HTML export): made here from the shapes the PDF
 * draws, with the measurements of Courier Prime.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MUSICAL_NOTES } from '../../../src/core';
import { noteShapes } from '../../../src/core/notes';
import { NOTES_FONT_FAMILY, notesFont } from '../../../src/core/export/notesFont';
import { TrueTypeFont } from '../../../src/core/export/pdf/truetype';

const FONT = notesFont();
const view = new DataView(FONT.buffer, FONT.byteOffset, FONT.byteLength);
const COURIER = new Uint8Array(readFileSync('media/fonts/CourierPrime-Regular.ttf'));

interface Table {
  readonly tag: string;
  readonly checksum: number;
  readonly offset: number;
  readonly length: number;
}

function tables(): Table[] {
  return Array.from({ length: view.getUint16(4) }, (_, i) => {
    const rec = 12 + 16 * i;
    return { tag: String.fromCharCode(...FONT.subarray(rec, rec + 4)), checksum: view.getUint32(rec + 4), offset: view.getUint32(rec + 8), length: view.getUint32(rec + 12) };
  });
}

const table = (tag: string): Table => tables().find((t) => t.tag === tag)!;

/** The sum of the 32-bit words of a stretch of the file, as the format counts it. */
function sum(from: number, length: number, skip = -1): number {
  let total = 0;
  for (let i = from; i < from + length; i += 4) {
    if (i === skip) continue;
    let word = 0;
    for (let k = 0; k < 4; k++) word = word * 256 + (i + k < from + length ? FONT[i + k]! : 0);
    total = (total + word) % 0x100000000;
  }
  return total;
}

/** The outlines of a glyph: its points, outline by outline. */
function outlines(glyph: number): { x: number; y: number; on: boolean }[][] {
  const loca = table('loca').offset;
  const start = table('glyf').offset + 2 * view.getUint16(loca + 2 * glyph);
  const end = table('glyf').offset + 2 * view.getUint16(loca + 2 * glyph + 2);
  if (end === start) return [];
  const count = view.getInt16(start);
  const ends = Array.from({ length: count }, (_, i) => view.getUint16(start + 10 + 2 * i));
  const points = ends[count - 1]! + 1;
  let at = start + 10 + 2 * count;
  expect(view.getUint16(at)).toBe(0); // no instructions
  at += 2;
  const flags = Array.from(FONT.subarray(at, at + points));
  at += points;
  const steps = (): number[] => Array.from({ length: points }, () => ((at += 2), view.getInt16(at - 2)));
  let x = 0;
  const xs = steps().map((d) => (x += d));
  let y = 0;
  const ys = steps().map((d) => (y += d));
  expect(at).toBeLessThanOrEqual(end);
  const all = flags.map((f, i) => ({ x: xs[i]!, y: ys[i]!, on: (f & 1) === 1 }));
  expect(flags.every((f) => f === 0 || f === 1)).toBe(true);
  return ends.map((e, i) => all.slice(i === 0 ? 0 : ends[i - 1]! + 1, e + 1));
}

describe('the font of the musical notes', () => {
  it('holds the four notes and nothing else, each as wide as a character of Courier Prime', () => {
    const font = new TrueTypeFont(FONT);
    const courier = new TrueTypeFont(COURIER);
    expect(font.numGlyphs).toBe(5);
    expect([...MUSICAL_NOTES].map((c) => font.glyphFor(c.codePointAt(0)!))).toEqual([1, 2, 3, 4]);
    for (const other of ['A', ' ', String.fromCharCode(0x2668), String.fromCharCode(0x266d)]) expect(font.glyphFor(other.codePointAt(0)!)).toBe(0);
    // A font of another size per em would give lines of another height: the same numbers.
    expect(font.metrics.unitsPerEm).toBe(courier.metrics.unitsPerEm);
    expect(font.metrics.ascender).toBe(courier.metrics.ascender);
    expect(font.metrics.descender).toBe(courier.metrics.descender);
    for (let g = 0; g < 5; g++) expect(font.advance(g)).toBe(courier.advance(courier.glyphFor(0x41)));
    expect(font.metrics.postScriptName).toBe(NOTES_FONT_FAMILY.replace(/ /g, ''));
  });

  it('has the same vertical measurements as Courier Prime in the table browsers read on Windows', () => {
    const courier = new DataView(COURIER.buffer);
    const os2 = (v: DataView, at: number): number[] => [v.getInt16(at + 68), v.getInt16(at + 70), v.getInt16(at + 72), v.getUint16(at + 74), v.getUint16(at + 76), v.getUint16(at + 62) & 0x80];
    let courierOs2 = 0;
    for (let i = 0; i < courier.getUint16(4); i++) if (String.fromCharCode(...COURIER.subarray(12 + 16 * i, 16 + 16 * i)) === 'OS/2') courierOs2 = courier.getUint32(20 + 16 * i);
    expect(os2(view, table('OS/2').offset)).toEqual(os2(courier, courierOs2));
    expect(table('OS/2').length).toBe(96);
  });

  it('is a well-formed file: tables in order, on four-byte limits, with their checksums', () => {
    const list = tables();
    expect(list.map((t) => t.tag)).toEqual(['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);
    let at = 12 + 16 * list.length;
    for (const t of list) {
      expect(t.offset, t.tag).toBe(at);
      expect(t.offset % 4, t.tag).toBe(0);
      at = t.offset + Math.ceil(t.length / 4) * 4;
      // The head table is summed without the checksum of the whole file it holds.
      expect(sum(t.offset, t.length, t.tag === 'head' ? t.offset + 8 : -1), t.tag).toBe(t.checksum);
    }
    expect(at).toBe(FONT.length);
    expect(sum(0, FONT.length)).toBe(0xb1b0afba);
    expect([table('head').length, table('hhea').length, table('maxp').length, table('post').length]).toEqual([54, 36, 32, 32]);
    expect(view.getUint32(table('head').offset + 12)).toBe(0x5f0f3cf5);
  });

  it('is the same file on every run, and the one the preview loads', () => {
    expect(notesFont()).toEqual(FONT);
    // After a change of the shapes or of the font: npm run notes-font
    expect(new Uint8Array(readFileSync('media/fonts/FountainNotes.ttf'))).toEqual(FONT);
    expect(FONT.length).toBeLessThan(2500);
  });

  it('draws each note inside its cell, with the shapes of the PDF, every outline the same way round', () => {
    const font = new TrueTypeFont(FONT);
    const perPoint = font.metrics.unitsPerEm / 12;
    [...MUSICAL_NOTES].forEach((ch, i) => {
      const glyph = outlines(i + 1);
      const shapes = noteShapes(ch);
      expect(glyph.length, ch).toBe(shapes.length);
      glyph.forEach((outline, k) => {
        // Clockwise (a negative area with y upwards): outlines that overlap fill as one shape.
        const area = outline.reduce((a, p, j) => a + p.x * outline[(j + 1) % outline.length]!.y - outline[(j + 1) % outline.length]!.x * p.y, 0);
        expect(area, `${ch} outline ${k}`).toBeLessThan(0);
        for (const p of outline) {
          expect(p.x, ch).toBeGreaterThanOrEqual(0);
          expect(p.x, ch).toBeLessThanOrEqual(font.advance(i + 1));
          expect(p.y, ch).toBeGreaterThanOrEqual(-60);
          expect(p.y, ch).toBeLessThanOrEqual(font.metrics.ascender + 60);
        }
        const shape = shapes[k]!;
        const xs = outline.filter((p) => p.on).map((p) => p.x / perPoint);
        const ys = outline.filter((p) => p.on).map((p) => p.y / perPoint);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const near = (a: number[], b: number[]): void => a.forEach((v, j) => expect(Math.abs(v - b[j]!), `${ch} ${shape.kind} ${j}`).toBeLessThan(0.08));
        if (shape.kind === 'rect') near(box, [shape.x, shape.y, shape.x + shape.w, shape.y + shape.h]);
        if (shape.kind === 'polygon') near(box, [Math.min(...shape.points.map((p) => p[0])), Math.min(...shape.points.map((p) => p[1])), Math.max(...shape.points.map((p) => p[0])), Math.max(...shape.points.map((p) => p[1]))]);
        if (shape.kind === 'head') {
          // The four ends of the tilted ellipse are on the outline, and its middle is the head's.
          near([(box[0]! + box[2]!) / 2, (box[1]! + box[3]!) / 2], [shape.cx, shape.cy]);
          expect(box[2]! - box[0]!).toBeGreaterThan(2 * shape.ry);
          expect(box[2]! - box[0]!).toBeLessThanOrEqual(2 * shape.rx + 0.02);
        }
        if (shape.kind === 'curves') {
          // The flag starts and ends where the PDF's does, and passes by the end of each curve.
          for (const [x, y] of [shape.start, ...shape.curves.map((c) => [c[4], c[5]] as const)]) expect(outline.some((p) => p.on && Math.abs(p.x / perPoint - x) < 0.01 && Math.abs(p.y / perPoint - y) < 0.01), `${ch} flag ${x},${y}`).toBe(true);
        }
      });
    });
    expect(outlines(0)).toEqual([]);
  });
});
