import * as vscode from 'vscode';
import { CHOOSE_EXPORT_COMMAND } from '../commands/chooseExport';
import { CHOOSE_TIDY_COMMAND } from '../commands/chooseTidy';
import { GUIDE_COMMAND, REPORT_PROBLEM_COMMAND } from '../commands/help';
import { SETTINGS_COMMAND } from '../commands/openSettings';
import { FIRST_STEPS_COMMAND, IMPORT_COMMAND } from '../commands/startScript';
import { currentScript, showScript } from '../currentScript';
import { REVIEW_HEADINGS_COMMAND } from '../editing/headingReview';
import { SCENE_NUMBER_COMMANDS } from '../editing/sceneNumbers';
import { STATS_COMMAND } from '../stats/statsPanel';
import { TITLE_PAGE_COMMAND } from '../titlePage/titlePagePanel';
import type { ScriptModel } from './scriptViews';

export const ACTIONS_VIEW = 'fountainScreenplayStudio.actions';
const RUN_COMMAND = 'fountainScreenplayStudio.actions.run';

export interface Action {
  readonly label: string;
  readonly icon: string;
  readonly command: string;
  /** Works on the script the side panel shows. */
  readonly onScript: boolean;
}

function actions(): Action[] {
  const onScript = (label: string, icon: string, command: string): Action => ({ label, icon, command, onScript: true });
  const other = (label: string, icon: string, command: string): Action => ({ label, icon, command, onScript: false });
  return [
    onScript(vscode.l10n.t('Open the Preview'), 'open-preview', 'fountainScreenplayStudio.preview.openToSide'),
    onScript(vscode.l10n.t('Export…'), 'export', CHOOSE_EXPORT_COMMAND),
    other(vscode.l10n.t('Import…'), 'sign-in', IMPORT_COMMAND),
    onScript(vscode.l10n.t('Statistics'), 'graph', STATS_COMMAND),
    onScript(vscode.l10n.t('Title Page…'), 'book', TITLE_PAGE_COMMAND),
    onScript(vscode.l10n.t('Scene Numbers…'), 'symbol-numeric', SCENE_NUMBER_COMMANDS.menu),
    onScript(vscode.l10n.t('Review Scene Headings…'), 'checklist', REVIEW_HEADINGS_COMMAND),
    onScript(vscode.l10n.t('Tidy…'), 'wand', CHOOSE_TIDY_COMMAND),
    other(vscode.l10n.t('Settings'), 'settings-gear', SETTINGS_COMMAND),
    other(vscode.l10n.t('First Steps'), 'mortar-board', FIRST_STEPS_COMMAND),
    other(vscode.l10n.t('Guide'), 'notebook', GUIDE_COMMAND),
    other(vscode.l10n.t('Report a Problem…'), 'bug', REPORT_PROBLEM_COMMAND),
  ];
}

/**
 * The first list of the Script side panel: what can be done with the script, in words, one
 * click each. Without a script it is empty, and VS Code shows the buttons that open one
 * (viewsWelcome in package.json).
 */
export class ActionsProvider implements vscode.TreeDataProvider<Action> {
  readonly onDidChangeTreeData: vscode.Event<void>;

  constructor(private readonly model: ScriptModel) {
    this.onDidChangeTreeData = model.onDidAttach;
  }

  getChildren(action?: Action): Action[] {
    return action || !this.model.document ? [] : actions();
  }

  getTreeItem(action: Action): vscode.TreeItem {
    const item = new vscode.TreeItem(action.label);
    item.id = action.command;
    item.iconPath = new vscode.ThemeIcon(action.icon);
    item.command = { command: RUN_COMMAND, title: action.label, arguments: [action.command, action.onScript] };
    return item;
  }

  /**
   * Runs an action on the script the lists under it are about: when the writer is in another
   * file, that script comes to the front first.
   */
  async run(command: unknown, onScript: unknown): Promise<unknown> {
    if (typeof command !== 'string') return undefined;
    const doc = this.model.document;
    if (onScript === true && doc && (await currentScript()) !== doc) await showScript(doc);
    return vscode.commands.executeCommand(command);
  }
}

export function registerActionsView(provider: ActionsProvider): vscode.Disposable[] {
  return [
    vscode.window.createTreeView(ACTIONS_VIEW, { treeDataProvider: provider }),
    vscode.commands.registerCommand(RUN_COMMAND, (command: unknown, onScript: unknown) => provider.run(command, onScript)),
  ];
}
