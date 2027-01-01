/**
 * The faces a font file holds, with their names: to find, among the fonts installed, the one
 * a writer named. Reads only the table directory and the name table; a collection (.ttc)
 * holds several faces.
 */

export interface FontFace {
  /** Where the face's table directory starts in the file. */
  readonly directory: number;
  /** Family and style as programs list them ("Arial", "Bold Italic"). */
  readonly family: string;
  readonly style: string;
  /** TrueType outlines: the PDF export can embed it. PostScript outlines (CFF): it cannot yet. */
  readonly trueType: boolean;
}

const tag = (v: DataView, at: number): string => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

function face(v: DataView, directory: number): FontFace | null {
  if (directory + 12 > v.byteLength) return null;
  const version = v.getUint32(directory);
  const trueType = version === 0x00010000 || version === 0x74727565;
  if (!trueType && version !== 0x4f54544f /* OTTO */) return null;
  const count = v.getUint16(directory + 4);
  let name: { offset: number; length: number } | null = null;
  let hasGlyf = false;
  for (let i = 0; i < count; i++) {
    const rec = directory + 12 + 16 * i;
    if (rec + 16 > v.byteLength) return null;
    const t = tag(v, rec);
    if (t === 'name') name = { offset: v.getUint32(rec + 8), length: v.getUint32(rec + 12) };
    if (t === 'glyf') hasGlyf = true;
  }
  if (!name || name.offset + 6 > v.byteLength) return null;
  const records = v.getUint16(name.offset + 2);
  const strings = name.offset + v.getUint16(name.offset + 4);
  // Name ids: 1 family, 2 style, 16 and 17 the same for families with more than four styles.
  const found = new Map<number, { text: string; rank: number }>();
  for (let i = 0; i < records; i++) {
    const r = name.offset + 6 + 12 * i;
    if (r + 12 > v.byteLength) break;
    const platform = v.getUint16(r);
    const encoding = v.getUint16(r + 2);
    const language = v.getUint16(r + 4);
    const id = v.getUint16(r + 6);
    if (id !== 1 && id !== 2 && id !== 16 && id !== 17) continue;
    const length = v.getUint16(r + 8);
    const at = strings + v.getUint16(r + 10);
    if (at + length > v.byteLength) continue;
    let text = '';
    let rank: number;
    if (platform === 3 || platform === 0) {
      for (let k = 0; k + 1 < length; k += 2) text += String.fromCharCode(v.getUint16(at + k));
      rank = platform === 3 && language === 0x409 ? 0 : 1;
    } else if (platform === 1 && encoding === 0) {
      for (let k = 0; k < length; k++) text += String.fromCharCode(v.getUint8(at + k));
      rank = language === 0 ? 2 : 3;
    } else continue;
    const known = found.get(id);
    if (!known || rank < known.rank) found.set(id, { text, rank });
  }
  const family = found.get(16)?.text ?? found.get(1)?.text;
  if (!family) return null;
  return { directory, family, style: found.get(17)?.text ?? found.get(2)?.text ?? 'Regular', trueType: trueType && hasGlyf };
}

/** The faces of a font file (one, or those of a collection); none when it is not a font. */
export function fontFaces(data: Uint8Array): FontFace[] {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 12) return [];
  if (tag(v, 0) === 'ttcf') {
    const n = v.getUint32(8);
    const out: FontFace[] = [];
    for (let i = 0; i < n && 12 + 4 * i + 4 <= data.length; i++) {
      const f = face(v, v.getUint32(12 + 4 * i));
      if (f) out.push(f);
    }
    return out;
  }
  const f = face(v, 0);
  return f ? [f] : [];
}

/** How the style of a face says it is bold and italic ("Bold Italic", "Gras italique", "Oblique"). */
export function faceStyle(style: string): { bold: boolean; italic: boolean } {
  const s = style.toLowerCase();
  return { bold: /\bbold\b|\bgras\b|\bblack\b|\bheavy\b/.test(s) && !/semi|demi|light/.test(s), italic: /italic|oblique|italique/.test(s) };
}

const normal = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '');

/** Two spellings of the same family: case, spaces and hyphens aside. */
export const sameFamily = (a: string, b: string): boolean => normal(a) === normal(b);

/**
 * The best face for a family and a style among those given: same family (case and spaces
 * aside), then the style asked for, a plain style ("Regular", "Bold") before a special one
 * ("Bold Condensed"). Null when the family is not there.
 */
export function bestFace<T extends FontFace>(faces: readonly T[], family: string, bold: boolean, italic: boolean): T | null {
  const wanted = normal(family);
  let best: T | null = null;
  let bestScore = -1;
  for (const f of faces) {
    if (normal(f.family) !== wanted) continue;
    const s = faceStyle(f.style);
    const plain = /^(regular|normal|roman|book|bold|italic|bold italic|oblique|bold oblique|gras|italique|gras italique)$/i.test(f.style.trim());
    const score = (s.bold === bold ? 4 : 0) + (s.italic === italic ? 2 : 0) + (plain ? 1 : 0);
    if (score > bestScore) {
      best = f;
      bestScore = score;
    }
  }
  return best;
}

/** A family as a list of fonts offers it. */
export interface FontFamily {
  readonly family: string;
  /** Has TrueType outlines, which the PDF can hold. Without them the title prints in Courier Prime. */
  readonly usable: boolean;
  /** The styles it comes in, by `styleKey`. */
  readonly styles: readonly string[];
}

/** "", "b", "i" or "bi". */
export const styleKey = (bold: boolean, italic: boolean): string => (bold ? 'b' : '') + (italic ? 'i' : '');

/**
 * The families of the faces, each once, in alphabetical order. Those the system hides (their
 * name starts with a full stop) are left out.
 */
export function fontFamilies(faces: readonly FontFace[]): FontFamily[] {
  const groups = new Map<string, FontFace[]>();
  for (const f of faces) {
    if (!f.family.trim() || f.family.startsWith('.')) continue;
    const key = normal(f.family);
    const group = groups.get(key);
    if (group) group.push(f);
    else groups.set(key, [f]);
  }
  const out = [...groups.values()].map((group): FontFamily => {
    const trueType = group.filter((f) => f.trueType);
    const known = trueType.length ? trueType : group;
    const styles = new Set(known.map((f) => faceStyle(f.style)).map((s) => styleKey(s.bold, s.italic)));
    return { family: known[0]!.family.trim(), usable: trueType.length > 0, styles: ['', 'b', 'i', 'bi'].filter((k) => styles.has(k)) };
  });
  return out.sort((a, b) => a.family.localeCompare(b.family, 'en', { sensitivity: 'base' }));
}
