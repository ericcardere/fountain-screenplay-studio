/**
 * Integration tests for "Format Script", the cautious formatter.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const ELLIPSIS = String.fromCharCode(0x2026);
const COMMAND = 'fountainScreenplayStudio.formatScript';

interface FormatOutcome {
  readonly applied: boolean;
  readonly changes: number;
  readonly dropped: number;
}

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return editor;
}

/** Undo needs the window to have the focus, except on 1.90: without it, the test is skipped. */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

async function waitFor<T>(fn: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const UNTIDY = `\n\nint. house  -  day\n\nBob waits${ELLIPSIS}   \n\n\n\nBOB\nHello.\n\n\n`;
const TIDY = 'INT. HOUSE - DAY\n\nBob waits...\n\nBOB\nHello.\n';

suite('Format Script', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('tidies the script in one step, undone by a single Undo', async function (this: Mocha.Context) {
    const editor = await open(UNTIDY);
    const outcome = await vscode.commands.executeCommand<FormatOutcome>(COMMAND, editor.document.uri, { confirmed: true });
    assert.deepStrictEqual(outcome, { applied: true, changes: outcome.changes, dropped: 0 });
    assert.ok(outcome.changes >= 6, String(outcome.changes));
    assert.strictEqual(editor.document.getText(), TIDY);
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false }); // commands typed or undone go to the focused editor
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, editor.document.getText() === TIDY);
    assert.strictEqual(editor.document.getText(), UNTIDY);
  });

  test('shows the tidied script beside the script first, and changes nothing when the question is dismissed', async () => {
    const editor = await open(UNTIDY);
    const running = vscode.commands.executeCommand<FormatOutcome>(COMMAND, editor.document.uri);
    const comparison = await waitFor(
      () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === 'fountain-formatted'),
      'the comparison',
    );
    const input = comparison.input as vscode.TabInputTextDiff;
    assert.strictEqual(input.original.toString(), editor.document.uri.toString());
    assert.strictEqual((await vscode.workspace.openTextDocument(input.modified)).getText(), TIDY);
    // Closing the notification is a Cancel.
    let outcome: FormatOutcome | undefined;
    void running.then((o) => (outcome = o));
    await waitFor(() => {
      void vscode.commands.executeCommand('notifications.clearAll');
      return outcome;
    }, 'the answer');
    assert.strictEqual(outcome?.applied, false);
    assert.strictEqual(editor.document.getText(), UNTIDY);
    assert.ok(!vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.input instanceof vscode.TabInputTextDiff), 'the comparison is closed');
  });

  test('leaves a tidy script alone', async () => {
    const editor = await open(TIDY);
    const outcome = await vscode.commands.executeCommand<FormatOutcome>(COMMAND, editor.document.uri, { confirmed: true });
    assert.deepStrictEqual(outcome, { applied: false, changes: 0, dropped: 0 });
    assert.strictEqual(editor.document.getText(), TIDY);
  });

  test('follows the rules the writer turned off', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('formatScript.rules', { 'scene-heading-case': false, ellipsis: false }, vscode.ConfigurationTarget.Global);
    try {
      const editor = await open(UNTIDY);
      await vscode.commands.executeCommand<FormatOutcome>(COMMAND, editor.document.uri, { confirmed: true });
      assert.strictEqual(editor.document.getText(), `int. house - day\n\nBob waits${ELLIPSIS}\n\nBOB\nHello.\n`);
    } finally {
      await config.update('formatScript.rules', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('is not a VS Code formatter: "Format Document" and format on save leave the script alone', async () => {
    const editor = await open(UNTIDY);
    const edits = await vscode.commands.executeCommand<vscode.TextEdit[] | undefined>('vscode.executeFormatDocumentProvider', editor.document.uri, {
      tabSize: 4,
      insertSpaces: true,
    });
    assert.ok(!edits?.length, 'no formatting provider answers for Fountain');
  });

  test('is offered in the editor menu and the Command Palette for scripts and their preview only', () => {
    const manifest = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as {
      contributes: { menus: Record<string, { command: string; when?: string }[]> };
    };
    for (const menu of ['editor/title', 'commandPalette']) {
      const item = manifest.contributes.menus[menu]?.find((m) => m.command === COMMAND);
      assert.match(item?.when ?? '', /^editorLangId == fountain \|\| activeWebviewPanelId [=~]+ \S+$/, menu);
    }
  });
});
