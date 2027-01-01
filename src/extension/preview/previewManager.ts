import * as path from 'node:path';
import * as vscode from 'vscode';
import { hasTranslations, layout } from '../../core';
import { exportItems } from '../commands/chooseExport';
import { chooseTranslationVersion, isTranslationVersion } from '../commands/translationVersion';
import { layoutOptions, SECTION, translationVersion, viewSettings } from '../config';
import type { DocumentCache } from '../documentCache';
import { printedTexts } from '../pageTexts';
import type { FromWebview, PreviewState, ToWebview } from '../../webview/protocol';
import { previewHtml } from './html';

export const PREVIEW_VIEW_TYPE = 'fountainScreenplayStudio.preview';
const UPDATE_DELAY_MS = 200;
/** After the preview scrolls the editor, ignore the editor's own scroll events this long. */
const SYNC_QUIET_MS = 500;

function isFountain(doc: vscode.TextDocument | undefined): doc is vscode.TextDocument {
  return doc?.languageId === 'fountain';
}

/**
 * A single preview panel that follows the active Fountain editor, like the
 * Markdown preview. Updates are debounced while typing.
 */
export class PreviewManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private document: vscode.TextDocument | undefined;
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private quietEditorScrollUntil = 0;
  private readonly disposables: vscode.Disposable[] = [];
  /** What listens to the open panel; let go with it. */
  private panelDisposables: vscode.Disposable[] = [];
  /** Last message of each type sent to the webview (used by integration tests). */
  readonly lastSent = new Map<ToWebview['type'], ToWebview>();
  /** Last report from the webview about what it displays (used by integration tests). */
  lastRendered: Extract<FromWebview, { type: 'rendered' }> | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cache: DocumentCache,
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === this.document) this.scheduleRender();
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (this.panel && editor && isFountain(editor.document) && editor.document !== this.document) {
          this.attach(editor.document);
        }
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
        if (e.textEditor.document !== this.document || !viewSettings().scrollSync) return;
        if (Date.now() < this.quietEditorScrollUntil) return;
        const first = e.visibleRanges[0];
        if (first) this.post({ type: 'scrollToLine', line: first.start.line });
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor.document === this.document && e.selections[0]) {
          this.post({ type: 'activeLine', line: e.selections[0].active.line });
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(SECTION)) return;
        if (e.affectsConfiguration(`${SECTION}.page`) || e.affectsConfiguration(`${SECTION}.pdfAndHtml.header`)) this.render();
        else this.post({ type: 'settings', settings: viewSettings() });
      }),
    );
  }

  /** Opens (or reveals) the preview for a document. */
  show(document: vscode.TextDocument, column: vscode.ViewColumn): void {
    if (this.panel) {
      this.panel.reveal(column, true);
      this.attach(document);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      PREVIEW_VIEW_TYPE,
      this.titleFor(document),
      { viewColumn: column, preserveFocus: true },
      this.webviewOptions(),
    );
    this.setup(panel);
    this.attach(document);
  }

  /** Restores a preview after VS Code restarts. */
  async restore(panel: vscode.WebviewPanel, state: PreviewState | undefined): Promise<void> {
    panel.webview.options = this.webviewOptions();
    this.setup(panel);
    const editorDoc = vscode.window.activeTextEditor?.document;
    let doc: vscode.TextDocument | undefined;
    try {
      doc = state?.uri ? await vscode.workspace.openTextDocument(vscode.Uri.parse(state.uri)) : undefined;
    } catch {
      doc = undefined;
    }
    doc = isFountain(doc) ? doc : isFountain(editorDoc) ? editorDoc : undefined;
    if (doc) this.attach(doc);
    else this.post({ type: 'message', text: vscode.l10n.t('Open a Fountain file to see its preview.') });
  }

  get isOpen(): boolean {
    return this.panel !== undefined;
  }

  get previewedDocument(): vscode.TextDocument | undefined {
    return this.document;
  }

  /** The script shown, while the preview is the active page: commands then work on it. */
  get activeDocument(): vscode.TextDocument | undefined {
    return this.panel?.active ? this.document : undefined;
  }

  /** Handles a message from the webview (public for integration tests). */
  async handleMessage(msg: FromWebview): Promise<void> {
    switch (msg.type) {
      case 'ready':
        this.ready = true;
        this.render();
        this.syncFromEditor();
        return;
      case 'revealLine': {
        const editor = this.editorFor(this.document);
        if (!editor || !viewSettings().scrollSync) return;
        this.quietEditorScrollUntil = Date.now() + SYNC_QUIET_MS;
        const line = Math.min(msg.line, editor.document.lineCount - 1);
        editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
        return;
      }
      case 'version':
        if (isTranslationVersion(msg.version)) await chooseTranslationVersion(msg.version);
        return;
      case 'export': {
        const command = exportItems().find((e) => e.id === msg.format)?.command;
        const doc = this.document;
        // A script closed without being saved is gone: the command then says so.
        const gone = !doc || (doc.isClosed && doc.isUntitled);
        if (command) await vscode.commands.executeCommand(command, gone ? undefined : doc.uri);
        return;
      }
      case 'rendered':
        this.lastRendered = msg;
        return;
      case 'click': {
        const doc = this.document;
        if (!doc) return;
        const position =
          msg.offset !== null ? doc.positionAt(msg.offset) : new vscode.Position(Math.min(msg.line, doc.lineCount - 1), 0);
        const column = this.editorFor(doc)?.viewColumn ?? vscode.ViewColumn.One;
        const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: false });
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        return;
      }
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.panel?.dispose();
    this.forgetPanel();
    for (const d of this.disposables) d.dispose();
  }

  // -------------------------------------------------------------------------

  private webviewOptions(): vscode.WebviewOptions & vscode.WebviewPanelOptions {
    return {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media'), vscode.Uri.joinPath(this.extensionUri, 'dist')],
    };
  }

  private setup(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    this.ready = false;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'preview-icon.svg');
    panel.webview.html = previewHtml(panel.webview, this.extensionUri, vscode.env.language);
    this.panelDisposables = [
      panel.webview.onDidReceiveMessage((m: FromWebview) => void this.handleMessage(m)),
      // Nothing is laid out while the preview is behind another tab; it catches up when it comes back.
      panel.onDidChangeViewState(() => {
        if (!panel.visible) return;
        this.render();
        this.syncFromEditor();
      }),
      panel.onDidDispose(() => {
        this.panel = undefined;
        this.document = undefined;
        this.ready = false;
        clearTimeout(this.timer);
        this.forgetPanel();
      }),
    ];
  }

  private forgetPanel(): void {
    for (const d of this.panelDisposables) d.dispose();
    this.panelDisposables = [];
  }

  private attach(document: vscode.TextDocument): void {
    this.document = document;
    if (this.panel) this.panel.title = this.titleFor(document);
    this.render();
    this.syncFromEditor();
  }

  private titleFor(document: vscode.TextDocument): string {
    return vscode.l10n.t('Preview {0}', path.basename(document.fileName));
  }

  private scheduleRender(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.render(), UPDATE_DELAY_MS);
  }

  private render(): void {
    clearTimeout(this.timer);
    const doc = this.document;
    if (!doc || !this.panel || !this.ready || !this.panel.visible) return;
    try {
      const script = this.cache.get(doc);
      const result = layout(script, layoutOptions());
      const bilingual = hasTranslations(script);
      this.post({ type: 'render', layout: result, texts: printedTexts(doc, script), settings: viewSettings(), uri: doc.uri.toString(), version: bilingual ? translationVersion() : null });
      // The button that chooses the version of a bilingual script shows only on such a script.
      void vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.preview.hasTranslations', bilingual);
    } catch (e) {
      this.post({ type: 'message', text: vscode.l10n.t('The preview could not be updated: {0}', String(e)) });
    }
  }

  /** Sends the editor's scroll position and cursor line to the preview. */
  private syncFromEditor(): void {
    const editor = this.editorFor(this.document);
    if (!editor) return;
    const top = editor.visibleRanges[0]?.start.line;
    if (top !== undefined && viewSettings().scrollSync) this.post({ type: 'scrollToLine', line: top });
    this.post({ type: 'activeLine', line: editor.selection.active.line });
  }

  private editorFor(doc: vscode.TextDocument | undefined): vscode.TextEditor | undefined {
    if (!doc) return undefined;
    return vscode.window.visibleTextEditors.find((e) => e.document === doc);
  }

  private post(message: ToWebview): void {
    this.lastSent.set(message.type, message);
    if (this.panel && this.ready) void this.panel.webview.postMessage(message);
  }
}
