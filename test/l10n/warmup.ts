import { existsSync, readFileSync } from 'node:fs';

/**
 * A first start, for VS Code to pick up the language pack just installed. It does so in the
 * background, by writing the pack in its list: closed before that, it would be in English again.
 */
export async function run(): Promise<void> {
  const list = process.env['LANGUAGE_PACKS'];
  if (!list) throw new Error('LANGUAGE_PACKS says where VS Code keeps its list of language packs');
  const ready = (): boolean => existsSync(list) && readFileSync(list, 'utf8').includes('"fr"');
  const start = Date.now();
  while (!ready()) {
    if (Date.now() - start > 30000) throw new Error(`no French in ${list} after 30 seconds`);
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log(`French was picked up after ${Date.now() - start} ms`);
}
