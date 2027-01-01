/**
 * Just enough TrueType to embed a font in a PDF: character to glyph lookup, the
 * metrics a PDF font descriptor needs, and subsetting.
 *
 * Subsetting keeps every glyph number (so no renumbering can go wrong) and empties
 * the outlines of the glyphs that are not used. Only the tables a PDF viewer needs
 * for a CIDFontType2 font are kept (PDF 1.7, 9.9: head, hhea, loca, maxp, cvt,
 * prep, glyf, hmtx, fpgm).
 */

export interface FontMetrics {
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly bbox: readonly [number, number, number, number];
  readonly capHeight: number;
  readonly italicAngle: number;
  readonly underlinePosition: number;
  readonly underlineThickness: number;
  readonly bold: boolean;
  readonly italic: boolean;
  /** PostScript name, from the name table. */
  readonly postScriptName: string;
}

interface Table {
  readonly offset: number;
  readonly length: number;
}

const KEPT_TABLES = ['cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'prep'];

export class TrueTypeFont {
  readonly metrics: FontMetrics;
  readonly numGlyphs: number;
  private readonly view: DataView;
  private readonly tables = new Map<string, Table>();
  private readonly cmap = new Map<number, number>();
  private characters: Map<number, number> | undefined;
  private readonly glyphOffsets: number[] = [];

  private readonly data: Uint8Array;

  /** `directory`: where the font's table directory starts (not 0 for a font inside a collection, .ttc). */
  constructor(file: Uint8Array, directory = 0) {
    // A copy of our own: what the caller gives may be a Node Buffer (as VS Code reads files), whose
    // slice() shares its bytes, inside a larger ArrayBuffer. The caller's bytes are never changed.
    const data = (this.data = new Uint8Array(file));
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const v = this.view;
    const version = v.getUint32(directory);
    if (version !== 0x00010000 && version !== 0x74727565) throw new Error('not a TrueType font');
    const count = v.getUint16(directory + 4);
    for (let i = 0; i < count; i++) {
      const rec = directory + 12 + 16 * i;
      this.tables.set(this.tag(rec), { offset: v.getUint32(rec + 8), length: v.getUint32(rec + 12) });
    }
    for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'loca', 'glyf']) if (!this.tables.has(t)) throw new Error(`font without ${t} table`);
    const head = this.table('head').offset;
    const unitsPerEm = v.getUint16(head + 18);
    const bbox: [number, number, number, number] = [v.getInt16(head + 36), v.getInt16(head + 38), v.getInt16(head + 40), v.getInt16(head + 42)];
    const macStyle = v.getUint16(head + 44);
    const longLoca = v.getInt16(head + 50) === 1;
    this.numGlyphs = v.getUint16(this.table('maxp').offset + 4);
    const hhea = this.table('hhea').offset;
    const ascender = v.getInt16(hhea + 4);
    const descender = v.getInt16(hhea + 6);

    const loca = this.table('loca').offset;
    for (let g = 0; g <= this.numGlyphs; g++) this.glyphOffsets.push(longLoca ? v.getUint32(loca + 4 * g) : v.getUint16(loca + 2 * g) * 2);

    let italicAngle = 0;
    let underlinePosition = Math.round(-0.1 * unitsPerEm);
    let underlineThickness = Math.round(0.05 * unitsPerEm);
    const post = this.tables.get('post');
    if (post) {
      italicAngle = v.getInt32(post.offset + 4) / 65536;
      underlinePosition = v.getInt16(post.offset + 8);
      underlineThickness = v.getInt16(post.offset + 10);
    }
    let capHeight = Math.round(ascender * 0.7);
    const os2 = this.tables.get('OS/2');
    if (os2 && v.getUint16(os2.offset) >= 2 && os2.length >= 90) capHeight = v.getInt16(os2.offset + 88);

    if (this.tables.has('cmap')) this.readCmap(); // a subset has none: PDF maps codes to glyphs itself
    this.metrics = {
      unitsPerEm,
      ascender,
      descender,
      bbox,
      capHeight,
      italicAngle,
      underlinePosition,
      underlineThickness,
      bold: (macStyle & 1) !== 0,
      italic: (macStyle & 2) !== 0,
      postScriptName: this.readPostScriptName() ?? 'Font',
    };
  }

  /** Glyph for a code point, or 0 (the "missing glyph") when the font has none. */
  glyphFor(codePoint: number): number {
    return this.cmap.get(codePoint) ?? 0;
  }

  /** The character a glyph is for: the lowest code point the font gives it to, if any. */
  characterOf(glyph: number): number | undefined {
    if (!this.characters) {
      this.characters = new Map();
      for (const [codePoint, g] of this.cmap) {
        const known = this.characters.get(g);
        if (known === undefined || codePoint < known) this.characters.set(g, codePoint);
      }
    }
    return this.characters.get(glyph);
  }

  /** The outline data of a glyph (empty for a blank or removed glyph). */
  glyphData(glyph: number): Uint8Array {
    const start = this.glyphOffsets[glyph] ?? 0;
    const end = this.glyphOffsets[glyph + 1] ?? start;
    const glyf = this.table('glyf').offset;
    return this.data.subarray(glyf + start, glyf + Math.max(start, end));
  }

  /** Advance width of a glyph, in font units. */
  advance(glyph: number): number {
    const v = this.view;
    const hmtx = this.table('hmtx').offset;
    const count = v.getUint16(this.table('hhea').offset + 34);
    return v.getUint16(hmtx + 4 * Math.min(glyph, count - 1));
  }

  /**
   * A font file with only the outlines of `glyphs` (plus the missing glyph and the
   * parts of composite glyphs), every glyph number unchanged.
   */
  subset(glyphs: Iterable<number>): Uint8Array {
    const keep = new Set<number>([0]);
    const queue = [...glyphs];
    while (queue.length) {
      const g = queue.pop()!;
      if (g < 0 || g >= this.numGlyphs || keep.has(g)) continue;
      keep.add(g);
      queue.push(...this.components(g));
    }

    // glyf and loca (long format): used glyphs copied, 4-byte aligned; others empty.
    const glyfParts: Uint8Array[] = [];
    const loca = new Uint8Array(4 * (this.numGlyphs + 1));
    const locaView = new DataView(loca.buffer);
    let pos = 0;
    const glyfStart = this.table('glyf').offset;
    for (let g = 0; g < this.numGlyphs; g++) {
      locaView.setUint32(4 * g, pos);
      const start = this.glyphOffsets[g] ?? 0;
      const end = this.glyphOffsets[g + 1] ?? start;
      if (!keep.has(g) || end <= start) continue;
      const bytes = this.data.subarray(glyfStart + start, glyfStart + end);
      const padded = new Uint8Array((bytes.length + 3) & ~3);
      padded.set(bytes);
      glyfParts.push(padded);
      pos += padded.length;
    }
    locaView.setUint32(4 * this.numGlyphs, pos);
    const glyf = concat(glyfParts);

    const head = this.data.slice(this.table('head').offset, this.table('head').offset + 54);
    const headView = new DataView(head.buffer, head.byteOffset, head.byteLength);
    headView.setUint32(8, 0); // checkSumAdjustment, set below
    headView.setInt16(50, 1); // long loca

    const tables = new Map<string, Uint8Array>();
    for (const tag of KEPT_TABLES) {
      if (tag === 'glyf') tables.set(tag, glyf);
      else if (tag === 'loca') tables.set(tag, loca);
      else if (tag === 'head') tables.set(tag, head);
      else {
        const t = this.tables.get(tag);
        if (t) tables.set(tag, this.data.slice(t.offset, t.offset + t.length));
      }
    }
    const font = buildFont(tables);
    // checkSumAdjustment makes the whole file sum to 0xB1B0AFBA.
    const headOffset = new DataView(font.buffer).getUint32(12 + 16 * [...tables.keys()].sort().indexOf('head') + 8);
    new DataView(font.buffer).setUint32(headOffset + 8, (0xb1b0afba - checksum(font)) >>> 0);
    return font;
  }

  /** Glyphs a composite glyph is made of (none for a simple glyph). */
  private components(glyph: number): number[] {
    const start = this.glyphOffsets[glyph] ?? 0;
    const end = this.glyphOffsets[glyph + 1] ?? start;
    if (end - start < 10) return [];
    const v = this.view;
    let p = this.table('glyf').offset + start;
    if (v.getInt16(p) >= 0) return [];
    p += 10;
    const out: number[] = [];
    for (;;) {
      const flags = v.getUint16(p);
      out.push(v.getUint16(p + 2));
      p += 4 + (flags & 0x0001 ? 4 : 2);
      if (flags & 0x0008) p += 2;
      else if (flags & 0x0040) p += 4;
      else if (flags & 0x0080) p += 8;
      if (!(flags & 0x0020)) return out;
    }
  }

  private table(tag: string): Table {
    const t = this.tables.get(tag);
    if (!t) throw new Error(`font without ${tag} table`);
    return t;
  }

  private tag(offset: number): string {
    return String.fromCharCode(this.data[offset]!, this.data[offset + 1]!, this.data[offset + 2]!, this.data[offset + 3]!);
  }

  /** Reads the Unicode cmap subtables (formats 4 and 12). */
  private readCmap(): void {
    const v = this.view;
    const base = this.table('cmap').offset;
    const count = v.getUint16(base + 2);
    const subtables: { prio: number; offset: number }[] = [];
    for (let i = 0; i < count; i++) {
      const platform = v.getUint16(base + 4 + 8 * i);
      const encoding = v.getUint16(base + 6 + 8 * i);
      const offset = base + v.getUint32(base + 8 + 8 * i);
      const format = v.getUint16(offset);
      const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
      if (unicode && (format === 4 || format === 12)) subtables.push({ prio: format === 12 ? 0 : 1, offset });
    }
    // Lower priority first, so the best subtable (format 12) is read last and wins.
    for (const { offset } of subtables.sort((a, b) => b.prio - a.prio)) {
      if (v.getUint16(offset) === 4) this.readFormat4(offset);
      else this.readFormat12(offset);
    }
  }

  private readFormat4(o: number): void {
    const v = this.view;
    const segX2 = v.getUint16(o + 6);
    const ends = o + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = v.getUint16(ends + 2 * s);
      const start = v.getUint16(starts + 2 * s);
      const delta = v.getInt16(deltas + 2 * s);
      const rangeOffset = v.getUint16(ranges + 2 * s);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g: number;
        if (rangeOffset === 0) g = (c + delta) & 0xffff;
        else {
          const at = ranges + 2 * s + rangeOffset + 2 * (c - start);
          g = v.getUint16(at);
          if (g !== 0) g = (g + delta) & 0xffff;
        }
        if (g !== 0) this.cmap.set(c, g);
      }
    }
  }

  private readFormat12(o: number): void {
    const v = this.view;
    const groups = v.getUint32(o + 12);
    for (let i = 0; i < groups; i++) {
      const p = o + 16 + 12 * i;
      const start = v.getUint32(p);
      const end = v.getUint32(p + 4);
      const glyph = v.getUint32(p + 8);
      for (let c = start; c <= end; c++) this.cmap.set(c, glyph + (c - start));
    }
  }

  private readPostScriptName(): string | null {
    const t = this.tables.get('name');
    if (!t) return null;
    const v = this.view;
    const count = v.getUint16(t.offset + 2);
    const strings = t.offset + v.getUint16(t.offset + 4);
    for (let i = 0; i < count; i++) {
      const r = t.offset + 6 + 12 * i;
      const platform = v.getUint16(r);
      if (v.getUint16(r + 6) !== 6) continue;
      const length = v.getUint16(r + 8);
      const offset = strings + v.getUint16(r + 10);
      let s = '';
      if (platform === 3 || platform === 0) for (let k = 0; k + 1 < length; k += 2) s += String.fromCharCode(v.getUint16(offset + k));
      else for (let k = 0; k < length; k++) s += String.fromCharCode(this.data[offset + k]!);
      const clean = s.replace(/[^\x21-\x7e]/g, '').replace(/[()<>[\]{}/%#]/g, '');
      if (clean) return clean;
    }
    return null;
  }
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/** Sum of the big-endian 32-bit words (the data is read as if padded with zeros). */
function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum = (sum + (((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

/** Writes an sfnt file: table directory sorted by tag, each table 4-byte aligned. */
function buildFont(tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  let size = 12 + 16 * n;
  for (const t of tags) size += (tables.get(t)!.length + 3) & ~3;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x00010000);
  v.setUint16(4, n);
  v.setUint16(6, pow * 16);
  v.setUint16(8, Math.log2(pow));
  v.setUint16(10, n * 16 - pow * 16);
  let offset = 12 + 16 * n;
  tags.forEach((tag, i) => {
    const data = tables.get(tag)!;
    const rec = 12 + 16 * i;
    for (let k = 0; k < 4; k++) out[rec + k] = tag.charCodeAt(k);
    v.setUint32(rec + 4, checksum(data));
    v.setUint32(rec + 8, offset);
    v.setUint32(rec + 12, data.length);
    out.set(data, offset);
    offset += (data.length + 3) & ~3;
  });
  return out;
}
