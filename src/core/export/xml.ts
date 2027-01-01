/**
 * Minimal XML writing: escaping, removal of characters XML 1.0 forbids, and an
 * indented writer that never adds whitespace inside text.
 */

const cc = (n: number): string => String.fromCharCode(n);

/** Control characters that XML 1.0 does not allow (tab, line feed and carriage return are allowed). */
const FORBIDDEN = new RegExp(`[${cc(0)}-${cc(8)}${cc(11)}${cc(12)}${cc(14)}-${cc(31)}${cc(0xfffe)}${cc(0xffff)}]`, 'g');
const LINE_SEPARATORS = new RegExp(`[${cc(0x2028)}${cc(0x2029)}]`, 'g');

/** Removes lone surrogates (half of an emoji left alone), which are not valid in XML. */
function dropLoneSurrogates(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s.slice(i, i + 2);
        i++;
      }
      continue;
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue;
    out += s.charAt(i);
  }
  return out;
}

/**
 * Text safe for XML: line breaks normalised to "\n", line/paragraph separators
 * turned into line breaks, forbidden characters removed.
 */
export function cleanText(s: string): string {
  return dropLoneSurrogates(s.replace(/\r\n?/g, '\n').replace(LINE_SEPARATORS, '\n').replace(FORBIDDEN, ''));
}

export function escapeText(s: string): string {
  return cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttribute(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
}

export type Attributes = ReadonlyArray<readonly [string, string | number | undefined]>;

function attrs(list: Attributes = []): string {
  return list
    .filter((a): a is readonly [string, string | number] => a[1] !== undefined)
    .map(([k, v]) => ` ${k}="${escapeAttribute(String(v))}"`)
    .join('');
}

/** Writes indented XML, two spaces per level. */
export class XmlWriter {
  private readonly lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  private depth = 0;

  private indent(): string {
    return '  '.repeat(this.depth);
  }

  open(name: string, attributes?: Attributes): this {
    this.lines.push(`${this.indent()}<${name}${attrs(attributes)}>`);
    this.depth++;
    return this;
  }

  close(name: string): this {
    this.depth--;
    this.lines.push(`${this.indent()}</${name}>`);
    return this;
  }

  /** An element with no children: `<Name/>`. */
  empty(name: string, attributes?: Attributes): this {
    this.lines.push(`${this.indent()}<${name}${attrs(attributes)}/>`);
    return this;
  }

  /** An element holding text, written on one line (text may contain line breaks). */
  text(name: string, text: string, attributes?: Attributes): this {
    this.lines.push(`${this.indent()}<${name}${attrs(attributes)}>${escapeText(text)}</${name}>`);
    return this;
  }

  toString(): string {
    return this.lines.join('\n') + '\n';
  }
}
