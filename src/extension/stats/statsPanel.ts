import * as path from 'node:path';
import * as vscode from 'vscode';
import { scriptStats } from '../../core';
import { layoutOptions, lintSettings, locale, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';
import { nonce } from '../nonce';
import type { FromStats, ToStats } from '../../webview/stats/protocol';

export const STATS_COMMAND = 'fountainScreenplayStudio.stats.open';
export const STATS_VIEW_TYPE = 'fountainScreenplayStudio.stats';
const UPDATE_DELAY_MS = 600;

function isFountain(doc: vscode.TextDocument | undefined): doc is vscode.TextDocument {
  return doc?.languageId === 'fountain';
}

/** The statistics panel: follows the active Fountain editor, updates while typing (debounced). */
export class StatsPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private document: vscode.TextDocument | undefined;
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  /** What listens to the open panel; let go with it. */
  private panelDisposables: vscode.Disposable[] = [];
  /** Last message sent to the webview (used by integration tests). */
  lastSent: ToStats | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cache: DocumentCache,
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === this.document) this.schedule();
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (this.panel && editor && isFountain(editor.document) && editor.document !== this.document) this.attach(editor.document);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.page`) || e.affectsConfiguration(`${SECTION}.checks.timesOfDay`)) this.render();
      }),
    );
  }

  get isOpen(): boolean {
    return this.panel !== undefined;
  }

  /** The script measured, while the statistics are the active page: commands then work on it. */
  get activeDocument(): vscode.TextDocument | undefined {
    return this.panel?.active ? this.document : undefined;
  }

  /** The webview's script has started (used by integration tests). */
  get isReady(): boolean {
    return this.ready;
  }

  /** Opens (or reveals) the statistics of a document, beside the editor. */
  show(document: vscode.TextDocument): void {
    if (!this.panel) {
      const panel = vscode.window.createWebviewPanel(STATS_VIEW_TYPE, this.titleFor(document), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
        enableScripts: true,
        retainContextWhenHidden: false,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media'), vscode.Uri.joinPath(this.extensionUri, 'dist')],
      });
      this.panel = panel;
      this.ready = false;
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'stats-icon.svg');
      panel.webview.html = this.html(panel.webview);
      this.panelDisposables = [
        panel.webview.onDidReceiveMessage((m: FromStats) => void this.handleMessage(m)),
        // Nothing is counted while the panel is behind another tab; it catches up when it comes back.
        panel.onDidChangeViewState(() => {
          if (panel.visible) this.render();
        }),
        panel.onDidDispose(() => {
          this.panel = undefined;
          this.document = undefined;
          this.ready = false;
          clearTimeout(this.timer);
          this.forgetPanel();
        }),
      ];
    } else this.panel.reveal(undefined, true);
    this.attach(document);
  }

  /** Handles a message from the webview (public for integration tests). */
  async handleMessage(msg: FromStats): Promise<void> {
    if (msg.type === 'ready') {
      this.ready = true;
      this.render();
      return;
    }
    const doc = this.document;
    if (!doc) return;
    const line = Math.min(Math.max(0, msg.line), doc.lineCount - 1);
    const column = vscode.window.visibleTextEditors.find((e) => e.document === doc)?.viewColumn ?? vscode.ViewColumn.One;
    const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: false });
    const position = new vscode.Position(line, 0);
    editor.selection = new vscode.Selection(position, position);
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.panel?.dispose();
    this.forgetPanel();
    for (const d of this.disposables) d.dispose();
  }

  private forgetPanel(): void {
    for (const d of this.panelDisposables) d.dispose();
    this.panelDisposables = [];
  }

  private attach(document: vscode.TextDocument): void {
    this.document = document;
    if (this.panel) this.panel.title = this.titleFor(document);
    this.render();
  }

  private titleFor(document: vscode.TextDocument): string {
    return vscode.l10n.t('Statistics {0}', path.basename(document.fileName));
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.render(), UPDATE_DELAY_MS);
  }

  private render(): void {
    clearTimeout(this.timer);
    const doc = this.document;
    if (!doc || !this.panel || !this.panel.visible) return;
    try {
      const stats = scriptStats(this.cache.get(doc), { layout: layoutOptions(), timesOfDay: lintSettings().config.timesOfDay });
      this.post({ type: 'stats', stats, title: path.basename(doc.fileName), locale: locale() });
    } catch (e) {
      this.post({ type: 'message', text: vscode.l10n.t('The statistics could not be computed: {0}', String(e)) });
    }
  }

  private post(message: ToStats): void {
    this.lastSent = message;
    if (this.panel && this.ready) void this.panel.webview.postMessage(message);
  }

  /** Strict Content Security Policy: only the extension's own stylesheet and script (with a nonce). */
  private html(webview: vscode.Webview): string {
    const n = nonce();
    const css = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'stats.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'stats.js'));
    const csp = ["default-src 'none'", `style-src ${webview.cspSource}`, `script-src 'nonce-${n}'`].join('; ');
    return `<!DOCTYPE html>
<html lang="${vscode.env.language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
</head>
<body>
<main id="stats"></main>
<script nonce="${n}" src="${js}"></script>
</body>
</html>`;
  }
}
