/**
 * Integration tests for the options of the PDF export: header, footer, watermark, sides, and the
 * list that gathers them ("Export to PDF with Options…").
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateSync } from 'node:zlib';
import * as vscode from 'vscode';

const EXPORT = 'fountainScreenplayStudio.export.pdf';
const OPTIONS = 'fountainScreenplayStudio.export.pdfOptions';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('fountainScreenplayStudio');

/** Undo needs the window to have the focus, except on 1.90: without it, the test is skipped. */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

async function open(content: string): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return doc;
}

/** Exports and returns what is drawn on each page (the page content streams, in order). */
async function pagesOf(doc: vscode.TextDocument, extras?: { watermark?: string; characters?: string[] }): Promise<string[]> {
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>(EXPORT, doc.uri, target, extras);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const pdf = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('latin1');
  await vscode.workspace.fs.delete(target);
  const streams: string[] = [];
  for (const m of pdf.matchAll(/<<([^>]*)>>\nstream\n/g)) {
    if (!/\/Filter \/FlateDecode/.test(m[1]!) || /\/Length1/.test(m[1]!)) continue;
    const length = Number(/\/Length (\d+)/.exec(m[1]!)?.[1]);
    const start = m.index + m[0].length;
    streams.push(inflateSync(Buffer.from(pdf.slice(start, start + length), 'latin1')).toString('latin1'));
  }
  return streams.filter((s) => s.includes('0 g 0 G'));
}

/** Where text starts on the row of the page number: x positions, in columns. */
function numberRowColumns(content: string): number[] {
  const texts = [...content.matchAll(/1 0 0 1 (\S+) (\S+) Tm/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const top = Math.max(...texts.map((t) => t.y));
  return texts.filter((t) => t.y === top).map((t) => Math.round(t.x / 7.2));
}

/** Rows, from the top of the paper, where something prints (the watermark aside). */
function rows(content: string): number[] {
  const height = Number(config().get('page.size') === 'letter' ? 792 : 841.89);
  return [...new Set([...content.matchAll(/1 0 0 1 \S+ (\S+) Tm/g)].map((m) => Math.floor((height - Number(m[1])) / 12)))].sort((a, b) => a - b);
}

/** Goes down the list of options and picks a line, counted from 0 (Export…); lines of choices below it likewise. */
async function pickLine(down: number): Promise<void> {
  for (let i = 0; i < down; i++) await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
  await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  await wait(700);
}

const SCRIPT = `Title: The Last Train
Draft date: March 3, 2026

INT. KITCHEN - DAY

Anna cooks.

ANNA
Hello.

MARC
Hi.

===

EXT. GARDEN - DAY

MARC
Alone at last.

===

INT. CAR - NIGHT

ANNA
Drive.
`;

suite('PDF options', () => {
  suiteTeardown(async () => {
    await config().update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
    await config().update('pdfAndHtml.sceneNumbers', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('prints the header of the settings beside the page number, from the second page on', async () => {
    const doc = await open(SCRIPT);
    const plain = await pagesOf(doc);
    assert.strictEqual(plain.length, 4, 'a title page and three pages');
    assert.deepStrictEqual(plain.slice(2).map(numberRowColumns), [[73], [73]]);
    await config().update('pdfAndHtml.header', '{title} - {draft date}', vscode.ConfigurationTarget.Global);
    try {
      const pages = await pagesOf(doc);
      assert.deepStrictEqual(pages.slice(2).map(numberRowColumns), [
        [73, 15],
        [73, 15],
      ]);
      // Neither on the title page nor on the first page: what they hold is unchanged.
      assert.deepStrictEqual(pages.slice(0, 2), plain.slice(0, 2));
    } finally {
      await config().update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('prints a watermark across every page when one is given for the export', async () => {
    const doc = await open(SCRIPT);
    const pages = await pagesOf(doc, { watermark: 'CONFIDENTIAL' });
    assert.strictEqual(pages.length, 4);
    for (const page of pages) assert.match(page, /^q 0\.9 g BT \/F\d+ \S+ Tf/);
    for (const page of await pagesOf(doc)) assert.doesNotMatch(page, /0\.9 g/);
  });

  test('prints the header, the footer and the watermark that the script has, before those of the settings', async () => {
    await config().update('page.size', 'a4', vscode.ConfigurationTarget.Global);
    await config().update('pdfAndHtml.header', 'FROM THE SETTINGS', vscode.ConfigurationTarget.Global);
    try {
      const own = await open(SCRIPT.replace('\n\n', '\nHeader: {title}\nFooter: Confidential\nWatermark: DRAFT\n\n'));
      const pages = await pagesOf(own);
      assert.strictEqual(pages.length, 4);
      for (const page of pages) assert.match(page, /^q 0\.9 g BT \/F\d+ \S+ Tf/);
      // The footer on the three pages of the script; the header from the second one.
      assert.deepStrictEqual(pages.map((p) => rows(p).includes(66)), [false, true, true, true]);
      assert.deepStrictEqual(pages.map((p) => rows(p).includes(3)), [false, false, true, true]);
      const lengthOfHeader = (page: string): number => /1 0 0 1 108 \S+ Tm <([0-9A-F]+)>/.exec(page)![1]!.length / 4;
      assert.strictEqual(lengthOfHeader(pages[2]!), 'The Last Train'.length);
      // An empty text in place of the watermark of the script: none in this PDF.
      for (const page of await pagesOf(own, { watermark: '' })) assert.doesNotMatch(page, /0\.9 g/);
      const none = await pagesOf(await open(SCRIPT.replace('\n\n', '\nHeader:\n\n')));
      assert.deepStrictEqual(none.slice(2).map(numberRowColumns), [[73], [73]], 'an empty Header: no header, whatever the settings');
      const settings = await pagesOf(await open(SCRIPT));
      assert.strictEqual(lengthOfHeader(settings[2]!), 'FROM THE SETTINGS'.length);
    } finally {
      await config().update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
      await config().update('page.size', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('"Export to PDF with Options…" writes the header and the footer chosen on the title page, in one step each', async function () {
    const doc = await open(SCRIPT);
    const text = (): string => doc.getText().replace(/\r/g, '');
    const run = vscode.commands.executeCommand<vscode.Uri | undefined>(OPTIONS);
    await wait(700);
    await pickLine(1); // Header
    await pickLine(2); // No header, {title}, {title} · {draft date}
    const header = `Header: {title} ${String.fromCharCode(0xb7)} {draft date}\n`;
    assert.strictEqual(text(), SCRIPT.replace('\n\n', `\n${header}\n`));
    assert.strictEqual(config().get('pdfAndHtml.header'), '', 'the settings keep theirs');
    // The list is back on the header; the footer is the next line.
    await pickLine(1);
    await pickLine(2); // No footer, {draft date}, Confidential
    assert.strictEqual(text(), SCRIPT.replace('\n\n', `\n${header}Footer: Confidential\n\n`));
    await pickLine(0);
    await pickLine(0); // No footer
    assert.strictEqual(text(), SCRIPT.replace('\n\n', `\n${header}\n`));
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    assert.strictEqual(await run, undefined);
    await vscode.window.showTextDocument(doc);
    for (let i = 0; i < 3; i++) await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, text() === SCRIPT.replace('\n\n', `\n${header}\n`));
    assert.strictEqual(text(), SCRIPT);
  });

  test('"Export to PDF with Options…" leaves out the header of the settings for one script, and takes it back', async () => {
    await config().update('pdfAndHtml.header', '{title} everywhere', vscode.ConfigurationTarget.Global);
    try {
      const doc = await open(SCRIPT);
      const run = vscode.commands.executeCommand<vscode.Uri | undefined>(OPTIONS);
      await wait(700);
      await pickLine(1);
      await pickLine(0); // No header
      assert.strictEqual(doc.getText().replace(/\r/g, ''), SCRIPT.replace('\n\n', '\nHeader:\n\n'));
      await pickLine(0);
      await pickLine(1); // The header of your settings
      assert.strictEqual(doc.getText().replace(/\r/g, ''), SCRIPT);
      await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
      await run;
    } finally {
      await config().update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('prints the sides of a character: their scenes only, their speeches highlighted', async () => {
    const doc = await open(SCRIPT);
    const pages = await pagesOf(doc, { characters: ['marc'] });
    assert.strictEqual(pages.length, 1, 'two short scenes, no title page, no forced page break');
    // His name twice and one line each time.
    assert.strictEqual([...pages[0]!.matchAll(/ 12 re/g)].length, 4);
    // "MARC · The Last Train" on the first page.
    assert.deepStrictEqual(numberRowColumns(pages[0]!), [15]);
    assert.strictEqual((await pagesOf(doc, { characters: ['ANNA', 'MARC'] })).length, 1);
  });

  test('"Export to PDF with Options…" lists the options and changes the one picked', async () => {
    await open(SCRIPT);
    assert.strictEqual(config().get('pdfAndHtml.sceneNumbers'), true);
    const run = vscode.commands.executeCommand<vscode.Uri | undefined>(OPTIONS);
    await wait(700);
    // Export…, Header, Footer, Scene numbers: the fourth line.
    await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
    await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
    await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
    await wait(700);
    assert.strictEqual(config().get('pdfAndHtml.sceneNumbers'), false, 'picking "Scene numbers" turns them off, in the settings');
    // The list is back, on the same line: picking it again turns them on.
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
    await wait(700);
    assert.strictEqual(config().get('pdfAndHtml.sceneNumbers'), true);
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    assert.strictEqual(await run, undefined, 'closing the list exports nothing');
  });
});
