/**
 * Integration tests for the formatting checks.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

const SAMPLE = [
  'Title: Lint Sample',
  '',
  'INT. HOUSE - DAY',
  '',
  'Bob waits.',
  'EXT. GARDEN - DAY',
  '',
  'He says hello… then leaves.',
  '',
  'CUT TO :',
  '',
  'BOB',
  '(quietly',
  'Hi.',
  '',
].join('\n');

async function waitFor<T>(fn: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function open(content: string): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  return doc;
}

const codes = (doc: vscode.TextDocument): string[] =>
  vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === 'Fountain Screenplay Studio').map((d) => `${d.code}@${d.range.start.line}`);

suite('Formatting checks', () => {
  test('reports problems with their check name and line', async () => {
    const doc = await open(SAMPLE);
    const found = await waitFor(() => (codes(doc).length >= 4 ? codes(doc) : undefined), 'diagnostics');
    for (const expected of ['scene-heading-spacing@5', 'ellipsis-character@7', 'transition-space-before-colon@9', 'parenthetical-unclosed@12']) {
      assert.ok(found.includes(expected), `${expected} missing in ${found.join(', ')}`);
    }
  });

  test('offers a quick fix that repairs the text', async () => {
    const doc = await open(SAMPLE);
    const diag = await waitFor(
      () => vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'ellipsis-character'),
      'the ellipsis diagnostic',
    );
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diag.range);
    const titles = actions.map((a) => a.title);
    assert.ok(titles.includes('Replace with "..."'), titles.join(' | '));
    assert.ok(titles.includes('Ignore this check here (ellipsis-character)'), titles.join(' | '));
    assert.ok(titles.includes('Turn off this check everywhere (ellipsis-character)'), titles.join(' | '));
    const fix = actions.find((a) => a.title === 'Replace with "..."');
    assert.ok(fix?.edit && fix.isPreferred);
    await vscode.workspace.applyEdit(fix.edit);
    assert.ok(doc.getText().includes('hello... then'));
    await waitFor(() => !codes(doc).some((c) => c.startsWith('ellipsis-character')), 'the diagnostic to go away');
  });

  test('offers the fixes of the whole line, not only under the cursor', async () => {
    const doc = await open('BOB\n*Attends. *\n');
    const diag = await waitFor(() => vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'emphasis-space-before-close'), 'diagnostic');
    assert.strictEqual(diag.range.start.character, 9);
    // The cursor at the start of the line, away from the " *" at its end.
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, new vscode.Range(1, 0, 1, 0));
    const titles = actions.map((a) => a.title);
    assert.ok(titles.includes('Remove the space before "*"'), titles.join(' | '));
    const none = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, new vscode.Range(0, 0, 0, 0));
    assert.ok(!none.some((a) => a.title.includes('emphasis-space-before-close') || a.title.startsWith('Remove the space')), none.map((a) => a.title).join(' | '));
  });

  test('"ignore here" adds a boneyard comment that silences the check', async () => {
    const doc = await open(SAMPLE);
    const diag = await waitFor(() => vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'ellipsis-character'), 'diagnostic');
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diag.range);
    const ignore = actions.find((a) => a.title.startsWith('Ignore'));
    assert.ok(ignore?.edit);
    await vscode.workspace.applyEdit(ignore.edit);
    assert.strictEqual(doc.lineAt(7).text, 'He says hello… then leaves./* lint-ignore ellipsis-character */');
    await waitFor(() => !codes(doc).some((c) => c.startsWith('ellipsis-character')), 'the diagnostic to go away');
  });

  test('"turn off everywhere" writes the setting', async () => {
    const doc = await open(SAMPLE);
    await waitFor(() => codes(doc).some((c) => c.startsWith('transition-space-before-colon')), 'diagnostic');
    await vscode.commands.executeCommand('fountainScreenplayStudio.lint.disableRule', 'transition-space-before-colon');
    const rules = vscode.workspace.getConfiguration('fountainScreenplayStudio').get<Record<string, string>>('checks.rules');
    assert.strictEqual(rules?.['transition-space-before-colon'], 'off');
    await waitFor(() => !codes(doc).some((c) => c.startsWith('transition-space-before-colon')), 'the check to stop');
    await vscode.workspace.getConfiguration('fountainScreenplayStudio').update('checks.rules', undefined, vscode.ConfigurationTarget.Global);
    await waitFor(() => codes(doc).some((c) => c.startsWith('transition-space-before-colon')), 'the check to come back');
  });

  test('can be switched off entirely', async () => {
    const doc = await open(SAMPLE);
    await waitFor(() => codes(doc).length > 0, 'diagnostics');
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('checks.enabled', false, vscode.ConfigurationTarget.Global);
    await waitFor(() => codes(doc).length === 0, 'no diagnostics');
    await config.update('checks.enabled', undefined, vscode.ConfigurationTarget.Global);
    await waitFor(() => codes(doc).length > 0, 'diagnostics again');
  });
});
