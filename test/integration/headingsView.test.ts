/**
 * Integration tests for headings with a typo: the quick fix in the editor, and the "Scene
 * Headings" side view.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

type HeadingNode = { kind: string; stop: { text: string; scene: number | null }; problem?: { kind: string }; fix?: { title: string } };
interface Provider {
  getChildren(node?: HeadingNode): HeadingNode[];
  getTreeItem(node: HeadingNode): vscode.TreeItem;
  setShowAll(all: boolean): Promise<void>;
}
interface TestApi {
  readonly headings: Provider;
}

const SCRIPT = ['INT. HOUSE - DAY', '', 'Bob waits.', '', 'ITN. GARDEN - NIGHT', '', 'Rain.', '', 'EXT STREET - DAY', '', 'A car.', '', 'EXT. PARK - DAY', '', 'Kids.', ''].join('\n');

async function open(content: string): Promise<{ editor: vscode.TextEditor; api: TestApi }> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  const editor = await vscode.window.showTextDocument(doc);
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return { editor, api: await ext.activate() };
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

const label = (p: Provider, n: HeadingNode): string => {
  const t = p.getTreeItem(n);
  return `${typeof t.label === 'string' ? t.label : t.label?.label} | ${t.description ?? ''}`;
};

suite('Headings with a typo', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('the light bulb offers the fix of a typo, never made on its own', async () => {
    const { editor } = await open(SCRIPT);
    const doc = editor.document;
    const diag = await waitFor(() => vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'scene-heading-typo'), 'the typo diagnostic');
    assert.strictEqual(diag.range.start.line, 4);
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diag.range);
    const fix = actions.find((a) => a.title === 'Write "INT. GARDEN - NIGHT"');
    assert.ok(fix?.edit, actions.map((a) => a.title).join(', '));
    assert.ok(actions.some((a) => a.title === 'Review Scene Headings…'));
    assert.strictEqual(doc.getText(), SCRIPT, 'nothing changed until the writer picks the fix');
    await vscode.workspace.applyEdit(fix.edit);
    assert.ok(doc.getText().includes('\nINT. GARDEN - NIGHT\n'));
  });

  test('on a line glued to the lines around, each fix, applied by VS Code, makes a heading and loses nothing', async () => {
    for (const [line, fixed] of [
      ['ITN. GARDEN - NIGHT', 'INT. GARDEN - NIGHT'],
      ['E/I CAR - DAY', '.E/I CAR - DAY'],
    ] as const) {
      const { editor } = await open(`Bob waits.\n${line}\nRain.\n`);
      const doc = editor.document;
      const diag = await waitFor(() => vscode.languages.getDiagnostics(doc.uri).find((d) => d.code === 'scene-heading-typo'), `the typo on ${line}`);
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diag.range);
      const preferred = actions.find((a) => a.isPreferred && a.edit);
      assert.ok(preferred?.edit, actions.map((a) => a.title).join(', '));
      await vscode.workspace.applyEdit(preferred.edit);
      assert.strictEqual(doc.getText(), `Bob waits.\n\n${fixed}\n\nRain.\n`);
    }
  });

  test('the side view lists the headings with a problem, and makes a fix when clicked', async () => {
    const { editor, api } = await open(SCRIPT);
    const view = api.headings;
    await view.setShowAll(false);
    const roots = await waitFor(() => {
      const r = view.getChildren();
      return r.length === 2 && r[0]?.stop.text === 'ITN. GARDEN - NIGHT' ? r : undefined;
    }, 'the headings of the new script');
    assert.deepStrictEqual(
      roots.map((n) => label(view, n)),
      ['ITN. GARDEN - NIGHT | not read as a scene heading · 1 problem', 'EXT STREET - DAY | scene 2 · 1 problem'],
    );
    const [problem] = view.getChildren(roots[0]);
    assert.ok(problem);
    assert.strictEqual(label(view, problem).split(' | ')[0], 'Typo in INT / EXT');
    const fixes = view.getChildren(problem);
    assert.deepStrictEqual(
      fixes.map((n) => label(view, n)),
      ['Write "INT. GARDEN - NIGHT" | INT. GARDEN - NIGHT', 'Keep it as written, read as a scene heading (a period at the start) | .ITN. GARDEN - NIGHT'],
    );
    const item = view.getTreeItem(fixes[0]!);
    assert.ok(item.command);
    await vscode.commands.executeCommand(item.command.command, ...(item.command.arguments ?? []));
    assert.ok(editor.document.getText().includes('\nINT. GARDEN - NIGHT\n'));
    const after = await waitFor(() => (view.getChildren().length === 1 ? view.getChildren() : undefined), 'the list once fixed');
    assert.strictEqual(after[0]?.stop.text, 'EXT STREET - DAY');
  });

  test('a fix can be made in every heading that needs it, and every heading can be listed', async () => {
    const { editor, api } = await open(`${SCRIPT}\nEXT GARDEN - DAY\n\nBirds.\n\nINT. ATTIC - NIGHT\n\nDust.\n\nINT. CELLAR - NIGHT\n\nWine.\n`);
    const view = api.headings;
    const stop = await waitFor(() => view.getChildren().find((n) => n.stop.text === 'EXT STREET - DAY'), 'the heading without a period');
    const fix = view.getChildren(view.getChildren(stop)[0])[0];
    assert.ok(fix);
    assert.strictEqual(view.getTreeItem(fix).contextValue, 'headingFixEverywhere');
    assert.ok(await vscode.commands.executeCommand<boolean>('fountainScreenplayStudio.headings.fixEverywhere', fix, true));
    assert.ok(editor.document.getText().includes('EXT. STREET - DAY') && editor.document.getText().includes('EXT. GARDEN - DAY'));
    await view.setShowAll(true);
    try {
      await waitFor(() => view.getChildren().length === 7, 'every heading');
    } finally {
      await view.setShowAll(false);
    }
  });

  test('the view is in the Script side bar', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { views: Record<string, { id: string }[]> } };
    assert.ok(pkg.contributes.views['fountainScreenplayStudio']?.some((v) => v.id === 'fountainScreenplayStudio.headings'));
  });
});
