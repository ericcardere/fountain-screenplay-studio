import * as vscode from 'vscode';
import {
  BEAMED_NOTES,
  DEFAULT_FDX_OPTIONS,
  DEFAULT_LINT_CONFIG,
  EIGHTH_NOTE,
  paperOfRegion,
  type CompletionConfig,
  type FadeInOptions,
  type FdxOptions,
  type LayoutOptions,
  type LintConfig,
  type Locale,
  type PaperSize,
  type PdfOptions,
  type SeveritySetting,
  type TranslationVersion,
} from '../core';
import type { ViewSettings } from '../webview/protocol';

export const SECTION = 'fountainScreenplayStudio';

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

/** The paper used until the writer chooses one; see rememberAutomaticPaper. */
let regionalPaper: PaperSize = 'a4';
const REGIONAL_PAPER_KEY = 'regionalPaper';

/** The language of the system, with its region ("en-us"), as VS Code tells it to extensions. */
function systemLocale(): string | undefined {
  try {
    const nls = JSON.parse(process.env['VSCODE_NLS_CONFIG'] ?? '{}') as { osLocale?: unknown };
    return typeof nls.osLocale === 'string' ? nls.osLocale : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Finds the paper of the region where the computer is set, the first time only. It is then
 * remembered, so that the pages of a script do not change when the writer travels.
 */
export function rememberAutomaticPaper(state: vscode.Memento): void {
  const known = state.get<unknown>(REGIONAL_PAPER_KEY);
  if (known === 'a4' || known === 'letter') {
    regionalPaper = known;
    return;
  }
  regionalPaper = paperOfRegion(systemLocale(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  void state.update(REGIONAL_PAPER_KEY, regionalPaper);
}

export const automaticPaper = (): PaperSize => regionalPaper;

/** The setting "Page: Size" as the writer left it. */
export function paperSetting(): PaperSize | 'auto' {
  const v = cfg().get<string>('page.size');
  return v === 'letter' || v === 'a4' ? v : 'auto';
}

function paper(): PaperSize {
  const v = paperSetting();
  return v === 'auto' ? regionalPaper : v;
}

/** `translations`: another version than the one of the settings (an export that was asked for it). */
export function layoutOptions(translations: TranslationVersion = translationVersion()): LayoutOptions {
  const c = cfg();
  return {
    paper: paper(),
    moreLabel: c.get<string>('page.moreLabel') || '(MORE)',
    continuedLabel: c.get<string>('page.continuedLabel') || "(CONT'D)",
    boldSceneHeadings: c.get<boolean>('page.boldSceneHeadings', true),
    translations,
    lyricsSymbol: lyricsSymbol(),
  };
}

/** The symbol printed before each line of lyrics (setting "Page: Lyrics Symbol"), or nothing. */
function lyricsSymbol(): string {
  const v = cfg().get<string>('page.lyricsSymbol');
  return v === 'none' ? '' : v === 'eighthNote' ? EIGHTH_NOTE : BEAMED_NOTES;
}

/**
 * Bilingual scripts: the version shown (setting "Page: Translations"), for the preview and the
 * page marks. An export asks for its own (see runExport), and offers this one first.
 */
export function translationVersion(): TranslationVersion {
  const v = cfg().get<string>('page.translations');
  return v === 'none' || v === 'only' ? v : 'side';
}

export function viewSettings(): ViewSettings {
  const c = cfg();
  const theme = c.get<string>('preview.theme');
  return {
    showNotes: c.get<boolean>('preview.showNotes', true),
    showSynopses: c.get<boolean>('preview.showSynopses', true),
    showSections: c.get<boolean>('preview.showSections', true),
    showSceneNumbers: c.get<boolean>('preview.showSceneNumbers', true),
    theme: theme === 'dark' || theme === 'auto' ? theme : 'paper',
    scrollSync: c.get<boolean>('preview.scrollSync', true),
  };
}

const SEVERITIES = new Set(['off', 'info', 'warning', 'error']);

/** A list the writer set in the settings (user, workspace or folder, for any language), or undefined. */
function customList(key: string): readonly string[] | undefined {
  const c = cfg();
  const i = c.inspect<unknown>(key);
  const set = [i?.globalValue, i?.workspaceValue, i?.workspaceFolderValue, i?.globalLanguageValue, i?.workspaceLanguageValue, i?.workspaceFolderLanguageValue].some(
    (v) => v !== undefined,
  );
  const v = c.get<unknown>(key);
  return set && Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;
}

export function lintSettings(): { enabled: boolean; config: LintConfig } {
  const c = cfg();
  const raw = c.get<Record<string, unknown>>('checks.rules') ?? {};
  const rules: Record<string, SeveritySetting> = {};
  for (const [id, value] of Object.entries(raw)) if (typeof value === 'string' && SEVERITIES.has(value)) rules[id] = value as SeveritySetting;
  // The default lists come from the code, not from the default value VS Code registered: after
  // an update without a full reload, VS Code can keep the previous version's default.
  const list = (key: string, fallback: readonly string[]): readonly string[] => customList(key) ?? fallback;
  return {
    enabled: c.get<boolean>('checks.enabled', true),
    config: {
      rules,
      timesOfDay: list('checks.timesOfDay', DEFAULT_LINT_CONFIG.timesOfDay),
      characterExtensions: list('checks.characterExtensions', DEFAULT_LINT_CONFIG.characterExtensions),
      transitions: list('checks.transitions', DEFAULT_LINT_CONFIG.transitions),
    },
  };
}

/**
 * Lists for suggestions: the writer's own lists when they changed the settings;
 * otherwise nothing, so that suggestions follow the interface language.
 */
export function suggestionLists(): CompletionConfig {
  const timesOfDay = customList('checks.timesOfDay');
  const characterExtensions = customList('checks.characterExtensions');
  return { ...(timesOfDay ? { timesOfDay } : {}), ...(characterExtensions ? { characterExtensions } : {}) };
}

/** Language of diagnostics: French when VS Code runs in French, English otherwise. */
export function locale(): Locale {
  return vscode.env.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * What a translated speech becomes in a Final Draft or Fade In file: the version chosen for the
 * file, and, when that is the translations on the side, the form the file gives them
 * (setting "Final Draft: Translations": a dual dialogue, or underneath).
 */
function translationsAs(version: TranslationVersion): FdxOptions['translationsAs'] {
  return version === 'side' ? choice(cfg().get('finalDraft.translations'), ['dual', 'under'], 'dual') : version;
}

export function fdxOptions(version: TranslationVersion = translationVersion()): FdxOptions {
  const c = cfg();
  const d = DEFAULT_FDX_OPTIONS;
  return {
    ...layoutOptions(version),
    sections: choice(c.get('finalDraft.sections'), ['note', 'summary', 'omit'], d.sections),
    synopses: choice(c.get('finalDraft.synopses'), ['summary', 'note', 'omit'], d.synopses),
    notes: choice(c.get('finalDraft.notes'), ['note', 'omit'], d.notes),
    boneyard: choice(c.get('finalDraft.hiddenText'), ['omit', 'note'], d.boneyard),
    lyrics: choice(c.get('finalDraft.lyrics'), ['dialogue', 'action'], d.lyrics),
    translationsAs: translationsAs(version),
  };
}

/** The Fade In export makes the same choices as the Final Draft one: both hold the same kinds of things. */
export function fadeInOptions(version: TranslationVersion = translationVersion()): FadeInOptions {
  return fdxOptions(version);
}

export function pdfOptions(version: TranslationVersion = translationVersion()): PdfOptions {
  const c = cfg();
  return { ...layoutOptions(version), sceneNumbers: c.get<boolean>('pdfAndHtml.sceneNumbers', true), printNotes: c.get<boolean>('pdfAndHtml.notes', false) };
}

/** The header of the PDF as the writer set it, with its places ("{title} · {draft date}"). */
export function pdfHeader(): string {
  return (cfg().get<string>('pdfAndHtml.header') ?? '').trim();
}

/**
 * Writes a setting where the writer already has it (this folder or this workspace), else for
 * every script. False when it could not be written because this window does not know the
 * setting: the writer is then told to reload the window.
 *
 * A window that was open while the extension was updated runs the new code, but keeps the list
 * of settings of the version it started with until it is reloaded. A setting that is new since
 * then cannot be written ("not a registered configuration"), and has no default value there.
 */
export async function updateSetting(key: string, value: unknown): Promise<boolean> {
  const c = cfg();
  const i = c.inspect<unknown>(key);
  const target =
    i?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder : i?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  try {
    await c.update(key, value, target);
    return true;
  } catch (e) {
    if (i?.defaultValue !== undefined) throw e;
    const reload = vscode.l10n.t('Reload Window');
    void vscode.window
      .showWarningMessage(
        vscode.l10n.t('Fountain Screenplay Studio was updated, and this window does not know its new settings yet. Reload the window, then choose again.'),
        reload,
      )
      .then((picked) => (picked === reload ? vscode.commands.executeCommand('workbench.action.reloadWindow') : undefined));
    return false;
  }
}

export function editorSettings(): { smartEnter: boolean; completion: boolean; pageBreaks: boolean } {
  const c = cfg();
  return { smartEnter: c.get<boolean>('editor.smartEnter', true), completion: c.get<boolean>('editor.completion', true), pageBreaks: c.get<boolean>('editor.pageBreaks', true) };
}

/** The formatter rules turned on or off by the writer (the others follow their default). */
export function formatterRules(): Record<string, boolean> {
  const rules = cfg().get<Record<string, unknown>>('formatScript.rules') ?? {};
  return Object.fromEntries(Object.entries(rules).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'));
}
