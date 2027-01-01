import * as vscode from 'vscode';

const BETTER_FOUNTAIN = 'piersdeseilligny.betterfountain';
const TOLD_KEY = 'toldAboutBetterFountain';

/**
 * Says, once, that Better Fountain works on the same files: both can be on, but the outline
 * and some suggestions then appear twice, and the exports of the two are easy to mix up.
 * The writer decides; nothing is turned off for them.
 */
export function noticeBetterFountain(state: vscode.Memento, isEnabled = (): boolean => vscode.extensions.getExtension(BETTER_FOUNTAIN) !== undefined): vscode.Disposable {
  const tell = async (): Promise<void> => {
    if (state.get<boolean>(TOLD_KEY) || !isEnabled()) return;
    await state.update(TOLD_KEY, true);
    const show = vscode.l10n.t('Show Better Fountain');
    const picked = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        'Better Fountain is on too. Both extensions work on the same files, so some things appear twice, and "Export" is offered by both. It is better to keep only one on: you can turn Better Fountain off on its page.',
      ),
      show,
    );
    if (picked === show) await vscode.commands.executeCommand('extension.open', BETTER_FOUNTAIN);
  };
  void tell();
  return vscode.extensions.onDidChange(() => void tell());
}
