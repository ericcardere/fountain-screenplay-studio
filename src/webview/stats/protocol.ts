/** Messages exchanged between the extension and the statistics webview. */

import type { ScriptStats } from '../../core/query/stats';

export type Locale = 'en' | 'fr';

export type ToStats =
  | { readonly type: 'stats'; readonly stats: ScriptStats; readonly title: string; readonly locale: Locale }
  | { readonly type: 'message'; readonly text: string };

export type FromStats =
  | { readonly type: 'ready' }
  /** Show this source line in the editor. */
  | { readonly type: 'reveal'; readonly line: number };

/** How the presence map is shown; kept by the webview between updates. */
export interface MapView {
  readonly order: 'appearance' | 'speeches';
  readonly scale: 'scenes' | 'pages';
  readonly mentions: boolean;
}

export const DEFAULT_MAP_VIEW: MapView = { order: 'appearance', scale: 'scenes', mentions: true };
