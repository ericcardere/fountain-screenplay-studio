/**
 * Test helpers: a compact, readable rendering of the syntax tree.
 *
 *   sceneHeading: EXT. BRICK'S POOL - DAY
 *   character: STEEL
 *     parenthetical: (pause)
 *     dialogue: No, everybody we've put away!
 *
 * Inline markup is shown as <b>…</b>, <i>…</i>, <u>…</u>, [[note]] and ⏎ for line breaks.
 */

import type { DialogueBlock, Element, Inline, Pos, Range, Script } from '../../src/core';

export function inlineText(nodes: readonly Inline[]): string {
  let s = '';
  for (const n of nodes) {
    switch (n.kind) {
      case 'text':
        s += n.value;
        break;
      case 'lineBreak':
        s += '⏎';
        break;
      case 'note':
        s += `[[${n.text}]]`;
        break;
      case 'emphasis': {
        const tag = n.style === 'bold' ? 'b' : n.style === 'italic' ? 'i' : 'u';
        s += `<${tag}>${inlineText(n.children)}</${tag}>`;
        break;
      }
    }
  }
  return s;
}

function dialogueLines(block: DialogueBlock, indent: string): string[] {
  const c = block.character;
  const cue =
    (c.forceMarker ? '@' : '') +
    c.name.text +
    c.extensions.map((e) => ' ' + e.text).join('') +
    (c.dualMarker ? ' ^' : '');
  const out = [`${indent}character: ${cue}`];
  for (const child of block.children) {
    out.push(`${indent}  ${child.kind}: ${inlineText(child.content)}`);
  }
  return out;
}

export function elementLines(el: Element): string[] {
  switch (el.kind) {
    case 'sceneHeading': {
      const num = el.sceneNumber ? ` #${el.sceneNumber.text}#` : '';
      return [`sceneHeading: ${el.forceMarker ? '.' : ''}${inlineText(el.content)}${num}`];
    }
    case 'action':
      return [`action: ${el.forceMarker ? '!' : ''}${inlineText(el.content)}`];
    case 'centered':
      return [`centered: ${inlineText(el.content)}`];
    case 'transition':
      return [`transition: ${el.forceMarker ? '>' : ''}${inlineText(el.content)}`];
    case 'lyrics':
      return [`lyrics: ${inlineText(el.content)}`];
    case 'section':
      return [`section(${el.depth}): ${el.title.text}`];
    case 'synopsis':
      return [`synopsis: ${inlineText(el.content)}`];
    case 'noteBlock':
      return [`noteBlock: ${el.notes.map((n) => `[[${n.text}]]`).join(' ')}`];
    case 'pageBreak':
      return ['pageBreak'];
    case 'dialogueBlock':
      return dialogueLines(el, '');
    case 'dualDialogue':
      return ['dualDialogue:', ...dialogueLines(el.left, '  '), ...dialogueLines(el.right, '  ')];
  }
}

export function summarize(script: Script): string[] {
  const out: string[] = [];
  if (script.titlePage) {
    for (const e of script.titlePage.entries) {
      out.push(`title: ${e.key.text} = ${e.values.map(inlineText).join(' | ')}`);
    }
  }
  for (const el of script.elements) out.push(...elementLines(el));
  return out;
}

/** Recomputes a position from an offset, independently of the parser. */
export function expectedPos(source: string, offset: number): Pos {
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < offset; i++) {
    const c = source[i];
    if (c === '\r') {
      if (source[i + 1] === '\n') {
        if (i + 1 >= offset) break;
        i++;
      }
      line++;
      lineStart = i + 1;
    } else if (c === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, character: offset - lineStart, offset };
}

/** Source text covered by a range. */
export function slice(source: string, range: Range): string {
  return source.slice(range.start.offset, range.end.offset);
}
