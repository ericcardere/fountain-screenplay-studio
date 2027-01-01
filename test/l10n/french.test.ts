/** Checks that runtime texts are translated when VS Code runs in French. */
import * as assert from 'node:assert';
import * as path from 'node:path';
import * as vscode from 'vscode';

suite('French interface', () => {
  test('outline and preview titles are in French', async () => {
    assert.strictEqual(vscode.env.language, 'fr');
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder);
    const doc = await vscode.workspace.openTextDocument(path.join(folder.uri.fsPath, 'outline.fountain'));
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', doc.uri);
    assert.strictEqual(symbols[0]?.name, 'Page de titre');
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    const end = Date.now() + 10000;
    let label = '';
    while (Date.now() < end) {
      const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview);
      if (tab) { label = tab.label; break; }
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.strictEqual(label, 'Aperçu outline.fountain');
  });

  test('suggestions are in French', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'Bob attend.\n\nINT. CUISINE - ' });
    await vscode.window.showTextDocument(doc);
    const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(2, 15), ' ');
    const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    assert.deepStrictEqual(labels.slice(0, 3), ['JOUR', 'NUIT', 'MATIN']);
    assert.ok(!labels.includes('DAY'), labels.join(', '));
  });

  test('statistics are in French', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'INT. CUISINE - JOUR\n\nMARC\nBonjour.\n' });
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('fountainScreenplayStudio.stats.open');
    const end = Date.now() + 10000;
    let label = '';
    while (Date.now() < end && !label.startsWith('Statistiques')) {
      label = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview && t.label.startsWith('Stat'))?.label ?? '';
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(label.startsWith('Statistiques '), label);
  });

  test('the form of the title page is in French', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'Titre: LE FILM\n\nINT. CUISINE - JOUR\n' });
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('fountainScreenplayStudio.titlePage.edit');
    const end = Date.now() + 10000;
    let label = '';
    while (Date.now() < end && !label) {
      label = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview && t.label.startsWith('Page de titre'))?.label ?? '';
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(label.startsWith('Page de titre '), label);
  });

  test('formatting checks speak French', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'Attends' + String.fromCharCode(0x2026) + ' quoi ?\n' });
    await vscode.window.showTextDocument(doc);
    const end = Date.now() + 10000;
    let message = '';
    while (Date.now() < end && !message) {
      message = vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'ellipsis-character')?.message ?? '';
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.strictEqual(message, 'Points de suspension en un seul caractère « … » : utilisez trois points séparés « ... ».');
  });
});
