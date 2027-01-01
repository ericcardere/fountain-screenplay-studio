import * as path from 'node:path';
import * as vscode from 'vscode';
import { applyToText, fillPlaces, layout, longDate, parse, readTitlePage, titlePageEdit, titlePageSource, type Page, type TitlePageChanges, type TitlePageForm as Fields } from '../../core';
import { titlePageForm, type TitlePageTexts } from '../../webview/titlePage/form';
import type { FromTitlePage, ToTitlePage } from '../../webview/titlePage/protocol';
import { offerScript } from '../commands/startScript';
import { layoutOptions, locale, pdfHeader, SECTION, viewSettings } from '../config';
import { scriptFor, showScript, type ScriptPage } from '../currentScript';
import type { DocumentCache } from '../documentCache';
import { installedFonts } from '../fonts';
import { nonce } from '../nonce';
import { placeValues, printedTexts } from '../pageTexts';

export const TITLE_PAGE_COMMAND = 'fountainScreenplayStudio.titlePage.edit';
export const TITLE_PAGE_VIEW_TYPE = 'fountainScreenplayStudio.titlePage';
const UPDATE_DELAY_MS = 300;

function texts(name: string): TitlePageTexts {
  const mac = process.platform === 'darwin';
  return {
    heading: vscode.l10n.t('Title Page'),
    about: vscode.l10n.t('{0}. A field can have several lines. Nothing is written in the script before you click Apply ({1}).', name, mac ? '⌘↩' : vscode.l10n.t('Ctrl+Enter')),
    fields: {
      title: vscode.l10n.t('Title'),
      credit: vscode.l10n.t('Credit'),
      author: vscode.l10n.t('Author'),
      source: vscode.l10n.t('Source'),
      draftDate: vscode.l10n.t('Draft date'),
      contact: vscode.l10n.t('Contact'),
      copyright: vscode.l10n.t('Copyright'),
      revision: vscode.l10n.t('Revision'),
      notes: vscode.l10n.t('Notes'),
      header: vscode.l10n.t('Header, from the second page on'),
      footer: vscode.l10n.t('Footer'),
      watermark: vscode.l10n.t('Watermark, large and pale across every page'),
    },
    examples: {
      credit: vscode.l10n.t('For example: Written by'),
      source: vscode.l10n.t('For example: Based on the novel by…'),
      footer: vscode.l10n.t('For example: Confidential'),
      watermark: vscode.l10n.t('For example: DRAFT'),
    },
    more: vscode.l10n.t('Copyright, revision, notes'),
    everyPage: vscode.l10n.t('Header, footer, watermark'),
    places: vscode.l10n.t('These words are filled in for you: {0}.', '{title}, {author}, {draft date}, {revision}, {date}, {file}'),
    font: vscode.l10n.t('Font of the title'),
    noFont: vscode.l10n.t('Courier, as the rest of the page'),
    showFonts: vscode.l10n.t('Show the fonts'),
    size: vscode.l10n.t('Size, in points'),
    bold: vscode.l10n.t('Bold'),
    italic: vscode.l10n.t('Italic'),
    noStyle: vscode.l10n.t('This font does not come in this style.'),
    badSize: vscode.l10n.t('The size is a number from 6 to 200.'),
    noMatch: vscode.l10n.t('No font of this name on this computer.'),
    greyFonts: vscode.l10n.t('In grey: the fonts that cannot be put in the PDF yet, most of them OpenType (.otf).'),
    searching: vscode.l10n.t('Looking for the fonts of this computer…'),
    greyFont: vscode.l10n.t('{0} cannot be put in the PDF yet: the title prints in Courier.', '{0}'),
    missingFont: vscode.l10n.t('{0} is not installed on this computer: here, the title prints in Courier.', '{0}'),
    unreadFont: vscode.l10n.t('“{0}” cannot be read as a font: the title prints in Courier.', '{0}'),
    today: vscode.l10n.t('Today'),
    others: vscode.l10n.t('Also on this title page, and left as it is: {0}.', '{0}'),
    problem: vscode.l10n.t('This cannot be written as it is: it would change how the rest of the script is read. In a field, “/*” hides everything up to the next “*/”.'),
    cancel: vscode.l10n.t('Cancel'),
    apply: vscode.l10n.t('Apply'),
    page: vscode.l10n.t('The page as it prints'),
  };
}

/**
 * The title page of one script in a form, with the page drawn beside it. Writes in the script only
 * when the writer clicks Apply, everything at once: one Undo takes it back.
 */
export class TitlePageForm implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private changes: TitlePageChanges = {};
  private ready = false;
  /** Last messages sent, and what the form says it shows (used by integration tests). */
  readonly sent: Partial<{ [T in ToTitlePage['type']]: Extract<ToTitlePage, { type: T }> }> = {};
  shown: Extract<FromTitlePage, { type: 'shown' }> | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cache: DocumentCache,
    private document: vscode.TextDocument,
    column: vscode.ViewColumn,
    private readonly onDidClose: () => void,
  ) {
    const name = path.basename(document.fileName);
    this.panel = vscode.window.createWebviewPanel(TITLE_PAGE_VIEW_TYPE, vscode.l10n.t('Title Page {0}', name), column, {
      enableScripts: true,
      // What is typed stays there while the writer looks at another tab.
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media'), vscode.Uri.joinPath(extensionUri, 'dist')],
    });
    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'preview-icon.svg');
    this.disposables.push(
      this.panel.webview.onDidReceiveMessage((m: FromTitlePage) => void this.handleMessage(m)),
      this.panel.onDidDispose(() => {
        clearTimeout(this.timer);
        for (const d of this.disposables) d.dispose();
        this.onDidClose();
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== this.document.uri.toString() || !e.contentChanges.length) return;
        this.document = e.document;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.sendForm(), UPDATE_DELAY_MS);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.pdfAndHtml.header`)) this.sendForm();
        else if (e.affectsConfiguration(`${SECTION}.page`) || e.affectsConfiguration(`${SECTION}.preview.theme`)) this.sendPage();
      }),
    );
    this.panel.webview.html = this.html(name);
  }

  get activeDocument(): vscode.TextDocument | undefined {
    return this.panel.active ? this.document : undefined;
  }

  reveal(): void {
    this.panel.reveal();
  }

  /** Handles a message from the form (public for integration tests). */
  async handleMessage(msg: FromTitlePage): Promise<void> {
    switch (msg.type) {
      case 'ready':
        this.ready = true;
        this.sendForm();
        this.post({ type: 'fonts', fonts: await installedFonts() });
        return;
      case 'change':
        this.changes = msg.changes;
        this.sendPage();
        return;
      case 'apply':
        this.changes = msg.changes;
        await this.apply();
        return;
      case 'cancel':
        this.dispose();
        return;
      case 'shown':
        this.shown = msg;
    }
  }

  dispose(): void {
    this.panel.dispose();
  }

  /** Writes what changed, and goes back to the script. */
  private async apply(): Promise<void> {
    const doc = await this.openDocument();
    if (!doc) {
      void vscode.window.showErrorMessage(vscode.l10n.t('This script is closed. Nothing was written: what you typed is still in the form.'));
      return;
    }
    const { edit, problem } = titlePageEdit(doc.getText(), this.cache.get(doc), this.changes);
    if (problem) {
      this.sendPage();
      return;
    }
    const editor = await showScript(doc);
    if (edit) {
      const range = new vscode.Range(doc.positionAt(edit.start), doc.positionAt(edit.end));
      const written = await editor.edit((b) => b.replace(range, edit.newText));
      if (!written) {
        this.reveal();
        void vscode.window.showErrorMessage(vscode.l10n.t('The script could not be changed. What you typed is still in the form.'));
        return;
      }
      const top = new vscode.Position(0, 0);
      editor.selection = new vscode.Selection(top, top);
      editor.revealRange(new vscode.Range(top, top));
    }
    this.dispose();
  }

  /** The script, opened again when no editor shows it any more; none when it was never saved. */
  private async openDocument(): Promise<vscode.TextDocument | undefined> {
    if (!this.document.isClosed) return this.document;
    if (this.document.isUntitled) return undefined;
    try {
      this.document = await vscode.workspace.openTextDocument(this.document.uri);
      return this.document;
    } catch {
      return undefined;
    }
  }

  private sendForm(): void {
    const doc = this.document;
    const form = readTitlePage(doc.getText(), this.cache.get(doc));
    this.post({ type: 'form', form, today: longDate(locale(), new Date()), emptyHeader: this.emptyHeader(form) });
    this.sendPage();
  }

  /** What the field of the header says while it is empty: what prints then, or an example. */
  private emptyHeader(form: Fields): string {
    if (form.noHeader) return vscode.l10n.t('None in this script');
    const fromSettings = fillPlaces(pdfHeader(), this.cache.get(this.document), placeValues(this.document));
    return fromSettings ? vscode.l10n.t('From your settings: {0}', fromSettings) : vscode.l10n.t('For example: {0}', `{title} ${String.fromCharCode(0xb7)} {draft date}`);
  }

  /** The title page laid out with what is typed, and a page of the script with what goes around it. */
  private sendPage(): void {
    const source = this.document.getText();
    const script = this.cache.get(this.document);
    const { edit, problem } = titlePageEdit(source, script, this.changes);
    if (problem && this.sent.page) {
      this.post({ ...this.sent.page, problem: true });
      return;
    }
    const text = edit ? applyToText(source, [edit]) : source;
    const typed = edit ? parse(text) : script;
    const result = layout(parse(titlePageSource(text, typed)), layoutOptions());
    const pages: Page[] = [result.pages.find((p) => p.kind === 'title') ?? { kind: 'title', number: null, entries: [] }, this.scriptPage()];
    this.post({ type: 'page', layout: { ...result, pages }, texts: printedTexts(this.document, typed), theme: viewSettings().theme, problem: problem !== undefined });
  }

  /** The second page of the script, the first one with a header, or the only one. Nothing typed in the form moves its lines. */
  private scriptPage(): Page {
    const pages = layout(this.cache.get(this.document), layoutOptions()).pages.filter((p) => p.kind === 'body');
    return pages[1] ?? pages[0] ?? { kind: 'body', number: null, entries: [] };
  }

  private post(message: ToTitlePage): void {
    Object.assign(this.sent, { [message.type]: message });
    if (this.ready) void this.panel.webview.postMessage(message);
  }

  /** Strict Content Security Policy: only the extension's own stylesheets, fonts and script (with a nonce). */
  private html(name: string): string {
    const { webview } = this.panel;
    const n = nonce();
    const uri = (...parts: string[]): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...parts));
    const csp = ["default-src 'none'", `style-src ${webview.cspSource}`, `font-src ${webview.cspSource}`, `script-src 'nonce-${n}'`].join('; ');
    return `<!DOCTYPE html>
<html lang="${vscode.env.language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('media', 'preview.css')}">
<link rel="stylesheet" href="${uri('media', 'titlePage.css')}">
</head>
<body>
${titlePageForm(texts(name))}
<script nonce="${n}" src="${uri('dist', 'titlePage.js')}"></script>
</body>
</html>`;
  }
}

/** The forms open, one per script at most: what is typed in one is never lost to another. */
export class TitlePageForms implements ScriptPage, vscode.Disposable {
  private readonly forms = new Map<string, TitlePageForm>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cache: DocumentCache,
  ) {}

  get activeDocument(): vscode.TextDocument | undefined {
    for (const f of this.forms.values()) if (f.activeDocument) return f.activeDocument;
    return undefined;
  }

  /** The form open for a script (used by integration tests). */
  formOf(document: vscode.TextDocument): TitlePageForm | undefined {
    return this.forms.get(document.uri.toString());
  }

  /** Opens the form of a script, where the script is; or shows the one already open. */
  async open(source?: unknown): Promise<TitlePageForm | undefined> {
    const doc = await scriptFor(source);
    if (!doc) {
      void offerScript(vscode.l10n.t('Open a Fountain file to fill in its title page.'));
      return undefined;
    }
    const key = doc.uri.toString();
    let form = this.forms.get(key);
    if (form) form.reveal();
    else {
      const column = vscode.window.visibleTextEditors.find((e) => e.document === doc)?.viewColumn ?? vscode.ViewColumn.Active;
      form = new TitlePageForm(this.extensionUri, this.cache, doc, column, () => this.forms.delete(key));
      this.forms.set(key, form);
    }
    return form;
  }

  dispose(): void {
    for (const f of [...this.forms.values()]) f.dispose();
  }
}
