/**
 * The page of the Syntax Reminder (pure, unit-tested): headings that open, and under each the
 * things to write with an example, after a note when only this extension reads them. There is nothing to run in it: no script.
 */
import { exampleRuns, SYNTAX_REMINDER } from '../core';
import { escapeHtml } from './render';

/** An example in the colours of the editor. A line of two spaces is shown as two marks, or nobody would see it. */
function exampleHtml(example: string): string {
  const visible = (text: string): string => text.replace(/^ {2}$/gm, '\u2423\u2423');
  return exampleRuns(example)
    .map((r) => {
      const classes = [...(r.colour ? [`c-${r.colour}`] : []), ...r.styles.map((s) => `s-${s}`)].join(' ');
      const text = escapeHtml(visible(r.text));
      return classes ? `<span class="${classes}">${text}</span>` : text;
    })
    .join('');
}

/** French punctuation never starts a line: the spaces around it do not break. */
const unbroken = (text: string): string => text.replace(/ (?=[:;!?»])/g, '\u00a0').replace(/« /g, '«\u00a0');

export interface ReminderPage {
  readonly language: 'en' | 'fr';
  /** The link shown under the translations: its address (a command) and its words. */
  readonly bilingualExample: { readonly href: string; readonly text: string };
}

export function reminderHtml(page: ReminderPage): string {
  const l = page.language;
  return SYNTAX_REMINDER.map((group) => {
    const note = group.note ? `<p>${escapeHtml(unbroken(group.note[l]))}</p>` : '';
    const entries = group.entries.map((e) => `<dt>${escapeHtml(unbroken(e.what[l]))}</dt><dd><pre>${exampleHtml(e.example[l])}</pre></dd>`).join('');
    const link = group.id === 'translation' ? `<p><a href="${escapeHtml(page.bilingualExample.href)}">${escapeHtml(page.bilingualExample.text)}</a></p>` : '';
    return `<details id="${group.id}"><summary>${escapeHtml(group.title[l])}</summary>${note}<dl>${entries}</dl>${link}</details>`;
  }).join('\n');
}
