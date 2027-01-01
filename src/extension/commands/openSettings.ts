import * as vscode from 'vscode';

export const SETTINGS_COMMAND = 'fountainScreenplayStudio.settings.open';

/** Opens the settings of the extension, and only those. */
export async function openSettings(extensionId: string): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionId}`);
}
