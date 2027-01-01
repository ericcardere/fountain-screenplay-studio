import * as vscode from 'vscode';
import { layout, pageStarts, type PageStart } from '../../core';
import { editorSettings, layoutOptions, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';

const DELAY_MS = 300;

/** Where a page begins in the script, and how the editor shows it. */
export interface PageBreakMark {
  /** The page that begins there (2 or more: the first page needs no mark). */
  readonly page: number;
  /** Where the mark is drawn. */
  readonly line: number;
  readonly character: number;
  /**
   * 'rule': a dashed line under the blank line above the page's first line.
   * 'label': a small label before the page's first word, when there is no blank line above
   * (a page that begins inside a paragraph or a speech). An inlay hint: unlike a decoration,
   * it takes its place in the wrapped line and pushes no word out of sight.
   */
  readonly kind: 'rule' | 'label';
}

/** The places where the pages of a script begin, as the preview lays them out. */
export function pageStartsOf(cache: DocumentCache, document: vscode.TextDocument): readonly PageStart[] {
  return pageStarts(layout(cache.get(document), layoutOptions()), document.getText());
}

function markOf(start: PageStart): PageBreakMark {
  return start.atLineStart && start.afterBlankLine
    ? { page: start.page, line: start.line - 1, character: 0, kind: 'rule' }
    : { page: start.page, line: start.line, character: start.character, kind: 'label' };
}

/**
 * Marks in the editor where each page begins (setting "Editor: Page Breaks"), from the same
 * layout as the preview. Decorations and inlay hints: nothing is written in the text.
 */
export class PageBreaks implements vscode.Disposable, vscode.InlayHintsProvider {
  private readonly colour = new vscode.ThemeColor('fountainScreenplayStudio.pageBreak');
  /** Under a blank line, which never wraps: the line runs across the editor. */
  private readonly rule = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    borderWidth: '0 0 1px 0',
    borderStyle: 'dashed',
    borderColor: this.colour,
    before: { color: this.colour, fontStyle: 'italic' },
  });
  private readonly hintsChanged = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.hintsChanged.event;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly cache: DocumentCache,
    selector: vscode.DocumentSelector,
  ) {
    this.disposables.push(
      this.rule,
      this.hintsChanged,
      vscode.languages.registerInlayHintsProvider(selector, this),
      vscode.window.onDidChangeVisibleTextEditors(() => this.updateAll()),
      vscode.workspace.onDidChangeTextDocument((e) => this.schedule(e.document)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(`${SECTION}.page`) && !e.affectsConfiguration(`${SECTION}.editor.pageBreaks`)) return;
        this.updateAll();
        this.hintsChanged.fire();
      }),
    );
    this.updateAll();
  }

  /** The labels of the pages that begin inside a paragraph or a speech. */
  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    return this.marksFor(document)
      .filter((m) => m.kind === 'label')
      .map((m) => ({ mark: m, at: new vscode.Position(m.line, m.character) }))
      .filter(({ at }) => range.contains(at))
      .map(({ mark, at }) => {
        const hint = new vscode.InlayHint(at, vscode.l10n.t('page {0}', mark.page));
        hint.tooltip = vscode.l10n.t('Page {0} begins here.', mark.page);
        hint.paddingRight = true;
        return hint;
      });
  }

  /** The marks shown for a document (none when the setting is off). */
  marksFor(document: vscode.TextDocument): PageBreakMark[] {
    if (document.languageId !== 'fountain' || !editorSettings().pageBreaks) return [];
    return pageStartsOf(this.cache, document)
      .filter((s) => s.page > 1)
      .map(markOf);
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const d of this.disposables) d.dispose();
  }

  private updateAll(): void {
    for (const editor of vscode.window.visibleTextEditors) this.update(editor);
  }

  private update(editor: vscode.TextEditor): void {
    if (editor.document.languageId !== 'fountain') return;
    const rules = this.marksFor(editor.document)
      .filter((m) => m.kind === 'rule')
      .map((m): vscode.DecorationOptions => {
        const at = new vscode.Position(m.line, m.character);
        return { range: new vscode.Range(at, at), renderOptions: { before: { contentText: vscode.l10n.t('page {0}', m.page) } } };
      });
    editor.setDecorations(this.rule, rules);
  }

  private schedule(document: vscode.TextDocument): void {
    if (document.languageId !== 'fountain') return;
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        for (const editor of vscode.window.visibleTextEditors) if (editor.document === document) this.update(editor);
      }, DELAY_MS),
    );
  }
}
