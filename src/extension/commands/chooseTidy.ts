import * as vscode from 'vscode';
import { fixObvious } from '../../core';
import { lintSettings } from '../config';
import { givenFile, scriptFor } from '../currentScript';
import { FORMAT_SCRIPT_COMMAND } from '../editing/formatScript';
import { FIX_OBVIOUS_COMMAND } from '../lint/fixObvious';
import { offerScript } from './startScript';

export const CHOOSE_TIDY_COMMAND = 'fountainScreenplayStudio.tidy.choose';

interface TidyItem extends vscode.QuickPickItem {
  readonly command: string;
}

/** "Tidy…": the two commands that clean a script. Nothing changes before the writer picks one. */
export async function chooseTidy(source?: unknown): Promise<unknown> {
  const doc = await scriptFor(source);
  if (!doc) {
    await offerScript(vscode.l10n.t('Open a Fountain file to use this command.'));
    return undefined;
  }
  const { count } = fixObvious(doc.getText(), { config: lintSettings().config });
  const items: TidyItem[] = [
    {
      label: vscode.l10n.t('Fix Obvious Problems'),
      description: count === 0 ? vscode.l10n.t('none now') : count === 1 ? vscode.l10n.t('1 now') : vscode.l10n.t('{0} now', count),
      detail: vscode.l10n.t('Makes the fixes that leave no doubt, at once. One Undo takes them back.'),
      command: FIX_OBVIOUS_COMMAND,
    },
    {
      label: vscode.l10n.t('Format Script'),
      detail: vscode.l10n.t('Tidies blank lines, spaces and capitals. Shows the changes first, and asks.'),
      command: FORMAT_SCRIPT_COMMAND,
    },
  ];
  const picked = await vscode.window.showQuickPick(items, { title: vscode.l10n.t('Tidy the Script'), placeHolder: vscode.l10n.t('Tidy the script how?') });
  // Without a file given, the command finds the script again, and brings it to the front.
  return picked && vscode.commands.executeCommand(picked.command, givenFile(source));
}
