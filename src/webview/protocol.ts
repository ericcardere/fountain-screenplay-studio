/** Messages exchanged between the extension and the preview webview. */

import type { LayoutResult, TranslationVersion } from '../core/layout/types';
import type { PageTexts } from '../core/pageTexts';

/** The exports offered in the bar of the preview. */
export type ExportFormatId = 'pdf' | 'pdfOptions' | 'html' | 'fdx' | 'fadein';

export interface ViewSettings {
  readonly showNotes: boolean;
  readonly showSynopses: boolean;
  readonly showSections: boolean;
  readonly showSceneNumbers: boolean;
  readonly theme: 'paper' | 'dark' | 'auto';
  readonly scrollSync: boolean;
}

export type ToWebview =
  | {
      readonly type: 'render';
      readonly layout: LayoutResult;
      /** The header, the footer and the watermark, as printed. */
      readonly texts: PageTexts;
      readonly settings: ViewSettings;
      readonly uri: string;
      /** The version shown, when the script has translations; null when there is nothing to choose. */
      readonly version: TranslationVersion | null;
    }
  | { readonly type: 'settings'; readonly settings: ViewSettings }
  | { readonly type: 'scrollToLine'; readonly line: number }
  | { readonly type: 'activeLine'; readonly line: number }
  | { readonly type: 'message'; readonly text: string };

export type FromWebview =
  | { readonly type: 'ready' }
  | { readonly type: 'revealLine'; readonly line: number }
  | { readonly type: 'click'; readonly line: number; readonly offset: number | null }
  /** The writer chose a version in the bar. */
  | { readonly type: 'version'; readonly version: TranslationVersion }
  /** The writer chose an export in the bar. */
  | { readonly type: 'export'; readonly format: ExportFormatId }
  /** Sent after each render: what the page actually shows (used by tests). */
  | {
      readonly type: 'rendered';
      readonly pages: number;
      readonly mapped: number;
      readonly fontReady: boolean;
      /** The version marked in the bar, or null when the bar offers none. */
      readonly version: string | null;
    };

/** State saved by the webview so the preview can be restored after a restart. */
export interface PreviewState {
  readonly uri: string;
}
