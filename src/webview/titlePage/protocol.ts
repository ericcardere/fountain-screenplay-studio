/** Messages exchanged between the extension and the form of the title page. */

import type { TitleField, TitlePageChanges, TitlePageForm } from '../../core/editing/titlePageForm';
import type { FontFamily } from '../../core/export/pdf/fontFaces';
import type { LayoutResult } from '../../core/layout/types';
import type { PageTexts } from '../../core/pageTexts';
import type { ViewSettings } from '../protocol';

export type ToTitlePage =
  /** The title page as the script has it: when the form opens, and when the script changes meanwhile. */
  | {
      readonly type: 'form';
      readonly form: TitlePageForm;
      readonly today: string;
      /** Shown in the field of the header while it is empty: an example, or what prints then. */
      readonly emptyHeader: string;
    }
  /** The fonts of this computer, once found. */
  | { readonly type: 'fonts'; readonly fonts: readonly FontFamily[] }
  /**
   * The title page as it would print with what is typed, then a page of the script, for what is
   * printed on every page: the second one, where the header starts, when there is one.
   */
  | {
      readonly type: 'page';
      readonly layout: LayoutResult;
      readonly texts: PageTexts;
      readonly theme: ViewSettings['theme'];
      /** What is typed cannot be written in the script: the page is the last one that could. */
      readonly problem: boolean;
    };

export type FromTitlePage =
  | { readonly type: 'ready' }
  | { readonly type: 'change'; readonly changes: TitlePageChanges }
  | { readonly type: 'apply'; readonly changes: TitlePageChanges }
  | { readonly type: 'cancel' }
  /** Sent after each message received: what the form actually shows (used by tests). */
  | {
      readonly type: 'shown';
      readonly fields: Readonly<Record<TitleField, string>>;
      readonly font: string;
      readonly fonts: number;
      readonly greyFonts: number;
      /** Rows with words on the title page. */
      readonly rows: number;
      /** The page in view, and what stands around the script on it. */
      readonly page: 'title' | 'body';
      readonly around: readonly string[];
      readonly problem: boolean;
    };
