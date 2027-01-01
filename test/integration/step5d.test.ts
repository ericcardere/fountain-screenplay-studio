/**
 * Integration tests for bold scene headings in the editor and the formatting commands.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

interface TestApi {
  readonly boldHeadings: { rangesFor(document: vscode.TextDocument): vscode.Range[] };
}

async function api(): Promise<TestApi> {
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return ext.activate();
}

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  await api();
  return editor;
}

async function waitFor(fn: () => boolean, what: string, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const show = (r: vscode.Range): string => `${r.start.line}:${r.start.character}-${r.end.character}`;


/**
 * Undo and typed keys go to the editor with the keyboard focus. Recent VS Code gives it
 * none while its window is in the background (tests running while the computer is in
 * use): the check is then skipped, not failed. VS Code 1.90, which needs no focus for
 * this, always makes it, so a real regression still shows.
 */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

suite('Bold scene headings in the editor', () => {
  test('shows scene headings and their numbers in bold', async () => {
    const editor = await open('Bob waits.\n\nINT. HOUSE - DAY #3#\n\nHe sits.\n\n.FLASHBACK\n');
    const ranges = (await api()).boldHeadings.rangesFor(editor.document).map(show);
    assert.deepStrictEqual(ranges, ['2:0-16', '2:18-19', '6:1-10']);
  });

  test('follows the setting', async () => {
    const editor = await open('INT. HOUSE - DAY\n');
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('page.boldSceneHeadings', false, vscode.ConfigurationTarget.Global);
    try {
      assert.deepStrictEqual((await api()).boldHeadings.rangesFor(editor.document), []);
    } finally {
      await config.update('page.boldSceneHeadings', undefined, vscode.ConfigurationTarget.Global);
    }
    assert.strictEqual((await api()).boldHeadings.rangesFor(editor.document).length, 1);
  });
});

async function at(content: string, line: number, character: number, endCharacter = character): Promise<vscode.TextEditor> {
  const editor = await open(content);
  editor.selection = new vscode.Selection(line, character, line, endCharacter);
  return editor;
}

suite('Formatting commands', () => {
  test('bold puts the word under the cursor in bold, and takes it out again; one Undo each', async function (this: Mocha.Context) {
    const editor = await at('Bob waits here.', 0, 6);
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.format.bold'), true);
    assert.strictEqual(editor.document.getText(), 'Bob **waits** here.');
    assert.deepStrictEqual([editor.selection.active.character], [8], 'the cursor stays in the word');
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.bold');
    assert.strictEqual(editor.document.getText(), 'Bob waits here.');
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); // commands typed or undone go to the focused editor
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, editor.document.getText() === 'Bob waits here.');
    assert.strictEqual(editor.document.getText(), 'Bob **waits** here.');
  });

  test('italic and underline work on the selection and keep it on the text', async () => {
    const editor = await at('Bob waits here.', 0, 4, 9);
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.italic');
    assert.strictEqual(editor.document.getText(), 'Bob *waits* here.');
    assert.strictEqual(editor.document.getText(editor.selection), 'waits');
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.underline');
    assert.strictEqual(editor.document.getText(), 'Bob *_waits_* here.');
  });

  test('inserts a note with the cursor inside, and removes it', async () => {
    const editor = await at('Bob waits. ', 0, 11);
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.note');
    assert.strictEqual(editor.document.getText(), 'Bob waits. [[]]');
    assert.strictEqual(editor.selection.active.character, 13);
    await editor.edit((b) => b.insert(editor.selection.active, 'Check this'));
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.note');
    assert.strictEqual(editor.document.getText(), 'Bob waits. Check this');
  });

  test('hides the cursor line in boneyard and shows it again', async () => {
    const editor = await at('One.\nBob waits.\nTwo.', 1, 3);
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.boneyard');
    assert.strictEqual(editor.document.getText(), 'One.\n/*Bob waits.*/\nTwo.');
    await vscode.commands.executeCommand('fountainScreenplayStudio.format.boneyard');
    assert.strictEqual(editor.document.getText(), 'One.\nBob waits.\nTwo.');
  });

  test('completes, renumbers and removes scene numbers; one Undo each', async function (this: Mocha.Context) {
    const editor = await open('INT. A - DAY #1#\n\nOne.\n\nINT. B - DAY\n\nTwo.\n\nINT. C - DAY #2#\n\nThree.\n\nINT. D - DAY #2#\n\nFour.\n');
    const text = (): string => editor.document.getText();
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.number'), 2);
    assert.ok(text().includes('INT. B - DAY #1A#') && text().includes('INT. D - DAY #3#'), text());
    // Renumbering asks first (a modal question tests cannot answer): the test has agreed.
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.renumber', { confirmed: true }), 3);
    assert.ok(text().includes('INT. B - DAY #2#') && text().includes('INT. D - DAY #4#'), text());
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.removeNumbers'), 4);
    assert.ok(!text().includes('#'));
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); // commands typed or undone go to the focused editor
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, !text().includes('#'));
    assert.ok(text().includes('INT. A - DAY #1#') && text().includes('INT. D - DAY #4#'), 'one Undo puts all the numbers back');
  });

  test('changes or removes the number of one scene: the cursor\'s, or the one given', async () => {
    const editor = await at('INT. A - DAY #1#\n\nOne.\n\nINT. B - DAY\n\nTwo.\n', 6, 1);
    // The number is given instead of typed in the box (which tests cannot fill).
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.changeNumber', undefined, undefined, '1A'), '1A');
    assert.ok(editor.document.getText().includes('INT. B - DAY #1A#'));
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.removeNumber', editor.document.uri, 0), true);
    assert.strictEqual(editor.document.getText(), 'INT. A - DAY\n\nOne.\n\nINT. B - DAY #1A#\n\nTwo.\n');
    assert.strictEqual(await vscode.commands.executeCommand('fountainScreenplayStudio.scenes.changeNumber', editor.document.uri, 4, ''), '');
    assert.ok(!editor.document.getText().includes('#'));
  });

  test('offers to change the number of a scene from its heading (lightbulb)', async () => {
    const editor = await open('INT. A - DAY #1#\n\nOne.\n\nINT. B - DAY\n\nTwo.\n');
    await waitFor(() => vscode.languages.getDiagnostics(editor.document.uri).some((d) => d.code === 'scene-number-partial'), 'the missing number check');
    const titles = async (line: number): Promise<string[]> =>
      ((await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', editor.document.uri, new vscode.Range(line, 0, line, 0))) ?? []).map((a) => a.title);
    const onHeading = await titles(4);
    assert.ok(onHeading.includes('Change Scene Number…') && onHeading.includes('Scene Numbers…'), onHeading.join(' | '));
    assert.ok(onHeading.includes('Number this scene 2'), `the fix of the check "scene-number-partial": ${onHeading.join(' | ')}`);
    assert.ok(!(await titles(2)).includes('Change Scene Number…'));
  });

  test('offers the usual shortcuts and a Formatting menu in Fountain files', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as {
      contributes: { keybindings: { command: string; mac?: string }[]; menus: Record<string, { submenu?: string; command?: string }[]> };
    };
    const keys = Object.fromEntries(pkg.contributes.keybindings.map((k) => [k.command, k.mac]));
    assert.deepStrictEqual([keys['fountainScreenplayStudio.format.bold'], keys['fountainScreenplayStudio.format.italic'], keys['fountainScreenplayStudio.format.underline']], ['cmd+b', 'cmd+i', 'cmd+u']);
    assert.ok(pkg.contributes.menus['editor/context']?.some((m) => m.submenu === 'fountainScreenplayStudio.format'));
    assert.strictEqual(pkg.contributes.menus['fountainScreenplayStudio.format']?.length, 5);
  });

  test('gathers scene numbers in one menu, in the editor and in the Scenes view', () => {
    const menus = (vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { menus: Record<string, { command?: string }[]> } }).contributes.menus;
    const has = (menu: string, command: string): boolean => menus[menu]?.some((m) => m.command === `fountainScreenplayStudio.scenes.${command}`) ?? false;
    assert.ok(has('editor/context', 'numbers') && has('view/title', 'numbers'));
    assert.ok(has('view/item/context', 'changeNumber') && has('view/item/context', 'removeNumber'));
    assert.ok(!has('fountainScreenplayStudio.format', 'number') && !has('editor/context', 'renumber'));
    assert.ok(has('editor/context', 'reviewHeadings') && has('view/title', 'reviewHeadings'));
  });
});
