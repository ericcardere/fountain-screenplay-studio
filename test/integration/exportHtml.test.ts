/**
 * Integration tests for the HTML export.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

const EXPORT = 'fountainScreenplayStudio.export.html';

function fixture(name: string): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return vscode.Uri.file(path.join(folder.uri.fsPath, name));
}

async function exportTo(source: vscode.Uri): Promise<string> {
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${Math.random().toString(36).slice(2)}.html`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>(EXPORT, source, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const bytes = await vscode.workspace.fs.readFile(target);
  await vscode.workspace.fs.delete(target);
  return Buffer.from(bytes).toString('utf8');
}

suite('HTML export', () => {
  test('writes one web page holding the pages and Courier Prime', async () => {
    const page = await exportTo(fixture('sample.fountain'));
    assert.ok(page.startsWith('<!DOCTYPE html>'));
    assert.ok(page.includes('<section class="page page-body">'));
    assert.strictEqual([...page.matchAll(/url\(data:font\/ttf;base64,/g)].length, 4, 'the four styles of Courier Prime');
    assert.ok(!/\b(?:src|href)\s*=/i.test(page), 'nothing loaded from elsewhere');
  });

  test('follows the PDF settings', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('pdfAndHtml.header', 'HEADER {title}', vscode.ConfigurationTarget.Global);
    await config.update('pdfAndHtml.sceneNumbers', false, vscode.ConfigurationTarget.Global);
    try {
      const doc = await vscode.workspace.openTextDocument({
        language: 'fountain',
        content: 'Title: THE FILM\n\nINT. HOUSE - DAY #7#\n\nBob waits.\n\n===\n\nEXT. GARDEN - NIGHT #8#\n\nRain.\n',
      });
      const page = await exportTo(doc.uri);
      const pages = page.split('<section').slice(1);
      assert.deepStrictEqual(
        pages.map((p) => p.includes('HEADER THE FILM')),
        [false, false, true],
        'the header from the second page on',
      );
      assert.ok(page.includes('EXT. GARDEN - NIGHT') && !/>[78]<\/span>/.test(page), 'no scene numbers');
    } finally {
      await config.update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
      await config.update('pdfAndHtml.sceneNumbers', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('prints the note before lyrics, as the setting Page: Lyrics Symbol says', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    const beamed = String.fromCharCode(0x266b);
    const eighth = String.fromCharCode(0x266a);
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'HANS\n~La la la\n' });
    const lyrics = (page: string): string | undefined => /<span class="it" style="left:16\.8em">(.*?<span class="i">La la la<\/span>)<\/span>/.exec(page)?.[1];
    try {
      assert.strictEqual(config.get('page.lyricsSymbol'), 'beamedNotes');
      const page = await exportTo(doc.uri);
      assert.strictEqual(lyrics(page), `${beamed} <span class="i">La la la</span>`);
      assert.strictEqual([...page.matchAll(/@font-face\{font-family:'Fountain Notes';src:url\(data:font\/ttf;base64,/g)].length, 2, 'the font of the notes, for upright and italic text');
      await config.update('page.lyricsSymbol', 'eighthNote', vscode.ConfigurationTarget.Global);
      assert.strictEqual(lyrics(await exportTo(doc.uri)), `${eighth} <span class="i">La la la</span>`);
      await config.update('page.lyricsSymbol', 'none', vscode.ConfigurationTarget.Global);
      const without = await exportTo(doc.uri);
      assert.strictEqual(lyrics(without), '<span class="i">La la la</span>');
      assert.ok(!without.includes("@font-face{font-family:'Fountain Notes'"), 'no font of the notes without a note');
    } finally {
      await config.update('page.lyricsSymbol', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('is offered next to the PDF export, for Fountain files and their preview', () => {
    const pkg = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.packageJSON as { contributes: { menus: Record<string, { command?: string; when?: string }[]> } };
    const menus = pkg.contributes.menus;
    assert.ok(menus['fountainScreenplayStudio.export']?.some((m) => m.command === EXPORT));
    assert.ok(menus['explorer/context']?.some((m) => m.command === EXPORT && m.when === 'resourceLangId == fountain'));
    assert.ok(menus['commandPalette']?.some((m) => m.command === EXPORT && m.when?.startsWith('editorLangId == fountain ||')));
  });
});
