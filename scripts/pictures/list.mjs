/**
 * What is in each picture: how to get there from an empty window, and the part of the window to
 * keep, as [x, y, width, height]. A picture is shown at its real size, so the letters of the
 * window are as large in the guide as on the reader's screen: 860 points wide at most, but for
 * the one of the whole window. A few are not of the window, and come ready.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { exported, firstPage, onPhone, part } from './files.mjs';
import { frame } from './png.mjs';
import { until, wait } from './vscode.mjs';

const FILM = 'The Last Train.fountain', NIGHT = 'The Night Train.fountain';
const [DRAFT, ACT_ONE, NEW_SCENES, TO_SEND, TITLED] = ['first draft', 'act one', 'new scenes', 'to send', 'with its title'].map((v) => `The Last Train, ${v}.fountain`);
const PAGE = 'D.querySelector(".page")&&D.querySelector("#bar")', STATS = 'D.querySelector("#stats")', FORM = 'D.querySelector("#font-open")';

const pad = ([x, y, w, h], top, right = top, bottom = top, left = right) => [x - left, y - top, w + left + right, h + top + bottom];
const around = (...boxes) => {
  const x = Math.min(...boxes.map((b) => b[0])), y = Math.min(...boxes.map((b) => b[1]));
  return [x, y, Math.max(...boxes.map((b) => b[0] + b[2])) - x, Math.max(...boxes.map((b) => b[1] + b[3])) - y];
};
const pages = async (d) => { await d.until(() => d.inside(PAGE, 'return D.querySelectorAll(".page").length'), 'the pages'); await wait(900); };
const preview = async (d) => { await d.command('Fountain: Open the Preview to the Side'); await pages(d); };
const script = async (d) => { await d.click(await d.see('.tab', /\.fountain/)); };
/** The box at the top of the window where one chooses, alone, down to the last line that shows whole. */
const choice = async (d) => {
  const [x, y, w, h] = await d.see('.quick-input-widget');
  const ends = await d.js(`[...document.querySelectorAll('.quick-input-list .monaco-list-row')].map(r=>r.getBoundingClientRect().bottom)`);
  const last = Math.max(...ends.filter((e) => e <= y + h + 1));
  return [x, y, w, ends.some((e) => e > y + h + 1) ? last + 5 - y : h];
};
/** The Script side panel from the title of one of its lists to a row, or to the last row that shows whole. */
const list = async (d, title, last) => {
  const side = await d.see('.part.sidebar'), head = await d.see('.part.sidebar .pane-header', title);
  const end = last ? await d.see('.part.sidebar .monaco-list-row', last) : null;
  const ends = await d.js(`[...document.querySelectorAll('.part.sidebar .monaco-list-row')].map(r=>r.getBoundingClientRect()).filter(r=>r.top>${head[1]}&&r.bottom<=${side[1] + side[3]}).map(r=>r.bottom)`);
  return [side[0], head[1] - 2, side[2], (end ? end[1] + end[3] + 4 : Math.max(...ends) + 8) - head[1] + 2];
};
/** Opens or closes a row of a list of the side panel: VS Code remembers how another picture left it. */
const unfold = async (d, says, wanted = true) => {
  const [x, y, , h] = await d.see('.part.sidebar .monaco-list-row', says);
  const arrow = await d.js(`(()=>{const r=document.elementFromPoint(${x + 60},${y + h / 2}).closest('.monaco-list-row'),t=r.querySelector('.monaco-tl-twistie').getBoundingClientRect();return r.getAttribute('aria-expanded')==='${!wanted}'?[t.x,t.y,t.width,t.height]:null})()`);
  if (arrow) await d.click(arrow);
  await wait(600);
};
/** Brings a row of the preview under its bar. */
const toTop = async (d, says, y = 52) => { await d.inside(PAGE, `const r=[...D.querySelectorAll('.row,.ann,.around')].find(x=>${says}.test(said(x)));D.scrollingElement.scrollTop+=r.getBoundingClientRect().top-${y}`); await wait(500); };
/** The pages alone and large, from one row to another. `columns` are those of the page, from 0 to 84. */
const rows = async (d, file, from, to, { width = 700, top = 10, bottom = 10, columns = [9, 79] } = {}) => {
  await d.size(width, 900); await d.openFile(file); await d.command('Fountain: Open the Preview'); await pages(d); await toTop(d, from);
  const row = '.row, .ann, .around', page = await d.seeIn(PAGE, '.page', from), column = page[2] / 85;
  const [, y, , h] = around(await d.seeIn(PAGE, row, from), await d.seeIn(PAGE, row, to));
  return [page[0] + column * columns[0], y - top, column * (columns[1] - columns[0]), h + top + bottom];
};
/** The script from one line to another, without the numbers of its lines. */
const lines = async (d, from, to, width, { top = 8, bottom = 8, left = 14 } = {}) => { const a = await d.line(from), b = await d.line(to); return [a[0] - left, a[1] - top, width, b[1] + b[3] - a[1] + top + bottom]; };

/** The form of the title page, with the fonts of the computer found. */
const form = async (d) => {
  await d.openFile(FILM); await d.command('Fountain: Title Page…', 900); await d.seeIn(FORM, '.page');
  await until(() => d.inside(FORM, 'const n=D.querySelector("#font-note");return !n.getBoundingClientRect().height'), 'the fonts', 20000); await wait(300);
};
/** The statistics, alone in the window. */
const stats = async (d, height, width = 820) => {
  await d.size(width, height); await d.openAt(FILM, 'INT. STATION CAFÉ'); await d.command('Fountain: Statistics', 1500); await d.click(await d.see('.tab', /^Statistics/)); await d.command('View: Move Editor into Previous Group', 900);
  await d.seeIn(STATS, '.tile');
};

export const PICTURES = {
  // Start

  async start(d) {
    await d.size(900, 470); await d.lists('Actions');
    return around(await d.see('.part.activitybar'), await d.see('.part.sidebar'));
  },
  async 'new-script'(d) {
    await d.size(700, 460); await d.command('Fountain: New Script', 1200);
    const [x, y, w] = await d.see('.part.editor');
    return [x, y, w, 236];
  },
  async fountain(d) {
    await d.size(900, 620); await d.openAt(FILM, '(sliding a cup over)'); await preview(d); await script(d);
    await d.scrollTo(/INT\. STATION CAFÉ/, 78); await wait(900);
    const [x, y, w] = await d.see('.part.editor');
    return [x, y, w, 358];
  },
  async 'syntax-reminder'(d) {
    await d.size(900, 900); await d.openFile(FILM); await d.lists('Syntax Reminder'); await d.widen(390); await wait(700);
    await d.seeIn('D.querySelector("summary")', 'summary', /^\s*Song/); await d.inside('D.querySelector("summary")', 'for(const x of D.querySelectorAll("details"))x.open=/^\\s*Song/.test(x.querySelector("summary").textContent)'); await wait(500);
    const head = await d.see('.part.sidebar .pane-header', /^Syntax Reminder/), last = await d.seeIn('D.querySelector("summary")', 'summary', /./, 7), side = await d.see('.part.sidebar');
    return [side[0], head[1] - 2, side[2], last[1] + last[3] - head[1] + 12];
  },
  async overview(d) {
    await d.size(1160, 834); await d.openAt(FILM, '(sliding a cup over)'); await preview(d); await script(d); await d.lists('Actions', 'Scenes', 'Characters');
    await unfold(d, /2 *INT\. STATION CAFÉ/, false); await unfold(d, /^ ?JULES/, false);
    // each list ends on a whole row: twelve actions, six rows of scenes, the seven characters
    const edge = async (name, after, count) => { const head = async (n) => d.see('.part.sidebar .pane-header', n), [x, y] = await head(name), [, top] = await head(after); await d.drag([x + 120, y], [x + 120, top + 31 + count * 22]); };
    for (let twice = 0; twice < 2; twice++) { await edge(/^Scenes/, /^Actions/, 12); await edge(/^Characters/, /^Scenes/, 6); }
    await d.move(700, 780); await wait(300);
    const mid = (b) => b[1] + b[3] / 2, icon = await d.see('.activitybar .action-label', /^Script/), actions = await d.see('.part.sidebar .pane-header', /^Actions/), list = await d.see('.part.sidebar .pane-header', /^Scenes/);
    const scene = await d.line(/INT\. STATION CAFÉ/), button = await d.see('.editor-actions .action-label', /^Open the Preview/), tab = await d.see('.tab', /^Preview/), page = await d.see('.part.statusbar .statusbar-item', /Page \d+ of/);
    await d.marks([[1, icon[0] + icon[2] - 2, icon[1] + 4], [2, actions[0] + 96, mid(actions)], [3, list[0] + 96, mid(list)], [4, scene[0] + 226, mid(scene)], [5, button[0] - 16, mid(button)], [6, tab[0] + 24, tab[1] + 66], [7, page[0] + page[2] - 6, page[1] - 14]]);
    return [0, 32, 1160, 802];
  },
  async buttons(d) {
    await d.size(900, 500); await d.openFile(NIGHT); await d.goTo(18); await wait(800);
    const at = async (says) => { const b = await d.see('.editor-actions .action-label', says); return b[0] + b[2] / 2; };
    const x = [await at(/^Open the Preview/), await at(/^Export/), await at(/^Choose Translation/), await at(/^More Actions/)], [, y] = await d.see('.part.editor');
    await d.marks(x.map((c, i) => [i + 1, c, y + 48]), 18);
    return [x[0] - 130, y, 900 - x[0] + 130 - 4, 62];
  },
  async palette(d) {
    await d.size(900, 560); await d.openFile(FILM); await d.key('F1'); await wait(500); await d.put('fountain'); await wait(900);
    return await choice(d);
  },

  // The live preview

  async 'notes-in-preview'(d) { return await rows(d, FILM, /## The road/, /^ ?Silence/, { top: 1 }); },
  async 'split-speech'(d) { return await rows(d, FILM, /then one night she was/, /So now I have a café/, { top: 3, bottom: 32 }); },
  async paper(d) {
    await d.size(900, 420); await d.openFile(FILM); await d.command('Fountain: Choose Paper…', 800);
    return await choice(d);
  },
  async dark(d) {
    d.settings({ 'workbench.colorTheme': 'Default Dark Modern', 'fountainScreenplayStudio.preview.theme': 'dark' }); await wait(1500);
    await d.size(900, 620); await d.openAt(FILM, '(sliding a cup over)'); await preview(d); await script(d); await d.scrollTo(/INT\. STATION CAFÉ/, 78); await wait(900);
    const [x, y, w] = await d.see('.part.editor');
    return [x, y, w, 288];
  },
  async 'page-line'(d) {
    await d.size(760, 620); await d.openAt(FILM, 'What kind?'); await wait(900);
    return await lines(d, /I got off to buy/, /What kind\?/, 600, { top: 24 });
  },
  async 'page-in-speech'(d) {
    await d.size(760, 620); await d.openAt(FILM, 'So now I have a café'); await wait(900);
    return await lines(d, /There was a woman/, /So now I have a café/, 640, { top: 24 });
  },
  async 'status-bar'(d) {
    await d.size(900, 500); await d.openAt(FILM, 'So now I have a café'); await wait(700);
    const b = await d.see('.part.statusbar .statusbar-item', /Page \d+ of/);
    return [b[0] - 62, b[1], b[2] + 100, b[3]];
  },

  // Type less

  ...Object.fromEntries([['name', 'IN'], ['place', 'INT. ']].map(([what, text]) => [`suggest-${what}`, async (d) => {
    await d.size(760, 560); await d.openFile(ACT_ONE); await d.key('ArrowDown', 'cmd'); await wait(300); await d.scrollTo(/Now it runs/, 100); await d.type(text); await wait(1200);
    const last = await d.line(/Now it runs/), box = await d.see('.suggest-widget');
    return around([last[0] - 14, last[1] - 24, 480, 10], pad(box, 0, 12, 12));
  }])),
  async blocks(d) {
    await d.size(760, 560); await d.openFile(ACT_ONE); await d.key('ArrowDown', 'cmd'); await wait(300); await d.scrollTo(/Now it runs/, 100); await d.key(' ', 'ctrl'); await wait(1200);
    for (let i = 0; i < 4; i++) await d.key('PageDown');
    await wait(500);
    const last = await d.line(/Now it runs/), box = await d.see('.suggest-widget');
    return around([last[0] - 14, last[1] - 24, 480, 10], pad(box, 0, 12, 12));
  },
  async 'right-click'(d) {
    await d.size(900, 620); await d.openAt(FILM, '(sliding a cup over)'); await d.scrollTo(/INT\. STATION CAFÉ/, 78);
    const on = await d.line(/A tiny café/); await d.click([on[0] + 120, on[1] + 9], 'right'); await wait(600);
    const sub = await d.see('.monaco-menu .action-label', /^ ?Bold, Italics, Notes/); await d.move(sub[0] + 40, sub[1] + 9); await wait(900);
    const last = await d.see('.monaco-menu .action-label', /Command Palette/), right = await d.see('.monaco-menu .action-label', /Hide Text/);
    return around([on[0] - 14, on[1] - 10, 10, 10], pad(last, 0, 0, 16), pad(right, 0, 130, 0));
  },

  // Find your way

  async scenes(d) {
    await d.size(900, 560); await d.openAt(FILM, 'INT. STATION CAFÉ - NIGHT #2#'); await d.lists('Scenes'); await d.widen(400); await wait(600);
    await unfold(d, /2 *INT\. STATION CAFÉ/); await d.move(700, 500); await wait(300);
    return await list(d, /^Scenes/, /8 *INT\. PETROL STATION, SHOP/);
  },
  async characters(d) {
    await d.size(900, 700); await d.openAt(FILM, 'INT. STATION CAFÉ - NIGHT #2#'); await d.lists('Characters'); await d.widen(400); await wait(600);
    await unfold(d, /^ ?JULES/); await d.move(700, 500); await wait(300);
    return await list(d, /^Characters/, /CONDUCTOR/);
  },
  async places(d) {
    await d.size(900, 700); await d.openAt(FILM, 'INT. STATION CAFÉ - NIGHT #2#'); await d.lists('Places'); await d.widen(400); await d.move(700, 500); await wait(600);
    return await list(d, /^Places/, /PETROL STATION, SHOP/);
  },
  async 'go-to-scene'(d) {
    await d.size(900, 560); await d.openFile(FILM); await d.key('o', 'cmd', 'shift'); await wait(600); await d.put('car'); await wait(900);
    return await choice(d);
  },

  // Characters

  async rename(d) {
    await d.size(760, 560); await d.openAt(FILM, 'And you are not.'); await d.key('ArrowUp'); await d.scrollTo(/You do tonight/, 120); await d.key('F2'); await wait(900); await d.put('MARCEL');
    return await lines(d, /My violin is on/, /I got off to buy/, 420, { top: 24, bottom: 3 });
  },
  async 'rename-elsewhere'(d) {
    await d.size(820, 700); await d.openAt(FILM, 'And you are not.'); await d.key('ArrowUp'); await d.key('F2'); await wait(900); await d.put('MARCEL'); await d.key('Enter'); await wait(1800);
    const other = await d.box('.monaco-dialog-box .monaco-button', /Continue/); // a change left undecided in an earlier run
    if (other) await d.click(other);
    await wait(900);
    const panel = await d.see('.part.panel'); await d.drag([panel[0] + 300, panel[1]], [panel[0] + 300, panel[1] - 60]);
    for (let i = 0; i < 20 && !(await d.box('.part.panel .monaco-list-row', /Marc drives/)); i++) await d.wheel(panel[0] + 300, panel[1] + 100, 60);
    await d.move(300, 120); await wait(300);
    return await d.see('.part.panel');
  },
  async speeches(d) {
    await d.size(900, 560); await d.openAt(FILM, 'And you are not.'); await d.key('ArrowUp'); await d.command("Fountain: Show a Character's Speeches", 1200); await d.key('ArrowDown'); await wait(500);
    return await choice(d);
  },
  async 'speeches-together'(d) {
    await d.size(820, 620); await d.openAt(FILM, 'And you are not.'); await d.key('ArrowUp'); await d.command("Fountain: Show a Character's Speeches", 1200);
    await d.click(await d.see('.quick-input-titlebar .action-label', /./)); await wait(1800);
    const [x, y, w] = await d.see('.part.editor');
    return [x, y, w, 330];
  },
  async 'scene-numbers'(d) {
    await d.size(900, 560); await d.openAt(NEW_SCENES, "INT. MARC'S CAR - NIGHT"); await d.command('Fountain: Scene Numbers…', 900);
    return await choice(d);
  },

  // Check and tidy

  async 'check-hover'(d) {
    await d.size(1000, 620); await d.openAt(DRAFT, 'ITN. STATION CAFÉ'); await wait(900); await d.scrollTo(/ITN\. STATION/, 260); await d.command('Show or Focus Hover', 1000);
    const at = await d.line(/ITN\. STATION/), said = await d.see('.monaco-resizable-hover, .monaco-hover', /probably/);
    return around(pad(said, 1, 14, 0), [at[0] - 14, at[1], 660, 30]);
  },
  async 'quick-fix'(d) {
    await d.size(900, 620); await d.openAt(DRAFT, 'ITN. STATION CAFÉ'); await wait(900); await d.scrollTo(/ITN\. STATION/, 160); await d.command('Quick Fix...', 1000);
    const at = await d.line(/ITN\. STATION/);
    return around([at[0] - 14, at[1] - 46, 650, 50], pad(await d.see('.action-widget'), 0, 14, 14));
  },
  async problems(d) {
    await d.size(880, 640); await d.openAt(DRAFT, 'ITN. STATION CAFÉ'); await d.command('Problems: Focus on Problems View', 1000); await d.move(500, 100); await wait(400);
    return await d.see('.part.panel');
  },
  async 'review-headings'(d) {
    await d.size(900, 560); await d.openFile(DRAFT); await d.command('Fountain: Review Scene Headings…', 1200);
    return await choice(d);
  },
  async 'headings-list'(d) {
    await d.size(900, 640); await d.openFile(DRAFT); await d.lists('Scene Headings'); await d.widen(430); await wait(900);
    return await d.see('.part.sidebar');
  },
  async tidy(d) {
    await d.size(900, 600); await d.openFile(DRAFT); await d.command('Fountain: Format Script', 2500);
    return await d.see('.part.editor');
  },

  async fold(d) {
    await d.size(760, 620); await d.openFile(FILM); await d.goTo(1); await d.command('Fold Level 3', 700); await d.scrollTo(/# ACT ONE/, 100); await wait(400);
    return await lines(d, /# ACT ONE/, /EXT\. LEVEL CROSSING/, 560, { left: 26 });
  },

  // Statistics

  async statistics(d) { await stats(d, 620); return pad(around(await d.seeIn(STATS, '.tiles'), await d.seeIn(STATS, '.method')), 16); },
  async 'who-is-where'(d) {
    await stats(d, 900); await d.inside(STATS, 'D.querySelector("section.card").scrollIntoView();D.scrollingElement.scrollTop-=12'); await wait(400);
    const plot = await d.seeIn(STATS, '.map-plot'); await d.move(plot[0] + (plot[2] / 15) * 11.5, plot[1] + plot[3] * (3.5 / 7)); await wait(700);
    return pad(await d.seeIn(STATS, 'section.card'), 10);
  },
  async 'characters-in-numbers'(d) {
    await stats(d, 900, 890); await d.inside(STATS, 'D.querySelectorAll("section.card")[1].scrollIntoView();D.scrollingElement.scrollTop-=12'); await wait(400);
    return pad(await d.seeIn(STATS, 'section.card', /./, 1), 10);
  },

  // The look of the page

  async 'title-page'(d) {
    await d.size(900, 678); await form(d);
    const [x, y, w, h] = await d.see('.part.editor');
    return [x, y + 35, w, h - 35];
  },
  async 'title-font'(d) {
    await d.size(900, 700); await form(d); await d.click(await d.seeIn(FORM, '#font')); await wait(300); await d.key('a', 'cmd'); await d.type('ch'); await d.move(700, 640); await wait(900);
    // the list has the fonts of this computer: only those every Mac has may show
    const names = await d.inside(FORM, 'return [...D.querySelectorAll("#font-list [role=option]")].filter(e=>e.getBoundingClientRect().height).slice(0,7).map(e=>e.textContent.trim())');
    if (names.join() !== 'Apple Chancery,Arial Hebrew Scholar,Chalkboard,Chalkboard SE,Chalkduster,Charter,Cochin') throw new Error('refused: other fonts than those of macOS would show');
    const label = await d.seeIn(FORM, '#font-label'), row = await d.seeIn(FORM, '.font-row'), last = await d.seeIn(FORM, '#font-list [role=option]', /^ ?Cochin/);
    return [label[0] - 12, label[1] - 10, row[2] + 24, last[1] + last[3] - label[1] + 14];
  },
  async 'title-in-font'(d) { return await rows(d, TITLED, /The doors of the last train/, /that is three days old/); },
  async 'header-footer-watermark'(d) {
    await d.size(560, 860); await d.openFile(TO_SEND); await d.command('Fountain: Open the Preview'); await pages(d);
    await d.inside(PAGE, 'const p=D.querySelectorAll(".page")[2];D.scrollingElement.scrollTop+=p.getBoundingClientRect().top-56'); await wait(600);
    return pad(await d.seeIn(PAGE, '.page', /./, 2), 8);
  },
  async song(d) { return await rows(d, FILM, /Élodie counts her coins/, /You're wet/); },

  // Bilingual scripts

  async 'bilingual-script'(d) {
    await d.size(820, 620); await d.openAt(NIGHT, "I'm sorry, I don't"); await wait(600); await d.scrollTo(/^ ?HANS/, 120);
    return await lines(d, /^ ?HANS/, /I'm sorry, I don't/, 600, { top: 10, bottom: 10 });
  },
  ...Object.fromEntries(['side', 'none', 'only'].map((version) => [`bilingual-${version}`, async (d) => {
    await d.size(720, 800); await d.openFile(NIGHT); await d.command('Fountain: Open the Preview'); await pages(d);
    await d.click(await d.seeIn(PAGE, `#versions button[data-version="${version}"]`)); await wait(900); await d.move(300, 700); await toTop(d, /^ ?HANS/, 50);
    const bar = await d.seeIn(PAGE, '#bar'), last = await d.seeIn(PAGE, '.row', /don't speak German/);
    return [bar[0], bar[1], bar[2], last[1] + last[3] - bar[1] + 14];
  }])),
  async 'bilingual-action'(d) {
    await d.size(820, 620); await d.openAt(NIGHT, 'KEIN ZUGANG'); await wait(600);
    return await lines(d, /On the board, one line/, /tr: "NO ENTRY"/, 700, { top: 10, bottom: 10 });
  },
  async 'bilingual-action-page'(d) { return await rows(d, NIGHT, /On the board, one line/, /NO ENTRY/); },

  // Send and receive

  async 'export-menu'(d) {
    await d.size(700, 560); await d.openFile(FILM); await d.command('Fountain: Open the Preview'); await pages(d); await toTop(d, /INT\. STATION CAFÉ/, 62);
    await d.click(await d.seeIn(PAGE, '#export-button')); await wait(600);
    const bar = await d.seeIn(PAGE, '#bar'), menu = await d.seeIn(PAGE, '#export-menu');
    return [bar[0], bar[1], bar[2], menu[1] + menu[3] - bar[1] + 7];
  },
  async 'export-version'(d) {
    await d.size(900, 560); await d.openFile(NIGHT); await d.command('Fountain: Export to PDF', 900);
    return await choice(d);
  },
  async 'pdf-options'(d) {
    await d.size(900, 760); await d.openFile(TO_SEND); await d.command('Fountain: Export to PDF with Options…', 900);
    return await choice(d);
  },
  async import(d) {
    await d.size(900, 640); await d.openFile(FILM); await d.command('Fountain: Export to Final Draft (.fdx)', 900); await d.key('Enter'); await until(() => existsSync(join(d.folder, 'The Last Train.fdx')), 'the exported file');
    await d.click(await d.see('.activitybar .action-label', /^Explorer/)); await wait(900); await d.command('Notifications: Clear All Notifications', 300); await d.widen(430);
    const file = await d.see('.explorer-folders-view .monaco-list-row', /The Last Train\.fdx/); await d.click([file[0] + 120, file[1] + 11], 'right'); await wait(700);
    const item = await d.see('.monaco-menu .action-label', /Import from Final Draft/); await d.move(item[0] + 60, item[1] + 9); await wait(300);
    return pad(await d.see('.part.sidebar'), 0);
  },

  async sides(d) {
    await d.size(900, 700); await d.openFile(FILM); await d.command('Fountain: Export to PDF with Options…', 900);
    const row = (says) => d.see('.quick-input-list .monaco-list-row', says);
    await d.click(await row(/^ ?Scenes/)); await wait(600); await d.click(await row(/JULES/)); await d.key('Enter'); await wait(600); await d.click(await row(/Export…/)); await wait(900); await d.key('Enter');
    const page = await firstPage(await exported(d, /\.pdf$/));
    return frame(part(page, [56, 26, 526, 346]));
  },
  async phone(d) {
    await d.openFile(FILM); await d.command('Fountain: Export to HTML', 900); await d.key('Enter');
    return await onPhone(await exported(d, /\.html$/), [390, 560]);
  },

  // The front page

  async page(d) {
    await d.size(1000, 660); await d.openAt(FILM, '(sliding a cup over)'); await preview(d); await script(d); await d.scrollTo(/INT\. STATION CAFÉ/, 78); await wait(900);
    const [x, y, w] = await d.see('.part.editor');
    return [x, y, w, 501];
  },

  // Settings

  async settings(d) {
    await d.size(960, 700); await d.openFile(FILM); await d.command('Fountain: Settings', 2200); await d.key('End');
    const [x, y, w] = await d.see('.modal-editor-part'), last = await d.see('.modal-editor-part .setting-item-contents', /Continued Label/);
    return [x, y, w, last[1] + last[3] - y];
  },
};
