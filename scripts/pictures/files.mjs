/** Pictures of the files the extension exports: a page of a PDF, a web page on a phone. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decode, frame } from './png.mjs';
import { connect, until, wait } from './vscode.mjs';

/** The file just exported in the folder of the scripts, once it is written. */
export async function exported(d, name) {
  const file = await until(() => readdirSync(d.folder).find((f) => name.test(f)), 'the exported file');
  await wait(500);
  return join(d.folder, file);
}

const scratch = async (work) => { const folder = mkdtempSync(join(tmpdir(), 'fountain-picture-')); try { return await work(folder); } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } };

/** The first page of a PDF, as macOS draws it, two pixels for a point. */
export const firstPage = (pdf) => scratch((folder) => {
  execFileSync('qlmanage', ['-t', '-s', '1584', '-o', folder, pdf], { stdio: 'ignore' });
  return decode(readFileSync(join(folder, `${basename(pdf)}.png`)));
});

/** A part of a picture, in points. */
export function part({ width, data }, points) {
  const [x, y, w, h] = points.map((n) => Math.round(n * 2)), out = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) data.copy(out, row * w * 4, ((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4);
  return { width: w, height: h, data: out };
}

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** A web page as a phone shows it, drawn by a Chrome without a window and with an empty profile. */
export const onPhone = (file, [width, height]) => scratch(async (folder) => {
  if (!existsSync(CHROME)) throw new Error('this picture needs Google Chrome');
  const port = 9713, chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank'], { stdio: 'ignore' });
  try {
    const target = await until(() => fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((all) => all.find((t) => t.type === 'page'), () => null), 'Chrome', 20000);
    const { send, close } = await connect(target.webSocketDebuggerUrl);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: pathToFileURL(file).href });
    await wait(1500);
    const shot = (await send('Page.captureScreenshot', { format: 'png' })).result.data;
    close();
    return frame(decode(Buffer.from(shot, 'base64')), { radius: 56, line: 12, colour: [38, 40, 46] });
  } finally {
    const closed = new Promise((done) => chrome.once('exit', done));
    chrome.kill();
    await closed;
  }
});
