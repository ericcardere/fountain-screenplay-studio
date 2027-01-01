/**
 * Reading and writing ZIP archives, as far as the script formats that are one need it
 * (a Fade In file is a ZIP holding one XML document): entries stored or deflated, no
 * encryption, no ZIP64. The core has no compression of its own: the caller passes raw
 * deflate and inflate (node:zlib's deflateRawSync and inflateRawSync, for one).
 */

import { utf8Decode, utf8Encode } from './utf8';

export interface ZipEntry {
  readonly name: string;
  readonly data: Uint8Array;
}

export class ZipError extends Error {
  constructor(readonly reason: 'notZip' | 'damaged' | 'unsupported', detail = '') {
    super(`${reason}${detail ? `: ${detail}` : ''}`);
  }
}

export type Inflate = (data: Uint8Array) => Uint8Array;
export type Deflate = (data: Uint8Array) => Uint8Array;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;
/** General purpose bits: the entry is encrypted; its name is UTF-8. */
const ENCRYPTED = 1;
const UTF8_NAME = 0x0800;

const TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** A ZIP archive starts with a local file header (or is empty: only its end record). */
export function looksLikeZip(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const signature = view(bytes).getUint32(0, true);
  return signature === LOCAL || signature === END;
}

/**
 * The entries of an archive, read from its central directory (the sizes written before
 * each file may be left empty by the program that wrote it). `wanted` chooses the entries
 * to read by their name; the others are not inflated. Folders are left out.
 */
export function unzip(bytes: Uint8Array, inflateRaw: Inflate, wanted: (name: string) => boolean = () => true): ZipEntry[] {
  const v = view(bytes);
  // The end record is the last thing in the file, but for a comment of at most 65535 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('notZip');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== CENTRAL) throw new ZipError('damaged', 'central directory');
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const crc = v.getUint32(at + 16, true);
    const packedSize = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true);
    const extraLength = v.getUint16(at + 30, true);
    const commentLength = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    // Names not marked as UTF-8 are in an old code page: only their ASCII letters are sure.
    const name = flags & UTF8_NAME ? utf8Decode(nameBytes) : String.fromCharCode(...nameBytes);
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/') || !wanted(name)) continue;
    if (flags & ENCRYPTED) throw new ZipError('unsupported', 'encrypted');
    if (packedSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw new ZipError('unsupported', 'ZIP64');
    if (local + 30 > bytes.length || v.getUint32(local, true) !== LOCAL) throw new ZipError('damaged', name);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (start + packedSize > bytes.length) throw new ZipError('damaged', name);
    const packed = bytes.subarray(start, start + packedSize);
    let data: Uint8Array;
    if (method === STORED) data = packed;
    else if (method === DEFLATED) {
      try {
        data = inflateRaw(packed);
      } catch (e) {
        throw new ZipError('damaged', `${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else throw new ZipError('unsupported', `compression method ${method}`);
    if (data.length !== size || crc32(data) !== crc) throw new ZipError('damaged', name);
    out.push({ name, data });
  }
  return out;
}

/** Date and time as ZIP keeps them (MS-DOS: two-second steps, local time, from 1980). */
function dosDateTime(date: Date | undefined): { time: number; date: number } {
  if (!date || date.getFullYear() < 1980) return { time: 0, date: (1 << 5) | 1 };
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * An archive of the given entries, each deflated (or stored when that is not smaller).
 * Without a date, entries are dated 1 January 1980, the earliest a ZIP can say.
 */
export function zip(entries: readonly ZipEntry[], deflateRaw: Deflate, date?: Date): Uint8Array {
  const stamp = dosDateTime(date);
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = utf8Encode(entry.name);
    const deflated = deflateRaw(entry.data);
    const stored = deflated.length >= entry.data.length;
    const packed = stored ? entry.data : deflated;
    const flags = /^[\x20-\x7e]*$/.test(entry.name) ? 0 : UTF8_NAME;
    const crc = crc32(entry.data);
    // Fields shared by the local header and the central directory.
    const common = new Uint8Array(26);
    const c = view(common);
    c.setUint16(0, 20, true); // version needed: 2.0 (deflate)
    c.setUint16(2, flags, true);
    c.setUint16(4, stored ? STORED : DEFLATED, true);
    c.setUint16(6, stamp.time, true);
    c.setUint16(8, stamp.date, true);
    c.setUint32(10, crc, true);
    c.setUint32(14, packed.length, true);
    c.setUint32(18, entry.data.length, true);
    c.setUint16(22, name.length, true);
    c.setUint16(24, 0, true); // no extra field

    const local = new Uint8Array(30 + name.length);
    view(local).setUint32(0, LOCAL, true);
    local.set(common, 4);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const d = view(central);
    d.setUint32(0, CENTRAL, true);
    d.setUint16(4, 20, true); // version made by: 2.0, MS-DOS attributes
    central.set(common, 6);
    d.setUint32(42, offset, true);
    central.set(name, 46);

    parts.push(local, packed);
    directory.push(central);
    offset += local.length + packed.length;
  }
  const directorySize = directory.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array(22);
  const e = view(end);
  e.setUint32(0, END, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, directorySize, true);
  e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + directorySize + 22);
  let at = 0;
  for (const p of [...parts, ...directory, end]) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
