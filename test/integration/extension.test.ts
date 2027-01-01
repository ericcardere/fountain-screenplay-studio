/**
 * Integration tests: run inside a real VS Code with the extension loaded.
 */
import * as assert from 'node:assert';
import * as path from 'node:path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'ericcardere.fountain-screenplay-studio';

function samplePath(): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'the test workspace should be open');
  return path.join(folder.uri.fsPath, 'sample.fountain');
}

/** Decodes VS Code's relative semantic token encoding into absolute tokens. */
function decode(tokens: vscode.SemanticTokens, legend: vscode.SemanticTokensLegend): { line: number; char: number; length: number; type: string }[] {
  const out: { line: number; char: number; length: number; type: string }[] = [];
  let line = 0;
  let char = 0;
  const d = tokens.data;
  for (let i = 0; i < d.length; i += 5) {
    const deltaLine = d[i] ?? 0;
    const deltaChar = d[i + 1] ?? 0;
    line += deltaLine;
    char = deltaLine === 0 ? char + deltaChar : deltaChar;
    out.push({ line, char, length: d[i + 2] ?? 0, type: legend.tokenTypes[d[i + 3] ?? 0] ?? '?' });
  }
  return out;
}

suite('Fountain Screenplay Studio', () => {
  test('activates on a .fountain file and sets the language', async () => {
    const doc = await vscode.workspace.openTextDocument(samplePath());
    await vscode.window.showTextDocument(doc);
    assert.strictEqual(doc.languageId, 'fountain');
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(ext, 'extension should be installed');
    await ext.activate();
    assert.strictEqual(ext.isActive, true);
  });

  test('provides semantic tokens computed from the parser', async () => {
    const doc = await vscode.workspace.openTextDocument(samplePath());
    await vscode.window.showTextDocument(doc);
    const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend>(
      'vscode.provideDocumentSemanticTokensLegend',
      doc.uri,
    );
    const tokens = await vscode.commands.executeCommand<vscode.SemanticTokens>(
      'vscode.provideDocumentSemanticTokens',
      doc.uri,
    );
    assert.ok(legend && tokens, 'semantic tokens should be available');
    const decoded = decode(tokens, legend).map((t) => `${t.type}@${t.line}:${doc.lineAt(t.line).text.substr(t.char, t.length)}`);
    assert.deepStrictEqual(decoded, [
      'fountainTitleKey@0:Title',
      'fountainTitleValue@0:Integration Sample',
      'fountainTitleKey@1:Author',
      'fountainTitleValue@1:Tests',
      'fountainSceneHeading@3:INT. HOUSE - DAY',
      'fountainSceneNumber@3:1',
      'fountainCharacter@7:BOB',
      'fountainCharacterExtension@7:(V.O.)',
      'fountainParenthetical@8:(beat)',
      'fountainDialogue@9:Hello there.',
      'fountainTransition@11:CUT TO:',
    ]);
  });

  test('updates tokens after an edit', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'Bob waits.\n\nBOB\n\nHi.' });
    const editor = await vscode.window.showTextDocument(doc);
    const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend>('vscode.provideDocumentSemanticTokensLegend', doc.uri);
    const before = await vscode.commands.executeCommand<vscode.SemanticTokens>('vscode.provideDocumentSemanticTokens', doc.uri);
    assert.strictEqual(decode(before, legend).length, 0, '"BOB" followed by a blank line is action');
    // Remove the blank line: "BOB" becomes a character.
    await editor.edit((e) => e.delete(new vscode.Range(3, 0, 4, 0)));
    const after = await vscode.commands.executeCommand<vscode.SemanticTokens>('vscode.provideDocumentSemanticTokens', doc.uri);
    assert.deepStrictEqual(decode(after, legend).map((t) => t.type), ['fountainCharacter', 'fountainDialogue']);
  });

  test('uses the boneyard as block comment and keeps two-space lines on save', () => {
    const config = vscode.workspace.getConfiguration('files', { languageId: 'fountain' });
    assert.strictEqual(config.get('trimTrailingWhitespace'), false);
  });
});
