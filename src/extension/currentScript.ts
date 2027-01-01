import * as vscode from 'vscode';

/** A page of ours that shows a script and is not a text editor: the preview, the statistics. */
export interface ScriptPage {
  /** The script it shows, while the page is the active one. */
  readonly activeDocument: vscode.TextDocument | undefined;
}

/** The last script the writer was in, while it is still open. */
let last: vscode.TextDocument | undefined;
let pages: readonly ScriptPage[] = [];

const isScript = (doc: vscode.TextDocument | undefined): doc is vscode.TextDocument => doc?.languageId === 'fountain';

export function trackCurrentScript(scriptPages: readonly ScriptPage[]): vscode.Disposable {
  pages = scriptPages;
  const enter = (editor: vscode.TextEditor | undefined): void => {
    if (isScript(editor?.document)) last = editor.document;
  };
  enter(vscode.window.activeTextEditor);
  return vscode.Disposable.from(
    vscode.window.onDidChangeActiveTextEditor(enter),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      // A document whose language becomes Fountain is opened again.
      if (vscode.window.activeTextEditor?.document === doc) enter(vscode.window.activeTextEditor);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc === last) last = undefined;
    }),
  );
}

/**
 * The script a command works on when it is given none: the one in the active editor; when no
 * text editor is active, the one the active preview or statistics show, else (the writer
 * clicked in the first steps or in another page) the last script they were in. In a file that
 * is not a script there is none.
 */
export async function currentScript(): Promise<vscode.TextDocument | undefined> {
  const active = vscode.window.activeTextEditor?.document;
  if (active) return isScript(active) ? active : undefined;
  const doc = pages.find((p) => p.activeDocument)?.activeDocument ?? last;
  if (!isScript(doc) || !doc.isClosed) return isScript(doc) ? doc : undefined;
  // VS Code lets go of a file no editor shows, while the preview still shows it.
  if (doc.isUntitled) return undefined;
  try {
    return await vscode.workspace.openTextDocument(doc.uri);
  } catch {
    return undefined;
  }
}

/** The file a menu hands to a command. Above the preview, VS Code hands the page itself, which is no file. */
export function givenFile(arg: unknown): vscode.Uri | undefined {
  return arg instanceof vscode.Uri && arg.scheme !== 'webview-panel' ? arg : undefined;
}

/** The script a menu hands to a command, else the current one. */
export async function scriptFor(arg?: unknown): Promise<vscode.TextDocument | undefined> {
  const uri = givenFile(arg);
  if (!uri) return currentScript();
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString()) ?? (await vscode.workspace.openTextDocument(uri));
  return isScript(doc) ? doc : undefined;
}

/** The column where a document is in a tab, shown or not; the active one when it is in none. */
function columnOf(doc: vscode.TextDocument): vscode.ViewColumn {
  const uri = doc.uri.toString();
  const group = vscode.window.tabGroups.all.find((g) => g.tabs.some((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri));
  return group?.viewColumn ?? vscode.ViewColumn.Active;
}

/** Brings a script to the front, where its tab is. */
export function showScript(doc: vscode.TextDocument): Thenable<vscode.TextEditor> {
  return vscode.window.showTextDocument(doc, { viewColumn: columnOf(doc), preview: false });
}

/** The editor of the current script, for the commands that work at the cursor; brought to the front when another page is active. */
export async function currentScriptEditor(): Promise<vscode.TextEditor | undefined> {
  const active = vscode.window.activeTextEditor;
  if (active) return isScript(active.document) ? active : undefined;
  const doc = await currentScript();
  return doc && showScript(doc);
}
