// Renders media/icon.svg to media/icon.png (256 × 256, transparent corners), the Marketplace icon.
// The Marketplace refuses SVG icons, so run `npm run icon` after changing the SVG.
// Uses a local Chrome or Chromium in headless mode; set CHROME to its path if it is elsewhere.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const candidates = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const chrome = candidates.find((p) => existsSync(p));
if (!chrome) {
  console.error('Chrome or Chromium not found. Set CHROME to its path.');
  process.exit(1);
}

const size = 256;
const svg = pathToFileURL(resolve('media/icon.svg')).href;
const out = resolve('media/icon.png');
const dir = mkdtempSync(join(tmpdir(), 'fss-icon-'));
try {
  const page = join(dir, 'icon.html');
  writeFileSync(page, `<!doctype html><html style="background:transparent"><body style="margin:0;background:transparent"><img src="${svg}" width="${size}" height="${size}" style="display:block"></body></html>`);
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
    `--user-data-dir=${join(dir, 'profile')}`, '--force-device-scale-factor=1',
    '--default-background-color=00000000', `--window-size=${size},${size}`,
    `--screenshot=${out}`, pathToFileURL(page).href,
  ], { stdio: 'ignore' });
  console.log(`Wrote ${out}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
