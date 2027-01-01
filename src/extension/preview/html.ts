import * as vscode from 'vscode';
import { barHtml, type BarTexts } from '../../webview/bar';
import { exportItems } from '../commands/chooseExport';
import { TRANSLATION_VERSIONS, versionDetail, versionLabel } from '../commands/translationVersion';
import { nonce } from '../nonce';

/** The words of the bar at the top of the preview. */
function barTexts(): BarTexts {
  const short = { side: vscode.l10n.t('On the side'), none: vscode.l10n.t('Without'), only: vscode.l10n.t('Only') };
  return {
    translations: vscode.l10n.t('Translations'),
    versions: TRANSLATION_VERSIONS.map((id) => ({ id, label: short[id], detail: `${versionLabel(id)}. ${versionDetail(id)}` })),
    export: vscode.l10n.t('Export'),
    exports: exportItems().map(({ id, label, detail }) => ({ id, label, detail })),
  };
}

/**
 * Preview page. Strict Content Security Policy: only the extension's own
 * stylesheet, fonts and script (with a nonce) can load; nothing remote.
 */
export function previewHtml(webview: vscode.Webview, extensionUri: vscode.Uri, language: string): string {
  const n = nonce();
  const css = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'preview.css'));
  const js = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview.js'));
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
    `img-src ${webview.cspSource}`,
    `script-src 'nonce-${n}'`,
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
</head>
<body>
${barHtml(barTexts())}
<div id="pages"></div>
<script nonce="${n}" src="${js}"></script>
</body>
</html>`;
}
