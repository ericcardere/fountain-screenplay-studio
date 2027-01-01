/**
 * UTF-8 to and from text. The core has neither Node.js nor the DOM, so no TextEncoder:
 * the formats that are bytes (a ZIP archive and the document inside it) use these.
 */

/** The UTF-8 bytes of a text. A lone surrogate (half of a character) becomes U+FFFD. */
export function utf8Encode(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 3);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else c = 0xfffd;
    } else if (c >= 0xdc00 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out[n++] = c;
    else if (c < 0x800) {
      out[n++] = 0xc0 | (c >> 6);
      out[n++] = 0x80 | (c & 0x3f);
    } else if (c < 0x10000) {
      out[n++] = 0xe0 | (c >> 12);
      out[n++] = 0x80 | ((c >> 6) & 0x3f);
      out[n++] = 0x80 | (c & 0x3f);
    } else {
      out[n++] = 0xf0 | (c >> 18);
      out[n++] = 0x80 | ((c >> 12) & 0x3f);
      out[n++] = 0x80 | ((c >> 6) & 0x3f);
      out[n++] = 0x80 | (c & 0x3f);
    }
  }
  return out.slice(0, n);
}

/**
 * The text of UTF-8 bytes, without the byte order mark some programs write first.
 * Bytes that are not UTF-8 become U+FFFD, one for each.
 */
export function utf8Decode(bytes: Uint8Array): string {
  const units: number[] = [];
  let text = '';
  const flush = (): void => {
    text += String.fromCharCode(...units);
    units.length = 0;
  };
  const n = bytes.length;
  let i = n >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < n) {
    const b = bytes[i]!;
    // How many bytes follow the first, and the smallest code point that needs that many.
    const more = b < 0x80 ? 0 : b >= 0xc2 && b < 0xe0 ? 1 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xf0 && b < 0xf5 ? 3 : -1;
    let c = more === 0 ? b : more === 1 ? b & 0x1f : more === 2 ? b & 0x0f : b & 0x07;
    let ok = more >= 0 && i + more < n;
    for (let k = 1; ok && k <= more; k++) {
      const next = bytes[i + k]!;
      if ((next & 0xc0) !== 0x80) ok = false;
      else c = (c << 6) | (next & 0x3f);
    }
    if (ok && ((more === 2 && (c < 0x800 || (c >= 0xd800 && c <= 0xdfff))) || (more === 3 && (c < 0x10000 || c > 0x10ffff)))) ok = false;
    if (!ok) {
      units.push(0xfffd);
      i++;
    } else {
      if (c >= 0x10000) units.push(0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff));
      else units.push(c);
      i += more + 1;
    }
    if (units.length >= 8192) flush();
  }
  flush();
  return text;
}
