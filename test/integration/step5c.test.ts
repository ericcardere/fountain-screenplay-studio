/**
 * Integration tests for the PDF export.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateSync } from 'node:zlib';
import * as vscode from 'vscode';

function fixture(name: string): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return vscode.Uri.file(path.join(folder.uri.fsPath, name));
}

async function exportTo(source: vscode.Uri): Promise<string> {
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.pdf', source, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const bytes = await vscode.workspace.fs.readFile(target);
  await vscode.workspace.fs.delete(target);
  return Buffer.from(bytes).toString('latin1');
}

/**
 * For each font embedded in a PDF (as our export writes them): whether its glyph index (loca) is
 * written in the format its head table announces. A mismatch prints every character as a box.
 */
function embeddedFontsConsistent(pdf: string): boolean[] {
  return [...pdf.matchAll(/<<([^>]*\/Length1 \d+[^>]*)>>\nstream\n/g)].map((m) => {
    const length = Number(/\/Length (\d+)/.exec(m[1]!)?.[1]);
    const start = m.index + m[0].length;
    const font = inflateSync(Buffer.from(pdf.slice(start, start + length), 'latin1'));
    const tables = new Map<string, number[]>();
    for (let i = 0; i < font.readUInt16BE(4); i++) tables.set(font.toString('latin1', 12 + 16 * i, 16 + 16 * i), [font.readUInt32BE(20 + 16 * i), font.readUInt32BE(24 + 16 * i)]);
    const longLoca = font.readInt16BE(tables.get('head')![0]! + 50) === 1;
    const glyphs = font.readUInt16BE(tables.get('maxp')![0]! + 4);
    return tables.get('loca')![1] === (glyphs + 1) * (longLoca ? 4 : 2);
  });
}

suite('PDF export', () => {
  test('writes a PDF file with the fonts shipped with the extension', async () => {
    const pdf = await exportTo(fixture('sample.fountain'));
    assert.ok(pdf.startsWith('%PDF-1.7\n'));
    assert.ok(pdf.endsWith('%%EOF\n'));
    assert.match(pdf, /\/BaseFont \/[A-Z]{6}\+CourierPrime-Regular/);
    assert.match(pdf, /\/MediaBox \[0 0 595\.28 841\.89\]/, 'A4 by default');
    assert.match(pdf, /\/Creator \(Fountain Screenplay Studio\)/);
  });

  test('embeds fonts that print (glyph index as announced), on the first export and the next ones', async () => {
    // The fonts are read with VS Code's file system (Node Buffers) and kept for the next export.
    for (let i = 0; i < 2; i++) {
      const fonts = embeddedFontsConsistent(await exportTo(fixture('sample.fountain')));
      assert.ok(fonts.length > 0);
      assert.deepStrictEqual(fonts, fonts.map(() => true));
    }
  });

  test('uses the paper size of the settings, like the preview', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('page.size', 'letter', vscode.ConfigurationTarget.Global);
    try {
      assert.match(await exportTo(fixture('sample.fountain')), /\/MediaBox \[0 0 612 792\]/);
    } finally {
      await config.update('page.size', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('is offered for Fountain files in the editor menu', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('fountainScreenplayStudio.export.pdf'));
  });
});
