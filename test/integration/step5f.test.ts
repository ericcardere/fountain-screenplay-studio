/**
 * Integration tests for renaming a character and listing their speeches.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const SCRIPT = 'INT. MAISON - JOUR\n\nMéroze entre.\n\nMÉROZE\nBonjour Adèle.\n\nADÈLE\nMéroze !\n\nMÉROZE (CONT\'D)\nOui.\n';

async function open(content: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return editor;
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

suite('Characters', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('F2 is offered on a character name, cue or mention, and refused elsewhere', async () => {
    const editor = await open(SCRIPT);
    const uri = editor.document.uri;
    const onCue = await vscode.commands.executeCommand<{ range: vscode.Range; placeholder: string }>('vscode.prepareRename', uri, new vscode.Position(4, 2));
    assert.strictEqual(onCue.placeholder, 'MÉROZE');
    const onMention = await vscode.commands.executeCommand<{ placeholder: string }>('vscode.prepareRename', uri, new vscode.Position(2, 2));
    assert.strictEqual(onMention.placeholder, 'Méroze');
    await assert.rejects(Promise.resolve(vscode.commands.executeCommand('vscode.prepareRename', uri, new vscode.Position(2, 9))));
  });

  test('renaming changes every cue and offers the name written elsewhere', async () => {
    const editor = await open(SCRIPT);
    const doc = editor.document;
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', doc.uri, new vscode.Position(4, 2), 'Dupont');
    const edits = edit.get(doc.uri).map((e) => `${doc.getText(e.range)}→${e.newText}`);
    assert.deepStrictEqual(edits.sort(), ['MÉROZE→DUPONT', 'MÉROZE→DUPONT', 'Méroze→Dupont', 'Méroze→Dupont'].sort());
  });

  test('Find All References lists every speech of the character', async () => {
    const editor = await open(SCRIPT);
    const refs = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeReferenceProvider', editor.document.uri, new vscode.Position(8, 2));
    assert.deepStrictEqual(refs.map((r) => r.range.start.line), [4, 10]);
  });

  test('the document of speeches gathers them under their scenes and follows the script', async () => {
    const editor = await open(SCRIPT);
    const uri = vscode.Uri.from({ scheme: 'fountain-screenplay-studio-speeches', path: '/MÉROZE.fountain', query: JSON.stringify({ source: editor.document.uri.toString(), name: 'MÉROZE' }) });
    const doc = await vscode.workspace.openTextDocument(uri);
    assert.strictEqual(doc.getText(), "Title: MÉROZE\nCredit: 2 speeches, each after its cue\nSource: " + editor.document.uri.path.split('/').pop() + "\n\nINT. MAISON - JOUR\n\nMÉROZE\nBonjour Adèle.\n\nADÈLE\nMéroze !\n\nMÉROZE (CONT'D)\nOui.\n");
    await editor.edit((b) => b.insert(new vscode.Position(editor.document.lineCount, 0), '\nMÉROZE\nAu revoir.\n'));
    await waitFor(() => doc.getText().includes('Au revoir.'), 'the document to follow the script');
    assert.strictEqual(doc.languageId, 'fountain');
  });

  test('the commands are there', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('fountainScreenplayStudio.characters.rename') && commands.includes('fountainScreenplayStudio.characters.speeches'));
  });
});
