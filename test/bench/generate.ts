/**
 * Generates a synthetic feature-length screenplay (no copyrighted text).
 * About 120 pages: ~190 KB, ~6,500 lines, using every kind of element.
 */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = (
  'the a light door window rain night slowly she he looks turns away towards table glass coffee ' +
  'phone rings silence street car engine waits smiles never again maybe tomorrow city river bridge ' +
  'old young hands eyes voice quietly suddenly runs stops listens remembers letter photograph station'
).split(' ');
const NAMES = ['ÉLODIE', 'MARC', 'JEAN-PIERRE', 'SOPHIE', 'THE INSPECTOR', 'NADIA', 'BOB', 'LUCAS'];
const PLACES = ['KITCHEN', 'POLICE STATION', 'TRAIN STATION', 'APARTMENT', 'RIVERBANK', 'CAR', 'CAFÉ DU PORT'];
const TIMES = ['DAY', 'NIGHT', 'MORNING', 'EVENING', 'CONTINUOUS'];

export function generateScript(targetBytes = 190_000, seed = 7): string {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const sentence = (min: number, max: number): string => {
    const n = min + Math.floor(r() * (max - min));
    const ws: string[] = [];
    for (let i = 0; i < n; i++) ws.push(pick(WORDS));
    let s = ws.join(' ');
    if (r() < 0.15) s = s.replace(/(\w+) (\w+)/, '*$1 $2*');
    if (r() < 0.05) s += ' [[check this]]';
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  };
  const out: string[] = ['Title: Synthetic Feature', 'Author: Benchmark', 'Draft date: 2026-11-07', ''];
  let scene = 0;
  let size = 0;
  while (size < targetBytes) {
    scene++;
    const parts: string[] = [];
    if (scene % 25 === 1) parts.push(`# Act ${Math.ceil(scene / 25)}`, '');
    parts.push(`${pick(['INT.', 'EXT.', 'INT./EXT.'])} ${pick(PLACES)} - ${pick(TIMES)} #${scene}#`, '');
    if (r() < 0.3) parts.push(`= ${sentence(6, 12)}`, '');
    const beats = 6 + Math.floor(r() * 8);
    for (let b = 0; b < beats; b++) {
      if (r() < 0.4) {
        parts.push(sentence(10, 30), r() < 0.3 ? sentence(8, 20) : '', '');
      } else {
        const name = pick(NAMES);
        parts.push(r() < 0.1 ? `${name} (V.O.)` : name);
        if (r() < 0.3) parts.push(`(${sentence(2, 5).toLowerCase().replace('.', '')})`);
        parts.push(sentence(4, 18));
        if (r() < 0.3) parts.push(sentence(4, 12));
        parts.push('');
        if (r() < 0.05) parts.push(`${pick(NAMES)} ^`, sentence(3, 8), '');
      }
    }
    if (r() < 0.2) parts.push('/* cut:', sentence(10, 20), '*/', '');
    if (r() < 0.3) parts.push(pick(['CUT TO:', 'SMASH CUT TO:', '> FADE OUT.']), '');
    const chunk = parts.join('\n') + '\n';
    out.push(chunk);
    size += chunk.length;
  }
  out.push('> THE END <', '');
  return out.join('\n');
}
