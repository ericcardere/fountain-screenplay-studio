/**
 * Integration tests for completion and smart Enter.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const SCRIPT = 'INT. KITCHEN - DAY\n\nMARC\nCoffee?\n\nMARCEL\nNo.\n\nMARC\nTea?\n\n';

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return editor;
}

async function labelsAt(editor: vscode.TextEditor, line: number, character: number, trigger?: string): Promise<string[]> {
  const list = await vscode.commands.executeCommand<vscode.CompletionList>(
    'vscode.executeCompletionItemProvider',
    editor.document.uri,
    new vscode.Position(line, character),
    trigger,
  );
  return list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
}


/**
 * Undo and typed keys go to the editor with the keyboard focus. Recent VS Code gives it
 * none while its window is in the background (tests running while the computer is in
 * use): the check is then skipped, not failed. VS Code 1.90, which needs no focus for
 * this, always makes it, so a real regression still shows.
 */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

suite('Completion and smart Enter', () => {
  test('suggests character names at the start of a paragraph typed in capitals', async () => {
    const editor = await open(`${SCRIPT}M`);
    const labels = await labelsAt(editor, 11, 1);
    assert.deepStrictEqual(labels.slice(0, 2), ['MARC', 'MARCEL']);
  });

  test('suggests nothing while writing ordinary text', async () => {
    const editor = await open(`${SCRIPT}Marc walks`);
    assert.deepStrictEqual(await labelsAt(editor, 11, 10), []);
  });

  test('suggests places after a scene heading prefix', async () => {
    const editor = await open(`${SCRIPT}EXT. `);
    assert.ok((await labelsAt(editor, 11, 5, ' ')).includes('KITCHEN'));
  });

  test('uses Fountain-friendly editor defaults', () => {
    const editorConfig = vscode.workspace.getConfiguration('editor', { languageId: 'fountain' });
    assert.strictEqual(editorConfig.get('acceptSuggestionOnEnter'), 'off');
    assert.strictEqual(editorConfig.get('wordBasedSuggestions'), 'off');
    // Blank lines matter in Fountain: their fixes need the light bulb on empty lines too.
    assert.strictEqual(editorConfig.get('lightbulb.enabled'), 'on');
    // The label of a page that begins inside a paragraph is an inlay hint.
    assert.strictEqual(editorConfig.get('inlayHints.enabled'), 'on');
  });

  test('Enter after a scene heading adds the blank line', async () => {
    const editor = await open('Bob.\n\nINT. HOUSE - DAY');
    editor.selection = new vscode.Selection(2, 16, 2, 16);
    await vscode.commands.executeCommand('fountainScreenplayStudio.editor.enter');
    assert.strictEqual(editor.document.getText(), 'Bob.\n\nINT. HOUSE - DAY\n\n');
    assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [4, 0]);
  });

  test('Enter after a character name goes to the next line without indentation', async () => {
    const editor = await open('Bob.\n\n    BOB');
    editor.selection = new vscode.Selection(2, 7, 2, 7);
    await vscode.commands.executeCommand('fountainScreenplayStudio.editor.enter');
    assert.strictEqual(editor.document.getText(), 'Bob.\n\n    BOB\n');
  });

  test('Enter elsewhere works as usual', async function (this: Mocha.Context) {
    const editor = await open('Bob walks in.');
    editor.selection = new vscode.Selection(0, 4, 0, 4);
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); // commands typed or undone go to the focused editor
    await vscode.commands.executeCommand('fountainScreenplayStudio.editor.enter');
    skipWithoutFocus(this, editor.document.getText() === 'Bob walks in.');
    assert.strictEqual(editor.document.getText().replace(/\r/g, ''), 'Bob \nwalks in.');
  });
});
