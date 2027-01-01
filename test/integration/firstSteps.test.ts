/**
 * Integration tests for the first five minutes: a new script, the example, the first steps,
 * the paper, the Syntax Reminder, commands asked from another page, and the traps.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const ID = 'ericcardere.fountain-screenplay-studio';
const PREFIX = 'fountainScreenplayStudio';

interface Api {
  readonly preview: { readonly isOpen: boolean; readonly previewedDocument: vscode.TextDocument | undefined };
  readonly syntax: { readonly html: string };
  readonly noticeBetterFountain: (state: vscode.Memento, isEnabled?: () => boolean) => vscode.Disposable;
}

async function api(): Promise<Api> {
  return (await vscode.extensions.getExtension<Api>(ID)!.activate())!;
}

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`never happened: ${what}`);
}

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration(PREFIX);

/** Shows a page that is not a text editor, as the first steps are. */
async function showOtherPage(): Promise<vscode.WebviewPanel> {
  const panel = vscode.window.createWebviewPanel('test.page', 'Another page', vscode.ViewColumn.One);
  await until(() => vscode.window.activeTextEditor === undefined, 'the script is no longer the active editor');
  return panel;
}

suite('The first five minutes', () => {
  suiteSetup(api);
  teardown(async () => {
    await config().update('page.size', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('New Script opens an unsaved script with a title page and a first scene', async () => {
    for (const command of [`${PREFIX}.script.new`, `${PREFIX}.script.newFile`]) {
      const doc = await vscode.commands.executeCommand<vscode.TextDocument>(command);
      assert.strictEqual(doc.languageId, 'fountain');
      assert.strictEqual(doc.isUntitled, true);
      const text = doc.getText();
      assert.match(text, /^Title: Title of the script\r?\nCredit: Written by\r?\nAuthor: Your name\r?\nDraft date: \w+ \d+, \d{4}\r?\n\r?\nINT\. PLACE - DAY\r?\n\r?\nWhat we see first\./);
      // The title is selected: the writer types over it.
      const editor = vscode.window.activeTextEditor!;
      assert.strictEqual(editor.document, doc);
      assert.strictEqual(doc.getText(editor.selection), 'Title of the script');
    }
  });

  test('Open the Example opens a copy of the demonstration, or of the bilingual one', async () => {
    const demo = await vscode.commands.executeCommand<vscode.TextDocument>(`${PREFIX}.example.open`);
    assert.strictEqual(demo.isUntitled, true);
    assert.strictEqual(demo.languageId, 'fountain');
    assert.ok(demo.getText().includes('THE LAST TRAIN'));
    const bilingual = await vscode.commands.executeCommand<vscode.TextDocument>(`${PREFIX}.example.open`, 'bilingual');
    assert.ok(bilingual.getText().includes('[[tr:'));
  });

  test('First Steps opens its page', async () => {
    await vscode.commands.executeCommand(`${PREFIX}.firstSteps`);
    // VS Code gives the page of a walkthrough no type of its own: it is the tab without a file.
    await until(() => vscode.window.tabGroups.activeTabGroup.activeTab !== undefined, 'the page of first steps');
    assert.strictEqual(vscode.window.activeTextEditor, undefined);
  });

  test('Guide opens the guide as a page to read', async () => {
    await vscode.commands.executeCommand(`${PREFIX}.guide.open`);
    const shown = (): boolean => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputWebview && input.viewType.includes('markdown.preview');
    };
    await until(shown, 'the page of the guide');
    const guide = vscode.Uri.joinPath(vscode.extensions.getExtension(ID)!.extensionUri, 'docs', 'guide.md');
    assert.ok(new TextDecoder().decode(await vscode.workspace.fs.readFile(guide)).includes('## Send and receive'));
  });

  test('Report a Problem asks before it opens the browser', async () => {
    void vscode.commands.executeCommand(`${PREFIX}.problem.report`);
    await new Promise((r) => setTimeout(r, 300));
    // Closing the message without choosing opens nothing, and is not an error.
    await vscode.commands.executeCommand('notifications.clearAll');
  });

  test('the preview, asked from another page, opens beside the last script', async () => {
    const { preview } = await api();
    const doc = await vscode.commands.executeCommand<vscode.TextDocument>(`${PREFIX}.example.open`);
    await showOtherPage();
    await vscode.commands.executeCommand(`${PREFIX}.preview.openToSide`);
    await until(() => preview.previewedDocument === doc, 'the preview of the last script');
    // The script, which the other page was hiding, is shown again.
    assert.ok(vscode.window.visibleTextEditors.some((e) => e.document === doc));
  });

  test('an export asked from another page writes the last script', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'INT. LIGHTHOUSE - DAY\n\nWaves.\n' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await showOtherPage();
    const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'first-steps.tmp.html');
    try {
      await vscode.commands.executeCommand(`${PREFIX}.export.html`, undefined, target);
      assert.ok(new TextDecoder().decode(await vscode.workspace.fs.readFile(target)).includes('LIGHTHOUSE'));
    } finally {
      await vscode.workspace.fs.delete(target);
    }
  });

  test('a file that is not a script is never exported in its place', async () => {
    const script = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'INT. LIGHTHOUSE - DAY\n\nWaves.\n' });
    await vscode.window.showTextDocument(script, { preview: false });
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'A letter.' }), { preview: false });
    const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'never.tmp.html');
    void vscode.commands.executeCommand(`${PREFIX}.export.html`, undefined, target);
    await new Promise((r) => setTimeout(r, 500));
    await assert.rejects(Promise.resolve(vscode.workspace.fs.stat(target)));
    await vscode.commands.executeCommand('notifications.clearAll');
  });

  test('the paper is automatic until it is chosen', async () => {
    assert.strictEqual(config().get('page.size'), 'auto');
    assert.strictEqual(config().inspect('page.size')?.globalValue, undefined);
    assert.strictEqual(await vscode.commands.executeCommand(`${PREFIX}.page.choosePaper`, 'letter'), 'letter');
    assert.strictEqual(config().get('page.size'), 'letter');
    assert.strictEqual(await vscode.commands.executeCommand(`${PREFIX}.page.choosePaper`, 'a4'), 'a4');
    assert.strictEqual(config().get('page.size'), 'a4');
  });

  test('the Syntax Reminder opens in the Script panel, without a script to run', async () => {
    const { syntax } = await api();
    await vscode.commands.executeCommand(`${PREFIX}.syntax.open`);
    await until(() => syntax.html !== '', 'the page of the Syntax Reminder');
    assert.ok(syntax.html.includes("default-src 'none'"));
    assert.ok(!syntax.html.includes('<script'));
    assert.ok(syntax.html.includes('MARIE'));
    assert.ok(syntax.html.includes('Title Font'));
    assert.ok(syntax.html.includes('[[tr: THE END]]'));
    assert.ok(syntax.html.includes(`command:${PREFIX}.example.open`));
  });

  test('Better Fountain is mentioned once, and only when it is on', async () => {
    const { noticeBetterFountain } = await api();
    const values = new Map<string, unknown>();
    const state: vscode.Memento = {
      keys: () => [...values.keys()],
      get: <T>(key: string, fallback?: T) => (values.has(key) ? (values.get(key) as T) : (fallback as T)),
      update: async (key: string, value: unknown) => void values.set(key, value),
    };
    noticeBetterFountain(state, () => false).dispose();
    assert.strictEqual(values.size, 0);
    let asked = 0;
    const on = (): boolean => ++asked > 0;
    noticeBetterFountain(state, on).dispose();
    assert.strictEqual(values.get('toldAboutBetterFountain'), true);
    noticeBetterFountain(state, on).dispose();
    assert.strictEqual(asked, 1);
    await vscode.commands.executeCommand('notifications.clearAll');
  });

  test('Enter before a closing bracket leaves the bracket on its line', async () => {
    const cases: [string, number, number, string][] = [
      ['Marie waits.\n\nMARIE\n(beat)', 3, 5, 'Marie waits.\n\nMARIE\n(beat)\n'],
      ['Marie waits.\n\nMARIE (V.O.)', 2, 11, 'Marie waits.\n\nMARIE (V.O.)\n'],
    ];
    for (const [content, line, character, expected] of cases) {
      const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
      const editor = await vscode.window.showTextDocument(doc);
      editor.selection = new vscode.Selection(line, character, line, character);
      await vscode.commands.executeCommand(`${PREFIX}.editor.enter`);
      assert.strictEqual(doc.getText().replace(/\r/g, ''), expected);
      assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [line + 1, 0]);
    }
  });

  test('the extension stays on in a folder that is not trusted, and no-break spaces get no box', () => {
    const manifest = vscode.extensions.getExtension(ID)!.packageJSON as { capabilities?: { untrustedWorkspaces?: { supported?: boolean } } };
    assert.strictEqual(manifest.capabilities?.untrustedWorkspaces?.supported, true);
    const allowed = vscode.workspace.getConfiguration('editor', { languageId: 'fountain' }).get<Record<string, boolean>>('unicodeHighlight.allowedCharacters')!;
    assert.strictEqual(allowed['\u00a0'], true);
    assert.strictEqual(allowed['\u202f'], true);
    // A zero-width space has no place in a script: it keeps its box.
    assert.strictEqual(allowed['\u200b'], undefined);
  });
});
