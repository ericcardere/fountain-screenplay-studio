import * as vscode from 'vscode';
import { toFdx } from '../../core';
import { fdxOptions } from '../config';
import type { DocumentCache } from '../documentCache';
import { printedTexts } from '../pageTexts';
import { runExport } from './exportCommon';

export const EXPORT_FDX_COMMAND = 'fountainScreenplayStudio.export.fdx';

/** Exports a Fountain document to Final Draft (see runExport for the arguments). */
export function exportFdx(cache: DocumentCache, source?: unknown, target?: unknown): Promise<vscode.Uri | undefined> {
  return runExport(
    cache,
    {
      extension: 'fdx',
      fileType: vscode.l10n.t('Final Draft script'),
      title: vscode.l10n.t('Export to Final Draft'),
      offerToOpen: false,
      render: async (doc, version) => {
        const script = cache.get(doc);
        return { data: new TextEncoder().encode(toFdx(script, { ...fdxOptions(version), ...printedTexts(doc, script) })) };
      },
    },
    source,
    target,
  );
}
