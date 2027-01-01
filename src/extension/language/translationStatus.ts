import * as vscode from 'vscode';
import { hasTranslations } from '../../core';
import { CHOOSE_TRANSLATION_VERSION_COMMAND, versionLabel } from '../commands/translationVersion';
import { SECTION, translationVersion } from '../config';
import type { DocumentCache } from '../documentCache';

const DELAY_MS = 300;
/** Set while the script being written has translations: shows the button of the editor. */
const CONTEXT = 'fountainScreenplayStudio.editor.hasTranslations';

/**
 * The version of a bilingual script, in the status bar: which one the preview shows, and a click
 * to choose another. Shown only for a script that has translations (the
 * one being written, or the one beside the preview when the preview has the focus). The same
 * condition shows the button at the top of the editor.
 */
export class TranslationStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('fountainScreenplayStudio.translations', vscode.StatusBarAlignment.Right, 101);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private visible = false;
  private context: boolean | undefined;

  constructor(private readonly cache: DocumentCache) {
    this.item.name = vscode.l10n.t('Fountain translations');
    this.item.command = CHOOSE_TRANSLATION_VERSION_COMMAND;
    this.disposables.push(
      this.item,
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.update()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === this.document()) this.schedule();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.page.translations`)) this.update();
      }),
    );
    this.update();
  }

  /** The text shown, or undefined when hidden (for integration tests). */
  get text(): string | undefined {
    return this.visible ? this.item.text : undefined;
  }

  /** Reads the script again now, without waiting for the pause after typing (for integration tests). */
  refresh(): void {
    this.update();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }

  /** The script in question: the one being written, else the first one in view (the preview has the focus). */
  private document(): vscode.TextDocument | undefined {
    const active = vscode.window.activeTextEditor;
    if (active) return active.document.languageId === 'fountain' ? active.document : undefined;
    return vscode.window.visibleTextEditors.find((e) => e.document.languageId === 'fountain')?.document;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.update(), DELAY_MS);
  }

  private update(): void {
    clearTimeout(this.timer);
    const doc = this.document();
    const shown = !!doc && hasTranslations(this.cache.get(doc));
    if (shown !== this.context) void vscode.commands.executeCommand('setContext', CONTEXT, shown);
    this.context = shown;
    this.visible = shown;
    if (!shown) {
      this.item.hide();
      return;
    }
    this.item.text = `$(globe) ${versionLabel(translationVersion())}`;
    this.item.tooltip = vscode.l10n.t('Bilingual script: the version the preview shows. Click to choose another. An export asks which version to write.');
    this.item.show();
  }
}
