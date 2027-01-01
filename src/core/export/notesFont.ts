/**
 * A font that holds the four musical notes and nothing else, for the preview and the HTML
 * export. Courier Prime has no musical note, and a browser would take one from whatever font
 * the reader's computer offers: another shape on each computer, of another width. This font is
 * made here, from the shapes the PDF draws (`noteShapes`): the same note everywhere, one column
 * wide, and plain text in the page, so that it is copied and found like any other character.
 *
 * It is a TrueType font with the tables a browser asks for. Its measurements are those of
 * Courier Prime (units per em, advance, ascent and descent), so that a line with a note in it
 * is as tall and as wide as any other.
 *
 * Pure: the bytes are the same on every run.
 */

import { HEAD_TILT, MUSICAL_NOTES, noteShapes, type NoteShape } from '../notes';

/** The family name, for `font-family`. */
export const NOTES_FONT_FAMILY = 'Fountain Notes';

/** Courier Prime: units per em, the advance of every glyph, and its vertical measurements. */
const UNITS = 2048;
const ADVANCE = 1228;
const ASCENT = 1600;
const DESCENT = -700;
const WIN_ASCENT = 1900;
const WIN_DESCENT = 800;
const UNDERLINE_POSITION = -185;
const UNDERLINE_THICKNESS = 130;

/** The shapes are in points for text of 12 points. */
const SCALE = UNITS / 12;

interface Point {
  readonly x: number;
  readonly y: number;
  /** On the outline, or a control point of a quadratic curve between its neighbours. */
  readonly on: boolean;
}

/** A closed outline, as TrueType wants it: quadratic curves, clockwise. */
type Contour = Point[];

/** The ellipse of a note head: eight arcs of a circle, squeezed, tilted and moved. */
function headContour(cx: number, cy: number, rx: number, ry: number): Contour {
  const tilt = (HEAD_TILT * Math.PI) / 180;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const at = (angle: number, radius: number, on: boolean): Point => {
    const x = rx * radius * Math.cos(angle);
    const y = ry * radius * Math.sin(angle);
    return { x: cx + x * cos - y * sin, y: cy + x * sin + y * cos, on };
  };
  const out: Contour = [];
  const step = Math.PI / 4;
  // The control point of an arc stands where the tangents at its two ends meet.
  const control = 1 / Math.cos(step / 2);
  for (let k = 0; k < 8; k++) out.push(at(-k * step, 1, true), at(-(k + 0.5) * step, control, false));
  return out;
}

type Pair = readonly [number, number];

const mid = (a: Pair, b: Pair, t: number): Pair => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A cubic curve as quadratic ones: cut in `pieces`, each replaced by the quadratic curve nearest to it. */
function quadratics(p0: Pair, c1: Pair, c2: Pair, p3: Pair, pieces: number): Point[] {
  const out: Point[] = [];
  let [a, b, c, d] = [p0, c1, c2, p3];
  for (let k = 0; k < pieces; k++) {
    // The first of the pieces left: the curve up to t (de Casteljau), and the rest after it.
    const t = 1 / (pieces - k);
    const ab = mid(a, b, t);
    const bc = mid(b, c, t);
    const cd = mid(c, d, t);
    const abc = mid(ab, bc, t);
    const bcd = mid(bc, cd, t);
    const end = mid(abc, bcd, t);
    out.push({ x: (3 * (ab[0] + abc[0]) - a[0] - end[0]) / 4, y: (3 * (ab[1] + abc[1]) - a[1] - end[1]) / 4, on: false }, { x: end[0], y: end[1], on: true });
    [a, b, c, d] = [end, bcd, cd, d];
  }
  return out;
}

function contourOf(shape: NoteShape): Contour {
  switch (shape.kind) {
    case 'head':
      return headContour(shape.cx, shape.cy, shape.rx, shape.ry);
    case 'rect':
      return [
        { x: shape.x, y: shape.y, on: true },
        { x: shape.x, y: shape.y + shape.h, on: true },
        { x: shape.x + shape.w, y: shape.y + shape.h, on: true },
        { x: shape.x + shape.w, y: shape.y, on: true },
      ];
    case 'polygon':
      return shape.points.map(([x, y]) => ({ x, y, on: true }));
    case 'curves': {
      const out: Contour = [{ x: shape.start[0], y: shape.start[1], on: true }];
      let from: Pair = shape.start;
      for (const c of shape.curves) {
        out.push(...quadratics(from, [c[0], c[1]], [c[2], c[3]], [c[4], c[5]], 4));
        from = [c[4], c[5]];
      }
      return out;
    }
  }
}

/** In font units, and clockwise: outlines that overlap are then filled as one shape. */
function finished(contour: Contour): Contour {
  const points = contour.map((p) => ({ x: Math.round(p.x * SCALE), y: Math.round(p.y * SCALE), on: p.on }));
  let area = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    area += p.x * q.y - q.x * p.y;
  });
  return area > 0 ? points.reverse() : points;
}

class Bytes {
  private readonly out: number[] = [];

  get length(): number {
    return this.out.length;
  }

  u8(v: number): this {
    this.out.push(v & 0xff);
    return this;
  }

  u16(v: number): this {
    return this.u8(v >> 8).u8(v);
  }

  i16(v: number): this {
    return this.u16(v < 0 ? v + 0x10000 : v);
  }

  u32(v: number): this {
    return this.u16(Math.floor(v / 0x10000)).u16(v % 0x10000);
  }

  text(s: string): this {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));
    return this;
  }

  zeros(n: number): this {
    for (let i = 0; i < n; i++) this.u8(0);
    return this;
  }

  /** Zeros up to a multiple of four bytes, as every table must end. */
  pad(): this {
    return this.zeros((4 - (this.out.length % 4)) % 4);
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

interface Glyph {
  readonly bytes: Uint8Array;
  readonly points: number;
  readonly contours: number;
  readonly box: readonly [number, number, number, number];
}

const EMPTY: Glyph = { bytes: new Uint8Array(0), points: 0, contours: 0, box: [0, 0, 0, 0] };

/** A glyph of the `glyf` table: its box, where each outline ends, then flags and coordinates. */
function glyph(contours: readonly Contour[]): Glyph {
  const points = contours.flat();
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  const b = new Bytes().i16(contours.length);
  for (const v of box) b.i16(v);
  let end = -1;
  for (const c of contours) b.u16((end += c.length));
  b.u16(0); // no instructions
  // One flag a point (on the outline or not), and every coordinate as a 16-bit step from the point before.
  for (const p of points) b.u8(p.on ? 1 : 0);
  let last = 0;
  for (const p of points) {
    b.i16(p.x - last);
    last = p.x;
  }
  last = 0;
  for (const p of points) {
    b.i16(p.y - last);
    last = p.y;
  }
  return { bytes: b.pad().bytes(), points: points.length, contours: contours.length, box };
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    sum = (sum + (bytes[i]! * 0x1000000 + ((bytes[i + 1] ?? 0) << 16) + ((bytes[i + 2] ?? 0) << 8) + (bytes[i + 3] ?? 0))) % 0x100000000;
  }
  return sum;
}

let made: Uint8Array | undefined;

/** The font file (TrueType). A new copy on each call: the caller may keep or change it. */
export function notesFont(): Uint8Array {
  return (made ??= build()).slice();
}

function build(): Uint8Array {
  const chars = [...MUSICAL_NOTES].map((c) => c.charCodeAt(0)).sort((a, b) => a - b);
  const first = chars[0]!;
  const last = chars[chars.length - 1]!;
  // The notes follow one another in Unicode: one stretch of the character map holds them all.
  if (last - first !== chars.length - 1) throw new Error('musical notes are expected to be consecutive characters');
  // Glyph 0 is the glyph of a missing character, empty here; the notes follow in the order of their characters.
  const glyphs: Glyph[] = [EMPTY, ...chars.map((c) => glyph(noteShapes(String.fromCharCode(c)).map((s) => finished(contourOf(s)))))];
  const drawn = glyphs.slice(1);
  const box = [
    Math.min(...drawn.map((g) => g.box[0])),
    Math.min(...drawn.map((g) => g.box[1])),
    Math.max(...drawn.map((g) => g.box[2])),
    Math.max(...drawn.map((g) => g.box[3])),
  ] as const;

  const glyf = new Bytes();
  const loca = new Bytes();
  for (const g of glyphs) {
    loca.u16(glyf.length / 2);
    for (const v of g.bytes) glyf.u8(v);
  }
  loca.u16(glyf.length / 2);

  const head = new Bytes()
    .u32(0x00010000) // version
    .u32(0x00010000) // font revision 1.0
    .u32(0) // checksum adjustment, set at the end
    .u32(0x5f0f3cf5) // magic number
    .u16(0x0003) // baseline at y = 0, left side bearing at x = 0
    .u16(UNITS)
    .u32(0)
    .u32(0) // created: no date, so that the file is the same on every run
    .u32(0)
    .u32(0); // modified
  for (const v of box) head.i16(v);
  head
    .u16(0) // style: regular
    .u16(8) // smallest readable size, in pixels
    .i16(2) // direction hint
    .i16(0) // short offsets in loca
    .i16(0);

  const hhea = new Bytes()
    .u32(0x00010000)
    .i16(ASCENT)
    .i16(DESCENT)
    .i16(0) // line gap
    .u16(ADVANCE)
    .i16(Math.min(...drawn.map((g) => g.box[0]))) // smallest left side bearing
    .i16(Math.min(...drawn.map((g) => ADVANCE - g.box[2]))) // smallest right side bearing
    .i16(box[2]) // furthest right a glyph goes
    .i16(1) // upright caret
    .i16(0)
    .i16(0)
    .zeros(8)
    .i16(0)
    .u16(glyphs.length); // a width for every glyph

  const hmtx = new Bytes();
  for (const g of glyphs) hmtx.u16(ADVANCE).i16(g.box[0]);

  const maxp = new Bytes()
    .u32(0x00010000)
    .u16(glyphs.length)
    .u16(Math.max(...glyphs.map((g) => g.points)))
    .u16(Math.max(...glyphs.map((g) => g.contours)))
    .u16(0)
    .u16(0) // no composite glyph
    .u16(1) // zones
    .zeros(2 * 8); // no instructions

  const os2 = new Bytes()
    .u16(4) // version
    .i16(ADVANCE) // average width
    .u16(400) // weight: regular
    .u16(5) // width: normal
    .u16(0) // may be embedded
    .i16(Math.round(UNITS * 0.65))
    .i16(Math.round(UNITS * 0.6)) // subscript size
    .i16(0)
    .i16(Math.round(UNITS * 0.075)) // subscript offset
    .i16(Math.round(UNITS * 0.65))
    .i16(Math.round(UNITS * 0.6)) // superscript size
    .i16(0)
    .i16(Math.round(UNITS * 0.35)) // superscript offset
    .i16(UNDERLINE_THICKNESS) // strikeout size
    .i16(Math.round(UNITS * 0.25)) // strikeout position
    .i16(0) // family class
    .zeros(3)
    .u8(9) // panose: every character of one width
    .zeros(6)
    .u32(0)
    .u32(0x00004000) // Unicode range: miscellaneous symbols (bit 46)
    .u32(0)
    .u32(0)
    .text('    ') // vendor
    .u16(0x00c0) // regular; line height from the typographic measurements
    .u16(first)
    .u16(last)
    .i16(ASCENT)
    .i16(DESCENT)
    .i16(0)
    .u16(WIN_ASCENT)
    .u16(WIN_DESCENT)
    .u32(0)
    .u32(0) // code pages
    .i16(0) // x height
    .i16(box[3]) // capital height
    .u16(0)
    .u16(0x20) // default and break characters
    .u16(1); // longest context

  // Character map (format 4): the notes, then the stretch that ends every such map.
  const segments = [
    { start: first, end: last, delta: (1 - first + 0x10000) % 0x10000 },
    { start: 0xffff, end: 0xffff, delta: 1 },
  ];
  const sub = new Bytes()
    .u16(4)
    .u16(16 + 8 * segments.length)
    .u16(0)
    .u16(2 * segments.length)
    .u16(4) // search range: 2 x the largest power of two not above the number of stretches (2)
    .u16(1)
    .u16(2 * segments.length - 4);
  for (const s of segments) sub.u16(s.end);
  sub.u16(0);
  for (const s of segments) sub.u16(s.start);
  for (const s of segments) sub.u16(s.delta);
  for (let i = 0; i < segments.length; i++) sub.u16(0);
  const cmap = new Bytes().u16(0).u16(2).u16(0).u16(3).u32(20).u16(3).u16(1).u32(20);
  for (const v of sub.bytes()) cmap.u8(v);

  const names: [number, string][] = [
    [1, NOTES_FONT_FAMILY],
    [2, 'Regular'],
    [3, `${NOTES_FONT_FAMILY} 1.0`],
    [4, NOTES_FONT_FAMILY],
    [5, 'Version 1.0'],
    [6, NOTES_FONT_FAMILY.replace(/ /g, '')],
  ];
  const strings = new Bytes();
  const name = new Bytes().u16(0).u16(names.length).u16(6 + 12 * names.length);
  for (const [id, value] of names) {
    name.u16(3).u16(1).u16(0x0409).u16(id).u16(2 * value.length).u16(strings.length);
    for (let i = 0; i < value.length; i++) strings.u16(value.charCodeAt(i));
  }
  for (const v of strings.bytes()) name.u8(v);

  const post = new Bytes()
    .u32(0x00030000) // no glyph names
    .u32(0) // upright
    .i16(UNDERLINE_POSITION)
    .i16(UNDERLINE_THICKNESS)
    .u32(1) // every character of one width
    .zeros(16);

  // Tables in the order of their names, as the directory lists them, each with its own length
  // and then filled with zeros up to a multiple of four bytes.
  const tables = Object.entries({ 'OS/2': os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post }).map(([tag, table]) => {
    const length = table.length;
    return { tag, length, bytes: table.pad().bytes() };
  });
  let power = 1;
  let log = 0;
  while (power * 2 <= tables.length) {
    power *= 2;
    log++;
  }
  const file = new Bytes()
    .u32(0x00010000)
    .u16(tables.length)
    .u16(16 * power)
    .u16(log)
    .u16(16 * (tables.length - power));
  let offset = 12 + 16 * tables.length;
  let headOffset = 0;
  for (const { tag, length, bytes } of tables) {
    if (tag === 'head') headOffset = offset;
    file.text(tag).u32(checksum(bytes)).u32(offset).u32(length);
    offset += bytes.length;
  }
  for (const { bytes } of tables) for (const v of bytes) file.u8(v);
  const out = file.bytes();
  // The checksum of the whole file, written in the head table (which counted it as zero).
  const adjustment = (0xb1b0afba - checksum(out) + 0x100000000) % 0x100000000;
  new DataView(out.buffer).setUint32(headOffset + 8, adjustment);
  return out;
}
