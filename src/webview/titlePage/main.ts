/**
 * The form of the title page: shows what the script has, asks the extension to draw the page while
 * the writer types, and hands it what changed when they click Apply. It writes nothing itself.
 */

import { TITLE_FIELDS, type TitleField, type TitlePageChanges, type TitlePageForm } from '../../core/editing/titlePageForm';
import type { FontFamily } from '../../core/export/pdf/fontFaces';
import type { FontSpec } from '../../core/fonts';
import { applyGeometry, applyTheme, placeItems, shrinkFontLines } from '../pages';
import { renderPages } from '../render';
import { familyNamed, FIRST_SIZE, hasStyle, nameMatches, readableInItself, sizeTyped, styleFor } from './fonts';
import { MORE_FIELDS, PAGE_FIELDS } from './form';
import type { FromTitlePage, ToTitlePage } from './protocol';

declare function acquireVsCodeApi(): { postMessage(message: FromTitlePage): void };

const vscode = acquireVsCodeApi();
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const areas = Object.fromEntries(TITLE_FIELDS.map((f) => [f, byId<HTMLTextAreaElement>(f)])) as Record<TitleField, HTMLTextAreaElement>;
const more = byId<HTMLDetailsElement>('more');
const everyPage = byId<HTMLDetailsElement>('every-page');
const fontInput = byId<HTMLInputElement>('font');
const popup = byId('font-popup');
const list = byId('font-list');
const sizeInput = byId<HTMLInputElement>('size');
const styleButtons = { bold: byId<HTMLButtonElement>('bold'), italic: byId<HTMLButtonElement>('italic') };
const fontNote = byId('font-note');
const problem = byId('problem');
const others = byId('others');
const pagePane = byId('page');
const pages = byId('pages');

/** The title page of the script, which what is typed is compared with. */
let base: TitlePageForm | null = null;
let fonts: readonly FontFamily[] | null = null;
let today = '';
/** The font shown: no family is Courier, as the rest of the page. */
let family: string | null = null;
let style = { bold: false, italic: false };
/** The writer changed the font: until then, that of the script is left as it is. */
let fontTouched = false;
let paper = { width: 51, height: 66 };

const NO_FONT = fontInput.dataset['none'] ?? '';
const words = (el: HTMLElement, name: string, value = ''): string => (el.dataset[name] ?? '').replace('{0}', value);

// ---------------------------------------------------------------------------
// What changed

/** The font chosen; undefined when its size is not one. */
function fontChosen(): FontSpec | null | undefined {
  if (family === null) return null;
  const size = sizeTyped(sizeInput.value);
  return size === null ? undefined : { family, size, ...style };
}

function changes(): TitlePageChanges {
  const fields: Partial<Record<TitleField, string>> = {};
  for (const f of TITLE_FIELDS) if (base && areas[f].value !== base.fields[f]) fields[f] = areas[f].value;
  const font = fontTouched ? fontChosen() : undefined;
  return font === undefined ? { fields } : { fields, font };
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Asks for the page with what is typed, once the writer pauses. */
function changed(): void {
  clearTimeout(timer);
  timer = setTimeout(() => vscode.postMessage({ type: 'change', changes: changes() }), 120);
}

function apply(): void {
  if (fontTouched && fontChosen() === undefined) {
    showFont();
    sizeInput.focus();
    return;
  }
  clearTimeout(timer);
  vscode.postMessage({ type: 'apply', changes: changes() });
}

// ---------------------------------------------------------------------------
// The fields

/** A field is as high as its lines. */
function grow(area: HTMLTextAreaElement): void {
  area.style.height = 'auto';
  if (area.scrollHeight) area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
}
const growAll = (): void => TITLE_FIELDS.forEach((f) => grow(areas[f]));

/** The script's title page, in the form: a field the writer changed keeps what they typed. */
function showForm(form: TitlePageForm): void {
  const first = base === null;
  for (const f of TITLE_FIELDS) if (first || areas[f].value === base!.fields[f]) areas[f].value = form.fields[f];
  base = form;
  if (!fontTouched) {
    family = form.font?.family ?? null;
    style = { bold: form.font?.bold ?? false, italic: form.font?.italic ?? false };
    sizeInput.value = form.font ? String(form.font.size) : '';
  }
  others.hidden = form.others.length === 0;
  others.textContent = words(others, 'text', form.others.join(', '));
  if (first) {
    more.open = MORE_FIELDS.some((f) => form.fields[f] !== '');
    everyPage.open = PAGE_FIELDS.some((f) => form.fields[f] !== '');
    areas.title.focus();
  }
  growAll();
  showFont();
}

for (const f of TITLE_FIELDS) {
  areas[f].addEventListener('input', () => {
    grow(areas[f]);
    changed();
  });
}
for (const group of [more, everyPage]) group.addEventListener('toggle', growAll);
// What is printed on every page is one line.
for (const f of PAGE_FIELDS) {
  areas[f].addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) event.preventDefault();
  });
}
byId('today').addEventListener('click', () => {
  areas.draftDate.value = today;
  grow(areas.draftDate);
  changed();
});

// ---------------------------------------------------------------------------
// The font

/** Shows the font chosen, the styles it comes in, and what there is to say about it. */
function showFont(): void {
  if (popup.hidden) fontInput.value = family ?? NO_FONT;
  const known = family === null ? undefined : familyNamed(fonts ?? [], family);
  sizeInput.disabled = family === null;
  for (const name of ['bold', 'italic'] as const) {
    const button = styleButtons[name];
    const other = { ...style, [name]: !style[name] };
    const possible = family !== null && (style[name] || hasStyle(known, other.bold, other.italic));
    button.setAttribute('aria-pressed', String(style[name]));
    button.disabled = !possible;
    button.title = (button.getAttribute('aria-label') ?? '') + (family !== null && !possible ? `. ${words(button, 'none')}` : '');
  }
  const badSize = family !== null && sizeTyped(sizeInput.value) === null;
  sizeInput.setAttribute('aria-invalid', String(badSize));
  let note = '';
  if (badSize) note = words(fontNote, 'size');
  else if (!fontTouched && base?.unreadFont) note = words(fontNote, 'unread', base.unreadFont);
  else if (family !== null && fonts && !known) note = words(fontNote, 'missing', family);
  else if (family !== null && known && !known.usable) note = words(fontNote, 'grey', family);
  else if (!fonts) note = words(fontNote, 'searching');
  if (fontNote.textContent !== note) fontNote.textContent = note;
}

function fontChanged(): void {
  fontTouched = true;
  showFont();
  changed();
}

/** The options of the list: no font first, then every family. */
let options: HTMLElement[] = [];
let active: HTMLElement | null = null;

/** A name is written in its own letters when it comes into view: a computer may have hundreds of fonts. */
const inOwnLetters = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      el.style.fontFamily = `"${el.dataset['family'] ?? ''}", system-ui, sans-serif`;
      inOwnLetters.unobserve(el);
    }
  },
  { root: popup, rootMargin: '100px' },
);

function showFonts(found: readonly FontFamily[]): void {
  fonts = found;
  inOwnLetters.disconnect();
  const option = (text: string, name: string | null, usable: boolean): HTMLElement => {
    const li = document.createElement('li');
    li.id = `font-${options.length}`;
    li.setAttribute('role', 'option');
    li.textContent = text;
    if (name !== null) li.dataset['family'] = name;
    if (!usable) li.setAttribute('aria-disabled', 'true');
    if (name !== null && readableInItself(name)) inOwnLetters.observe(li);
    options.push(li);
    return li;
  };
  options = [];
  option(NO_FONT, null, true);
  for (const f of found) option(f.family, f.family, f.usable);
  list.replaceChildren(...options);
  byId('font-grey').hidden = found.every((f) => f.usable);
  if (!popup.hidden) filter(fontInput.value);
  showFont();
}

const canChoose = (el: HTMLElement): boolean => !el.hidden && el.getAttribute('aria-disabled') !== 'true';
const isChosen = (el: HTMLElement): boolean => {
  const name = el.dataset['family'];
  return name === undefined ? family === null : family !== null && familyNamed(fonts ?? [], family)?.family === name;
};

function setActive(el: HTMLElement | null): void {
  active?.classList.remove('active');
  active = el;
  if (el) {
    el.classList.add('active');
    el.scrollIntoView({ block: 'nearest' });
    fontInput.setAttribute('aria-activedescendant', el.id);
  } else fontInput.removeAttribute('aria-activedescendant');
}

/** Only the names that hold what is typed. */
function filter(typed: string): void {
  let shown = 0;
  for (const el of options) {
    el.hidden = !nameMatches(el.textContent ?? '', typed);
    if (!el.hidden) shown++;
  }
  byId('font-none').hidden = shown > 0 || !fonts;
  setActive(typed.trim() ? (options.find(canChoose) ?? null) : (options.find((el) => isChosen(el)) ?? null));
}

function openFonts(): void {
  if (!popup.hidden) return;
  popup.hidden = false;
  fontInput.setAttribute('aria-expanded', 'true');
  for (const el of options) el.setAttribute('aria-selected', String(isChosen(el)));
  filter('');
  active?.scrollIntoView({ block: 'center' });
}

function closeFonts(): void {
  popup.hidden = true;
  fontInput.setAttribute('aria-expanded', 'false');
  setActive(null);
  showFont();
}

function choose(el: HTMLElement): void {
  const name = el.dataset['family'] ?? null;
  const font = name === null ? undefined : familyNamed(fonts ?? [], name);
  if (font) {
    style = styleFor(font, style.bold, style.italic);
    if (family === null && !sizeInput.value) sizeInput.value = String(FIRST_SIZE);
  }
  const same = isChosen(el);
  family = name;
  closeFonts();
  fontInput.select();
  if (!same || base?.unreadFont) fontChanged();
}

fontInput.addEventListener('focus', () => fontInput.select());
fontInput.addEventListener('click', openFonts);
fontInput.addEventListener('input', () => {
  openFonts();
  filter(fontInput.value);
});
fontInput.addEventListener('keydown', (event) => {
  const move = (from: number, step: number): void => {
    for (let i = from; i >= 0 && i < options.length; i += step) {
      if (!canChoose(options[i]!)) continue;
      setActive(options[i]!);
      return;
    }
  };
  const at = active ? options.indexOf(active) : -1;
  const down = event.key === 'ArrowDown';
  if (down || event.key === 'ArrowUp') {
    if (popup.hidden) openFonts();
    else move(at + (down ? 1 : -1), down ? 1 : -1);
  } else if (popup.hidden) return;
  else if (event.key === 'Tab') {
    // Going on to the size keeps the name found, as in a word processor.
    if (active && !isChosen(active)) choose(active);
    return;
  }
  else if (event.key === 'PageDown') move(Math.min(at + 8, options.length - 1), 1);
  else if (event.key === 'PageUp') move(Math.max(at - 8, 0), -1);
  else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
    if (active) choose(active);
  } else if (event.key === 'Escape') {
    closeFonts();
    fontInput.select();
  } else return;
  event.preventDefault();
});
fontInput.addEventListener('blur', () => {
  if (popup.hidden) return;
  // The name typed in full is a choice; anything else leaves the font as it was.
  const typed = options.find((el) => canChoose(el) && el.textContent?.toLowerCase() === fontInput.value.trim().toLowerCase());
  if (typed && !isChosen(typed)) choose(typed);
  else closeFonts();
});
// The list never takes the focus: the input would lose it, and the list close before the click.
popup.addEventListener('mousedown', (event) => event.preventDefault());
list.addEventListener('click', (event) => {
  const el = (event.target as HTMLElement | null)?.closest<HTMLElement>('[role="option"]');
  if (el && canChoose(el)) choose(el);
});
byId('font-open').addEventListener('mousedown', (event) => {
  event.preventDefault();
  if (!popup.hidden) closeFonts();
  else {
    fontInput.focus();
    openFonts();
  }
});

sizeInput.addEventListener('input', fontChanged);
for (const name of ['bold', 'italic'] as const) {
  styleButtons[name].addEventListener('click', () => {
    style = { ...style, [name]: !style[name] };
    fontChanged();
  });
}

// ---------------------------------------------------------------------------
// The page beside the form

/** The whole page in view beside the form; as wide as the form when it is under it. */
function fit(): void {
  const beside = getComputedStyle(pagePane).position === 'sticky';
  const room = getComputedStyle(pagePane);
  const width = (pagePane.clientWidth - parseFloat(room.paddingLeft) - parseFloat(room.paddingRight)) / paper.width;
  const height = (window.innerHeight - 40) / paper.height;
  pages.style.fontSize = `${Math.max(4, Math.min(16, width, beside ? height : Infinity))}px`;
  shrinkFontLines(pages);
}
window.addEventListener('resize', () => {
  growAll();
  fit();
});

/** Beside the fields of the title page, the title page; beside those of every page, a page of the script. */
byId('form').addEventListener('focusin', (event) => {
  const field = (event.target as HTMLElement).closest('.field');
  if (!field) return;
  const ofScript = everyPage.contains(field);
  if (pages.classList.contains('of-script') === ofScript) return;
  pages.classList.toggle('of-script', ofScript);
  shrinkFontLines(pages);
  report();
});

function showPage(msg: Extract<ToTitlePage, { type: 'page' }>): void {
  paper = applyGeometry(msg.layout.geometry);
  applyTheme(msg.theme);
  pages.innerHTML = renderPages(msg.layout, msg.texts);
  placeItems(pages);
  fit();
  const text = msg.problem ? words(problem, 'text') : '';
  if (problem.textContent !== text) problem.textContent = text;
  void document.fonts.ready.then(() => shrinkFontLines(pages));
}

// ---------------------------------------------------------------------------

byId('cancel').addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));
byId('apply').addEventListener('click', apply);
byId('form').addEventListener('submit', (event) => event.preventDefault());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    if (!popup.hidden) closeFonts();
    apply();
  }
});

window.addEventListener('message', (event: MessageEvent<ToTitlePage>) => {
  const msg = event.data;
  if (msg.type === 'form') {
    today = msg.today;
    areas.header.placeholder = msg.emptyHeader;
    showForm(msg.form);
    // The page sent with the form is that of the script; with fields already changed, ask for theirs.
    if (fontTouched || Object.keys(changes().fields ?? {}).length) changed();
  } else if (msg.type === 'fonts') showFonts(msg.fonts);
  else showPage(msg);
  report();
});

function report(): void {
  const font = fontChosen();
  const page = pages.classList.contains('of-script') ? 'body' : 'title';
  vscode.postMessage({
    type: 'shown',
    fields: Object.fromEntries(TITLE_FIELDS.map((f) => [f, areas[f].value])) as Record<TitleField, string>,
    font: font ? [font.family, font.size, font.bold ? 'bold' : '', font.italic ? 'italic' : ''].filter(Boolean).join(' ') : '',
    fonts: Math.max(0, options.length - 1),
    greyFonts: options.filter((el) => el.getAttribute('aria-disabled') === 'true').length,
    rows: Array.from(pages.querySelectorAll('.page-title .row')).filter((r) => r.textContent).length,
    page,
    around: Array.from(pages.querySelectorAll(`.page-${page} :is(.around, .wm)`)).map((el) => el.textContent ?? ''),
    problem: problem.textContent !== '',
  });
}

vscode.postMessage({ type: 'ready' });
