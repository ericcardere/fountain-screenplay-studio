import { inflateRawSync } from 'node:zlib';
import * as vscode from 'vscode';
import { fadeInDocument, FadeInImportError, fromFadeIn } from '../../core';
import { layoutOptions } from '../config';
import { runImport } from './importCommon';

export const IMPORT_FADEIN_COMMAND = 'fountainScreenplayStudio.import.fadein';

function reasonText(e: FadeInImportError): string {
  if (e.reason === 'notZip' || e.reason === 'notFadeIn') return vscode.l10n.t('This is not a Fade In file.');
  if (e.reason === 'damaged') return vscode.l10n.t('This Fade In file is damaged and cannot be read.');
  if (e.reason === 'noScript') return vscode.l10n.t('This Fade In file holds no script.');
  return vscode.l10n.t('This file cannot be read as XML: {0}', e.message.replace(/^notXml: /, ''));
}

/** Imports a Fade In file (see runImport for the argument). */
export function importFadeIn(source?: unknown): Promise<vscode.TextDocument | undefined> {
  return runImport(
    {
      extension: 'fadein',
      fileType: vscode.l10n.t('Fade In script'),
      title: vscode.l10n.t('Import from Fade In'),
      // The note before lyrics, which the page prints again, is taken out of the lines that start with it.
      read: (bytes) => fromFadeIn(fadeInDocument(bytes, (data) => inflateRawSync(data)), { lyricsSymbol: layoutOptions().lyricsSymbol ?? '' }),
      errorText: (e) => (e instanceof FadeInImportError ? reasonText(e) : undefined),
      unknownText: (list) => vscode.l10n.t('Fountain has no equivalent for these Fade In styles, imported as action: {0}', list),
    },
    source,
  );
}
