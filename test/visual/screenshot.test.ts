/**
 * Not part of the test suite: opens the demo with its preview and saves a
 * screenshot of the screen (macOS `screencapture`), to check the look by eye.
 * Run with `npm run screenshot`; the image path is printed. SHOT_FILE opens another
 * file, SHOT_COMMAND runs another command than the preview (fountainScreenplayStudio.stats.open).
 */
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

suite('screenshot', () => {
  test('demo with preview', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) throw new Error('no workspace');
    const doc = await vscode.workspace.openTextDocument(process.env['SHOT_FILE'] ?? path.join(folder.uri.fsPath, 'demo.fountain'));
    const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await vscode.commands.executeCommand('workbench.action.closePanel');
    await vscode.commands.executeCommand(process.env['SHOT_COMMAND'] ?? 'fountainScreenplayStudio.preview.openToSide');
    await wait(3000);
    const line = Number(process.env['SHOT_LINE'] ?? 36);
    editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
    editor.selection = new vscode.Selection(line + 4, 0, line + 4, 0);
    await wait(2500);
    const out = process.env['SHOT_OUT'] ?? '/tmp/fountain-screenplay-studio-preview.png';
    await new Promise<void>((resolve, reject) =>
      execFile('screencapture', ['-x', out], (err) => (err ? reject(err) : resolve())),
    );
    console.log(`SCREENSHOT ${out}`);
  }).timeout(30000);
});
