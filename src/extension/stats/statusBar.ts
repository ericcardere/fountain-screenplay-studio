import * as vscode from 'vscode';
import { pageAt, scriptLength, type PageStart } from '../../core';
import { formatDuration } from '../../webview/stats/render';
import { layoutOptions, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';
import { pageStartsOf } from '../language/pageBreaks';
import { STATS_COMMAND } from './statsPanel';

const DELAY_MS = 1000;

/** What the status bar needs of one version of a script. */
interface Measured {
  readonly uri: string;
  readonly version: number;
  readonly pages: number;
  readonly minutes: number;
  readonly scenes: number;
  readonly hasTitlePage: boolean;
  readonly starts: readonly PageStart[];
  /** Scene headings in order: their line and the number written on them, if any. */
  readonly headings: readonly { readonly line: number; readonly number: string | undefined }[];
}

/**
 * The page and the scene the cursor is in, the number of pages and the estimated length of
 * the active script, in the status bar; a click opens the statistics. Hidden for other
 * files. VS Code lets the writer hide it (right click on the status bar).
 */
export class StatsStatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('fountainScreenplayStudio.stats', vscode.StatusBarAlignment.Right, 100);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private measured: Measured | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly cache: DocumentCache) {
    this.item.name = vscode.l10n.t('Fountain statistics');
    this.item.command = STATS_COMMAND;
    this.disposables.push(
      this.item,
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === vscode.window.activeTextEditor?.document) this.schedule();
      }),
      // Moving the cursor only reads what was measured; after typing, the pause above measures again.
      vscode.window.onDidChangeTextEditorSelection((e) => {
        const doc = e.textEditor.document;
        if (e.textEditor === vscode.window.activeTextEditor && this.measured?.uri === doc.uri.toString() && this.measured.version === doc.version) this.show(e.textEditor, this.measured);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(`${SECTION}.page`)) return;
        this.measured = undefined;
        this.update();
      }),
    );
    this.update();
  }

  /** The text shown, or undefined when hidden (for integration tests). */
  get text(): string | undefined {
    return this.visible ? this.item.text : undefined;
  }

  private visible = false;

  dispose(): void {
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.update(), DELAY_MS);
  }

  private update(): void {
    clearTimeout(this.timer);
    const editor = vscode.window.activeTextEditor;
    const doc = editor?.document;
    if (!editor || doc?.languageId !== 'fountain') {
      this.item.hide();
      this.visible = false;
      return;
    }
    const uri = doc.uri.toString();
    if (this.measured?.uri !== uri || this.measured.version !== doc.version) {
      const script = this.cache.get(doc);
      this.measured = {
        uri,
        version: doc.version,
        ...scriptLength(script, layoutOptions()),
        hasTitlePage: script.titlePage !== null,
        starts: pageStartsOf(this.cache, doc),
        headings: script.elements.flatMap((e) => (e.kind === 'sceneHeading' ? [{ line: e.range.start.line, number: e.sceneNumber?.text }] : [])),
      };
    }
    this.show(editor, this.measured);
  }

  /** "Page 34 of 108 · Scene 27 · ≈ 1 h 48", or "Title page · 108 pages · ≈ 1 h 48". */
  private show(editor: vscode.TextEditor, m: Measured): void {
    const cursor = editor.selection.active;
    const length = m.minutes < 0.5 ? formatDuration(m.minutes) : `≈ ${formatDuration(m.minutes)}`;
    const page = pageAt(m.starts, editor.document.offsetAt(cursor));
    let text: string;
    if (page === 0 && m.hasTitlePage) {
      text = `${vscode.l10n.t('Title page')} · ${m.pages === 1 ? vscode.l10n.t('1 page · {0}', length) : vscode.l10n.t('{0} pages · {1}', m.pages, length)}`;
    } else {
      let scene = -1;
      for (let i = 0; i < m.headings.length && m.headings[i]!.line <= cursor.line; i++) scene = i;
      const parts = [vscode.l10n.t('Page {0} of {1}', Math.max(1, page), m.pages)];
      if (scene >= 0) parts.push(vscode.l10n.t('Scene {0}', m.headings[scene]!.number ?? scene + 1));
      text = [...parts, length].join(' · ');
    }
    this.item.text = `$(book) ${text}`;
    this.item.tooltip = vscode.l10n.t('{0} scenes. Estimated length: one A4 page per minute. Click to see the statistics.', m.scenes);
    this.item.show();
    this.visible = true;
  }
}
