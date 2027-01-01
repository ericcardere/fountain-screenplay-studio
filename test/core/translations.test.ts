/**
 * Every interface text must exist in English and in French:
 * - package.nls.json / package.nls.fr.json (manifest: commands, settings…)
 * - vscode.l10n.t('…') calls / l10n/bundle.l10n.fr.json (runtime texts)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const json = (p: string): Record<string, string> => JSON.parse(readFileSync(p, 'utf8')) as Record<string, string>;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('translations', () => {
  it('translates every manifest text, and the manifest uses only defined keys', () => {
    const en = json('package.nls.json');
    const fr = json('package.nls.fr.json');
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    const used = [...readFileSync('package.json', 'utf8').matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]);
    for (const key of used) expect(en, `missing manifest text ${key}`).toHaveProperty([key as string]);
  });

  it('translates every runtime text', () => {
    const bundle = json('l10n/bundle.l10n.fr.json');
    const used = new Set<string>();
    for (const f of files('src/extension')) {
      for (const m of readFileSync(f, 'utf8').matchAll(/l10n\.t\(\s*'((?:[^'\\]|\\.)*)'/g)) used.add((m[1] ?? '').replace(/\\'/g, "'"));
    }
    expect(used.size).toBeGreaterThan(3);
    for (const text of used) expect(bundle, `missing French text for "${text}"`).toHaveProperty([text]);
    for (const key of Object.keys(bundle)) expect(used.has(key), `unused French text "${key}"`).toBe(true);
  });
});
