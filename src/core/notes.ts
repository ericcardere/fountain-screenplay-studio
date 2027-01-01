/**
 * Musical notes: the symbol printed before lyrics, and the notes a writer types around them.
 * Courier Prime has none of them, so each output draws them itself (see the PDF's symbols and
 * the notes font of the preview and the HTML export).
 */

const QUARTER = 0x2669;

/** Quarter note, eighth note, beamed eighth notes, beamed sixteenth notes. */
export const MUSICAL_NOTES: ReadonlySet<string> = new Set([0, 1, 2, 3].map((i) => String.fromCharCode(QUARTER + i)));

/** One eighth note, and two beamed ones: the symbols offered before lyrics. */
export const EIGHTH_NOTE = String.fromCharCode(QUARTER + 1);
export const BEAMED_NOTES = String.fromCharCode(QUARTER + 2);

export function isMusicalNote(ch: string | undefined): boolean {
  return ch !== undefined && MUSICAL_NOTES.has(ch);
}

/**
 * What a note is made of. Lengths are in points for text of 12 points: x from the left of the
 * note's cell (one column, 7.2 points wide), y up from the baseline. Shapes may overlap; each
 * is filled.
 */
export type NoteShape =
  /** A note head: an ellipse tilted by `HEAD_TILT` degrees, as on printed music. */
  | { readonly kind: 'head'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  /** A stem. */
  | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  /** A beam. */
  | { readonly kind: 'polygon'; readonly points: readonly (readonly [number, number])[] }
  /** A flag: a closed outline of cubic Bézier curves (two control points, then the end), from `start`. */
  | { readonly kind: 'curves'; readonly start: readonly [number, number]; readonly curves: readonly (readonly [number, number, number, number, number, number])[] };

export const HEAD_TILT = 20;

function single(flag: boolean): NoteShape[] {
  const shapes: NoteShape[] = [
    { kind: 'head', cx: 2.5, cy: 1.3, rx: 1.9, ry: 1.25 },
    { kind: 'rect', x: 3.85, y: 1.4, w: 0.55, h: 7.3 },
  ];
  if (flag) {
    shapes.push({
      kind: 'curves',
      start: [4.4, 8.7],
      curves: [
        [4.6, 7.2, 6.7, 6.6, 6.1, 4.2],
        [6.0, 5.5, 5.0, 6.3, 4.4, 6.7],
      ],
    });
  }
  return shapes;
}

function beamed(beams: number): NoteShape[] {
  const shapes: NoteShape[] = [
    { kind: 'head', cx: 1.7, cy: 1.0, rx: 1.4, ry: 0.95 },
    { kind: 'head', cx: 5.1, cy: 2.0, rx: 1.4, ry: 0.95 },
    { kind: 'rect', x: 2.7, y: 1.1, w: 0.5, h: 7.6 },
    { kind: 'rect', x: 6.1, y: 2.1, w: 0.5, h: 7.6 },
  ];
  for (let b = 0; b < beams; b++) {
    const top = 8.7 - b * 1.9;
    shapes.push({
      kind: 'polygon',
      points: [
        [2.7, top - 1.2],
        [6.6, top - 0.2],
        [6.6, top + 1.0],
        [2.7, top],
      ],
    });
  }
  return shapes;
}

/** The shapes of a musical note (see `MUSICAL_NOTES`); those of beamed sixteenth notes for anything else. */
export function noteShapes(ch: string): readonly NoteShape[] {
  switch (ch.charCodeAt(0) - QUARTER) {
    case 0:
      return single(false);
    case 1:
      return single(true);
    case 2:
      return beamed(1);
    default:
      return beamed(2);
  }
}
