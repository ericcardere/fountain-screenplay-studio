import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, unzip, zip, ZipError } from '../../src/core';
import { looksLikeZip } from '../../src/core/zip';
import { utf8Decode, utf8Encode } from '../../src/core/utf8';

const deflate = (d: Uint8Array): Uint8Array => new Uint8Array(deflateRawSync(d));
const inflate = (d: Uint8Array): Uint8Array => new Uint8Array(inflateRawSync(d));
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const cc = (...codes: number[]): string => String.fromCharCode(...codes);

describe('UTF-8', () => {
  it('encodes and decodes like the platform, accents, signs and emoji included', () => {
    const sample = `Plain, ${cc(0xe9)}t${cc(0xe9)} ${cc(0x20ac)} ${cc(0x2019)} ${cc(0xd83c, 0xdfac)} end`;
    expect([...utf8Encode(sample)]).toEqual([...bytes(sample)]);
    expect(utf8Decode(bytes(sample))).toBe(sample);
  });

  it('drops the byte order mark and survives bytes that are not UTF-8', () => {
    expect(utf8Decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe('a');
    expect(utf8Decode(new Uint8Array([0x61, 0xff, 0x62, 0xc3]))).toBe(`a${cc(0xfffd)}b${cc(0xfffd)}`);
    expect([...utf8Encode(`a${cc(0xd83c)}b`)]).toEqual([...bytes(`a${cc(0xfffd)}b`)]);
  });

  it('decodes a long text', () => {
    const long = `${cc(0xe9)}a`.repeat(50_000);
    expect(utf8Decode(bytes(long))).toBe(long);
  });
});

describe('ZIP archives', () => {
  it('computes the usual CRC-32', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('gives back what it packed, names with accents included', () => {
    const entries = [
      { name: 'document.xml', data: bytes('<a>text text text text text text text text</a>') },
      { name: `sc${cc(0xe8)}ne.txt`, data: bytes('x') },
      { name: 'empty', data: new Uint8Array() },
    ];
    const archive = zip(entries, deflate, new Date(2026, 0, 2, 3, 4, 6));
    expect(looksLikeZip(archive)).toBe(true);
    expect(unzip(archive, inflate).map((e) => [e.name, text(e.data)])).toEqual(entries.map((e) => [e.name, text(e.data)]));
  });

  it('stores what deflate would not make smaller, and is the same file for the same content', () => {
    const entry = { name: 'a', data: bytes('x') };
    const archive = zip([entry], deflate);
    // Compression method of the first entry: 0, stored.
    expect(new DataView(archive.buffer).getUint16(8, true)).toBe(0);
    expect([...zip([entry], deflate)]).toEqual([...archive]);
  });

  it('reads only the entries asked for, and no folders', () => {
    const archive = zip(
      [
        { name: 'folder/', data: new Uint8Array() },
        { name: 'folder/a.xml', data: bytes('<a/>') },
        { name: 'b.txt', data: bytes('b') },
      ],
      deflate,
    );
    expect(unzip(archive, inflate).map((e) => e.name)).toEqual(['folder/a.xml', 'b.txt']);
    expect(unzip(archive, inflate, (name) => name.endsWith('.xml')).map((e) => e.name)).toEqual(['folder/a.xml']);
  });

  it('reads an archive whose sizes are written after each file (as Fade In saves them)', () => {
    const data = bytes('<document>some text, some text, some text, some text</document>');
    const archive = zip([{ name: 'document.xml', data }], deflate);
    // The same archive as a streaming program writes it: bit 3 set, no sizes or checksum before the data.
    const view = new DataView(archive.buffer);
    view.setUint16(6, view.getUint16(6, true) | 8, true);
    view.setUint32(14, 0, true);
    view.setUint32(18, 0, true);
    view.setUint32(22, 0, true);
    expect(text(unzip(archive, inflate)[0]!.data)).toBe(text(data));
  });

  it('reads an archive that ends with a comment', () => {
    const archive = zip([{ name: 'a', data: bytes('abc') }], deflate);
    const withComment = new Uint8Array(archive.length + 5);
    withComment.set(archive);
    new DataView(withComment.buffer).setUint16(archive.length - 2, 5, true);
    expect(text(unzip(withComment, inflate)[0]!.data)).toBe('abc');
  });

  it('says what is wrong with a file it cannot read', () => {
    const reason = (file: Uint8Array): string => {
      try {
        unzip(file, inflate);
      } catch (e) {
        return e instanceof ZipError ? e.reason : String(e);
      }
      return 'read';
    };
    expect(looksLikeZip(bytes('<?xml version="1.0"?>'))).toBe(false);
    expect(reason(bytes('not an archive at all, but long enough to hold an end record'))).toBe('notZip');
    const archive = zip([{ name: 'document.xml', data: bytes('some text, some text, some text, some text, some text') }], deflate);
    // One byte of the data (after the 30 bytes of the header and the 12 of the name).
    const changed = archive.slice();
    changed[45] = changed[45]! ^ 0xff;
    expect(reason(changed)).toBe('damaged');
    expect(reason(archive.slice(0, archive.length - 30))).toBe('notZip');
    const encrypted = archive.slice();
    const directory = new DataView(encrypted.buffer).getUint32(encrypted.length - 6, true);
    encrypted[directory + 8] = encrypted[directory + 8]! | 1;
    expect(reason(encrypted)).toBe('unsupported');
  });
});
