/**
 * Sides: the scenes of one or several characters, to print for the actors who play them.
 * A scene is theirs when they speak in it or are named in its action (as in the statistics).
 */

import type { DialogueBlock, Element, Script } from '../ast';
import { characterKey } from './characters';
import { scriptStats } from './stats';

export interface Sides {
  /** The script reduced to these scenes: no title page, no forced page breaks. */
  readonly script: Script;
  /** The scenes kept (indexes among the scenes of the whole script, from 0). */
  readonly scenes: readonly number[];
  /** Source lines of the speeches of the chosen characters (to highlight them). */
  readonly speechLines: ReadonlySet<number>;
}

/** The scenes where one of `names` speaks or is named in the action, as a script of its own. */
export function sidesOf(script: Script, names: readonly string[]): Sides {
  const wanted = new Set(names.map(characterKey).filter(Boolean));
  const theirs = new Set(
    scriptStats(script)
      .scenes.filter((s) => s.cast.some((c) => wanted.has(c.name)))
      .map((s) => s.index),
  );
  const speechLines = new Set<number>();
  const speech = (block: DialogueBlock): void => {
    if (!wanted.has(characterKey(block.character.name.text))) return;
    for (let line = block.range.start.line; line <= block.range.end.line; line++) speechLines.add(line);
  };

  const elements: Element[] = [];
  let scene = -1;
  for (const el of script.elements) {
    if (el.kind === 'sceneHeading') scene++;
    if (!theirs.has(scene) || el.kind === 'pageBreak') continue;
    elements.push(el);
    if (el.kind === 'dialogueBlock') speech(el);
    else if (el.kind === 'dualDialogue') {
      speech(el.left);
      speech(el.right);
    }
  }
  return { script: { ...script, titlePage: null, elements }, scenes: [...theirs].sort((a, b) => a - b), speechLines };
}
