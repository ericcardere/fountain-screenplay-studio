import { readFileSync, writeFileSync } from 'node:fs';
import { syncManifest, syncGuide } from './manifest';

const read = (p: string): Record<string, unknown> => JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
/** Invisible characters (the no-break spaces that keep no box in the editor) are written as escapes. */
const visible = (json: string): string => json.replace(/[\u00a0\u2000-\u200f\u2028\u2029\u202f\u3000\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const write = (p: string, data: unknown): void => writeFileSync(p, visible(JSON.stringify(data, null, 2)) + '\n');

const result = syncManifest(read('package.json'), read('package.nls.json'), read('package.nls.fr.json'));
write('package.json', result.pkg);
write('package.nls.json', result.nlsEn);
write('package.nls.fr.json', result.nlsFr);
writeFileSync('docs/guide.md', syncGuide(readFileSync('docs/guide.md', 'utf8')));
console.log('package.json, translations and guide updated.');
