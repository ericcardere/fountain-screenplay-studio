/**
 * Integration tests for the statistics: status bar and panel.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

interface TestApi {
  readonly stats: {
    readonly isOpen: boolean;
    readonly isReady: boolean;
    readonly lastSent: { type: string; stats?: { scenes: unknown[]; characters: { name: string }[]; pages: number } } | undefined;
    handleMessage(msg: { type: 'reveal'; line: number }): Promise<void>;
  };
  readonly statusBar: { readonly text: string | undefined };
}

async function api(): Promise<TestApi> {
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return ext.activate();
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

const SCRIPT = 'INT. KITCHEN - DAY\n\nMarc waits.\n\nMARC\nHello.\n\nEXT. GARDEN - NIGHT\n\nANNA\nHi.\n';

suite('Statistics', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('the status bar shows where the cursor is, the pages and the estimated length, for the active script only', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: SCRIPT });
    await vscode.window.showTextDocument(doc);
    const a = await api();
    assert.match(await waitFor(() => a.statusBar.text, 'the status bar'), /^\$\(book\) Page 1 of 1 · Scene 1 · < 1 min$/);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'x' }));
    await waitFor(() => a.statusBar.text === undefined, 'the status bar to hide');
  });

  test('the panel opens, its page script runs, and it follows the edits', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: SCRIPT });
    const editor = await vscode.window.showTextDocument(doc);
    const a = await api();
    await vscode.commands.executeCommand('fountainScreenplayStudio.stats.open');
    assert.ok(a.stats.isOpen);
    await waitFor(() => a.stats.isReady, 'the statistics page to start');
    const first = await waitFor(() => a.stats.lastSent?.stats, 'statistics');
    assert.strictEqual(first.scenes.length, 2);
    assert.deepStrictEqual(first.characters.map((c) => c.name), ['MARC', 'ANNA']);
    await editor.edit((b) => b.insert(new vscode.Position(doc.lineCount, 0), '\nINT. CAR - DAY\n\nThey drive.\n'));
    await waitFor(() => a.stats.lastSent?.stats?.scenes.length === 3, 'the update after an edit');
  });

  test('a click in the panel opens the scene in the editor', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: SCRIPT });
    await vscode.window.showTextDocument(doc);
    const a = await api();
    await vscode.commands.executeCommand('fountainScreenplayStudio.stats.open');
    await waitFor(() => a.stats.lastSent?.stats?.scenes.length === 2, 'statistics of this script');
    await a.stats.handleMessage({ type: 'reveal', line: 6 });
    const editor = vscode.window.activeTextEditor;
    assert.strictEqual(editor?.document, doc);
    assert.strictEqual(editor?.selection.active.line, 6);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });
});
