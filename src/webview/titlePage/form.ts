/**
 * The form of the title page, as HTML (pure: the extension puts it in the page, in the language
 * of the interface; main.ts makes it work). The words shown later are kept in data attributes.
 */

import { TITLE_FIELDS, type TitleField } from '../../core/editing/titlePageForm';
import { FONT_SIZE_RANGE } from '../../core/fonts';
import { PAGE_TEXT_KEYS } from '../../core/pageTexts';
import { escapeHtml } from '../render';

export interface TitlePageTexts {
  readonly heading: string;
  /** One line under the heading: the name of the script, and how the form works. */
  readonly about: string;
  readonly fields: Readonly<Record<TitleField, string>>;
  /** An example in the empty fields that need one. */
  readonly examples: Readonly<Partial<Record<TitleField, string>>>;
  readonly more: string;
  /** The fields of what is printed on every page, and what they say of the words in braces. */
  readonly everyPage: string;
  readonly places: string;
  readonly font: string;
  /** The choice of no font: the title in Courier, as the rest. */
  readonly noFont: string;
  readonly showFonts: string;
  readonly size: string;
  readonly bold: string;
  readonly italic: string;
  /** Said by a style the font does not come in. */
  readonly noStyle: string;
  readonly badSize: string;
  readonly noMatch: string;
  readonly greyFonts: string;
  readonly searching: string;
  /** These three hold the name of the font as {0}. */
  readonly greyFont: string;
  readonly missingFont: string;
  readonly unreadFont: string;
  readonly today: string;
  /** Holds the keys the form leaves alone as {0}. */
  readonly others: string;
  readonly problem: string;
  readonly cancel: string;
  readonly apply: string;
  readonly page: string;
}

/** Fields that few scripts have: folded until one of them is filled. */
export const MORE_FIELDS: readonly TitleField[] = ['copyright', 'revision', 'notes'];
/** What is printed on every page of the script: folded too, and on one line each. */
export const PAGE_FIELDS: readonly TitleField[] = PAGE_TEXT_KEYS;

export function titlePageForm(texts: TitlePageTexts): string {
  const t = escapeHtml;
  const field = (f: TitleField): string => {
    const example = texts.examples[f];
    const area = `<textarea id="${f}" rows="1" spellcheck="false"${example ? ` placeholder="${t(example)}"` : ''}></textarea>`;
    const today = `<button type="button" id="today">${t(texts.today)}</button>`;
    return `<div class="field"><label for="${f}">${t(texts.fields[f])}</label>${f === 'draftDate' ? `<div class="with-button">${area}${today}</div>` : area}</div>`;
  };
  const style = (id: string, letter: string, name: string): string =>
    `<button type="button" id="${id}" class="style" aria-pressed="false" aria-label="${t(name)}" title="${t(name)}" data-none="${t(texts.noStyle)}">${letter}</button>`;
  const font = `<div class="field" id="font-field" role="group" aria-labelledby="font-label">
<span class="label" id="font-label">${t(texts.font)}</span>
<div class="font-row">
<div class="combo"><input type="text" id="font" role="combobox" aria-labelledby="font-label" aria-autocomplete="list" aria-expanded="false" aria-controls="font-list" aria-describedby="font-note" autocomplete="off" spellcheck="false" data-none="${t(texts.noFont)}">
<button type="button" id="font-open" tabindex="-1" aria-hidden="true" title="${t(texts.showFonts)}"></button>
<div id="font-popup" hidden><ul id="font-list" role="listbox" aria-labelledby="font-label"></ul><p id="font-none" hidden>${t(texts.noMatch)}</p><p id="font-grey" hidden>${t(texts.greyFonts)}</p></div></div>
<input type="number" id="size" min="${FONT_SIZE_RANGE.min}" max="${FONT_SIZE_RANGE.max}" step="1" aria-label="${t(texts.size)}" title="${t(texts.size)}" aria-describedby="font-note">
${style('bold', 'B', texts.bold)}${style('italic', 'I', texts.italic)}
</div>
<p id="font-note" class="note" role="status" data-searching="${t(texts.searching)}" data-size="${t(texts.badSize)}" data-grey="${t(texts.greyFont)}" data-missing="${t(texts.missingFont)}" data-unread="${t(texts.unreadFont)}"></p>
</div>`;
  const main = TITLE_FIELDS.filter((f) => !MORE_FIELDS.includes(f) && !PAGE_FIELDS.includes(f)).map((f) => (f === 'title' ? `${field(f)}\n${font}` : field(f)));
  return `<main>
<form id="form" aria-labelledby="heading" autocomplete="off">
<h1 id="heading">${t(texts.heading)}</h1>
<p class="about">${t(texts.about)}</p>
${main.join('\n')}
<details id="more"><summary>${t(texts.more)}</summary>
${MORE_FIELDS.map(field).join('\n')}
</details>
<details id="every-page"><summary>${t(texts.everyPage)}</summary>
${PAGE_FIELDS.map(field).join('\n')}
<p class="note">${t(texts.places)}</p>
</details>
<p id="others" class="note" data-text="${t(texts.others)}" hidden></p>
<div id="foot"><p id="problem" role="alert" data-text="${t(texts.problem)}"></p>
<div class="buttons"><button type="button" id="cancel">${t(texts.cancel)}</button><button type="button" id="apply">${t(texts.apply)}</button></div></div>
</form>
<section id="page" aria-label="${t(texts.page)}"><div id="pages"></div></section>
</main>`;
}
