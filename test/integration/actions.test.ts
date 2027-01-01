/**
 * Integration tests for the Actions panel, the lists "Export…" and "Tidy…", the settings
 * command, and every command of a script asked from the preview.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const PREFIX = 'fountainScreenplayStudio';

interface Action {
  readonly label: string;
  readonly command: string;
}
interface Api {
  readonly preview: { readonly isOpen: boolean; readonly previewedDocument: vscode.TextDocument | undefined; readonly activeDocument: vscode.TextDocument | undefined };
  readonly stats: { readonly activeDocument: vscode.TextDocument | undefined };
  readonly actions: { getChildren(action?: Action): Action[]; getTreeItem(action: Action): vscode.TreeItem };
}

async function api(): Promise<Api> {
  return (await vscode.extensions.getExtension<Api>('ericcardere.fountain-screenplay-studio')!.activate())!;
}

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`never happened: ${what}`);
}

async function open(content: string, language = 'fountain'): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language, content });
  await vscode.window.showTextDocument(doc, { preview: false });
  return doc;
}

/** Opens a script and its preview over it, in the same column: the preview is the active page. */
async function openPreviewed(content: string, selection?: vscode.Selection): Promise<vscode.TextDocument> {
  const { preview } = await api();
  const doc = await open(content);
  if (selection) vscode.window.activeTextEditor!.selection = selection;
  await vscode.commands.executeCommand(`${PREFIX}.preview.open`);
  await until(() => preview.activeDocument === doc && vscode.window.activeTextEditor === undefined, 'the preview is the active page');
  return doc;
}

const isInFront = (doc: vscode.TextDocument): boolean => vscode.window.activeTextEditor?.document === doc;
const text = (doc: vscode.TextDocument): string => doc.getText().replace(/\r/g, '');

suite('The Actions panel, and commands from the preview', () => {
  suiteSetup(api);
  teardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
  });

  test('the panel lists what can be done with a script, in words, and nothing without one', async () => {
    const { actions } = await api();
    await until(() => actions.getChildren().length === 0, 'no action without a script');
    await open('INT. PIER - DAY\n\nWaves.\n');
    await until(() => actions.getChildren().length > 0, 'the actions');
    const items = actions.getChildren();
    assert.deepStrictEqual(items.map((a) => actions.getTreeItem(a).label), [
      'Open the Preview', 'Export…', 'Import…', 'Statistics', 'Title Page…', 'Scene Numbers…', 'Review Scene Headings…', 'Tidy…', 'Settings', 'First Steps', 'Guide', 'Report a Problem…',
    ]);
    const known = new Set(await vscode.commands.getCommands(true));
    for (const a of items) {
      assert.ok(known.has(a.command), a.command);
      assert.ok(known.has(actions.getTreeItem(a).command!.command));
    }
  });

  test('an action works on the script of the panel, even from another file', async () => {
    const { actions, preview } = await api();
    const script = await open('INT. PIER - DAY\n\nWaves.\n');
    const letter = await open('A letter.', 'plaintext');
    await until(() => isInFront(letter), 'the letter');
    const command = actions.getTreeItem(actions.getChildren()[0]!).command!;
    await vscode.commands.executeCommand(command.command, ...(command.arguments ?? []));
    await until(() => preview.previewedDocument === script, 'the preview of the script');
  });

  test('from the preview: Fix Obvious Problems shows the script and fixes it', async () => {
    const doc = await openPreviewed('INT. PIER - DAY\n\nWaves…\n');
    const count = await vscode.commands.executeCommand<number>(`${PREFIX}.lint.fixObvious`);
    assert.ok(count > 0);
    assert.ok(isInFront(doc));
    assert.strictEqual(text(doc), 'INT. PIER - DAY\n\nWaves...\n');
  });

  test('from the preview: Format Script works on the script shown', async () => {
    const doc = await openPreviewed('INT. PIER - DAY\n\n\n\nWaves.\n');
    const outcome = await vscode.commands.executeCommand<{ applied: boolean }>(`${PREFIX}.formatScript`, undefined, { confirmed: true });
    assert.strictEqual(outcome.applied, true);
    assert.strictEqual(text(doc), 'INT. PIER - DAY\n\nWaves.\n');
  });

  test('from the preview: Tidy… asks first, then does what is picked', async () => {
    const source = 'INT. PIER - DAY\n\nWaves…\n';
    const doc = await openPreviewed(source);
    const asked = vscode.commands.executeCommand(`${PREFIX}.tidy.choose`);
    await new Promise((r) => setTimeout(r, 500));
    assert.strictEqual(text(doc), source);
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
    await asked;
    assert.ok(isInFront(doc));
    assert.strictEqual(text(doc), 'INT. PIER - DAY\n\nWaves...\n');
  });

  test('from the preview: scene numbers', async () => {
    const doc = await openPreviewed('INT. PIER - DAY\n\nWaves.\n\nEXT. SEA - NIGHT\n\nA boat.\n');
    await vscode.commands.executeCommand(`${PREFIX}.scenes.number`);
    await until(() => /PIER - DAY #1#[\s\S]*SEA - NIGHT #2#/.test(text(doc)), 'the numbers');
    assert.ok(isInFront(doc));
  });

  test('from the preview: bold and a translation go where the cursor was', async () => {
    const bold = await openPreviewed('INT. PIER - DAY\n\nWaves.\n', new vscode.Selection(2, 0, 2, 5));
    await vscode.commands.executeCommand(`${PREFIX}.format.bold`);
    assert.strictEqual(text(bold), 'INT. PIER - DAY\n\n**Waves**.\n');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const spoken = await openPreviewed('INT. PIER - DAY\n\nHANS\nWo ist er?\n', new vscode.Selection(3, 0, 3, 0));
    await vscode.commands.executeCommand(`${PREFIX}.translations.add`);
    assert.strictEqual(text(spoken), 'INT. PIER - DAY\n\nHANS\nWo ist er?\n[[tr: ]]\n');
    assert.ok(isInFront(spoken));
  });

  test('from the preview: an export writes the script shown', async () => {
    await openPreviewed('INT. LIGHTHOUSE - DAY\n\nWaves.\n');
    const target = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'from-preview.tmp.html');
    try {
      await vscode.commands.executeCommand(`${PREFIX}.export.html`, undefined, target);
      assert.ok(new TextDecoder().decode(await vscode.workspace.fs.readFile(target)).includes('LIGHTHOUSE'));
    } finally {
      await vscode.workspace.fs.delete(target);
    }
  });

  test('a page of ours given by the menu above it is not taken for a file', async () => {
    const doc = await openPreviewed('INT. PIER - DAY\n\nWaves…\n');
    // What VS Code hands to the commands of the bar above a page.
    const page = vscode.Uri.from({ scheme: 'webview-panel', path: 'webview-panel/webview-test' });
    assert.ok((await vscode.commands.executeCommand<number>(`${PREFIX}.lint.fixObvious`, page)) > 0);
    assert.strictEqual(text(doc), 'INT. PIER - DAY\n\nWaves...\n');
  });

  test('from the statistics too: the commands work on the script they measure', async () => {
    const { stats, preview } = await api();
    const doc = await open('INT. PIER - DAY\n\nWaves.\n');
    await vscode.commands.executeCommand(`${PREFIX}.stats.open`);
    await until(() => stats.activeDocument === doc, 'the statistics are the active page');
    await vscode.commands.executeCommand(`${PREFIX}.preview.openToSide`);
    await until(() => preview.previewedDocument === doc, 'the preview');
  });

  test('Settings opens the settings', async () => {
    await vscode.commands.executeCommand(`${PREFIX}.settings.open`);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });
});
