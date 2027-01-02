/**
 * Integration tests for suggestions in the interface language and for
 * "Fix obvious problems", which only ever runs when the writer asks for it.
 */
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

const NNBSP = String.fromCharCode(0x202f);
const ELLIPSIS = String.fromCharCode(0x2026);

async function waitFor<T>(fn: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return editor;
}

async function labelsAt(doc: vscode.TextDocument, line: number, character: number, trigger?: string): Promise<string[]> {
  const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(line, character), trigger);
  return list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
}

const diagnosticsOf = (doc: vscode.TextDocument, code: string): vscode.Diagnostic[] =>
  vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === 'Fountain Screenplay Studio' && d.code === code);

const FIX_ALL = 'Fix all obvious problems in the file';


/**
 * Undo and typed keys go to the editor with the keyboard focus. Recent VS Code gives it
 * none while its window is in the background (tests running while the computer is in
 * use): the check is then skipped, not failed. VS Code 1.90, which needs no focus for
 * this, always makes it, so a real regression still shows.
 */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

suite('Suggestions in the interface language', () => {
  test('suggests English times of day when VS Code is in English', async () => {
    const editor = await open('Bob waits.\n\nINT. KITCHEN - ');
    const labels = await labelsAt(editor.document, 2, 15, ' ');
    assert.deepStrictEqual(labels.slice(0, 2), ['DAY', 'NIGHT']);
    assert.ok(!labels.includes('JOUR'), labels.join(', '));
  });

  test('suggests the list set by the writer instead', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('checks.timesOfDay', ['GOLDEN HOUR', 'JOUR'], vscode.ConfigurationTarget.Global);
    try {
      const editor = await open('Bob waits.\n\nINT. KITCHEN - ');
      assert.deepStrictEqual(await labelsAt(editor.document, 2, 15, ' '), ['GOLDEN HOUR', 'JOUR']);
    } finally {
      await config.update('checks.timesOfDay', undefined, vscode.ConfigurationTarget.Global);
    }
  });
});

suite('Fix obvious problems', () => {
  test('fixes every obvious problem in one step, undone by a single Undo', async function (this: Mocha.Context) {
    const original = `INT. HOUSE - DAY\n\nBob waits${ELLIPSIS}  \n\nBOB\nQuoi${NNBSP}?\n\n    Indented on purpose.\n`;
    const editor = await open(original);
    const count = await vscode.commands.executeCommand<number>('fountainScreenplayStudio.lint.fixObvious');
    // The spaces after "waits…" stay: the check "trailing-whitespace" is off by default.
    assert.strictEqual(count, 2);
    assert.strictEqual(editor.document.getText(), 'INT. HOUSE - DAY\n\nBob waits...  \n\nBOB\nQuoi ?\n\n    Indented on purpose.\n');
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); // commands typed or undone go to the focused editor
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, editor.document.getText() !== original && editor.document.getText().includes('waits...'));
    assert.strictEqual(editor.document.getText(), original);
  });

  test('says so when there is nothing obvious to fix', async () => {
    await open('INT. HOUSE - DAY\n\n    Indented on purpose.\n');
    assert.strictEqual(await vscode.commands.executeCommand<number>('fountainScreenplayStudio.lint.fixObvious'), 0);
  });

  test('the light bulb offers it next to the fix, when the file has several obvious problems', async () => {
    const editor = await open(`Wait${ELLIPSIS}\n\nAnd wait${ELLIPSIS}\n`);
    const doc = editor.document;
    const diag = await waitFor(() => diagnosticsOf(doc, 'ellipsis-character')[0], 'the ellipsis diagnostic');
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diag.range);
    const titles = actions.map((a) => a.title);
    assert.deepStrictEqual(titles.slice(0, 2), ['Replace with "..."', FIX_ALL]);
    const all = actions.find((a) => a.title === FIX_ALL);
    assert.ok(all?.command && !all.edit, 'applied only when chosen');
    await vscode.commands.executeCommand(all.command.command, ...(all.command.arguments ?? []));
    assert.strictEqual(doc.getText(), 'Wait...\n\nAnd wait...\n');
  });

  test('the light bulb does not offer it for a single problem, nor for a problem that needs a choice', async () => {
    const one = await open(`Wait${ELLIPSIS}\n`);
    const diag = await waitFor(() => diagnosticsOf(one.document, 'ellipsis-character')[0], 'the ellipsis diagnostic');
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', one.document.uri, diag.range);
    assert.ok(!actions.some((a) => a.title === FIX_ALL));
    const choice = await open(`    Indented.\n\nWait${ELLIPSIS}\n\nAgain${ELLIPSIS}\n`);
    const indent = await waitFor(() => diagnosticsOf(choice.document, 'leading-whitespace')[0], 'the indentation diagnostic');
    const others = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', choice.document.uri, indent.range);
    assert.ok(!others.some((a) => a.title === FIX_ALL), others.map((a) => a.title).join(' | '));
  });

  test('saving never fixes anything', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fountain-screenplay-studio-')), 'save.fountain');
    const content = `Wait${ELLIPSIS}  \n\nCUT TO :\n`;
    fs.writeFileSync(file, 'x');
    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
    await editor.edit((b) => b.replace(new vscode.Range(0, 0, doc.lineCount, 0), content));
    assert.ok(await doc.save());
    // On Windows VS Code types the line endings of Windows; the file holds what the editor shows.
    assert.strictEqual(doc.getText().replace(/\r/g, ''), content);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), doc.getText());
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });
});

suite('Review Scene Headings', () => {
  const COMMAND = 'fountainScreenplayStudio.scenes.reviewHeadings';
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const accept = (): Thenable<unknown> => vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');

  test('starts at the first heading with a problem and fixes everything certain in it', async () => {
    const editor = await open('INT. A - DAY #1#\n\nOne.\n\nINT. B - DAY #2#\n\nTwo.\n\next garden, night\n\nThree.\n');
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    const run = vscode.commands.executeCommand(COMMAND);
    await wait(800);
    assert.strictEqual(editor.selection.active.line, 8, 'the heading under review gets the cursor');
    await accept();
    // No problem left: the review closes by itself.
    await run;
    assert.strictEqual(editor.document.lineAt(8).text, 'EXT. GARDEN - NIGHT #3#');
  });

  test('offers the time of day of the previous scene first', async () => {
    const editor = await open('EXT. PISCINE – JOUR\n\nA.\n\nINT. PARC\n\nB.\n');
    const run = vscode.commands.executeCommand(COMMAND);
    await wait(800);
    await accept();
    await run;
    assert.strictEqual(editor.document.lineAt(4).text, 'INT. PARC – JOUR');
  });

  test('Escape stops without writing anything', async () => {
    const editor = await open('INT. PARC\n\nB.\n\nEXT. RUE - NUIT\n\nC.\n');
    const before = editor.document.getText();
    const run = vscode.commands.executeCommand(COMMAND);
    await wait(800);
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    await run;
    assert.strictEqual(editor.document.getText(), before);
  });

  test('typing in the script while the list is open leaves the cursor where it is', async () => {
    const editor = await open('INT. PARC\n\nB.\n\nEXT. RUE - NUIT\n\nC.\n');
    const run = vscode.commands.executeCommand(COMMAND);
    await wait(800);
    assert.strictEqual(editor.selection.active.line, 0, 'the heading under review gets the cursor');
    const at = new vscode.Position(6, 2);
    editor.selection = new vscode.Selection(at, at);
    await editor.edit((b) => b.insert(at, ' More.'));
    await wait(500);
    assert.strictEqual(editor.selection.active.line, 6, 'the cursor stays on the line being typed');
    assert.ok(editor.selection.active.character > 0, 'and at its place in the line');
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    await run;
  });

  test('closes after the last problem is fixed through a second question', async () => {
    // No time of day anywhere: the first choice is "Another time of day…", which asks in a second list.
    const editor = await open('INT. PARC\n\nB.\n');
    const run = vscode.commands.executeCommand(COMMAND);
    await wait(800);
    await accept();
    await wait(500);
    await accept();
    const state = await Promise.race([run.then(() => 'closed'), wait(3000).then(() => 'open')]);
    if (state === 'open') await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    assert.match(editor.document.lineAt(0).text, /^INT\. PARC - \S+/, 'the time chosen in the second list is written');
    assert.strictEqual(state, 'closed', 'no list comes back once nothing is left to fix');
  });

  test('is offered by the lightbulb on a heading and on a line that looks like one', async () => {
    const editor = await open('INT. A - DAY\n\nBob waits.\nINT. B - DAY\nhe runs.\n');
    await waitFor(() => diagnosticsOf(editor.document, 'scene-heading-spacing').length > 0, 'the spacing check');
    const titles = async (line: number): Promise<string[]> =>
      ((await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', editor.document.uri, new vscode.Range(line, 0, line, 0))) ?? []).map((a) => a.title);
    assert.ok((await titles(0)).includes('Review Scene Headings…'));
    assert.ok((await titles(3)).includes('Review Scene Headings…'));
    assert.ok(!(await titles(2)).includes('Review Scene Headings…'));
  });
});

