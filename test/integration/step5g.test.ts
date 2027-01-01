/**
 * Integration tests for the side views: scenes, characters, places.
 */
import * as assert from 'node:assert';
import * as vscode from 'vscode';

type Node = { kind: string; scene?: { line: number; heading: string }; character?: { name: string }; place?: { name: string } };
interface Provider {
  getChildren(node?: Node): Node[];
  getTreeItem(node: Node): vscode.TreeItem;
}
interface TestApi {
  readonly views: { scenes: Provider & { sceneAt(line: number): Node | undefined }; characters: Provider; places: Provider };
}

const SCRIPT = [
  'INT. CUISINE - JOUR #1#', '', 'Anna entre.', '', 'MARC', 'Bonjour.', '', 'ANNA', 'Salut.', '', 'MARC', 'Café ?', '',
  'EXT. JARDIN - NUIT #2#', '', 'ZOÉ', 'Il fait froid.', '', 'INT. CUISINE - NUIT #3#', '', 'ZOÉ', 'Encore là ?', '', 'ZOÉ', 'Oui.', '',
].join('\n');

async function setup(): Promise<{ editor: vscode.TextEditor; api: TestApi }> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: SCRIPT });
  const editor = await vscode.window.showTextDocument(doc);
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return { editor, api: await ext.activate() };
}

const label = (p: Provider, n: Node): string => {
  const t = p.getTreeItem(n);
  return `${typeof t.label === 'string' ? t.label : t.label?.label} | ${t.description}`;
};

async function waitFor<T>(fn: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

suite('Side views', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('scenes are listed in order with their number, page and length, and open on who is in them', async () => {
    const { api } = await setup();
    const scenes = api.views.scenes;
    const roots = await waitFor(() => (scenes.getChildren().length === 3 ? scenes.getChildren() : undefined), 'the scenes');
    const labels = roots.map((n) => label(scenes, n));
    assert.deepStrictEqual(labels.map((l) => l.replace(/ · \S+$/, '')), ['1  INT. CUISINE - JOUR | p. 1', '2  EXT. JARDIN - NUIT | p. 1', '3  INT. CUISINE - NUIT | p. 1']);
    assert.ok(labels.every((l) => /\d\/8$/.test(l)), labels.join(', '));
    assert.deepStrictEqual(scenes.getChildren(roots[0]).map((n) => label(scenes, n)), ['MARC | 2 speeches', 'ANNA | 1 speech']);
    assert.strictEqual(scenes.sceneAt(16)?.scene?.line, 13);
  });

  test('scenes are grouped under their sections, or listed plainly when asked', async () => {
    const doc = await vscode.workspace.openTextDocument({
      language: 'fountain',
      content: 'INT. PROLOGUE - DAY\n\nA.\n\n# ACT ONE\n\n## Morning\n\nINT. A - DAY\n\nB.\n\n# ACT TWO\n\nINT. B - NIGHT\n\nC.\n',
    });
    await vscode.window.showTextDocument(doc);
    const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
    const scenes = (await ext!.activate()).views.scenes;
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.scenes.groupBySection');
    const tree = (nodes: Node[]): unknown[] =>
      nodes.map((n) => (n.kind === 'section' ? { [String(scenes.getTreeItem(n).label)]: tree(scenes.getChildren(n)) } : n.scene?.heading));
    await waitFor(() => scenes.getChildren().length === 3, 'the sections');
    assert.deepStrictEqual(tree(scenes.getChildren()), ['INT. PROLOGUE - DAY', { 'ACT ONE': [{ Morning: ['INT. A - DAY'] }] }, { 'ACT TWO': ['INT. B - NIGHT'] }]);
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.scenes.flatList');
    assert.deepStrictEqual(tree(scenes.getChildren()), ['INT. PROLOGUE - DAY', 'INT. A - DAY', 'INT. B - NIGHT']);
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.scenes.groupBySection');
  });

  test('characters can be sorted, and open on their scenes', async () => {
    const { api } = await setup();
    const characters = api.views.characters;
    const names = (): string[] => characters.getChildren().map((n) => n.character?.name ?? '');
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.characters.sortBySpeeches'); // the order chosen is remembered
    await waitFor(() => names().length === 3, 'the characters');
    assert.deepStrictEqual(names(), ['ZOÉ', 'MARC', 'ANNA']); // 3, 2 and 1 speeches
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.characters.sortByAppearance');
    assert.deepStrictEqual(names(), ['MARC', 'ANNA', 'ZOÉ']);
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.characters.sortByName');
    assert.deepStrictEqual(names(), ['ANNA', 'MARC', 'ZOÉ']);
    await vscode.commands.executeCommand('fountainScreenplayStudio.views.characters.sortBySpeeches');
    const zoe = characters.getChildren().find((n) => n.character?.name === 'ZOÉ');
    assert.ok(zoe);
    assert.deepStrictEqual(characters.getChildren(zoe).map((n) => label(characters, n)), ['2  EXT. JARDIN - NUIT | 1 speech', '3  INT. CUISINE - NUIT | 2 speeches']);
    // Anna is named in the action of scene 1, where she also speaks: counted once, as speaking.
    const anna = characters.getChildren().find((n) => n.character?.name === 'ANNA');
    assert.ok(anna);
    assert.deepStrictEqual(characters.getChildren(anna).map((n) => label(characters, n)), ['1  INT. CUISINE - JOUR | 1 speech']);
  });

  test('places group their scenes', async () => {
    const { api } = await setup();
    const places = api.views.places;
    const roots = await waitFor(() => (places.getChildren().length === 2 ? places.getChildren() : undefined), 'the places');
    assert.deepStrictEqual(roots.map((n) => label(places, n).replace(/ · \S+$/, '')), ['CUISINE | 2 scenes', 'JARDIN | 1 scene']);
    assert.strictEqual(places.getChildren(roots[0]).length, 2);
  });

  test('a click opens the script at the line', async () => {
    const { editor, api } = await setup();
    const scenes = api.views.scenes;
    const third = await waitFor(() => scenes.getChildren()[2], 'the scenes');
    const command = scenes.getTreeItem(third).command;
    assert.ok(command);
    await vscode.commands.executeCommand(command.command, ...(command.arguments ?? []));
    assert.strictEqual(editor.selection.active.line, 18);
  });

  test('the views live in their own place in the activity bar', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { views: Record<string, { id: string }[]> } };
    assert.deepStrictEqual(pkg.contributes.views['fountainScreenplayStudio']?.map((v) => v.id), ['fountainScreenplayStudio.actions', 'fountainScreenplayStudio.scenes', 'fountainScreenplayStudio.characters', 'fountainScreenplayStudio.places', 'fountainScreenplayStudio.headings', 'fountainScreenplayStudio.syntax']);
  });
});
