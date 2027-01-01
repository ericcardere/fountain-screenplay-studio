/**
 * Document outline: sections (#, ##, ###…) containing scenes.
 *
 * - A section contains everything up to the next section of the same or a higher level.
 * - A scene contains everything up to the next scene heading or section.
 * - Scenes before any section sit at the top level.
 */

import type { Pos, Range, Script } from '../ast';
import { inlineToPlainText } from '../parser/inline';

export interface OutlineNode {
  readonly kind: 'section' | 'scene';
  /** Plain text title (notes and emphasis markers removed). */
  readonly title: string;
  /** Section depth (1 for "#"); 0 for scenes. */
  readonly depth: number;
  /** From the heading to the end of the last element it contains. */
  readonly range: Range;
  /** The heading line itself. */
  readonly selectionRange: Range;
  readonly sceneNumber: string | null;
  /** Text of a synopsis placed right after the heading, if any. */
  readonly synopsis: string | null;
  readonly children: readonly OutlineNode[];
}

export interface Outline {
  readonly titlePage: Range | null;
  readonly nodes: readonly OutlineNode[];
}

interface Builder {
  kind: 'section' | 'scene';
  title: string;
  depth: number;
  start: Pos;
  end: Pos;
  selectionRange: Range;
  sceneNumber: string | null;
  synopsis: string | null;
  children: Builder[];
}

function freeze(b: Builder): OutlineNode {
  return {
    kind: b.kind,
    title: b.title,
    depth: b.depth,
    range: { start: b.start, end: b.end },
    selectionRange: b.selectionRange,
    sceneNumber: b.sceneNumber,
    synopsis: b.synopsis,
    children: b.children.map(freeze),
  };
}

export function outline(script: Script): Outline {
  const roots: Builder[] = [];
  const sections: Builder[] = [];
  let scene: Builder | null = null;
  /** Node created by the previous element (a synopsis right after it is its synopsis). */
  let justOpened: Builder | null = null;

  const container = (): Builder[] => sections[sections.length - 1]?.children ?? roots;
  const extend = (end: Pos): void => {
    for (const s of sections) s.end = end;
    if (scene) scene.end = end;
  };

  for (const el of script.elements) {
    if (el.kind === 'section') {
      scene = null;
      while ((sections[sections.length - 1]?.depth ?? 0) >= el.depth) sections.pop();
      const node: Builder = {
        kind: 'section',
        title: el.title.text,
        depth: el.depth,
        start: el.range.start,
        end: el.range.end,
        selectionRange: el.range,
        sceneNumber: null,
        synopsis: null,
        children: [],
      };
      container().push(node);
      extend(el.range.end);
      sections.push(node);
      justOpened = node;
      continue;
    }
    if (el.kind === 'sceneHeading') {
      const node: Builder = {
        kind: 'scene',
        title: inlineToPlainText(el.content).replace(/\s+/g, ' ').trim(),
        depth: 0,
        start: el.range.start,
        end: el.range.end,
        selectionRange: el.range,
        sceneNumber: el.sceneNumber?.text ?? null,
        synopsis: null,
        children: [],
      };
      container().push(node);
      scene = node;
      extend(el.range.end);
      justOpened = node;
      continue;
    }
    if (el.kind === 'synopsis' && justOpened && justOpened.synopsis === null) {
      justOpened.synopsis = inlineToPlainText(el.content).trim();
    } else {
      justOpened = null;
    }
    extend(el.range.end);
  }

  return { titlePage: script.titlePage?.range ?? null, nodes: roots.map(freeze) };
}
