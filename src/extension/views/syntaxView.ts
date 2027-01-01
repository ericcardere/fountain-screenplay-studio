import * as vscode from 'vscode';
import { reminderHtml } from '../../webview/syntax';
import { OPEN_EXAMPLE_COMMAND } from '../commands/startScript';
import { locale } from '../config';

export const SYNTAX_VIEW = 'fountainScreenplayStudio.syntax';
export const SYNTAX_COMMAND = 'fountainScreenplayStudio.syntax.open';

/**
 * The Syntax Reminder, at the bottom of the Script side panel: to read only. The page has no
 * script; its one link is allowed to run one command, which opens the bilingual example.
 */
export class SyntaxView implements vscode.WebviewViewProvider {
  /** The page shown, for the integration tests. */
  html = '';

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: false, enableCommandUris: [OPEN_EXAMPLE_COMMAND], localResourceRoots: [media] };
    const css = view.webview.asWebviewUri(vscode.Uri.joinPath(media, 'syntax.css'));
    const language = locale();
    const body = reminderHtml({
      language,
      bilingualExample: { href: `command:${OPEN_EXAMPLE_COMMAND}?${encodeURIComponent(JSON.stringify(['bilingual']))}`, text: vscode.l10n.t('Open the bilingual example') },
    });
    this.html = `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
</head>
<body>
${body}
</body>
</html>`;
    view.webview.html = this.html;
  }
}

export function registerSyntaxView(extensionUri: vscode.Uri): { view: SyntaxView; disposables: vscode.Disposable[] } {
  const view = new SyntaxView(extensionUri);
  return {
    view,
    disposables: [
      // The headings the writer opened stay open when the panel is hidden for a moment.
      vscode.window.registerWebviewViewProvider(SYNTAX_VIEW, view, { webviewOptions: { retainContextWhenHidden: true } }),
      vscode.commands.registerCommand(SYNTAX_COMMAND, () => vscode.commands.executeCommand(`${SYNTAX_VIEW}.focus`)),
    ],
  };
}
