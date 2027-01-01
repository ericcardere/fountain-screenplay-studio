/**
 * Integration tests for the page breaks shown in the editor and the place of the cursor
 * (page and scene) in the status bar.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

interface Mark {
  readonly page: number;
  readonly line: number;
  readonly character: number;
  readonly kind: 'rule' | 'label';
}

interface TestApi {
  readonly pageBreaks: { marksFor(document: vscode.TextDocument): Mark[] };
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
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}, last: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  return vscode.window.showTextDocument(doc);
}

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('fountainScreenplayStudio');

// A title page, then three pages: the second begins after a blank line, the third right under "===".
const SCRIPT = 'Title: Three Pages\n\nINT. KITCHEN - DAY #12A#\n\nOne.\n\n===\n\nEXT. GARDEN - NIGHT\n\nTwo.\n\n===\nThree.\n';

suite('Page breaks in the editor', () => {
  suiteTeardown(async () => {
    await config().update('editor.pageBreaks', undefined, vscode.ConfigurationTarget.Global);
    await config().update('page.size', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('marks where each page begins: a rule on the blank line above, else a label on the line', async () => {
    const editor = await open(SCRIPT);
    const a = await api();
    assert.deepStrictEqual(a.pageBreaks.marksFor(editor.document), [
      { page: 2, line: 7, character: 0, kind: 'rule' },
      { page: 3, line: 13, character: 0, kind: 'label' },
    ]);
  });

  test('labels a page that begins inside a speech, where its first word is', async () => {
    // 24 one-row paragraphs, then a speech too long for what is left of the page.
    const filler = Array.from({ length: 24 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
    const speech = Array.from({ length: 30 }, (_, i) => `I say sentence ${i + 1} now.`).join(' ');
    const editor = await open(`${filler}\n\nANNA\n${speech}\n`);
    const a = await api();
    const [mark] = a.pageBreaks.marksFor(editor.document);
    assert.ok(mark);
    assert.deepStrictEqual([mark.page, mark.line, mark.kind], [2, 49, 'label']);
    assert.match(editor.document.lineAt(49).text.slice(mark.character), /^I say sentence \d+ now\./);
    const whole = new vscode.Range(0, 0, editor.document.lineCount, 0);
    const hints = await vscode.commands.executeCommand<vscode.InlayHint[]>('vscode.executeInlayHintProvider', editor.document.uri, whole);
    assert.deepStrictEqual(
      hints.map((h) => [h.label, h.position.line, h.position.character]),
      [['page 2', 49, mark.character]],
    );
  });

  test('follows the text', async () => {
    const editor = await open(SCRIPT);
    const a = await api();
    await editor.edit((b) => b.insert(new vscode.Position(4, 0), 'Before.\n\n'));
    assert.deepStrictEqual(
      a.pageBreaks.marksFor(editor.document).map((m) => [m.page, m.line]),
      [
        [2, 9],
        [3, 15],
      ],
    );
  });

  test('the status bar tells the page and the scene of the cursor', async () => {
    const editor = await open(SCRIPT);
    const a = await api();
    const at = async (line: number, expected: RegExp): Promise<void> => {
      editor.selection = new vscode.Selection(line, 0, line, 0);
      await waitFor(() => expected.test(a.statusBar.text ?? ''), `${expected} on line ${line}, got ${a.statusBar.text}`);
    };
    await at(0, /^\$\(book\) Title page · 3 pages · ≈ 2 min$/);
    // The scene's own number when it has one, its rank otherwise.
    await at(4, /^\$\(book\) Page 1 of 3 · Scene 12A · /);
    await at(8, /^\$\(book\) Page 2 of 3 · Scene 2 · /);
    await at(13, /^\$\(book\) Page 3 of 3 · Scene 2 · /);
  });

  test('can be turned off', async () => {
    const editor = await open(SCRIPT);
    const a = await api();
    await config().update('editor.pageBreaks', false, vscode.ConfigurationTarget.Global);
    assert.deepStrictEqual(a.pageBreaks.marksFor(editor.document), []);
    await config().update('editor.pageBreaks', undefined, vscode.ConfigurationTarget.Global);
    assert.strictEqual(a.pageBreaks.marksFor(editor.document).length, 2);
  });

  test('follows the paper size', async () => {
    // 56 one-row paragraphs: 111 rows, two pages of 58 rows on A4, three of 54 on US Letter.
    const editor = await open(Array.from({ length: 56 }, (_, i) => `Line ${i + 1}.`).join('\n\n') + '\n');
    const a = await api();
    assert.deepStrictEqual(a.pageBreaks.marksFor(editor.document).map((m) => m.page), [2]);
    await config().update('page.size', 'letter', vscode.ConfigurationTarget.Global);
    assert.deepStrictEqual(a.pageBreaks.marksFor(editor.document).map((m) => m.page), [2, 3]);
    await config().update('page.size', undefined, vscode.ConfigurationTarget.Global);
  });
});
