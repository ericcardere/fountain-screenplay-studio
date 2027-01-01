import * as vscode from 'vscode';
import { fillPlaces, hasTranslations, pageTextOf, placesOf, scriptStats, sidesOf, titlePageEdit, type Script, type TitlePageChanges, type TranslationVersion } from '../../core';
import { layoutOptions, lintSettings, pdfHeader, pdfOptions, translationVersion, updateSetting } from '../config';
import type { DocumentCache } from '../documentCache';
import { documentToExport } from './exportCommon';
import { placeValues, printedTexts } from '../pageTexts';
import { exportPdf } from './exportPdf';
import { askTranslationVersion, versionLabel } from './translationVersion';

export const EXPORT_PDF_OPTIONS_COMMAND = 'fountainScreenplayStudio.export.pdfOptions';

type Action = 'export' | 'header' | 'footer' | 'sceneNumbers' | 'notes' | 'watermark' | 'characters' | 'translations';

interface Item extends vscode.QuickPickItem {
  readonly action?: Action;
}

/** What is chosen for this PDF only. */
interface Choices {
  /** That of the script until another is typed here; empty for none. */
  watermark: string | undefined;
  characters: string[];
  /** Bilingual scripts: the version of this PDF (that of the preview until another is chosen here). */
  translations: TranslationVersion;
}

const DOT = String.fromCharCode(0xb7);

/** One question in a list at the top of the window; undefined when the writer closes it. */
function pick<T extends vscode.QuickPickItem>(setup: (qp: vscode.QuickPick<T>) => void): Promise<readonly T[] | undefined> {
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<T>();
    qp.ignoreFocusOut = true;
    setup(qp);
    let answer: readonly T[] | undefined;
    qp.onDidAccept(() => {
      answer = qp.canSelectMany ? qp.selectedItems : qp.activeItems;
      qp.hide();
    });
    qp.onDidHide(() => {
      qp.dispose();
      resolve(answer);
    });
    qp.show();
  });
}

/** Ready-made headers and footers, for what the title page has. */
function readyMade(which: 'header' | 'footer', has: ReadonlySet<string>): string[] {
  if (which === 'footer') return [...['{copyright}', '{draft date}'].filter((p) => has.has(p)), vscode.l10n.t('Confidential'), '{file}'];
  return [
    ...(has.has('{title}') ? ['{title}'] : []),
    ...(has.has('{title}') && has.has('{draft date}') ? [`{title} ${DOT} {draft date}`] : []),
    ...(has.has('{title}') && has.has('{revision}') ? [`{title} ${DOT} {revision}`] : []),
    has.has('{title}') ? `{title} ${DOT} {date}` : '{date}',
  ];
}

/** The header or the footer, among ready-made ones for this script, or typed: what it changes on the title page. */
async function askPageText(which: 'header' | 'footer', script: Script, doc: vscode.TextDocument): Promise<TitlePageChanges | undefined> {
  const values = placeValues(doc);
  const filled = (template: string): string => fillPlaces(template, script, values);
  const has = new Set(placesOf(script).map((p) => p.place));
  const own = pageTextOf(script, which);
  const fromSettings = which === 'header' ? pdfHeader() : '';
  const current = own ?? fromSettings;
  const name = which === 'header' ? vscode.l10n.t('Header') : vscode.l10n.t('Footer');
  type TextItem = vscode.QuickPickItem & { changes: TitlePageChanges };
  const write = (template: string): TitlePageChanges => ({ fields: { [which]: template } });
  const ready: TextItem[] = readyMade(which, has).map((template) => ({ label: filled(template), description: template === filled(template) ? '' : template, changes: write(template) }));
  const fixed: TextItem[] = [
    // With a header in the settings, a script without one says so; without, there is nothing to say.
    { label: which === 'header' ? vscode.l10n.t('No header') : vscode.l10n.t('No footer'), changes: fromSettings ? { noHeader: true } : write('') },
    ...(fromSettings ? [{ label: filled(fromSettings) || fromSettings, description: vscode.l10n.t('the header of your settings'), changes: write('') }] : []),
  ];
  const places = [...has, '{date}', '{file}'].join(', ');
  const answer = await pick<TextItem>((qp) => {
    qp.title = current ? `${name} ${DOT} ${filled(current) || current}` : name;
    qp.placeholder = vscode.l10n.t('Choose one or type your own. Filled in for you: {0}', places);
    qp.matchOnDescription = true;
    qp.items = [...fixed, ...ready];
    qp.onDidChangeValue((value) => {
      const typed = value.trim();
      const known = typed === '' || ready.some((r) => r.description === typed || r.label === typed);
      qp.items = known ? [...fixed, ...ready] : [{ label: filled(typed) || typed, description: vscode.l10n.t('your own'), changes: write(typed), alwaysShow: true }, ...fixed, ...ready];
    });
  });
  return answer?.[0]?.changes;
}

/** Writes on the title page of the script what the writer chose for every page. */
async function keepOnTitlePage(doc: vscode.TextDocument, script: Script, changes: TitlePageChanges): Promise<void> {
  const { edit, problem } = titlePageEdit(doc.getText(), script, changes);
  if (!edit && !problem) return;
  const written = new vscode.WorkspaceEdit();
  if (edit) written.replace(doc.uri, new vscode.Range(doc.positionAt(edit.start), doc.positionAt(edit.end)), edit.newText);
  if (problem || !(await vscode.workspace.applyEdit(written))) void vscode.window.showErrorMessage(vscode.l10n.t('This could not be written on the title page of the script. Nothing was changed.'));
}

/** The characters whose scenes to print; none for the whole script. */
async function askCharacters(script: Script, chosen: readonly string[]): Promise<string[] | undefined> {
  const stats = scriptStats(script, { layout: layoutOptions(), timesOfDay: lintSettings().config.timesOfDay });
  if (stats.characters.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('Nobody speaks in this script yet.'));
    return undefined;
  }
  type CharacterItem = vscode.QuickPickItem & { name: string };
  const items: CharacterItem[] = stats.characters.map((c) => ({
    label: c.name,
    description: [
      c.speeches === 1 ? vscode.l10n.t('1 speech') : vscode.l10n.t('{0} speeches', c.speeches),
      c.scenes === 1 ? vscode.l10n.t('1 scene') : vscode.l10n.t('{0} scenes', c.scenes),
    ].join(` ${DOT} `),
    name: c.name,
    picked: chosen.includes(c.name),
  }));
  const answer = await pick<CharacterItem>((qp) => {
    qp.title = vscode.l10n.t('Print only the scenes of…');
    qp.placeholder = vscode.l10n.t('Tick one or several characters; none for the whole script.');
    qp.canSelectMany = true;
    qp.items = items;
    qp.selectedItems = items.filter((i) => i.picked);
  });
  return answer?.map((i) => i.name);
}

function formItems(script: Script, doc: vscode.TextDocument, choices: Choices): Item[] {
  const options = pdfOptions();
  const texts = printedTexts(doc, script);
  const none = vscode.l10n.t('none');
  /** The text as printed; its places when the script fills none of them. */
  const described = (which: 'header' | 'footer'): string => {
    const own = pageTextOf(script, which);
    const template = own ?? (which === 'header' ? pdfHeader() : '');
    if (!template) return none;
    if (!texts[which]) return vscode.l10n.t('nothing to print for {0}', template);
    return own === null ? vscode.l10n.t('{0} (from your settings)', texts[which]) : texts[which];
  };
  const watermark = choices.watermark === undefined ? texts.watermark : fillPlaces(choices.watermark, script, placeValues(doc));
  const scenes = script.elements.filter((e) => e.kind === 'sceneHeading').length;
  const what =
    choices.characters.length === 0
      ? vscode.l10n.t('the whole script')
      : vscode.l10n.t('{0} of {1} scenes', sidesOf(script, choices.characters).scenes.length, scenes);
  return [
    { label: `$(file-pdf) ${vscode.l10n.t('Export…')}`, description: what, action: 'export' },
    { label: vscode.l10n.t('In this script (kept on its title page)'), kind: vscode.QuickPickItemKind.Separator },
    { label: vscode.l10n.t('Header'), description: described('header'), detail: vscode.l10n.t('At the top of each page, beside the page number.'), action: 'header' },
    { label: vscode.l10n.t('Footer'), description: described('footer'), detail: vscode.l10n.t('At the bottom of each page.'), action: 'footer' },
    { label: vscode.l10n.t('In every PDF (kept in your settings)'), kind: vscode.QuickPickItemKind.Separator },
    { label: vscode.l10n.t('Scene numbers'), description: options.sceneNumbers ? vscode.l10n.t('printed') : vscode.l10n.t('not printed'), action: 'sceneNumbers' },
    { label: vscode.l10n.t('Notes'), description: options.printNotes ? vscode.l10n.t('printed in grey, for a draft') : vscode.l10n.t('not printed'), action: 'notes' },
    { label: vscode.l10n.t('In this PDF only'), kind: vscode.QuickPickItemKind.Separator },
    {
      label: vscode.l10n.t('Watermark'),
      description: watermark || none,
      detail: vscode.l10n.t('Large and pale across every page: a name, "CONFIDENTIAL"… To keep one in the script: Title Page…'),
      action: 'watermark',
    },
    {
      label: vscode.l10n.t('Scenes'),
      description: choices.characters.length ? vscode.l10n.t('only those of {0}', choices.characters.join(', ')) : vscode.l10n.t('all'),
      detail: vscode.l10n.t('Sides: the scenes of one or several characters, their speeches highlighted.'),
      action: 'characters',
    },
    // Only a script that has translations has versions to choose from.
    ...(hasTranslations(script)
      ? [
          {
            label: vscode.l10n.t('Translations'),
            description: versionLabel(choices.translations),
            detail: vscode.l10n.t('Bilingual script: on the side, without translations, or the translation only.'),
            action: 'translations' as const,
          },
        ]
      : []),
  ];
}

/**
 * "Export to PDF with Options…": a list of what the PDF will hold, each line changed by
 * picking it, then the export. The header and the footer are those of the script: changed
 * here, they are written on its title page. Scene numbers and notes are settings, and stay
 * changed. The watermark and the choice of characters are for this PDF.
 */
export async function exportPdfWithOptions(extensionUri: vscode.Uri, cache: DocumentCache, source?: unknown): Promise<vscode.Uri | undefined> {
  const doc = await documentToExport(source);
  if (!doc) return undefined;
  const choices: Choices = { watermark: undefined, characters: [], translations: translationVersion() };
  let last: Action = 'export';
  for (;;) {
    if (doc.isClosed) return undefined;
    const script = cache.get(doc);
    const items = formItems(script, doc, choices);
    const picked = await pick<Item>((qp) => {
      qp.title = vscode.l10n.t('Export to PDF');
      qp.placeholder = vscode.l10n.t('Pick a line to change it, or Export.');
      qp.matchOnDescription = true;
      qp.items = items;
      const active = items.find((i) => i.action === last);
      if (active) qp.activeItems = [active];
    });
    const action = picked?.[0]?.action;
    if (!action) return undefined;
    last = action;
    switch (action) {
      case 'export':
        return exportPdf(extensionUri, cache, doc.uri, undefined, choices);
      case 'header':
      case 'footer': {
        const changes = await askPageText(action, script, doc);
        if (changes) await keepOnTitlePage(doc, script, changes);
        break;
      }
      case 'sceneNumbers':
        await updateSetting('pdfAndHtml.sceneNumbers', !pdfOptions().sceneNumbers);
        break;
      case 'notes':
        await updateSetting('pdfAndHtml.notes', !pdfOptions().printNotes);
        break;
      case 'watermark': {
        const text = await vscode.window.showInputBox({
          title: vscode.l10n.t('Watermark'),
          prompt: vscode.l10n.t('Printed large and pale across every page of this PDF. Leave empty for none.'),
          value: choices.watermark ?? pageTextOf(script, 'watermark') ?? '',
          ignoreFocusOut: true,
        });
        if (text !== undefined) choices.watermark = text.trim();
        break;
      }
      case 'characters': {
        const names = await askCharacters(script, choices.characters);
        if (names) choices.characters = names;
        break;
      }
      case 'translations': {
        const version = await askTranslationVersion(choices.translations, { placeHolder: vscode.l10n.t('For this file only. The preview keeps its own version.') });
        if (version) choices.translations = version;
        break;
      }
    }
  }
}
