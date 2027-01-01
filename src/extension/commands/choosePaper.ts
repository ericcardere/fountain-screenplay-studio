import * as vscode from 'vscode';
import type { PaperSize } from '../../core';
import { automaticPaper, paperSetting, updateSetting } from '../config';

export const CHOOSE_PAPER_COMMAND = 'fountainScreenplayStudio.page.choosePaper';

export type PaperSetting = PaperSize | 'auto';
const isPaper = (value: unknown): value is PaperSetting => value === 'auto' || value === 'a4' || value === 'letter';

const name = (paper: PaperSize): string => (paper === 'letter' ? 'US Letter' : 'A4');

/**
 * Chooses the paper of the preview and of every export (setting "Page: Size") without opening
 * the settings. Given a paper (the buttons of the first steps, tests), it sets it without
 * asking. Undefined when nothing was chosen, or when the setting could not be written.
 */
export async function choosePaper(paper?: unknown): Promise<PaperSetting | undefined> {
  let chosen: PaperSetting | undefined = isPaper(paper) ? paper : undefined;
  if (!chosen) {
    const current = paperSetting();
    const choice = (value: PaperSetting, label: string, detail: string): vscode.QuickPickItem & { value: PaperSetting } => ({
      label,
      description: value === current ? vscode.l10n.t('current paper') : '',
      detail,
      value,
    });
    const picked = await vscode.window.showQuickPick(
      [
        choice('a4', name('a4'), vscode.l10n.t('210 × 297 mm. The paper used almost everywhere.')),
        choice('letter', name('letter'), vscode.l10n.t('8.5 × 11 in. The paper of the United States and Canada.')),
        choice('auto', vscode.l10n.t('Automatic'), vscode.l10n.t('The paper of your region: {0} on this computer.', name(automaticPaper()))),
      ],
      { title: vscode.l10n.t('Which paper do you print on?'), placeHolder: vscode.l10n.t('The preview, the page marks and every export follow it.') },
    );
    chosen = picked?.value;
  }
  if (!chosen || !(await updateSetting('page.size', chosen))) return undefined;
  // The buttons of the first steps show nothing by themselves: say what was done.
  if (isPaper(paper)) void vscode.window.setStatusBarMessage(vscode.l10n.t('Paper: {0}', chosen === 'auto' ? vscode.l10n.t('Automatic') : name(chosen)), 4000);
  return chosen;
}
