/**
 * Integration tests for the Final Draft import.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

function fixture(...parts: string[]): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return vscode.Uri.file(path.join(folder.uri.fsPath, ...parts));
}

suite('Final Draft import', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('opens the script as a new, unsaved Fountain document named after the file', async () => {
    await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
    const doc = await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fdx', fixture('..', 'fdx', 'fadein-reference.fdx'));
    assert.ok(doc);
    assert.strictEqual(doc.uri.scheme, 'untitled');
    // fadein-reference.fountain exists next to it: the new document takes a free name.
    assert.ok(doc.uri.path.endsWith('fadein-reference (imported).fountain'), doc.uri.path);
    assert.strictEqual(doc.languageId, 'fountain');
    assert.ok(doc.getText().replace(/\r/g, '').startsWith('Title:\n'));
    assert.ok(doc.getText().includes('INT. HOUSE - DAY #1#'));
    assert.ok(doc.isDirty, 'nothing is written until the writer saves');
  });

  test('a file exported to Final Draft comes back', async () => {
    const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}.fdx`));
    await vscode.commands.executeCommand('fountainScreenplayStudio.export.fdx', fixture('outline.fountain'), target);
    const doc = await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fdx', target);
    await vscode.workspace.fs.delete(target);
    assert.ok(doc?.getText().includes('INT. KITCHEN - DAY'));
    assert.ok(doc?.getText().includes('# Act One'), 'sections come back from the script notes');
  });

  test('writes the note before lyrics, as the setting Page: Lyrics Symbol says, and takes it out again', async () => {
    const beamed = String.fromCharCode(0x266b);
    const eighth = String.fromCharCode(0x266a);
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    const stamp = Date.now();
    const source = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${stamp}-lyrics.fountain`));
    const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${stamp}-lyrics.fdx`));
    const script = 'HANS\n~La la la\nEnough.\n';
    await vscode.workspace.fs.writeFile(source, new TextEncoder().encode(script));
    const exported = async (): Promise<string> => {
      await vscode.commands.executeCommand('fountainScreenplayStudio.export.fdx', source, target);
      // The note is a text of its own, in a font that has it: the line as it reads.
      return new TextDecoder().decode(await vscode.workspace.fs.readFile(target)).replace(/<\/Text>\s*<Text[^>]*>/g, '');
    };
    // On Windows a new document has the line endings of Windows.
    const imported = async (): Promise<string> => (await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fdx', target)).getText().replace(/\r/g, '');
    try {
      assert.strictEqual(config.get('page.lyricsSymbol'), 'beamedNotes');
      assert.ok((await exported()).includes(`${beamed} La la la`), 'the note is in the Final Draft file');
      assert.strictEqual(await imported(), script, 'and not in the script that comes back, where the line is lyrics again');
      await config.update('page.lyricsSymbol', 'eighthNote', vscode.ConfigurationTarget.Global);
      assert.strictEqual(await imported(), `HANS\n~${beamed} La la la\nEnough.\n`, 'another note than the one the page prints stays, typed');
      assert.ok((await exported()).includes(`${eighth} La la la`));
      assert.strictEqual(await imported(), script);
      await config.update('page.lyricsSymbol', 'none', vscode.ConfigurationTarget.Global);
      assert.strictEqual(await imported(), `HANS\n~${eighth} La la la\nEnough.\n`, 'without a symbol, nothing is taken out');
      const without = await exported();
      assert.ok(without.includes('La la la') && !without.includes(beamed) && !without.includes(eighth), 'no note in the file without a symbol');
    } finally {
      await config.update('page.lyricsSymbol', undefined, vscode.ConfigurationTarget.Global);
      await vscode.workspace.fs.delete(source);
      await vscode.workspace.fs.delete(target);
    }
  });

  test('is offered for .fdx files', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { menus: Record<string, { command?: string; when?: string }[]> } };
    assert.ok(pkg.contributes.menus['explorer/context']?.some((m) => m.command === 'fountainScreenplayStudio.import.fdx' && m.when === 'resourceExtname == .fdx'));
  });
});
