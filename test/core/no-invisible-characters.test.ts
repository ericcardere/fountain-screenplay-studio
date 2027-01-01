/**
 * Source code must not contain invisible characters (no-break spaces, line
 * separators, zero-width spaces…): write them as escapes such as \u00a0 instead.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const INVISIBLE = /[\u00a0\u2000-\u200f\u2028\u2029\u202f\u3000\ufeff]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === '__snapshots__' ? [] : files(p)) : /\.(ts|json|css|mjs)$/.test(f) ? [p] : [];
  });
}

it('keeps invisible characters out of the source code', () => {
  const offenders = [...files('src'), ...files('test'), ...files('syntaxes'), 'package.json', 'package.nls.json', 'package.nls.fr.json'].filter((f) => INVISIBLE.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
