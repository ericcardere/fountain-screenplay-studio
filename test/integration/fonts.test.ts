/**
 * Integration tests for a title in a font of its own: the PDF export finds the installed
 * font and embeds it.
 */
import * as assert from 'node:assert';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

const EXPORT = 'fountainScreenplayStudio.export.pdf';
const ARIAL_BOLD = '/System/Library/Fonts/Supplemental/Arial Bold.ttf';

async function exported(content: string): Promise<string> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')?.activate();
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-fonts-${Date.now()}.pdf`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>(EXPORT, doc.uri, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const pdf = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('latin1');
  await vscode.workspace.fs.delete(target);
  return pdf;
}

const baseFonts = (pdf: string): string[] => [...new Set([...pdf.matchAll(/\/BaseFont \/[A-Z]{6}\+(\S+?)[\s/>]/g)].map((m) => m[1]!))].sort();

suite('Fonts of the title', () => {
  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('embeds the installed font of the title page and of a centred line with a marker', async function () {
    if (!existsSync(ARIAL_BOLD)) this.skip();
    const pdf = await exported('Title: THE FILM\nTitle Font: Arial 40 bold\n\n> THE FILM [[font: title]] <\n\nINT. HALL - DAY\n\nText.\n');
    assert.deepStrictEqual(baseFonts(pdf), ['Arial-BoldMT', 'CourierPrime-Bold', 'CourierPrime-Regular']);
  });

  test('still exports when the font is not installed, in Courier Prime', async () => {
    const pdf = await exported('> THE FILM [[font: No Such Family Anywhere 40]] <\n\nText.\n');
    assert.deepStrictEqual(baseFonts(pdf), ['CourierPrime-Regular']);
  });
});
