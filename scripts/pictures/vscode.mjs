/**
 * Opens a VS Code with an empty profile and this extension alone, and drives it through its
 * debugging port: nothing of the computer's own VS Code is used or shown.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { join } from 'node:path';

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const until = async (test, what, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(80)) { const r = await test(); if (r) return r; } throw new Error(`waited for ${what}`); };

/** The height of a line of the script, in points. */
const LINE = 18;

/** The settings of every picture. What a picture needs besides, it asks for (`settings`). */
const SETTINGS = {
  'workbench.colorTheme': 'Default Light Modern',
  'window.titleBarStyle': 'custom', 'window.menuStyle': 'custom', 'window.dialogStyle': 'custom', 'files.simpleDialog.enable': true,
  'window.commandCenter': false, 'window.restoreWindows': 'none', 'workbench.layoutControl.enabled': false, 'workbench.startupEditor': 'none',
  'workbench.secondarySideBar.defaultVisibility': 'hidden', 'workbench.editor.empty.hint': 'hidden', 'workbench.hover.delay': 60000, 'workbench.tips.enabled': false, 'workbench.commandPalette.history': 0,
  'breadcrumbs.enabled': false, 'editor.minimap.enabled': false, 'editor.stickyScroll.enabled': false, 'editor.occurrencesHighlight': 'off',
  'editor.mouseWheelScrollSensitivity': LINE / 50, // one turn of the wheel, 50 points, is one line
  'editor.selectionHighlight': false, 'editor.cursorBlinking': 'solid', 'keyboard.dispatch': 'keyCode',
  'security.workspace.trust.enabled': false, 'chat.disableAIFeatures': true, 'chat.commandCenter.enabled': false, 'git.enabled': false,
  'update.mode': 'none', 'telemetry.telemetryLevel': 'off', 'extensions.ignoreRecommendations': true,
  // no shell may open: its prompt says the name of the user and of the computer
  'terminal.integrated.profiles.osx': { none: { path: '/usr/bin/true' } }, 'terminal.integrated.defaultProfile.osx': 'none',
  'fountainScreenplayStudio.page.size': 'letter',
};

/** What a picture must never show: whose computer it was taken on. */
const PERSONAL = [userInfo().username, hostname().replace(/\.local$/, ''), homedir(), '/Users/', '/private/', '/var/folders', '/tmp/'];

/** Speaks to a page through its debugging port; a question that gets no answer in 15 seconds is an error. */
export async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('no connection')); });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = (event) => { const answer = JSON.parse(event.data); if (answer.id) { waiting.get(answer.id)?.(answer); waiting.delete(answer.id); } };
  const send = (method, params = {}, ms = 15000) => new Promise((done, fail) => {
    const mine = ++id, late = setTimeout(() => { waiting.delete(mine); fail(new Error(`no answer to ${method}`)); }, ms);
    waiting.set(mine, (answer) => { clearTimeout(late); done(answer); });
    socket.send(JSON.stringify({ id: mine, method, params }));
  });
  return { send, close: () => socket.close() };
}

const program = (root) => {
  const versions = readdirSync(join(root, '.vscode-test')).filter((f) => /^vscode-.*\d$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!versions.length) throw new Error('No VS Code in .vscode-test: run "npx vscode-test --label stable" once.');
  return join(root, '.vscode-test', versions.at(-1), 'Visual Studio Code.app/Contents');
};

export function install(root, tmp, vsix) {
  const extensions = join(tmp, 'extensions');
  rmSync(extensions, { recursive: true, force: true });
  execFileSync(join(program(root), 'Resources/app/bin/code'), ['--install-extension', vsix, `--extensions-dir=${extensions}`, `--user-data-dir=${join(tmp, 'install')}`, '--force'], { stdio: 'ignore' });
}

const answers = (port) => fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => null);

/** Opens VS Code on a folder of scripts, or takes the one already open on this port. */
export async function open({ root, tmp, port, scripts }) {
  const profile = join(tmp, `profile-${port}`), folder = join(tmp, `work-${port}`, 'Scripts'), file = join(profile, 'User/settings.json');
  /** The scripts as they were, and no file exported by an earlier picture. */
  const restore = () => {
    cpSync(scripts, folder, { recursive: true });
    for (const file of readdirSync(folder)) if (!existsSync(join(scripts, file))) rmSync(join(folder, file));
  };
  const settings = (more = {}) => writeFileSync(file, JSON.stringify({ ...SETTINGS, ...more }));
  let started = null;
  if (!(await answers(port))) {
    for (const old of [profile, folder]) rmSync(old, { recursive: true, force: true });
    mkdirSync(join(profile, 'User'), { recursive: true });
    restore(); settings();
    const inside = join(program(root), 'MacOS');
    started = spawn(join(inside, readdirSync(inside)[0]), [folder, `--remote-debugging-port=${port}`, `--extensions-dir=${join(tmp, 'extensions')}`, `--user-data-dir=${profile}`,
      '--locale=en', '--disable-telemetry', '--disable-updates', '--skip-release-notes', '--skip-welcome'], { stdio: 'ignore', detached: true });
    started.unref();
  }
  // While it starts, VS Code may replace its page: start again with the new one until the window is there.
  let link;
  for (const end = Date.now() + 60000; !link; ) {
    if (Date.now() > end) throw new Error('VS Code did not open');
    await wait(400);
    const page = (await answers(port))?.find((x) => x.type === 'page' && /workbench/.test(x.url));
    if (!page) continue;
    try {
      const c = await connect(page.webSocketDebuggerUrl);
      const ready = await c.send('Runtime.evaluate', { expression: `!!document.querySelector('.activitybar .action-label')`, returnByValue: true }, 2000);
      if (ready.result.result.value) link = c; else c.close();
    } catch { /* replaced: look again */ }
  }
  const { send, close } = link;
  const js = async (code) => {
    const { result } = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'error in the page');
    return result.result.value;
  };
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  // The boxes of VS Code let what is behind them show through, as grey stains in a picture.
  await js(`(()=>{const e=document.createElement('style');e.textContent='.quick-input-widget{backdrop-filter:none!important;background:linear-gradient(var(--vscode-quickInput-background),var(--vscode-quickInput-background)),var(--vscode-editor-background)!important}';document.head.append(e)})()`);

  // Mouse and keys

  const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, F1: 112, F2: 113, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, End: 35, Home: 36, PageDown: 34, ' ': 32 };
  const MODS = { alt: 1, ctrl: 2, cmd: 4, shift: 8 };
  /** Presses a key: `key('p', 'cmd')`. */
  const key = async (k, ...mods) => {
    const b = { key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers: mods.reduce((s, m) => s + MODS[m], 0) };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...b, ...(k === 'Enter' ? { text: '\r' } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
    await wait(110);
  };
  /** Puts a text in, all at once. */
  const put = async (text) => { await send('Input.insertText', { text }); await wait(200); };
  /** Types a text letter by letter, for what listens to the keys. */
  const type = async (text) => { for (const c of text) { await send('Input.dispatchKeyEvent', { type: 'keyDown', text: c, key: c, unmodifiedText: c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: c }); await wait(45); } };
  const move = async (x, y) => { for (const dx of [-2, 0]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y }); await wait(60); };
  const click = async ([x, y, w = 0, h = 0], button = 'left') => {
    const at = { x: x + w / 2, y: y + h / 2 };
    await move(at.x, at.y);
    for (const t of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, ...at, button, clickCount: 1 });
    await wait(300);
  };
  const drag = async ([x, y], [X, Y]) => {
    await move(x, y); await wait(350);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    for (let k = 1; k <= 8; k++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + ((X - x) * k) / 8, y: y + ((Y - y) * k) / 8, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: X, y: Y, button: 'left', clickCount: 1 });
    await wait(400);
  };
  const wheel = async (x, y, by) => { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: by }); await wait(250); };

  // What is on the screen: a box is [x, y, width, height]

  const WHERE = `const said=(x)=>((x.getAttribute('aria-label')||'')+' '+(x.textContent||'')).replace(/\\u00a0/g,' ');const box=(e)=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height]};`;
  /** The box of a thing of VS Code, by what it says; menus live apart, in a shadow root. */
  const box = (selector, says = /./, nth = 0) => js(`(()=>{${WHERE}const q=${JSON.stringify(selector)};const all=[...document.querySelectorAll(q)];for(const h of document.querySelectorAll('.shadow-root-host'))if(h.shadowRoot)all.push(...h.shadowRoot.querySelectorAll(q));const e=all.filter(x=>${says}.test(said(x))&&box(x)[2]>0)[${nth}];return e?box(e):null})()`);
  const see = (selector, says, nth) => until(() => box(selector, says, nth), `${selector} ${says ?? ''}`);
  /** Runs code in the page of the preview, the statistics or a form (`D` is its document), the first where `test` is true. */
  const inside = async (test, code) => {
    for (const target of (await answers(port)).filter((x) => x.type === 'iframe' || /vscode-webview/.test(x.url))) {
      const c = await connect(target.webSocketDebuggerUrl);
      const run = async (body) => (await c.send('Runtime.evaluate', { expression: `(()=>{const f=document.querySelector('iframe#active-frame');const D=f?.contentDocument,W=f?.contentWindow;if(!D)return undefined;${WHERE}${body}})()`, returnByValue: true })).result?.result?.value;
      const found = await run(`return !!(${test})`);
      const r = found ? await run(code) : undefined;
      c.close();
      if (found) return r;
    }
    return undefined;
  };
  /** The box of a thing of such a page, in the window. */
  const boxIn = async (test, selector, says = /./, nth = 0) => {
    const b = await inside(test, `const e=[...D.querySelectorAll(${JSON.stringify(selector)})].filter(x=>${says}.test(said(x))&&box(x)[2]>0)[${nth}];return e?[...box(e),W.innerWidth,W.innerHeight]:null`);
    if (!b) return null;
    const frames = await js(`[...document.querySelectorAll('iframe.webview')].filter(f=>getComputedStyle(f).visibility!=='hidden').map(f=>{const b=f.getBoundingClientRect();return [b.x,b.y,b.width,b.height]})`);
    const f = frames.find((x) => Math.abs(x[2] - b[4]) < 2 && Math.abs(x[3] - b[5]) < 2);
    return f ? [b[0] + f[0], b[1] + f[1], b[2], b[3]] : null;
  };
  const seeIn = (test, selector, says, nth) => until(() => boxIn(test, selector, says, nth), `${selector} ${says ?? ''}`);

  // VS Code

  const size = async (width, height) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }); await wait(450); };
  const asked = () => until(() => js(`(()=>{const q=document.querySelector('.quick-input-widget');return !!q&&q.style.display!=='none'})()`), 'the box to type in');
  const chosen = () => js(`(document.querySelector('.quick-input-list .monaco-list-row.focused .label-name')?.textContent??'').replace(/\\u00a0/g,' ')`);
  /** Runs a command by its name, and only if the list has exactly that one. */
  const command = async (name, ms = 600) => {
    await key('F1'); await asked(); await put(name);
    try { await until(async () => (await chosen()) === name, `the command "${name}"`, 4000); } catch (e) { await key('Escape'); throw e; }
    await key('Enter'); await wait(ms);
  };
  const goTo = async (line, column = 1) => { await key('g', 'ctrl'); await asked(); await put(`${line}:${column}`); await key('Enter'); await wait(300); };
  const openFile = async (name) => { await key('p', 'cmd'); await asked(); await put(name); await until(async () => (await chosen()) === name, name, 4000); await key('Enter'); await see('.tab.active', new RegExp(name.replace(/[.]/g, '\\.'))); await wait(700); };
  /** Opens a script with the cursor on the first line that has these words. */
  const openAt = async (name, words) => {
    const at = readFileSync(join(folder, name), 'utf8').split('\n').findIndex((l) => l.includes(words));
    if (at < 0) throw new Error(`"${words}" is not in ${name}`);
    await openFile(name); await goTo(at + 1);
  };
  /** The box of the line of the script that says this, as it is on the screen. */
  const line = (says, nth) => see('.editor-instance .view-line', says, nth);
  /** Scrolls the script until that line is at this height in the window, near enough: by whole lines. */
  const scrollTo = async (says, y) => {
    const [x, top] = await see('.part.editor');
    const turn = async (lines) => { for (let i = 0; i < Math.abs(lines); i++) await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: x + 200, y: top + 200, deltaX: 0, deltaY: 100 * Math.sign(lines) }); await wait(350); };
    for (let i = 0, was = null; i < 40; i++) {
      const b = await box('.editor-instance .view-line', says);
      const lines = b ? Math.round((b[1] - y) / LINE) : i < 12 ? -12 : 12; // out of sight: above, then below
      if (b && (!lines || b[1] === was)) return;
      was = b?.[1];
      await turn(lines);
    }
    throw new Error(`no line ${says}`);
  };
  /** Clicks a line of the script: the cursor goes there, and the focus with it. */
  const cursor = async (says, dx = 4) => { const b = await line(says); await click([b[0] + dx, b[1] + b[3] / 2]); };
  const sideBar = async (shown) => { if (!shown && (await box('.part.sidebar'))) await command('View: Close Primary Side Bar', 400); };
  /** The Script side panel, with these of its lists open and the others closed. */
  const lists = async (...open) => {
    if (!(await box('.part.sidebar .pane-header', /^Syntax Reminder/))) await click(await see('.activitybar .action-label', /^Script/));
    await see('.part.sidebar .pane-header', /^Syntax Reminder/); await wait(500);
    const state = () => js(`[...document.querySelectorAll('.part.sidebar .pane-header')].map(h=>{const b=h.getBoundingClientRect();return [h.textContent.trim(),h.getAttribute('aria-expanded')==='true',b.x+120,b.y+b.height/2]})`);
    // the ones to open first: closing the last open list opens another one
    for (const wanted of [true, false]) for (const [name] of await state()) { const [, is, x, y] = (await state()).find((l) => l[0] === name); if (open.includes(name) === wanted && is !== wanted) await click([x, y]); }
    await wait(500);
  };
  const widen = async (width) => { const b = await see('.part.sidebar'); await drag([b[0] + b[2] + 1, 400], [b[0] + width, 400]); };

  /** Back to an empty window: what a picture changed does not show in the next one. */
  const clean = async () => {
    await marks([]);
    for (let i = 0; i < 3; i++) await key('Escape');
    const undecided = await box('.part.panel .monaco-button', /Discard/);
    if (undecided) await click(undecided);
    for (let i = 0; i < 6 && (await box('.part.editor .tab')); i++) { await command('View: Revert and Close Editor', 300); const no = await box('.monaco-dialog-box .monaco-button', /Don.t Save/); if (no) await click(no); }
    if (await box('.part.panel')) await command('View: Hide Panel', 300);
    await sideBar(false);
    await command('Notifications: Clear All Notifications', 200);
    restore(); settings(); await wait(300);
  };

  /** The words that show in a part of the window, and all those of the pages inside it. */
  const words = async ([x, y, width, height]) => {
    const here = await js(`(()=>{const out=[];const see=(root)=>{const walk=document.createTreeWalker(root,4);for(let n;(n=walk.nextNode());){if(!n.data.trim())continue;const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();if(b.width&&b.right>${x}&&b.left<${x + width}&&b.bottom>${y}&&b.top<${y + height}&&n.parentElement?.checkVisibility({visibilityProperty:true,opacityProperty:true}))out.push(n.data)}};see(document.body);for(const h of document.querySelectorAll('.shadow-root-host'))for(const c of h.shadowRoot?.children??[])see(c);return out.join(' ')})()`);
    const pages = await Promise.all((await answers(port)).filter((t) => t.type === 'iframe').map(async (t) => {
      const c = await connect(t.webSocketDebuggerUrl), r = await c.send('Runtime.evaluate', { expression: `document.querySelector('iframe#active-frame')?.contentDocument?.body?.innerText??''`, returnByValue: true });
      c.close();
      return r.result?.result?.value ?? '';
    }));
    return [here, ...pages].join(' ').replace(/\u00a0/g, ' ');
  };
  const shoot = async (clip) => {
    const found = PERSONAL.filter((x) => x).filter(((text) => (x) => text.includes(x))(await words(clip)));
    if (found.length) throw new Error(`refused: the picture would show ${found.length} thing(s) of this computer`);
    const [x, y, width, height] = clip.map(Math.round);
    return Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } })).result.data, 'base64');
  };
  /** Round marks with a number, over the window, until they are taken away. */
  const marks = (list, across = 22) => js(`(()=>{document.querySelectorAll('.picture-mark').forEach(e=>e.remove());for(const [n,x,y] of ${JSON.stringify(list)}){const e=document.createElement('div');e.className='picture-mark';e.textContent=n;Object.assign(e.style,{position:'fixed',left:x-${across / 2}+'px',top:y-${across / 2}+'px',width:'${across}px',height:'${across}px',borderRadius:'50%',background:'#d9480f',color:'#fff',font:'600 ${Math.round(across * 0.6)}px/${across}px system-ui',textAlign:'center',zIndex:1e6,boxShadow:'0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.35)'});document.body.append(e)}})()`);

  const quit = () => { close(); if (started) { try { process.kill(started.pid); } catch { /* closed already */ } } };
  return { folder, send, js, until, key, put, type, move, click, drag, wheel, box, see, inside, boxIn, seeIn, size, command, goTo, openFile, openAt, line, scrollTo, cursor, sideBar, lists, widen, settings, clean, shoot, marks, close, quit };
}
