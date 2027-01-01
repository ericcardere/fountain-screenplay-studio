/**
 * Integration tests for the Final Draft export.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

function fixture(name: string): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return vscode.Uri.file(path.join(folder.uri.fsPath, name));
}

async function exportTo(source: vscode.Uri): Promise<string> {
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${Math.random().toString(36).slice(2)}.fdx`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.fdx', source, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const xml = new TextDecoder().decode(await vscode.workspace.fs.readFile(target));
  await vscode.workspace.fs.delete(target);
  return xml;
}

suite('Final Draft export', () => {
  test('writes a Final Draft file', async () => {
    const xml = await exportTo(fixture('outline.fountain'));
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Template="No" Version="2">'));
    assert.ok(xml.includes('<Paragraph Type="Scene Heading" Number="1">'));
    assert.ok(xml.includes('<Text>INT. KITCHEN - DAY</Text>'), 'the heading text carries no style');
    assert.ok(xml.includes('Size="12" Style="Bold+AllCaps"/>'), 'bold headings are an element style, as Final Draft writes them');
    assert.ok(xml.includes('<Text># Act One</Text>'), 'sections become script notes');
    assert.ok(xml.includes('<Text>= The setup.</Text>'), 'a synopsis right after a section goes with it');
    assert.ok(xml.includes('<Text>Outline Sample</Text>'), 'title page');
  });

  test('leaves scene headings plain when the setting says so', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('page.boldSceneHeadings', false, vscode.ConfigurationTarget.Global);
    try {
      const xml = await exportTo(fixture('outline.fountain'));
      assert.ok(xml.includes('<Text>INT. KITCHEN - DAY</Text>'));
      assert.ok(xml.includes('Size="12" Style="AllCaps"/>'));
    } finally {
      await config.update('page.boldSceneHeadings', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('follows the export settings', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('finalDraft.sections', 'omit', vscode.ConfigurationTarget.Global);
    await config.update('finalDraft.synopses', 'omit', vscode.ConfigurationTarget.Global);
    try {
      const xml = await exportTo(fixture('outline.fountain'));
      assert.ok(!xml.includes('Act One') && !xml.includes('The setup.'));
    } finally {
      await config.update('finalDraft.sections', undefined, vscode.ConfigurationTarget.Global);
      await config.update('finalDraft.synopses', undefined, vscode.ConfigurationTarget.Global);
    }
  });
});
