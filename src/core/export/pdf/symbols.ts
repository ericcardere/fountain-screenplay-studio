/**
 * Musical notes, common around lyrics, are missing from Courier Prime. Rather than
 * print empty boxes, the PDF draws them as shapes in their character cell (one
 * column wide, sitting on the baseline). The character itself is still written,
 * invisibly, so the text can be searched and copied.
 *
 * The shapes are those of `noteShapes`, which the notes font of the preview and of the HTML
 * export draws too: the same note everywhere.
 */

import { HEAD_TILT, MUSICAL_NOTES, noteShapes, type NoteShape } from '../../notes';
import { num } from './writer';

/** Quarter note, eighth note, beamed eighth notes, beamed sixteenth notes. */
export const DRAWN_SYMBOLS: ReadonlySet<string> = MUSICAL_NOTES;

const K = 0.5523; // Bézier approximation of a quarter circle

/** A filled note head: ellipse centred on (cx, cy), tilted like a printed note. */
function head(cx: number, cy: number, rx: number, ry: number): string {
  const a = (HEAD_TILT * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    'q',
    `${num(c)} ${num(s)} ${num(-s)} ${num(c)} ${num(cx)} ${num(cy)} cm`,
    `${num(rx)} 0 m`,
    `${num(rx)} ${num(ry * K)} ${num(rx * K)} ${num(ry)} 0 ${num(ry)} c`,
    `${num(-rx * K)} ${num(ry)} ${num(-rx)} ${num(ry * K)} ${num(-rx)} 0 c`,
    `${num(-rx)} ${num(-ry * K)} ${num(-rx * K)} ${num(-ry)} 0 ${num(-ry)} c`,
    `${num(rx * K)} ${num(-ry)} ${num(rx)} ${num(-ry * K)} ${num(rx)} 0 c`,
    'f',
    'Q',
  ].join(' ');
}

function rect(x: number, y: number, w: number, h: number): string {
  return `${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`;
}

function polygon(points: readonly (readonly [number, number])[]): string {
  return `${points.map(([px, py], i) => `${num(px)} ${num(py)} ${i ? 'l' : 'm'}`).join(' ')} h f`;
}

function shape(s: NoteShape, x: number, y: number): string {
  switch (s.kind) {
    case 'head':
      return head(x + s.cx, y + s.cy, s.rx, s.ry);
    case 'rect':
      return rect(x + s.x, y + s.y, s.w, s.h);
    case 'polygon':
      return polygon(s.points.map(([px, py]) => [x + px, y + py] as const));
    case 'curves':
      return (
        `${num(x + s.start[0])} ${num(y + s.start[1])} m ` +
        s.curves.map((c) => `${c.map((v, i) => num((i % 2 ? y : x) + v)).join(' ')} c`).join(' ') +
        ' h f'
      );
  }
}

/** Drawing operators for a symbol whose cell starts at x, on the baseline y (points). */
export function drawSymbol(ch: string, x: number, y: number): string {
  return noteShapes(ch).map((s) => shape(s, x, y)).join(' ');
}
