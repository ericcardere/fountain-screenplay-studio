/**
 * A small strict XML parser for tests: it throws on anything that is not
 * well-formed XML 1.0 (unbalanced tags, unquoted attributes, bare "&" or "<",
 * forbidden characters, several roots).
 */

export interface XmlNode {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly (XmlNode | string)[];
}

const NAME = /[A-Za-z_][\w.-]*/y;
const ENTITY = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/y;

function decode(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e: string) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    return String.fromCodePoint(e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  });
}

function checkChars(s: string, where: number): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const bad = (c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c === 0xfffe || c === 0xffff;
    if (bad) throw new Error(`forbidden character U+${c.toString(16)} near ${where + i}`);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) throw new Error(`lone surrogate near ${where + i}`);
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      throw new Error(`lone surrogate near ${where + i}`);
    }
  }
}

function checkEscapes(s: string, where: number): void {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '<') throw new Error(`bare "<" near ${where + i}`);
    if (s[i] === '&') {
      ENTITY.lastIndex = i;
      if (!ENTITY.test(s)) throw new Error(`bare "&" near ${where + i}`);
    }
  }
}

export function parseXml(xml: string): XmlNode {
  let i = 0;
  if (xml.startsWith('<?xml')) {
    const end = xml.indexOf('?>');
    if (end < 0) throw new Error('unclosed declaration');
    if (!/encoding="UTF-8"/.test(xml.slice(0, end))) throw new Error('declaration must say UTF-8');
    i = end + 2;
  }
  const stack: { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] }[] = [];
  let root: XmlNode | null = null;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const text = xml.slice(i, lt < 0 ? xml.length : lt);
    if (text) {
      checkChars(text, i);
      checkEscapes(text, i);
      if (stack.length === 0) {
        if (text.trim()) throw new Error(`text outside the root near ${i}`);
      } else {
        stack[stack.length - 1]!.children.push(decode(text));
      }
    }
    if (lt < 0) break;
    i = lt;
    if (xml.startsWith('</', i)) {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(xml);
      if (!m) throw new Error(`bad closing tag near ${i}`);
      const close = xml.indexOf('>', i);
      if (xml.slice(NAME.lastIndex, close).trim()) throw new Error(`junk in closing tag near ${i}`);
      const top = stack.pop();
      if (!top || top.name !== m[0]) throw new Error(`</${m[0]}> does not match <${top?.name ?? 'nothing'}> near ${i}`);
      const node: XmlNode = top;
      if (stack.length) stack[stack.length - 1]!.children.push(node);
      else if (root) throw new Error('several root elements');
      else root = node;
      i = close + 1;
      continue;
    }
    NAME.lastIndex = i + 1;
    const m = NAME.exec(xml);
    if (!m) throw new Error(`bad tag near ${i}`);
    let j = NAME.lastIndex;
    const attrs: Record<string, string> = {};
    for (;;) {
      while (/\s/.test(xml[j] ?? '')) j++;
      if (xml.startsWith('/>', j) || xml[j] === '>') break;
      NAME.lastIndex = j;
      const a = NAME.exec(xml);
      if (!a || xml[NAME.lastIndex] !== '=' || xml[NAME.lastIndex + 1] !== '"') throw new Error(`bad attribute near ${j}`);
      const vStart = NAME.lastIndex + 2;
      const vEnd = xml.indexOf('"', vStart);
      const raw = xml.slice(vStart, vEnd);
      checkChars(raw, vStart);
      checkEscapes(raw, vStart);
      if (a[0] in attrs) throw new Error(`duplicate attribute ${a[0]}`);
      attrs[a[0]] = decode(raw);
      j = vEnd + 1;
    }
    const node = { name: m[0], attrs, children: [] as (XmlNode | string)[] };
    if (xml.startsWith('/>', j)) {
      if (stack.length) stack[stack.length - 1]!.children.push(node);
      else if (root) throw new Error('several root elements');
      else root = node;
      i = j + 2;
    } else {
      stack.push(node);
      i = j + 1;
    }
  }
  if (stack.length) throw new Error(`unclosed <${stack[stack.length - 1]!.name}>`);
  if (!root) throw new Error('no root element');
  return root;
}

export function children(node: XmlNode, name?: string): XmlNode[] {
  return node.children.filter((c): c is XmlNode => typeof c !== 'string' && (name === undefined || c.name === name));
}

export function textOf(node: XmlNode): string {
  return node.children.map((c) => (typeof c === 'string' ? c : '')).join('');
}

/** Every (element, attribute) pair used in a document, e.g. "Paragraph@Type". */
export function vocabulary(node: XmlNode, out = new Set<string>()): Set<string> {
  out.add(node.name);
  for (const a of Object.keys(node.attrs)) out.add(`${node.name}@${a}`);
  for (const c of children(node)) vocabulary(c, out);
  return out;
}

/** One line per script paragraph: "Type [attributes]: text {Style}". */
export function describeContent(root: XmlNode): string[] {
  const content = children(root, 'Content')[0];
  if (!content) return [];
  const out: string[] = [];
  const describe = (p: XmlNode, indent: string): void => {
    const dual = children(p, 'DualDialogue')[0];
    if (dual) {
      out.push(`${indent}<dual dialogue>`);
      for (const c of children(dual, 'Paragraph')) describe(c, indent + '  ');
      return;
    }
    const attrs = ['Number', 'Alignment', 'StartsNewPage'].filter((a) => p.attrs[a]).map((a) => `${a}=${p.attrs[a]}`);
    // Neighbours of one style are shown as one: a musical note is a text of its own, for its font.
    const runs: { style: string; text: string }[] = [];
    for (const t of children(p, 'Text')) {
      const style = t.attrs['Style'] ?? '';
      const last = runs.at(-1);
      if (last?.style === style) last.text += textOf(t);
      else runs.push({ style, text: textOf(t) });
    }
    const texts = runs
      .map((r) => (r.style ? `{${r.style}}${r.text}{/}` : r.text))
      .join('')
      .replace(/\n/g, '⏎');
    const notes = children(p, 'ScriptNote').length;
    const summary = children(p, 'SceneProperties').flatMap((s) => children(s, 'Summary')).length;
    out.push(`${indent}${p.attrs['Type'] ?? '?'}${attrs.length ? ` [${attrs.join(' ')}]` : ''}${notes ? ` (+${notes} note)` : ''}${summary ? ' (+summary)' : ''}: ${texts}`);
  };
  for (const p of children(content, 'Paragraph')) describe(p, '');
  return out;
}
