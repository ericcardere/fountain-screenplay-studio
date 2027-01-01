/**
 * Import from Fade In (.fadein) to Fountain.
 *
 * A Fade In file is a ZIP archive holding one XML document, "document.xml", in the Open
 * Screenplay Format (https://github.com/OpenScreenplayFormat/osf-sdk). Its paragraphs are
 * the same kinds as Final Draft's (scene heading, action, character, parenthetical,
 * dialogue, transition, shot), each naming a style: the document is put in the shape of a
 * Final Draft one and imported by the same rules (see fdx.ts and docs/fadein.md).
 *
 * What is read: the text with bold, italics and underline; struck-through text (boneyard);
 * scene numbers when the file shows them; centred paragraphs; forced page breaks; dual
 * dialogue; notes and synopses; the title page; the header and the footer of the pages; the
 * font of a centred paragraph or of the title (as a marker, see fonts.ts). Left out, as
 * Fountain cannot hold them: revisions, colours, other fonts, links, bookmarks, tags, locked
 * pages, the page layout.
 */

import { elements, parseXml, textContent, XmlError, type XmlElement } from './xml';
import { FdxImportError, fountainFromFdxTree, type FdxImportOptions, type ImportedTranslations } from './fdx';
import { utf8Decode } from '../utf8';
import { looksLikeZip, unzip, ZipError, type Inflate } from '../zip';

export interface FadeInImportResult {
  readonly fountain: string;
  /** Styles of the file that lead to none Fountain knows, imported as action, with their count. */
  readonly unknownTypes: readonly { readonly type: string; readonly count: number }[];
  /** Dual dialogues with the same name on both sides: read as a speech and its translation, or kept. */
  readonly translations: ImportedTranslations;
}

export class FadeInImportError extends Error {
  constructor(readonly reason: 'notZip' | 'damaged' | 'notXml' | 'notFadeIn' | 'noScript', detail = '') {
    super(`${reason}${detail ? `: ${detail}` : ''}`);
  }
}

/** The name of the script inside the archive. */
export const FADE_IN_DOCUMENT = 'document.xml';

/**
 * The XML document of a Fade In file. A file that is the bare XML document (unzipped by
 * hand, or written by another program) is accepted too.
 */
export function fadeInDocument(bytes: Uint8Array, inflateRaw: Inflate): string {
  if (!looksLikeZip(bytes)) {
    if (utf8Decode(bytes.subarray(0, 64)).trimStart().startsWith('<')) return utf8Decode(bytes);
    throw new FadeInImportError('notZip');
  }
  let entries;
  try {
    entries = unzip(bytes, inflateRaw, (name) => name.toLowerCase().endsWith('.xml'));
  } catch (e) {
    if (e instanceof ZipError) throw new FadeInImportError(e.reason === 'notZip' ? 'notZip' : 'damaged', e.message);
    throw e;
  }
  const entry = entries.find((e) => e.name.toLowerCase() === FADE_IN_DOCUMENT) ?? entries[0];
  if (!entry) throw new FadeInImportError('notFadeIn', 'no document.xml');
  return utf8Decode(entry.data);
}

// ---------------------------------------------------------------------------
// Styles

/** The Final Draft paragraph type each built-in style is imported as. */
const TYPE_OF_STYLE: Readonly<Record<string, string>> = {
  'Normal Text': 'General',
  'Scene Heading': 'Scene Heading',
  Action: 'Action',
  Character: 'Character',
  Parenthetical: 'Parenthetical',
  Dialogue: 'Dialogue',
  Transition: 'Transition',
  Shot: 'Shot',
};

/** A style the writer made for sung text. */
const LYRICS_STYLE = /\b(?:lyrics?|singing|sung|songs?|chant|chanson|paroles)\b/i;

/** Lengths are in tenths of a millimetre. */
const PER_INCH = 254;

class Styles {
  private readonly byName = new Map<string, XmlElement>();

  constructor(root: XmlElement) {
    for (const s of elements(elements(root, 'styles')[0] ?? { name: '', attrs: {}, children: [] }, 'style')) {
      if (s.attrs['name'] !== undefined) this.byName.set(s.attrs['name'], s);
    }
  }

  /** The style and the styles it is based on, nearest first. */
  private chain(name: string): XmlElement[] {
    const out: XmlElement[] = [];
    const seen = new Set<string>();
    for (let n: string | undefined = name; n !== undefined && !seen.has(n); ) {
      seen.add(n);
      const style = this.byName.get(n);
      if (!style) break;
      out.push(style);
      n = style.attrs['basestyle'];
    }
    return out;
  }

  /** An attribute of a paragraph: its own, else its style's, else that of the styles under it. */
  attribute(own: XmlElement | undefined, name: string, attribute: string): string | undefined {
    if (own?.attrs[attribute] !== undefined) return own.attrs[attribute];
    for (const s of this.chain(name)) if (s.attrs[attribute] !== undefined) return s.attrs[attribute];
    return undefined;
  }

  /**
   * The paragraph type a style is imported as: its own if it is a built-in one, else that
   * of the first built-in style it is based on. Undefined for a style the file does not define.
   */
  typeOf(name: string): string | undefined {
    if (TYPE_OF_STYLE[name]) return TYPE_OF_STYLE[name];
    const chain = this.chain(name);
    if (!chain.length) return undefined;
    if (LYRICS_STYLE.test(name)) return 'Lyrics';
    for (const s of chain) {
      const type = TYPE_OF_STYLE[s.attrs['name'] ?? ''];
      if (type) return type;
    }
    return 'General';
  }
}

// ---------------------------------------------------------------------------
// To the shape of a Final Draft document

const el = (name: string, attrs: Record<string, string>, children: (XmlElement | string)[] = []): XmlElement => ({ name, attrs, children });

const on = (value: string | undefined): boolean => value === '1' || value === 'true';

/** A note or a synopsis as Final Draft holds it: one paragraph per line. */
function linesOf(name: string, text: string, prefix = ''): XmlElement {
  return el(
    name,
    {},
    text.split(/\r\n?|\n/).map((line) => el('Paragraph', {}, [el('Text', {}, [line.trim() ? prefix + line : line])])),
  );
}

/** Notes of one paragraph: Fade In keeps one text; an empty line in it starts another note. */
function notesOf(para: XmlElement): XmlElement[] {
  const note = para.attrs['note'];
  if (!note?.trim()) return [];
  return note
    .split(/(?:\r\n?|\n)[ \t]*(?:\r\n?|\n)/)
    .filter((n) => n.trim())
    .map((n) => linesOf('ScriptNote', n.replace(/^\s+|\s+$/g, '')));
}

const ALIGNMENT: Readonly<Record<string, string>> = { center: 'Center', right: 'Right', left: 'Left', justify: 'Left' };

/** The label of each thing a header or a footer of Fade In can hold in braces, as the Final Draft import knows it. */
const LABEL_OF_FIELD: ReadonlyMap<string, string> = new Map([
  ['page', 'Page #'],
  ['pages', 'Page #'],
  ['date', 'Date'],
  ['filename', 'File Name'],
  ['title', 'Title'],
  ['author', 'Author'],
  ['draft', 'Draft date'],
  ['contact', 'Contact'],
  ['copyright', 'Copyright'],
]);
/** A date as Fade In lets a writer spell it: "yy-mm-dd", "mmm. d, yyyy". */
const DATE_PATTERN = /^[dmy]+(?:[\s.,/-]+[dmy]+)+$/i;

/**
 * A header or a footer of Fade In, as the texts and labels of a Final Draft one. "#" is the page
 * number, "*" the colour of the page, "**" the revision, "@" the date; fields are in braces, some
 * with more: "{Scene:03}", "{Revision? revisions}". A backslash makes a sign itself.
 */
function pageTextParts(format: string): XmlElement[] {
  const label = (type: string): XmlElement => el('DynamicLabel', { Type: type });
  const out: XmlElement[] = [];
  let words = '';
  const flush = (): void => {
    if (words) out.push(el('Text', {}, [words]));
    words = '';
  };
  let from = 0;
  for (const m of format.matchAll(/\\([#*@{?\\])|#(?::0\d)?|\*\*?|@|\{([^{}]*)\}/g)) {
    words += format.slice(from, m.index);
    from = m.index + m[0].length;
    if (m[1] !== undefined) {
      words += m[1];
      continue;
    }
    flush();
    if (m[2] === undefined) {
      out.push(label(m[0].startsWith('#') ? 'Page #' : m[0] === '@' ? 'Date' : ''));
      continue;
    }
    const [, name = '', more = ''] = /^([^?:<]*)(?:[:<][^?]*)?(?:\?(.*))?$/.exec(m[2]) ?? [];
    const type = DATE_PATTERN.test(name.trim()) ? 'Date' : LABEL_OF_FIELD.get(name.trim().toLowerCase());
    out.push(label(type ?? ''));
    if (type) words = more;
  }
  words += format.slice(from);
  flush();
  return out;
}

class Translator {
  private readonly styles: Styles;
  /** Scene numbers are shown (and printed) by the file. */
  private readonly numbered: boolean;

  constructor(private readonly root: XmlElement) {
    this.styles = new Styles(root);
    this.numbered = on(this.styles.attribute(undefined, 'Scene Heading', 'numbering'));
  }

  private styleName(para: XmlElement): string {
    return elements(para, 'style')[0]?.attrs['basestyle'] ?? 'Normal Text';
  }

  private typeOf(para: XmlElement): string {
    const name = this.styleName(para);
    return this.styles.typeOf(name) ?? name;
  }

  /** The texts of a paragraph, each with its whole style (the style of the paragraph and its own). */
  private texts(para: XmlElement, withParagraphStyle: boolean): XmlElement[] {
    const own = elements(para, 'style')[0];
    const name = this.styleName(para);
    const flag = (t: XmlElement, attribute: string): boolean => on(t.attrs[attribute] ?? (withParagraphStyle ? this.styles.attribute(own, name, attribute) : undefined));
    return elements(para, 'text').map((t) => {
      // A font or size of the text's own, or of the paragraph's own style: the base styles say the script's.
      const font = t.attrs['font'] ?? own?.attrs['font'];
      const size = t.attrs['size'] ?? own?.attrs['size'];
      const style = [
        flag(t, 'bold') ? 'Bold' : '',
        flag(t, 'italic') ? 'Italic' : '',
        flag(t, 'underline') ? 'Underline' : '',
        flag(t, 'strikethrough') ? 'Strikeout' : '',
        withParagraphStyle && on(this.styles.attribute(own, name, 'allcaps')) ? 'AllCaps' : '',
      ].filter(Boolean);
      return el('Text', { Style: style.join('+'), ...(font ? { Font: font } : {}), ...(size ? { Size: size } : {}) }, [textContent(t)]);
    });
  }

  private paragraph(para: XmlElement, withNotes = true): XmlElement {
    const own = elements(para, 'style')[0];
    const name = this.styleName(para);
    const type = this.typeOf(para);
    const attrs: Record<string, string> = { Type: type };
    const number = para.attrs['number'];
    if (type === 'Scene Heading' && this.numbered && number?.trim()) attrs['Number'] = number.trim();
    const alignment = ALIGNMENT[this.styles.attribute(own, name, 'align') ?? ''];
    if (alignment && alignment !== 'Left') attrs['Alignment'] = alignment;
    if (on(this.styles.attribute(own, name, 'pagebreakbefore'))) attrs['StartsNewPage'] = 'Yes';
    const children: XmlElement[] = withNotes ? notesOf(para) : [];
    const synopsis = para.attrs['synopsis'];
    if (synopsis?.trim()) {
      // A scene's synopsis is its summary; elsewhere it is written before the paragraph ("= …").
      if (type === 'Scene Heading') children.push(el('SceneProperties', {}, [linesOf('Summary', synopsis)]));
      else children.push(linesOf('ScriptNote', synopsis, '= '));
    }
    return el('Paragraph', attrs, [...children, ...this.texts(para, true)]);
  }

  /** The script: one paragraph each, the two speeches of a dual dialogue put together. */
  private content(): XmlElement {
    const paras = elements(elements(this.root, 'paragraphs')[0]!, 'para');
    const out: XmlElement[] = [];
    const isDual = (p: XmlElement): boolean => this.typeOf(p) === 'Character' && on(elements(p, 'style')[0]?.attrs['dualdialogue']);
    /** A speech from its character: where it ends. */
    const speechEnd = (from: number): number => {
      let i = from + 1;
      while (i < paras.length && ['Dialogue', 'Parenthetical', 'Lyrics'].includes(this.typeOf(paras[i]!))) i++;
      return i;
    };
    for (let i = 0; i < paras.length; i++) {
      const p = paras[i]!;
      // The first character of a dual dialogue is marked (the second may be too): the next speech is the right one.
      if (isDual(p)) {
        const leftEnd = speechEnd(i);
        if (leftEnd < paras.length && this.typeOf(paras[leftEnd]!) === 'Character') {
          const rightEnd = speechEnd(leftEnd);
          const speeches = paras.slice(i, rightEnd);
          // Notes on a character's name have no place inside the two columns: they follow them.
          const notes = speeches.filter((s) => this.typeOf(s) === 'Character').flatMap(notesOf);
          // A page break before the first speech is before the pair.
          const inside = speeches.map((s) => this.paragraph(s, this.typeOf(s) !== 'Character'));
          const attrs: Record<string, string> = inside[0]!.attrs['StartsNewPage'] ? { StartsNewPage: 'Yes' } : {};
          const pair = inside.map((q) => el(q.name, Object.fromEntries(Object.entries(q.attrs).filter(([k]) => k !== 'StartsNewPage')), [...q.children]));
          out.push(el('Paragraph', attrs, [...notes, el('DualDialogue', {}, pair)]));
          i = rightEnd - 1;
          continue;
        }
      }
      out.push(this.paragraph(p));
    }
    return el('Content', {}, out);
  }

  /** Where each kind of paragraph starts and ends, for text the import must set apart with spaces. */
  private settings(): XmlElement[] {
    const page = elements(this.root, 'settings')[0]?.attrs ?? {};
    const length = (value: string | undefined, otherwise: number): number => {
      const n = Number(value ?? otherwise);
      return Number.isFinite(n) ? n : otherwise;
    };
    const marginLeft = length(page['margin_left'], 381);
    const textRight = length(page['page_width'], 2159) - length(page['margin_right'], 254);
    return Object.entries(TYPE_OF_STYLE).map(([style, type]) => {
      const left = (marginLeft + length(this.styles.attribute(undefined, style, 'leftindent'), 0)) / PER_INCH;
      const right = (textRight - length(this.styles.attribute(undefined, style, 'rightindent'), 0)) / PER_INCH;
      return el('ElementSettings', { Type: type }, [el('ParagraphSpec', { LeftIndent: left.toFixed(2), RightIndent: right.toFixed(2) })]);
    });
  }

  private titlePage(): XmlElement {
    const paras = elements(elements(this.root, 'titlepage')[0] ?? el('titlepage', {}), 'para');
    const content = paras.map((p) => {
      const alignment = ALIGNMENT[elements(p, 'style')[0]?.attrs['align'] ?? ''] ?? 'Left';
      return el('Paragraph', { Alignment: alignment }, this.texts(p, false));
    });
    return el('TitlePage', {}, [el('Content', {}, content)]);
  }

  private headerAndFooter(): XmlElement {
    const page = elements(this.root, 'settings')[0]?.attrs ?? {};
    return el('HeaderAndFooter', {}, [
      el('Header', {}, [el('Paragraph', {}, pageTextParts(page['page_header'] ?? ''))]),
      el('Footer', {}, [el('Paragraph', {}, pageTextParts(page['page_footer'] ?? ''))]),
    ]);
  }

  document(): XmlElement {
    return el('FinalDraft', {}, [this.content(), this.headerAndFooter(), ...this.settings(), this.titlePage()]);
  }
}

// ---------------------------------------------------------------------------

/** Imports the XML document of a Fade In file (see `fadeInDocument` to take it out of the file). */
export function fromFadeIn(xml: string, options: FdxImportOptions = {}): FadeInImportResult {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch (e) {
    throw new FadeInImportError('notXml', e instanceof XmlError ? e.message : String(e));
  }
  if (root.name !== 'document' || !elements(root, 'paragraphs').length) {
    // An Open Screenplay Format document says so; one without paragraphs holds no script.
    if (root.name === 'document' && /open screenplay format/i.test(root.attrs['type'] ?? '')) throw new FadeInImportError('noScript');
    throw new FadeInImportError('notFadeIn', root.name);
  }
  try {
    return fountainFromFdxTree(new Translator(root).document(), options);
  } catch (e) {
    if (e instanceof FdxImportError) throw new FadeInImportError('noScript');
    throw e;
  }
}
