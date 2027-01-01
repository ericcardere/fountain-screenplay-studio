/**
 * Takes the pictures of the README and of the guide, and writes them in `docs/images`:
 *
 *     npm run package
 *     npm run pictures                      (all of them)
 *     npm run pictures -- scenes quick-fix  (these)
 *
 * They are taken in a VS Code with an empty profile and this extension alone, on a made-up
 * script, and never of the screen of the computer. macOS only, since the pages of the guide
 * show the Mac. `list.mjs` says what is in each picture. With `--stay`, VS Code stays open and the
 * next run uses it, which is quicker while a picture is being prepared.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PICTURES } from './list.mjs';
import { decode, encode, frame } from './png.mjs';
import { makeScripts } from './scripts.mjs';
import { install, open, wait } from './vscode.mjs';

const root = resolve(import.meta.dirname, '../..'), tmp = process.env['PICTURES_TMP'] ?? join(tmpdir(), 'fountain-pictures'), out = join(root, 'docs/images');
const asked = process.argv.slice(2), stay = asked.includes('--stay'), names = asked.filter((a) => !a.startsWith('--'));
const unknown = names.filter((n) => !PICTURES[n]);
if (unknown.length) throw new Error(`no such picture: ${unknown.join(', ')}`);
const todo = names.length ? names : Object.keys(PICTURES);

const scripts = join(tmp, 'scripts'), PORTS = [9711, 9712];
mkdirSync(out, { recursive: true });
rmSync(scripts, { recursive: true, force: true });
mkdirSync(scripts, { recursive: true });
await makeScripts(root, scripts);

const running = await Promise.all(PORTS.map((port) => fetch(`http://127.0.0.1:${port}/json`).then(() => true, () => false)));
if (!running.some(Boolean)) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const vsix = join(root, `fountain-screenplay-studio-${version}.vsix`);
  if (!existsSync(vsix)) throw new Error(`${vsix} is missing: run "npm run package" first.`);
  install(root, tmp, vsix);
}

// Two windows at the same time when there is enough to do, each with its own profile.
const failed = [], take = [...todo];
await Promise.all(PORTS.slice(0, todo.length > 6 ? 2 : 1).map(async (port) => {
  const d = await open({ root, tmp, port, scripts });
  await d.size(1000, 700);
  await wait(1500);
  for (let name; (name = take.shift()); ) {
    const start = Date.now();
    const once = async () => { await d.clean(); return await PICTURES[name](d); };
    try {
      const what = await once().catch(once); // a window may be late: twice before giving up
      const picture = encode(Array.isArray(what) ? frame(decode(await d.shoot(what))) : what);
      writeFileSync(join(out, `${name}.png`), picture.file);
      console.log(`${name.padEnd(22)} ${String(picture.width / 2).padStart(4)} x ${String(picture.height / 2).padEnd(4)} ${String(Math.round(picture.file.length / 1024)).padStart(4)} KB  ${((Date.now() - start) / 1000).toFixed(1)} s`);
    } catch (error) {
      failed.push(name);
      console.log(`${name.padEnd(22)} FAILED: ${error.message.split('\n')[0]}`);
      writeFileSync(join(tmp, `failed-${name}.png`), await d.shoot([0, 0, 1000, 700]).catch(() => Buffer.alloc(0)));
    }
  }
  if (stay) d.close(); else d.quit();
}));
if (failed.length) { console.log(`not taken: ${failed.join(', ')}`); process.exitCode = 1; }
process.exit();
