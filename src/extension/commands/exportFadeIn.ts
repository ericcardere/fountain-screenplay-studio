import { deflateRawSync } from 'node:zlib';
import * as vscode from 'vscode';
import { fadeInFile, toFadeIn } from '../../core';
import { fadeInOptions } from '../config';
import type { DocumentCache } from '../documentCache';
import { printedTexts } from '../pageTexts';
import { runExport } from './exportCommon';

export const EXPORT_FADEIN_COMMAND = 'fountainScreenplayStudio.export.fadein';

/** Exports a Fountain document to Fade In (see runExport for the arguments). */
export function exportFadeIn(cache: DocumentCache, source?: unknown, target?: unknown): Promise<vscode.Uri | undefined> {
  return runExport(
    cache,
    {
      extension: 'fadein',
      fileType: vscode.l10n.t('Fade In script'),
      title: vscode.l10n.t('Export to Fade In'),
      offerToOpen: false,
      render: async (doc, version) => {
        const script = cache.get(doc);
        const xml = toFadeIn(script, { ...fadeInOptions(version), ...printedTexts(doc, script) });
        return { data: fadeInFile(xml, (data) => deflateRawSync(data), new Date()) };
      },
    },
    source,
    target,
  );
}
