import * as vscode from 'vscode';
import { registerCharacterFeatures } from './characters/characters';
import { EXPORT_FADEIN_COMMAND, exportFadeIn } from './commands/exportFadeIn';
import { EXPORT_FDX_COMMAND, exportFdx } from './commands/exportFdx';
import { EXPORT_HTML_COMMAND, exportHtml } from './commands/exportHtml';
import { EXPORT_PDF_COMMAND, exportPdf } from './commands/exportPdf';
import { EXPORT_PDF_OPTIONS_COMMAND, exportPdfWithOptions } from './commands/exportPdfOptions';
import { IMPORT_FADEIN_COMMAND, importFadeIn } from './commands/importFadeIn';
import { IMPORT_FDX_COMMAND, importFdx } from './commands/importFdx';
import { CHOOSE_EXPORT_COMMAND, chooseExport } from './commands/chooseExport';
import { CHOOSE_PAPER_COMMAND, choosePaper } from './commands/choosePaper';
import { CHOOSE_TIDY_COMMAND, chooseTidy } from './commands/chooseTidy';
import { GUIDE_COMMAND, openGuide, REPORT_PROBLEM_COMMAND, reportProblem } from './commands/help';
import { openSettings, SETTINGS_COMMAND } from './commands/openSettings';
import {
  FIRST_STEPS_COMMAND,
  IMPORT_COMMAND,
  importAny,
  NEW_FILE_COMMAND,
  NEW_SCRIPT_COMMAND,
  newScript,
  offerScript,
  OPEN_EXAMPLE_COMMAND,
  openExample,
  openFirstSteps,
} from './commands/startScript';
import { rememberAutomaticPaper } from './config';
import { givenFile, scriptFor, showScript, trackCurrentScript } from './currentScript';
import { DocumentCache } from './documentCache';
import { FountainCompletionProvider } from './editing/completion';
import { SMART_ENTER_COMMAND, smartEnter } from './editing/enter';
import { registerFormatCommands } from './editing/format';
import { registerAddTranslation } from './editing/translate';
import { registerFormatScript } from './editing/formatScript';
import { registerSceneNumberFeatures } from './editing/sceneNumbers';
import { registerHeadingReview } from './editing/headingReview';
import { disableRule, DISABLE_RULE_COMMAND, LintCodeActionProvider } from './lint/codeActions';
import { FIX_OBVIOUS_COMMAND, fixObviousProblems } from './lint/fixObvious';
import { LintManager } from './lint/lintManager';
import { BoldHeadings } from './language/boldHeadings';
import { TranslationMarks } from './language/translationMarks';
import { TranslationStatus } from './language/translationStatus';
import { chooseTranslationVersion, CHOOSE_TRANSLATION_VERSION_COMMAND } from './commands/translationVersion';
import { FountainFoldingRangeProvider } from './language/folding';
import { PageBreaks } from './language/pageBreaks';
import { FountainSemanticTokensProvider, semanticTokensLegend } from './language/semanticTokens';
import { FountainDocumentSymbolProvider } from './language/symbols';
import { PREVIEW_VIEW_TYPE, PreviewManager } from './preview/previewManager';
import { STATS_COMMAND, StatsPanel } from './stats/statsPanel';
import { StatsStatusBar } from './stats/statusBar';
import { TITLE_PAGE_COMMAND, TitlePageForms } from './titlePage/titlePagePanel';
import { ActionsProvider, registerActionsView } from './views/actionsView';
import { HeadingsProvider, registerHeadingsView } from './views/headingsView';
import { ScriptViews } from './views/scriptViews';
import { registerSyntaxView, type SyntaxView } from './views/syntaxView';
import { noticeBetterFountain } from './otherExtension';
import type { PreviewState } from '../webview/protocol';

const FOUNTAIN: vscode.DocumentSelector = { language: 'fountain' };

/** Exposed for integration tests only; not a stable API. */
export interface StudioTestApi {
  readonly preview: PreviewManager;
  readonly lint: LintManager;
  readonly boldHeadings: BoldHeadings;
  readonly translationMarks: TranslationMarks;
  readonly translationStatus: TranslationStatus;
  readonly pageBreaks: PageBreaks;
  readonly stats: StatsPanel;
  readonly titlePages: TitlePageForms;
  readonly statusBar: StatsStatusBar;
  readonly views: ScriptViews;
  readonly headings: HeadingsProvider;
  readonly actions: ActionsProvider;
  readonly syntax: SyntaxView;
  readonly noticeBetterFountain: typeof noticeBetterFountain;
}

export function activate(context: vscode.ExtensionContext): StudioTestApi {
  rememberAutomaticPaper(context.globalState);
  const cache = new DocumentCache();
  const preview = new PreviewManager(context.extensionUri, cache);
  const linter = new LintManager(cache);
  const boldHeadings = new BoldHeadings(cache);
  const translationMarks = new TranslationMarks(cache);
  const translationStatus = new TranslationStatus(cache);
  const pageBreaks = new PageBreaks(cache, FOUNTAIN);
  const stats = new StatsPanel(context.extensionUri, cache);
  const statusBar = new StatsStatusBar(cache);
  const titlePages = new TitlePageForms(context.extensionUri, cache);
  context.subscriptions.push(trackCurrentScript([preview, stats, titlePages]));
  const views = new ScriptViews(cache, context.globalState);
  const headings = new HeadingsProvider(views.model, cache, context.globalState);
  const actions = new ActionsProvider(views.model);
  const syntax = registerSyntaxView(context.extensionUri);

  const openPreview = async (column: vscode.ViewColumn, source?: unknown): Promise<void> => {
    const doc = await scriptFor(source);
    if (!doc) {
      void offerScript(vscode.l10n.t('Open a Fountain file to see its preview.'));
      return;
    }
    // Asked from another page, such as the first steps, which may hide the script: show both.
    if (!givenFile(source) && !vscode.window.activeTextEditor && column === vscode.ViewColumn.Beside) await showScript(doc);
    preview.show(doc, column);
  };

  context.subscriptions.push(
    preview,
    linter,
    boldHeadings,
    translationMarks,
    translationStatus,
    pageBreaks,
    stats,
    titlePages,
    statusBar,
    views,
    vscode.commands.registerCommand(STATS_COMMAND, async (source?: unknown) => {
      const doc = await scriptFor(source);
      if (!doc) {
        void offerScript(vscode.l10n.t('Open a Fountain file to see its statistics.'));
        return;
      }
      stats.show(doc);
    }),
    vscode.commands.registerCommand(TITLE_PAGE_COMMAND, (source?: unknown) => titlePages.open(source)),
    vscode.languages.registerCodeActionsProvider(FOUNTAIN, new LintCodeActionProvider(linter, cache), {
      providedCodeActionKinds: LintCodeActionProvider.kinds,
    }),
    vscode.commands.registerCommand(DISABLE_RULE_COMMAND, disableRule),
    vscode.commands.registerCommand(FIX_OBVIOUS_COMMAND, (target?: unknown) => fixObviousProblems(target)),
    ...registerFormatScript(),
    vscode.commands.registerCommand(SMART_ENTER_COMMAND, smartEnter),
    ...registerFormatCommands(cache),
    registerAddTranslation(cache),
    ...registerSceneNumberFeatures(cache, () => views.model.document, FOUNTAIN),
    ...registerHeadingReview(cache, () => views.model.document, FOUNTAIN),
    ...registerHeadingsView(headings),
    ...registerActionsView(actions),
    ...syntax.disposables,
    noticeBetterFountain(context.globalState),
    vscode.commands.registerCommand(NEW_SCRIPT_COMMAND, () => newScript()),
    vscode.commands.registerCommand(NEW_FILE_COMMAND, () => newScript()),
    vscode.commands.registerCommand(OPEN_EXAMPLE_COMMAND, (name?: unknown) => openExample(context.extensionUri, name)),
    vscode.commands.registerCommand(IMPORT_COMMAND, (source?: unknown) => importAny(source)),
    vscode.commands.registerCommand(FIRST_STEPS_COMMAND, () => openFirstSteps(context.extension.id)),
    vscode.commands.registerCommand(GUIDE_COMMAND, () => openGuide(context.extensionUri)),
    vscode.commands.registerCommand(REPORT_PROBLEM_COMMAND, () => reportProblem(context.extension)),
    vscode.commands.registerCommand(CHOOSE_EXPORT_COMMAND, (source?: unknown) => chooseExport(source)),
    vscode.commands.registerCommand(CHOOSE_TIDY_COMMAND, (source?: unknown) => chooseTidy(source)),
    vscode.commands.registerCommand(SETTINGS_COMMAND, () => openSettings(context.extension.id)),
    vscode.commands.registerCommand(CHOOSE_PAPER_COMMAND, (paper?: unknown) => choosePaper(paper)),
    ...registerCharacterFeatures(cache, FOUNTAIN),
    vscode.languages.registerCompletionItemProvider(FOUNTAIN, new FountainCompletionProvider(cache), ...FountainCompletionProvider.triggerCharacters),
    vscode.commands.registerCommand(EXPORT_FDX_COMMAND, (source?: unknown, target?: unknown) => exportFdx(cache, source, target)),
    vscode.commands.registerCommand(IMPORT_FDX_COMMAND, (source?: unknown) => importFdx(source)),
    vscode.commands.registerCommand(EXPORT_FADEIN_COMMAND, (source?: unknown, target?: unknown) => exportFadeIn(cache, source, target)),
    vscode.commands.registerCommand(IMPORT_FADEIN_COMMAND, (source?: unknown) => importFadeIn(source)),
    vscode.commands.registerCommand(EXPORT_PDF_COMMAND, (source?: unknown, target?: unknown, extras?: unknown) => exportPdf(context.extensionUri, cache, source, target, extras)),
    vscode.commands.registerCommand(EXPORT_PDF_OPTIONS_COMMAND, (source?: unknown) => exportPdfWithOptions(context.extensionUri, cache, source)),
    vscode.commands.registerCommand(CHOOSE_TRANSLATION_VERSION_COMMAND, (version?: unknown) => chooseTranslationVersion(version)),
    vscode.commands.registerCommand(EXPORT_HTML_COMMAND, (source?: unknown, target?: unknown) => exportHtml(context.extensionUri, cache, source, target)),
    vscode.languages.registerDocumentSemanticTokensProvider(FOUNTAIN, new FountainSemanticTokensProvider(cache), semanticTokensLegend),
    vscode.languages.registerDocumentSymbolProvider(FOUNTAIN, new FountainDocumentSymbolProvider(cache), {
      label: 'Fountain',
    }),
    vscode.languages.registerFoldingRangeProvider(FOUNTAIN, new FountainFoldingRangeProvider(cache)),
    vscode.commands.registerCommand('fountainScreenplayStudio.preview.openToSide', (source?: unknown) => openPreview(vscode.ViewColumn.Beside, source)),
    vscode.commands.registerCommand('fountainScreenplayStudio.preview.open', (source?: unknown) => openPreview(vscode.ViewColumn.Active, source)),
    vscode.window.registerWebviewPanelSerializer(PREVIEW_VIEW_TYPE, {
      deserializeWebviewPanel: (panel, state: PreviewState | undefined) => preview.restore(panel, state),
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => cache.delete(doc.uri)),
  );

  return { preview, lint: linter, boldHeadings, translationMarks, translationStatus, pageBreaks, stats, titlePages, statusBar, views, headings, actions, syntax: syntax.view, noticeBetterFountain };
}

export function deactivate(): void {
  // Subscriptions are disposed by VS Code.
}
