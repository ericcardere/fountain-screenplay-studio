/**
 * A small, forgiving XML reader for importing files written by other programs:
 * declaration, comments, CDATA, doctype and processing instructions are accepted,
 * attributes may use either quote, unknown entities are kept as written. It still
 * refuses a broken structure (unclosed or crossed elements), which would mean a
 * damaged file.
 */

export interface XmlElement {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly (XmlElement | string)[];
}

export class XmlError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

function decode(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (whole, e: string) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const NAME = /[^\s/>=!?<]+/y;
const ATTRIBUTE = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;

export function parseXml(input: string): XmlElement {
  const xml = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  type Open = { name: string; attrs: Record<string, string>; children: (XmlElement | string)[]; at: number };
  const stack: Open[] = [];
  let root: XmlElement | null = null;
  let i = 0;
  const add = (node: XmlElement | string): void => {
    const top = stack[stack.length - 1];
    if (top) top.children.push(node);
    else if (typeof node !== 'string') {
      if (root) throw new XmlError('several root elements', i);
      root = node;
    }
  };
  const skipTo = (end: string, what: string): void => {
    const j = xml.indexOf(end, i);
    if (j < 0) throw new XmlError(`unclosed ${what}`, i);
    i = j + end.length;
  };
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0 || lt > i) {
      const text = xml.slice(i, lt < 0 ? xml.length : lt);
      if (stack.length) add(decode(text));
      if (lt < 0) break;
      i = lt;
    }
    if (xml.startsWith('<!--', i)) skipTo('-->', 'comment');
    else if (xml.startsWith('<![CDATA[', i)) {
      const end = xml.indexOf(']]>', i);
      if (end < 0) throw new XmlError('unclosed CDATA section', i);
      if (stack.length) add(xml.slice(i + 9, end));
      i = end + 3;
    } else if (xml.startsWith('<?', i)) skipTo('?>', 'processing instruction');
    else if (xml.startsWith('<!', i)) {
      // Doctype, possibly with an internal subset in brackets.
      const bracket = xml.indexOf('[', i);
      const close = xml.indexOf('>', i);
      if (bracket >= 0 && bracket < close) {
        i = bracket;
        skipTo(']', 'doctype');
        skipTo('>', 'doctype');
      } else skipTo('>', 'doctype');
    } else if (xml.startsWith('</', i)) {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(xml);
      const close = xml.indexOf('>', i);
      if (!m || close < 0) throw new XmlError('bad closing tag', i);
      const top = stack.pop();
      if (!top || top.name !== m[0]) throw new XmlError(`</${m[0]}> closes <${top?.name ?? 'nothing'}>`, i);
      i = close + 1;
      add({ name: top.name, attrs: top.attrs, children: top.children });
    } else {
      NAME.lastIndex = i + 1;
      const m = NAME.exec(xml);
      if (!m) throw new XmlError('bad tag', i);
      let j = NAME.lastIndex;
      const attrs: Record<string, string> = {};
      for (;;) {
        ATTRIBUTE.lastIndex = j;
        const a = ATTRIBUTE.exec(xml);
        if (!a) break;
        attrs[a[1]!] = decode(a[2] ?? a[3] ?? '');
        j = ATTRIBUTE.lastIndex;
      }
      while (/\s/.test(xml[j] ?? '')) j++;
      const at = i;
      if (xml.startsWith('/>', j)) {
        i = j + 2;
        add({ name: m[0], attrs, children: [] });
      } else if (xml[j] === '>') {
        i = j + 1;
        stack.push({ name: m[0], attrs, children: [], at });
      } else throw new XmlError(`bad attribute in <${m[0]}>`, j);
    }
  }
  if (stack.length) throw new XmlError(`<${stack[stack.length - 1]!.name}> is never closed`, stack[stack.length - 1]!.at);
  if (!root) throw new XmlError('no root element', 0);
  return root;
}

export function elements(node: XmlElement, name?: string): XmlElement[] {
  return node.children.filter((c): c is XmlElement => typeof c !== 'string' && (name === undefined || c.name === name));
}

export function textContent(node: XmlElement): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textContent(c))).join('');
}
