/**
 * Finds, among the fonts installed, the files of the families a script chose for its title
 * (see core/fonts.ts), for the PDF export to embed; and lists the families, for the form of
 * the title page.
 */

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  bestFace,
  faceStyle,
  fontFaces,
  fontFamilies,
  fontVariantKey,
  formatFontSpec,
  parseFontSpec,
  type FontFace,
  type FontFamily,
  type PdfFontFile,
} from '../core';

const FONT_FILE = /\.(ttf|ttc|otf)$/i;
/** Larger files are collections of Asian or emoji fonts: not read when looking by name. */
const LARGEST = 40 * 1024 * 1024;
const DEPTH = 4;

/** Where each system keeps fonts, the user's own first. */
export function fontDirectories(platform = process.platform, env = process.env, home = os.homedir()): string[] {
  if (platform === 'darwin') {
    return [path.join(home, 'Library/Fonts'), '/Library/Fonts', '/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Network/Library/Fonts'];
  }
  if (platform === 'win32') {
    const dirs = [path.join(env['WINDIR'] ?? 'C:\\Windows', 'Fonts')];
    if (env['LOCALAPPDATA']) dirs.unshift(path.join(env['LOCALAPPDATA'], 'Microsoft', 'Windows', 'Fonts'));
    return dirs;
  }
  return [path.join(home, '.local/share/fonts'), path.join(home, '.fonts'), '/usr/local/share/fonts', '/usr/share/fonts'];
}

async function fontFiles(dirs: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (seen.has(dir)) return;
    seen.add(dir);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < DEPTH) await walk(p, depth + 1);
      else if ((e.isFile() || e.isSymbolicLink()) && FONT_FILE.test(e.name)) out.push(p);
    }
  };
  for (const d of dirs) await walk(d, 0);
  return out;
}

const normal = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A file whose name looks like the family's: "Arial Bold.ttf", "arialbd.ttf", "times.ttf" for Times New Roman. */
function namedLike(file: string, family: string): boolean {
  const name = normal(path.basename(file).replace(FONT_FILE, ''));
  const first = normal(family.split(/\s+/)[0] ?? '');
  return name.startsWith(normal(family)) || (first.length >= 3 && name.startsWith(first));
}

interface Located extends FontFace {
  readonly file: string;
}

/** Faces read so far, by file: a font file does not change while the editor runs. */
const facesByFile = new Map<string, Located[]>();

async function facesOf(file: string): Promise<Located[]> {
  const known = facesByFile.get(file);
  if (known) return known;
  let faces: Located[] = [];
  try {
    const stat = await fs.stat(file);
    if (stat.size <= LARGEST) faces = fontFaces(new Uint8Array(await fs.readFile(file))).map((f) => ({ ...f, file }));
  } catch {
    faces = [];
  }
  facesByFile.set(file, faces);
  return faces;
}

/** The face of each of the four styles of a family, when installed with TrueType outlines and that very style. */
function stylesOf(faces: readonly Located[], family: string): Map<string, Located> {
  const out = new Map<string, Located>();
  const trueType = faces.filter((f) => f.trueType);
  for (const bold of [false, true]) {
    for (const italic of [false, true]) {
      const f = bestFace(trueType, family, bold, italic);
      if (!f) continue;
      const s = faceStyle(f.style);
      if (s.bold === bold && s.italic === italic) out.set(fontVariantKey({ family, bold, italic }), f);
    }
  }
  return out;
}

export interface FoundFonts {
  /** For the PDF: the files of the styles found, by `fontVariantKey`. */
  readonly files: Map<string, PdfFontFile>;
  /** Families with no TrueType face installed. */
  readonly notFound: string[];
}

/**
 * The installed files of the families: those whose file name looks like the family first,
 * then, for a family still missing, every font file (smaller than 40 MB).
 */
export async function findFonts(families: readonly string[], dirs = fontDirectories()): Promise<FoundFonts> {
  const files = new Map<string, PdfFontFile>();
  const notFound: string[] = [];
  if (!families.length) return { files, notFound };
  const all = await fontFiles(dirs);
  // One file at a time: a full search reads hundreds of them.
  const read = async (list: readonly string[]): Promise<Located[]> => {
    const faces: Located[] = [];
    for (const f of list) faces.push(...(await facesOf(f)));
    return faces;
  };
  for (const family of families) {
    let styles = stylesOf(await read(all.filter((f) => namedLike(f, family))), family);
    if (!styles.size) styles = stylesOf(await read(all), family);
    if (!styles.size) notFound.push(family);
    for (const [key, face] of styles) files.set(key, { data: new Uint8Array(await fs.readFile(face.file)), directory: face.directory });
  }
  return { files, notFound };
}

/**
 * Every family installed, for the writer to choose from. Looked for again each time, so that a
 * font just installed is there; a file already read is not read again.
 */
export async function installedFonts(dirs = fontDirectories()): Promise<FontFamily[]> {
  const faces: FontFace[] = [];
  for (const f of new Set(await fontFiles(dirs))) faces.push(...(await facesOf(f)));
  // A name that would not be read back from the script as it is (one with quotes in it) cannot be offered.
  const readBack = (family: string): boolean => parseFontSpec(formatFontSpec({ family, size: 12, bold: false, italic: false }))?.family === family;
  return fontFamilies(faces).filter((f) => readBack(f.family));
}
