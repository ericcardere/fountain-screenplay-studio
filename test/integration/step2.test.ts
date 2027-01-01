/**
 * Integration tests for the outline, folding and preview.
 */
import * as assert from 'node:assert';
import * as path from 'node:path';
import * as vscode from 'vscode';

interface TestApi {
  preview: {
    readonly isOpen: boolean;
    readonly previewedDocument: vscode.TextDocument | undefined;
    readonly lastSent: Map<string, { type: string; [k: string]: unknown }>;
    readonly lastRendered: { pages: number; mapped: number; fontReady: boolean } | undefined;
    handleMessage(msg: unknown): Promise<void>;
  };
}

function fixture(name: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return path.join(folder.uri.fsPath, name);
}

async function api(): Promise<TestApi> {
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return ext.activate();
}

async function waitFor<T>(fn: () => T | undefined, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

suite('Outline and folding', () => {
  test('lists sections and scenes as nested symbols', async () => {
    const doc = await vscode.workspace.openTextDocument(fixture('outline.fountain'));
    await vscode.window.showTextDocument(doc);
    await api();
    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', doc.uri);
    const flat = (list: vscode.DocumentSymbol[], indent = ''): string[] =>
      list.flatMap((s) => [`${indent}${s.name}${s.detail ? ` (${s.detail})` : ''}`, ...flat(s.children, indent + '  ')]);
    assert.deepStrictEqual(flat(symbols), [
      'Title page',
      'Act One (The setup.)',
      '  INT. KITCHEN - DAY (#1)',
      '  EXT. GARDEN - DAY (#2)',
      'Act Two',
      '  INT. KITCHEN - NIGHT',
    ]);
  });

  test('folds sections and scenes', async () => {
    const doc = await vscode.workspace.openTextDocument(fixture('outline.fountain'));
    const ranges = await vscode.commands.executeCommand<vscode.FoldingRange[]>('vscode.executeFoldingRangeProvider', doc.uri);
    assert.deepStrictEqual(
      ranges.map((r) => `${r.start}-${r.end}`),
      ['2-12', '6-8', '10-12', '14-18', '16-18'],
    );
  });
});

suite('Preview', () => {
  test('opens beside the editor and receives the laid-out pages', async () => {
    const doc = await vscode.workspace.openTextDocument(fixture('outline.fountain'));
    await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    const { preview } = await api();
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    const tab = await waitFor(
      () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview),
      'the preview tab',
    );
    assert.ok((tab.input as vscode.TabInputWebview).viewType.endsWith('fountainScreenplayStudio.preview'));
    assert.strictEqual(preview.previewedDocument?.uri.toString(), doc.uri.toString());
    const render = await waitFor(() => preview.lastSent.get('render'), 'a render message');
    const pages = (render['layout'] as { pages: { kind: string }[] }).pages;
    assert.deepStrictEqual(pages.map((p) => p.kind), ['title', 'body']);
    // What the webview actually displays, reported from inside the page.
    const shown = await waitFor(() => preview.lastRendered, 'the webview render report');
    assert.strictEqual(shown.pages, 2);
    assert.ok(shown.mapped > 10, `rows linked to the source: ${shown.mapped}`);
    assert.strictEqual(shown.fontReady, true, 'Courier Prime should be loaded');
  });

  test('shows the header, the footer and the watermark of the script, and follows the header of the settings', async () => {
    const { preview } = await api();
    const before = preview.previewedDocument;
    assert.ok(before);
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    const texts = (): unknown => preview.lastSent.get('render')?.['texts'];
    const shows = (wanted: unknown, what: string): Promise<true> => waitFor(() => (JSON.stringify(texts()) === JSON.stringify(wanted) ? (true as const) : undefined), what);
    await shows({ header: '', footer: '', watermark: '' }, 'nothing around the script');
    await config.update('pdfAndHtml.header', 'H {title}', vscode.ConfigurationTarget.Global);
    try {
      await waitFor(() => ((texts() as { header: string }).header.startsWith('H ') ? true : undefined), 'the header of the settings');
      const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'Title: T\nHeader: own\nFooter: F\nWatermark: DRAFT\n\nRain.\n' });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
      await shows({ header: 'own', footer: 'F', watermark: 'DRAFT' }, 'those of the script');
    } finally {
      await config.update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
      await vscode.window.showTextDocument(before, vscode.ViewColumn.One);
      await waitFor(() => (preview.previewedDocument === before ? true : undefined), 'the script of the other tests');
    }
  });

  test('updates after an edit', async () => {
    const { preview } = await api();
    const doc = preview.previewedDocument;
    assert.ok(doc);
    const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    const before = preview.lastSent.get('render');
    await editor.edit((e) => e.insert(new vscode.Position(doc.lineCount, 0), '\n===\n\nOne more page.\n'));
    const after = await waitFor(() => (preview.lastSent.get('render') !== before ? preview.lastSent.get('render') : undefined), 'a new render');
    const pages = (after['layout'] as { pages: unknown[] }).pages;
    assert.strictEqual(pages.length, 3);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('moves the editor cursor when the preview is clicked', async () => {
    const { preview } = await api();
    const doc = preview.previewedDocument;
    assert.ok(doc);
    const offset = doc.getText().indexOf('Bob sits.') + 4;
    await preview.handleMessage({ type: 'click', line: 0, offset });
    const editor = vscode.window.activeTextEditor;
    assert.strictEqual(editor?.document.uri.toString(), doc.uri.toString());
    assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [12, 4]);
  });

  test('scrolls the editor when the preview scrolls', async () => {
    const { preview } = await api();
    await preview.handleMessage({ type: 'revealLine', line: 16 });
    const editor = await waitFor(() => vscode.window.visibleTextEditors.find((e) => e.document === preview.previewedDocument), 'the editor');
    const first = editor.visibleRanges[0];
    assert.ok(first && first.start.line <= 16 && first.end.line >= 16, `line 16 should be visible, got ${first?.start.line}-${first?.end.line}`);
  });

  test('sends the cursor line to the preview', async () => {
    const { preview } = await api();
    const editor = await waitFor(() => vscode.window.visibleTextEditors.find((e) => e.document === preview.previewedDocument), 'the editor');
    editor.selection = new vscode.Selection(10, 0, 10, 0);
    const msg = await waitFor(() => {
      const m = preview.lastSent.get('activeLine');
      return m && m['line'] === 10 ? m : undefined;
    }, 'activeLine 10');
    assert.strictEqual(msg['line'], 10);
  });

  test('lays nothing out while behind another tab, and catches up when it comes back', async () => {
    const { preview } = await api();
    const doc = preview.previewedDocument;
    assert.ok(doc);
    const previewTab = (): vscode.Tab | undefined => vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputWebview);
    const column = previewTab()?.group.viewColumn;
    assert.ok(column !== undefined);
    // Another file in the preview's column puts the preview behind it.
    const other = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'Something else.' });
    await vscode.window.showTextDocument(other, { viewColumn: column, preview: false });
    await waitFor(() => previewTab()?.isActive === false, 'the preview to be hidden');
    await new Promise((r) => setTimeout(r, 300));
    const before = preview.lastSent.get('render');

    const edit = new vscode.WorkspaceEdit();
    edit.insert(doc.uri, new vscode.Position(doc.lineCount, 0), '\n===\n\nA page written while the preview was hidden.\n');
    await vscode.workspace.applyEdit(edit);
    await new Promise((r) => setTimeout(r, 800));
    assert.strictEqual(preview.lastSent.get('render'), before, 'no layout is sent to a hidden preview');

    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    const after = await waitFor(() => (preview.lastSent.get('render') !== before ? preview.lastSent.get('render') : undefined), 'a render once shown again');
    assert.strictEqual((after['layout'] as { pages: unknown[] }).pages.length, 3);
    await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });
});
