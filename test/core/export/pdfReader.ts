/**
 * Reads back the PDF files Fountain Screenplay Studio writes (and only those): objects through the
 * cross-reference table, streams, fonts' ToUnicode maps, and the text drawn on each
 * page with its position. Used to check the export against the layout.
 */
import { inflateSync } from 'node:zlib';

export interface PlacedText {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly font: string;
  readonly invisible: boolean;
}

export interface ReadPage {
  readonly width: number;
  readonly height: number;
  readonly texts: PlacedText[];
  readonly content: string;
}

const latin1 = (b: Uint8Array): string => Buffer.from(b).toString('latin1');

export class PdfReader {
  readonly offsets: number[] = [];
  readonly trailer: string;
  private readonly text: string;

  constructor(readonly bytes: Uint8Array) {
    this.text = latin1(bytes);
    const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(this.text)?.[1]);
    if (!Number.isFinite(startxref) || !this.text.startsWith('xref\n', startxref)) throw new Error('no cross-reference table');
    const xref = this.text.slice(startxref);
    const count = Number(/^xref\n0 (\d+)\n/.exec(xref)?.[1]);
    const entries = [...xref.matchAll(/(\d{10}) (\d{5}) ([nf]) \n/g)];
    if (entries.length !== count) throw new Error(`xref lists ${entries.length} entries, expected ${count}`);
    entries.forEach((m, i) => {
      if (m[3] === 'n') this.offsets[i] = Number(m[1]);
    });
    this.trailer = /trailer\n(<<[\s\S]*?>>)\n/.exec(xref)?.[1] ?? '';
  }

  /** The text of an object, between "n 0 obj" and "endobj" (stream data included). */
  object(n: number): string {
    const start = this.offsets[n];
    if (start === undefined) throw new Error(`no object ${n}`);
    const head = `${n} 0 obj\n`;
    if (!this.text.startsWith(head, start)) throw new Error(`object ${n} is not at its offset`);
    const end = this.text.indexOf('\nendobj\n', start);
    return this.text.slice(start + head.length, end);
  }

  ref(body: string, key: string): number {
    const m = new RegExp(`/${key} (\\d+) 0 R`).exec(body);
    if (!m) throw new Error(`no /${key} in ${body.slice(0, 80)}`);
    return Number(m[1]);
  }

  /** The decoded data of a stream object. */
  stream(n: number): Uint8Array {
    const body = this.object(n);
    const length = Number(/\/Length (\d+)/.exec(body)?.[1]);
    const start = this.offsets[n]! + `${n} 0 obj\n`.length + body.indexOf('stream\n') + 'stream\n'.length;
    const raw = this.bytes.subarray(start, start + length);
    if (!this.text.startsWith('\nendstream', start + length)) throw new Error(`stream ${n} has a wrong /Length`);
    return /\/Filter \/FlateDecode/.test(body.slice(0, body.indexOf('stream\n'))) ? new Uint8Array(inflateSync(raw)) : raw;
  }

  get catalog(): string {
    return this.object(this.ref(this.trailer, 'Root'));
  }

  get info(): string {
    return this.object(this.ref(this.trailer, 'Info'));
  }

  pages(): ReadPage[] {
    const pagesObj = this.object(this.ref(this.catalog, 'Pages'));
    const kids = [...(/\/Kids \[([^\]]*)\]/.exec(pagesObj)?.[1] ?? '').matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
    const toUnicode = new Map<string, Map<number, string>>();
    return kids.map((k) => {
      const page = this.object(k);
      const box = (/\/MediaBox \[0 0 (\S+) (\S+)\]/.exec(page) ?? []).slice(1).map(Number);
      const resources = this.object(this.ref(page, 'Resources'));
      for (const m of resources.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
        if (toUnicode.has(m[1]!)) continue;
        const cmap = latin1(this.stream(this.ref(this.object(Number(m[2])), 'ToUnicode')));
        const map = new Map<number, string>();
        for (const e of cmap.matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/g)) {
          const units = e[2]!.match(/.{4}/g)!.map((h) => parseInt(h, 16));
          map.set(parseInt(e[1]!, 16), String.fromCharCode(...units));
        }
        toUnicode.set(m[1]!, map);
      }
      const content = latin1(this.stream(this.ref(page, 'Contents')));
      const texts: PlacedText[] = [];
      let font = '';
      let invisible = false;
      for (const t of content.matchAll(/\/(F\d+) 12 Tf|([03]) Tr|1 0 0 1 (\S+) (\S+) Tm <([0-9A-F]*)> Tj/g)) {
        if (t[1]) font = t[1];
        else if (t[2]) invisible = t[2] === '3';
        else {
          const map = toUnicode.get(font)!;
          const text = (t[5]!.match(/.{4}/g) ?? []).map((h) => map.get(parseInt(h, 16)) ?? String.fromCharCode(0xfffd)).join('');
          texts.push({ x: Number(t[3]), y: Number(t[4]), text, font, invisible });
        }
      }
      return { width: box[0]!, height: box[1]!, texts, content };
    });
  }
}
