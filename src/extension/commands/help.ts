import * as vscode from 'vscode';
import { problemFormAddress } from '../../core';

export const GUIDE_COMMAND = 'fountainScreenplayStudio.guide.open';
export const REPORT_PROBLEM_COMMAND = 'fountainScreenplayStudio.problem.report';

/** Opens the guide, which is in the package, as a page to read (as text when VS Code's Markdown is off). */
export async function openGuide(extensionUri: vscode.Uri): Promise<void> {
  const guide = vscode.Uri.joinPath(extensionUri, 'docs', 'guide.md');
  try {
    await vscode.commands.executeCommand('markdown.showPreview', guide);
  } catch {
    await vscode.window.showTextDocument(guide, { preview: false });
  }
}

const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

/**
 * Says what will happen, then opens the public form in the browser. The extension sends nothing
 * itself: the address holds two versions and the system, and the writer fills in the rest.
 */
export async function reportProblem(extension: vscode.Extension<unknown>): Promise<void> {
  const open = vscode.l10n.t('Open the Form');
  const picked = await vscode.window.showInformationMessage(
    vscode.l10n.t('A public form opens on GitHub, in your browser. Nothing of your script is sent: do not attach it, copy only the few lines that show the problem. You need a GitHub account.'),
    open,
  );
  if (picked !== open) return;
  const manifest = extension.packageJSON as { version: string; bugs: { url: string } };
  const address = problemFormAddress(manifest.bugs.url, {
    extension: manifest.version,
    vscode: vscode.version,
    system: SYSTEMS[process.platform] ?? process.platform,
  });
  await vscode.env.openExternal(vscode.Uri.parse(address));
}
