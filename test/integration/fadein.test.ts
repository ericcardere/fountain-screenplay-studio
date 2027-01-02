/**
 * Integration tests for the Fade In export and import.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import * as vscode from 'vscode';

function fixture(...parts: string[]): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return vscode.Uri.file(path.join(folder.uri.fsPath, ...parts));
}

const temporary = (name: string): vscode.Uri => vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${name}`));

suite('Fade In export and import', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('exports a Fade In file: a ZIP archive holding the document', async () => {
    await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
    const target = temporary('export.fadein');
    const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.fadein', fixture('outline.fountain'), target);
    assert.strictEqual(written?.toString(), target.toString());
    const bytes = await vscode.workspace.fs.readFile(target);
    await vscode.workspace.fs.delete(target);
    assert.deepStrictEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 3, 4], 'starts as a ZIP archive does');
    assert.ok(Buffer.from(bytes).includes('document.xml'), 'names the document inside');
  });

  test('a file exported to Fade In comes back as a new, unsaved Fountain document', async () => {
    const target = temporary('round trip.fadein');
    await vscode.commands.executeCommand('fountainScreenplayStudio.export.fadein', fixture('outline.fountain'), target);
    const doc = await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fadein', target);
    await vscode.workspace.fs.delete(target);
    assert.ok(doc);
    assert.strictEqual(doc.uri.scheme, 'untitled');
    assert.ok(doc.uri.path.endsWith('round trip.fountain'), doc.uri.path);
    assert.strictEqual(doc.languageId, 'fountain');
    assert.ok(doc.getText().includes('INT. KITCHEN - DAY'));
    assert.ok(doc.getText().includes('# Act One'), 'sections come back from the notes');
    assert.ok(doc.isDirty, 'nothing is written until the writer saves');
  });

  test('writes the header and the footer of the script, or the header of the settings, and reads them back', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('pdfAndHtml.header', 'FROM THE SETTINGS', vscode.ConfigurationTarget.Global);
    let files = 0;
    const back = async (script: string, format: 'fadein' | 'fdx'): Promise<string> => {
      // A file of its own each time: VS Code may still hold the document of the one before.
      const source = temporary(`${++files} header.fountain`);
      const target = temporary(`header.${format}`);
      await vscode.workspace.fs.writeFile(source, new TextEncoder().encode(script));
      await vscode.commands.executeCommand(`fountainScreenplayStudio.export.${format}`, source, target);
      const doc = await vscode.commands.executeCommand<vscode.TextDocument>(`fountainScreenplayStudio.import.${format}`, target);
      await vscode.workspace.fs.delete(target);
      await vscode.workspace.fs.delete(source);
      return doc.getText().replace(/\r/g, ''); // on Windows a new document has the line endings of Windows
    };
    try {
      for (const format of ['fadein', 'fdx'] as const) {
        const own = await back('Title: The Train\nHeader: {title}, {file}\nFooter: Confidential\nWatermark: DRAFT\n\nRain.\n', format);
        assert.ok(/^Title: The Train\nHeader: The Train, \S.*header\.fountain\nFooter: Confidential\n\nRain\.\n$/.test(own), own);
        assert.strictEqual(await back('Title: The Train\n\nSnow.\n', format), 'Title: The Train\nHeader: FROM THE SETTINGS\n\nSnow.\n');
        assert.strictEqual(await back('Title: The Train\nHeader:\n\nHail.\n', format), 'Title: The Train\n\nHail.\n');
      }
    } finally {
      await config.update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('writes the note before lyrics, as the setting Page: Lyrics Symbol says, and takes it out again', async () => {
    const beamed = String.fromCharCode(0x266b);
    const eighth = String.fromCharCode(0x266a);
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    const source = temporary('lyrics.fountain');
    const target = temporary('lyrics.fadein');
    const script = 'HANS\n~La la la\nEnough.\n';
    await vscode.workspace.fs.writeFile(source, new TextEncoder().encode(script));
    // The document is the one entry of the archive, deflated.
    const exported = async (): Promise<string> => {
      await vscode.commands.executeCommand('fountainScreenplayStudio.export.fadein', source, target);
      const bytes = Buffer.from(await vscode.workspace.fs.readFile(target));
      const start = 30 + bytes.readUInt16LE(26) + bytes.readUInt16LE(28);
      return inflateRawSync(bytes.subarray(start, start + bytes.readUInt32LE(18))).toString('utf8');
    };
    const imported = async (): Promise<string> => (await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fadein', target)).getText().replace(/\r/g, '');
    try {
      assert.strictEqual(config.get('page.lyricsSymbol'), 'beamedNotes');
      assert.ok((await exported()).includes(`${beamed} La la la`), 'the note is in the Fade In file');
      assert.strictEqual(await imported(), script, 'and not in the script that comes back, where the line is lyrics again');
      await config.update('page.lyricsSymbol', 'eighthNote', vscode.ConfigurationTarget.Global);
      assert.strictEqual(await imported(), `HANS\n~${beamed} La la la\nEnough.\n`, 'another note than the one the page prints stays, typed');
      assert.ok((await exported()).includes(`${eighth} La la la`));
      assert.strictEqual(await imported(), script);
      await config.update('page.lyricsSymbol', 'none', vscode.ConfigurationTarget.Global);
      const without = await exported();
      assert.ok(without.includes('La la la') && !without.includes(beamed) && !without.includes(eighth), 'no note in the file without a symbol');
    } finally {
      await config.update('page.lyricsSymbol', undefined, vscode.ConfigurationTarget.Global);
      await vscode.workspace.fs.delete(source);
      await vscode.workspace.fs.delete(target);
    }
  });

  test('says so, and opens nothing, when the file is not a Fade In file', async () => {
    const target = temporary('not.fadein');
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode('Just some text.'));
    const doc = await vscode.commands.executeCommand<vscode.TextDocument | undefined>('fountainScreenplayStudio.import.fadein', target);
    await vscode.workspace.fs.delete(target);
    assert.strictEqual(doc, undefined);
  });

  test('is offered for Fountain files (export) and for .fadein files (import)', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { menus: Record<string, { command?: string; when?: string }[]> } };
    const menus = pkg.contributes.menus;
    assert.ok(menus['explorer/context']?.some((m) => m.command === 'fountainScreenplayStudio.import.fadein' && m.when === 'resourceExtname == .fadein'));
    assert.ok(menus['explorer/context']?.some((m) => m.command === 'fountainScreenplayStudio.export.fadein' && m.when === 'resourceLangId == fountain'));
    assert.ok(menus['commandPalette']?.some((m) => m.command === 'fountainScreenplayStudio.export.fadein' && m.when?.startsWith('editorLangId == fountain ||')));
  });
});
