/**
 * A minimal PDF file writer: numbered objects, streams, cross-reference table.
 * Object bodies are written as PDF syntax strings, which are always ASCII here
 * (text goes in hex strings), so no text encoder is needed.
 */

/** A number in PDF syntax: at most 3 decimals, never an exponent. */
export function num(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) || r === 0 ? '0' : String(r);
}

/** A name object ("/Name"), with characters outside the regular set escaped. */
export function name(s: string): string {
  return `/${s.replace(/[^!-~]|[#%()/<>[\]{}]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}`;
}

/** A text string: literal when printable ASCII, UTF-16BE hex otherwise. */
export function textString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

export function ascii(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

export type Compress = (data: Uint8Array) => Uint8Array;

export class PdfWriter {
  private readonly objects: (Uint8Array[] | undefined)[] = [];

  constructor(private readonly compress?: Compress) {}

  /** Reserves an object number, to refer to an object before writing it. */
  reserve(): number {
    this.objects.push(undefined);
    return this.objects.length;
  }

  /** Writes an object (a dictionary, an array…). Returns its number. */
  set(ref: number, body: string): number {
    this.objects[ref - 1] = [ascii(body)];
    return ref;
  }

  add(body: string): number {
    return this.set(this.reserve(), body);
  }

  /** Writes a stream; `dict` holds the entries other than /Length and /Filter. */
  setStream(ref: number, data: Uint8Array, dict = ''): number {
    let bytes = data;
    let filter = '';
    if (this.compress) {
      const packed = this.compress(data);
      if (packed.length < data.length) {
        bytes = packed;
        filter = ' /Filter /FlateDecode';
      }
    }
    this.objects[ref - 1] = [ascii(`<< /Length ${bytes.length}${filter}${dict ? ` ${dict}` : ''} >>\nstream\n`), bytes, ascii('\nendstream')];
    return ref;
  }

  addStream(data: Uint8Array, dict = ''): number {
    return this.setStream(this.reserve(), data, dict);
  }

  /** The whole file. Every reserved object must have been written. */
  finish(root: number, info: number): Uint8Array {
    const chunks: Uint8Array[] = [ascii('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
    let size = chunks[0]!.length;
    const offsets: number[] = [];
    this.objects.forEach((parts, i) => {
      if (!parts) throw new Error(`PDF object ${i + 1} was reserved but never written`);
      offsets.push(size);
      for (const p of [ascii(`${i + 1} 0 obj\n`), ...parts, ascii('\nendobj\n')]) {
        chunks.push(p);
        size += p.length;
      }
    });
    const id = fileId(chunks);
    let xref = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
    xref += `trailer\n<< /Size ${offsets.length + 1} /Root ${root} 0 R /Info ${info} 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${size}\n%%EOF\n`;
    chunks.push(ascii(xref));
    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }
}

/** A file identifier computed from the content (FNV-1a, four seeds): same file, same id. */
function fileId(chunks: readonly Uint8Array[]): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  return seeds
    .map((seed) => {
      let h = seed >>> 0;
      for (const c of chunks) for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c[i]!, 0x01000193) >>> 0;
      return h.toString(16).padStart(8, '0');
    })
    .join('')
    .toUpperCase();
}
