/**
 * Smart Enter: what pressing Enter at the end of a line should insert.
 *
 * - After a scene heading or a transition: a blank line too, because Fountain
 *   needs one (without it, the heading or transition becomes something else).
 * - After a character name or a parenthetical: a plain line break, without
 *   carrying the indentation over, ready for the dialogue.
 * - Just before the closing bracket of such a line, which the editor typed by itself:
 *   the same, and the bracket stays where it is.
 * - Anywhere else: the editor's usual Enter.
 */

import {
  hasSceneHeadingPrefix,
  isForcedCharacter,
  isForcedSceneHeading,
  isForcedTransition,
  isNaturalCharacterCue,
  isNaturalTransition,
  isParenthetical,
  isWhitespaceOnly,
} from '../parser/patterns';

export type EnterAction = 'default' | 'newline' | 'blankLine';

function isCue(trimmed: string): boolean {
  return isForcedCharacter(trimmed) || isNaturalCharacterCue(trimmed);
}

/** Whether line `index` sits inside a dialogue block (its paragraph starts with a character name). */
function inDialogue(lines: readonly string[], index: number): boolean {
  let start = index;
  while (start > 0 && !isWhitespaceOnly(lines[start - 1] ?? '')) start--;
  if (start === index) return false;
  return isCue((lines[start] ?? '').trim());
}

/** Whether all that is left of the line after the cursor is the bracket that closes one opened before it: `(beat|)`. */
function beforeClosingBracket(text: string, character: number): boolean {
  if (text.slice(character).trim() !== ')') return false;
  const before = text.slice(0, character);
  return before.lastIndexOf('(') > before.lastIndexOf(')');
}

/**
 * What Enter does at this place. When it is not 'default', the line is complete: the break
 * goes at its end, after the closing bracket if the cursor was just before it.
 */
export function enterAction(lines: readonly string[], line: number, character: number): EnterAction {
  const text = lines[line];
  if (text === undefined || (text.slice(character).trim() !== '' && !beforeClosingBracket(text, character))) return 'default';
  const trimmed = text.trim();
  if (trimmed === '') return 'default';
  if (isParenthetical(trimmed)) return inDialogue(lines, line) ? 'newline' : 'default';
  const previousBlank = line === 0 || isWhitespaceOnly(lines[line - 1] ?? '');
  if (!previousBlank) return 'default';
  if (isForcedSceneHeading(trimmed) || hasSceneHeadingPrefix(trimmed)) return 'blankLine';
  if (isForcedTransition(trimmed) || isNaturalTransition(trimmed)) return 'blankLine';
  // Other forcing marks (centered text, action, lyrics, section, synopsis, note…) come
  // before a character name, as in the parser.
  if (/^(?:[!~=#<>]|\[\[)/.test(trimmed)) return 'default';
  if (isCue(trimmed)) return 'newline';
  return 'default';
}
