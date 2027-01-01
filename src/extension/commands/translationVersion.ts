import * as vscode from 'vscode';
import { hasTranslations, type Script, type TranslationVersion } from '../../core';
import { translationVersion, updateSetting } from '../config';

export const CHOOSE_TRANSLATION_VERSION_COMMAND = 'fountainScreenplayStudio.translations.choose';

/** The versions of a bilingual script, in the order they are offered. */
export const TRANSLATION_VERSIONS: readonly TranslationVersion[] = ['side', 'none', 'only'];

export function isTranslationVersion(value: unknown): value is TranslationVersion {
  return TRANSLATION_VERSIONS.some((v) => v === value);
}

export function versionLabel(version: TranslationVersion): string {
  return version === 'side' ? vscode.l10n.t('Translations on the side') : version === 'only' ? vscode.l10n.t('Translation only') : vscode.l10n.t('Without translations');
}

export function versionDetail(version: TranslationVersion): string {
  return version === 'side'
    ? vscode.l10n.t('Each speech on the left, its translation on the right in italics.')
    : version === 'only'
      ? vscode.l10n.t('The translation in place of the lines it translates, in italics.')
      : vscode.l10n.t('The script as it is spoken.');
}

interface VersionQuestion {
  readonly placeHolder: string;
  /** The versions in the order offered; the usual one unless told otherwise. */
  readonly order?: readonly TranslationVersion[];
  /** Said beside the current version. */
  readonly mark?: string;
}

/** Asks for a version; `current` is marked. Undefined when the writer closes the list. */
export async function askTranslationVersion(current: TranslationVersion, question: VersionQuestion): Promise<TranslationVersion | undefined> {
  const mark = question.mark ?? vscode.l10n.t('current version');
  const picked = await vscode.window.showQuickPick(
    (question.order ?? TRANSLATION_VERSIONS).map((v) => ({ label: versionLabel(v), description: v === current ? mark : '', detail: versionDetail(v), version: v })),
    { title: vscode.l10n.t('Bilingual script: which version?'), placeHolder: question.placeHolder },
  );
  return picked?.version;
}

/**
 * Asks which version an export writes: the one of the preview first, so that Enter keeps it.
 * The answer is for this file; the preview and the settings do not change.
 */
export function askExportVersion(): Promise<TranslationVersion | undefined> {
  const current = translationVersion();
  return askTranslationVersion(current, {
    placeHolder: vscode.l10n.t('For this file only. The preview keeps its own version.'),
    order: [current, ...TRANSLATION_VERSIONS.filter((v) => v !== current)],
    mark: vscode.l10n.t('as in the preview'),
  });
}

/**
 * Chooses the version of a bilingual script that the preview and the page marks show (setting
 * "Page: Translations"), without opening the settings. An export offers it first.
 * Given a version (tests, key bindings), it sets it without asking. Undefined when nothing
 * was chosen, or when the setting could not be written.
 */
export async function chooseTranslationVersion(version?: unknown): Promise<TranslationVersion | undefined> {
  const chosen = isTranslationVersion(version)
    ? version
    : await askTranslationVersion(translationVersion(), { placeHolder: vscode.l10n.t('The preview and the page marks follow it. An export asks which version to write.') });
  if (chosen && !(await updateSetting('page.translations', chosen))) return undefined;
  return chosen;
}

/**
 * Added to the name offered for an exported file, so that one version of a bilingual
 * script does not overwrite another: " - bilingual", " - translation", and nothing for the
 * script without translations or for a script that has none.
 */
export function versionSuffix(script: Script, version: TranslationVersion): string {
  if (version === 'none' || !hasTranslations(script)) return '';
  return ` - ${version === 'side' ? vscode.l10n.t('bilingual') : vscode.l10n.t('translation')}`;
}
