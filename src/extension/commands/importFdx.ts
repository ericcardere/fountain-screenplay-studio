import * as vscode from 'vscode';
import { FdxImportError, fromFdx } from '../../core';
import { layoutOptions } from '../config';
import { runImport } from './importCommon';

export const IMPORT_FDX_COMMAND = 'fountainScreenplayStudio.import.fdx';

/** Decodes the file in the encoding its XML declaration names (Final Draft writes UTF-8). */
function decode(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const declared = /encoding=["']([\w.-]+)["']/i.exec(head)?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function reasonText(e: FdxImportError): string {
  if (e.reason === 'notFinalDraft') return vscode.l10n.t('This is not a Final Draft file.');
  if (e.reason === 'noScript') return vscode.l10n.t('This Final Draft file holds no script.');
  return vscode.l10n.t('This file cannot be read as XML: {0}', e.message.replace(/^notXml: /, ''));
}

/** Imports a Final Draft file (see runImport for the argument). */
export function importFdx(source?: unknown): Promise<vscode.TextDocument | undefined> {
  return runImport(
    {
      extension: 'fdx',
      fileType: vscode.l10n.t('Final Draft script'),
      title: vscode.l10n.t('Import from Final Draft'),
      // The note before lyrics, which the page prints again, is taken out of the lines that start with it.
      read: (bytes) => fromFdx(decode(bytes), { lyricsSymbol: layoutOptions().lyricsSymbol ?? '' }),
      errorText: (e) => (e instanceof FdxImportError ? reasonText(e) : undefined),
      unknownText: (list) => vscode.l10n.t('Fountain has no equivalent for these Final Draft paragraphs, imported as action: {0}', list),
    },
    source,
  );
}
