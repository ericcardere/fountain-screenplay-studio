/**
 * Integration tests for bilingual scripts: the translation marks in the editor.
 */
import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { inflateSync } from 'node:zlib';
import * as vscode from 'vscode';

interface TestApi {
  readonly translationMarks: { rangesFor(document: vscode.TextDocument): vscode.Range[]; wordsFor(document: vscode.TextDocument): vscode.Range[] };
  readonly translationStatus: { readonly text: string | undefined; refresh(): void };
  readonly preview: {
    readonly previewedDocument: vscode.TextDocument | undefined;
    readonly lastSent: Map<string, Record<string, unknown>>;
    readonly lastRendered: { readonly version: string | null } | undefined;
    handleMessage(msg: unknown): Promise<void>;
  };
  readonly pageBreaks: { marksFor(document: vscode.TextDocument): { page: number; line: number }[] };
}

async function api(): Promise<TestApi> {
  const ext = vscode.extensions.getExtension<TestApi>('ericcardere.fountain-screenplay-studio');
  assert.ok(ext);
  return ext.activate();
}

async function open(content: string): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc);
  await api();
  return doc;
}

/** Undo needs the window to have the focus, except on 1.90: without it, the test is skipped. */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

async function waitFor<T>(fn: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const show = (r: vscode.Range): string => `${r.start.line}:${r.start.character}-${r.end.line}:${r.end.character}`;

const SCRIPT = [
  'INT. STATION - NIGHT [[tr: not a translation here]]', // 0
  '',
  'He waits.', // 2
  '',
  'HANS',
  'Wo ist er?', // 5
  '[[tr: Where is he?]]', // 6
  '(beat)',
  'Ich habe dich was gefragt. [[tr: I asked you', // 8
  'a question.]]', // 9
  '[[a thought]]',
  '',
  'MARIE',
  '[[tr: lost]]', // 13
  "I don't speak German.",
  '',
].join('\n');

suite('Bilingual scripts: translation marks', () => {
  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('shows the marks of the speeches as translations, over several lines too, and no other note', async () => {
    const doc = await open(SCRIPT);
    assert.deepStrictEqual((await api()).translationMarks.rangesFor(doc).map(show), ['6:0-6:20', '8:27-9:13', '13:0-13:12']);
  });

  test('shows the marks of action, centred lines and lyrics, and tints the words they translate', async () => {
    const doc = await open(['He hears: [[tr]]*"Achtung!"*', '[[tr: "Watch out!"]]', '', '> ENDE <', '[[tr: THE END]]', '', 'HANS', 'Wo ist er?', '[[tr: Where is he?]]', ''].join('\n'));
    const { translationMarks } = await api();
    assert.deepStrictEqual(translationMarks.rangesFor(doc).map(show), ['0:10-0:16', '1:0-1:20', '4:0-4:15', '8:0-8:20']);
    // What the version with the translation only replaces, outside speeches; a speech has whole lines.
    assert.deepStrictEqual(translationMarks.wordsFor(doc).map(show), ['0:16-0:28', '3:2-3:6']);
  });

  test('follows the text as it is typed', async () => {
    const doc = await open('HANS\nWo ist er?\n');
    assert.deepStrictEqual((await api()).translationMarks.rangesFor(doc), []);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(doc.uri, new vscode.Position(2, 0), '[[tr: Where is he?]]\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.deepStrictEqual((await api()).translationMarks.rangesFor(doc).map(show), ['2:0-2:20']);
  });

  test('warns about a mark that does nothing, and offers no fix', async () => {
    const doc = await open(SCRIPT);
    const found = await waitFor(() => {
      const list = vscode.languages.getDiagnostics(doc.uri).filter((d) => d.code === 'translation-mark');
      return list.length >= 2 && list;
    }, 'the translation-mark warnings');
    assert.deepStrictEqual(found.map((d) => d.range.start.line).sort((a, b) => a - b), [0, 13]);
    assert.ok(found.every((d) => d.severity === vscode.DiagnosticSeverity.Warning));
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, found[0]!.range);
    assert.deepStrictEqual((actions ?? []).filter((a) => a.edit && a.diagnostics?.some((d) => d.code === 'translation-mark') && !/ignore|ignorer/i.test(a.title)), []);
  });
});

const CHOOSE = 'fountainScreenplayStudio.translations.choose';

async function exportedHtml(doc: vscode.TextDocument): Promise<string> {
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-bilingual-${Date.now()}-${Math.random().toString(36).slice(2)}.html`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.html', doc.uri, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const page = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('utf8');
  await vscode.workspace.fs.delete(target);
  return page;
}

/** The kinds of the items of the layout last sent to the preview. */
function kindsOf(render: Record<string, unknown>): Set<string> {
  const pages = (render['layout'] as { pages: { entries: { type: string; row?: { items: { kind: string }[] } }[] }[] }).pages;
  return new Set(pages.flatMap((p) => p.entries.flatMap((e) => e.row?.items.map((it) => it.kind) ?? [])));
}

suite('Bilingual scripts: the versions', () => {
  const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('fountainScreenplayStudio');
  const reset = async (): Promise<void> => {
    await config().update('page.translations', undefined, vscode.ConfigurationTarget.Global);
  };
  setup(reset);
  suiteTeardown(async () => {
    await reset();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('shows translations on the side unless told otherwise, and the command changes the version', async () => {
    await api();
    assert.strictEqual(config().get('page.translations'), 'side');
    assert.strictEqual(await vscode.commands.executeCommand(CHOOSE, 'none'), 'none');
    assert.strictEqual(config().get('page.translations'), 'none');
    assert.strictEqual(await vscode.commands.executeCommand(CHOOSE, 'only'), 'only');
    assert.strictEqual(config().get('page.translations'), 'only');
    assert.strictEqual(await vscode.commands.executeCommand(CHOOSE, 'side'), 'side');
    assert.strictEqual(config().get('page.translations'), 'side');
  });

  test('says to reload a window that does not know the setting yet, as after an update of the extension', async () => {
    await api();
    // Such a window runs the new code with the settings of the version it started with: the
    // setting has no default value there, and VS Code refuses to write it.
    const workspace = vscode.workspace as { getConfiguration: (...args: unknown[]) => unknown };
    const real = workspace.getConfiguration;
    workspace.getConfiguration = (...args: unknown[]) => {
      const c = real.apply(vscode.workspace, args) as vscode.WorkspaceConfiguration;
      return {
        get: c.get.bind(c),
        has: c.has.bind(c),
        inspect: () => undefined,
        update: () => Promise.reject(new Error('Unable to write to User Settings because this is not a registered configuration.')),
      };
    };
    let shown: string[];
    try {
      shown = await warningsOf(async () => assert.strictEqual(await vscode.commands.executeCommand(CHOOSE, 'none'), undefined));
    } finally {
      workspace.getConfiguration = real;
    }
    assert.strictEqual(shown.length, 1);
    assert.match(shown[0]!, /Reload the window|Rechargez la fen/);
    assert.strictEqual(config().get('page.translations'), 'side');
    // The window reloaded, the command works as before.
    assert.strictEqual(await vscode.commands.executeCommand(CHOOSE, 'none'), 'none');
  });

  test('the status bar says the version of a script that has translations, and follows the choice', async () => {
    const { translationStatus } = await api();
    await open(SCRIPT);
    translationStatus.refresh();
    assert.match(translationStatus.text ?? '', /^\$\(globe\) (Translations on the side|Traductions en regard)$/);
    await vscode.commands.executeCommand(CHOOSE, 'none');
    await waitFor(() => /Without translations|Sans les traductions/.test(translationStatus.text ?? ''), 'the status bar to follow the version');
    await vscode.commands.executeCommand(CHOOSE, 'only');
    await waitFor(() => /Translation only|Traduction seule/.test(translationStatus.text ?? ''), 'the status bar to follow the version');
    // No translation: nothing to choose, nothing shown. Typing one brings it back.
    const plain = await open('INT. STATION - NIGHT\n\nHANS\nWo ist er?\n');
    translationStatus.refresh();
    assert.strictEqual(translationStatus.text, undefined);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(plain.uri, new vscode.Position(4, 0), '[[tr: Where is he?]]\n');
    await vscode.workspace.applyEdit(edit);
    await waitFor(() => translationStatus.text !== undefined, 'the status bar to appear once a translation is written');
    // Another kind of file: hidden.
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'HANS\nWo?\n[[tr: Where?]]\n' }));
    translationStatus.refresh();
    assert.strictEqual(translationStatus.text, undefined);
  });

  test('the preview and the status bar know a script whose only translations are in the action', async () => {
    const { preview, translationStatus } = await api();
    const doc = await open('He hears: [[tr]]"Achtung!"[[tr: "Watch out!"]]\n\nHe runs.\n');
    translationStatus.refresh();
    assert.ok(translationStatus.text, 'the status bar shows the version');
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    const sent = async (): Promise<Record<string, unknown>> => waitFor(() => preview.previewedDocument === doc && preview.lastSent.get('render'), 'the preview');
    await waitFor(() => preview.previewedDocument === doc && JSON.stringify(preview.lastSent.get('render') ?? '').includes('Achtung') && kindsOf(preview.lastSent.get('render')!).has('translation'), 'the translation under the quote');
    await vscode.commands.executeCommand(CHOOSE, 'none');
    await waitFor(() => !kindsOf(preview.lastSent.get('render')!).has('translation'), 'the preview without translations');
    assert.ok(JSON.stringify(await sent()).includes('Achtung'));
    await vscode.commands.executeCommand(CHOOSE, 'only');
    await waitFor(() => !JSON.stringify(preview.lastSent.get('render')).includes('Achtung'), 'the translation in place of the quote');
    assert.ok(JSON.stringify(await sent()).includes('Watch out!'));
  });

  test('the HTML export follows the version', async () => {
    const doc = await open(SCRIPT);
    const side = await exportedHtml(doc);
    assert.match(side, /<span class="it" style="left:27\.6em"><span class="i">Where is he\?<\/span><\/span>/);
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await exportedHtml(doc);
    assert.ok(none.includes('Wo ist er?'));
    assert.ok(!none.includes('Where is he?'));
    await vscode.commands.executeCommand(CHOOSE, 'only');
    const only = await exportedHtml(doc);
    // In the place of the dialogue (column 28), in italics; the speech that has no translation stays.
    assert.match(only, /<span class="it" style="left:16\.8em"><span class="i">Where is he\?<\/span><\/span>/);
    assert.ok(!only.includes('Wo ist er?'));
    assert.ok(only.includes('I don&#39;t speak German.') || only.includes("I don't speak German."));
  });

  test('the preview follows the version as soon as it changes', async () => {
    const doc = await open(SCRIPT);
    const { preview } = await api();
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    const first = await waitFor(() => {
      const r = preview.lastSent.get('render');
      return preview.previewedDocument === doc && r && r['uri'] === doc.uri.toString() && r;
    }, 'the preview of the script');
    assert.ok(kindsOf(first).has('translation'));
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const second = await waitFor(() => (preview.lastSent.get('render') !== first ? preview.lastSent.get('render') : undefined), 'a new render');
    assert.ok(!kindsOf(second).has('translation'));
    assert.ok(kindsOf(second).has('dialogue'));
    await vscode.commands.executeCommand(CHOOSE, 'only');
    const third = await waitFor(() => (preview.lastSent.get('render') !== second ? preview.lastSent.get('render') : undefined), 'a third render');
    assert.ok(kindsOf(third).has('translation'));
  });

  test('the bar of the preview offers the versions on a bilingual script only, marks the current one, and a click changes it', async () => {
    const { preview } = await api();
    await open(SCRIPT);
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    // What the page itself shows, reported from inside it.
    await waitFor(() => preview.lastRendered?.version === 'side', 'the version on the side, marked');
    for (const version of ['none', 'only', 'side']) {
      await preview.handleMessage({ type: 'version', version });
      assert.strictEqual(config().get('page.translations'), version);
      await waitFor(() => preview.lastRendered?.version === version, `the version ${version}, marked`);
    }
    await preview.handleMessage({ type: 'version', version: 'something else' });
    assert.strictEqual(config().get('page.translations'), 'side');
    const plain = await vscode.workspace.openTextDocument({ language: 'fountain', content: 'INT. STATION - NIGHT\n\nHANS\nWo ist er?\n' });
    await vscode.window.showTextDocument(plain, vscode.ViewColumn.One);
    await waitFor(() => preview.previewedDocument === plain && preview.lastRendered?.version === null, 'a bar without versions');
    const edit = new vscode.WorkspaceEdit();
    edit.insert(plain.uri, new vscode.Position(4, 0), '[[tr: Where is he?]]\n');
    await vscode.workspace.applyEdit(edit);
    await waitFor(() => preview.lastRendered?.version === 'side', 'the versions once a translation is written');
  });

  test('the exports of the bar work on the script of the preview, and ask for the version', async () => {
    const { preview } = await api();
    const doc = await open(SCRIPT);
    await vscode.commands.executeCommand('fountainScreenplayStudio.preview.openToSide');
    await waitFor(() => preview.previewedDocument === doc, 'the preview of the script');
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'A letter.' }), vscode.ViewColumn.One);
    for (const [format, extension] of [['pdf', 'pdf'], ['html', 'html'], ['fdx', 'fdx'], ['fadein', 'fadein']]) {
      let names: string[] = [];
      const questions = await askedVersions('only', async () => (names = await offeredNames(() => preview.handleMessage({ type: 'export', format }))));
      assert.deepStrictEqual(questions, [['side*', 'none', 'only']]);
      assert.deepStrictEqual(names, [`script - translation.${extension}`]);
    }
    assert.deepStrictEqual(await offeredNames(() => preview.handleMessage({ type: 'export', format: 'something else' })), []);
  });

  test('the page marks of the editor follow the version', async () => {
    const speech = (i: number): string => `HANS\nEine ziemlich lange Zeile auf Deutsch, Nummer ${i}, die umbricht.\n[[tr: A fairly long line in German, number ${i}, which wraps over several rows on the page.]]\n\n`;
    const doc = await open(Array.from({ length: 40 }, (_, i) => speech(i)).join(''));
    const { pageBreaks } = await api();
    const side = pageBreaks.marksFor(doc).length;
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await waitFor(() => {
      const n = pageBreaks.marksFor(doc).length;
      return n !== side && n;
    }, 'other page marks');
    assert.ok(side > none, `${side} pages turn on the side, ${none} without translations`);
  });
});

const EXPORT_PDF = 'fountainScreenplayStudio.export.pdf';
const EXPORT_HTML = 'fountainScreenplayStudio.export.html';
const PDF_OPTIONS = 'fountainScreenplayStudio.export.pdfOptions';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The page content streams of the PDF exported with these extras, in order. */
async function exportedPdf(doc: vscode.TextDocument, extras?: { translations?: string; characters?: string[] }): Promise<string[]> {
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-bilingual-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>(EXPORT_PDF, doc.uri, target, extras);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const pdf = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('latin1');
  await vscode.workspace.fs.delete(target);
  const streams: string[] = [];
  for (const m of pdf.matchAll(/<<([^>]*)>>\nstream\n/g)) {
    if (!/\/Filter \/FlateDecode/.test(m[1]!) || /\/Length1/.test(m[1]!)) continue;
    const length = Number(/\/Length (\d+)/.exec(m[1]!)?.[1]);
    const start = m.index + m[0].length;
    streams.push(inflateSync(Buffer.from(pdf.slice(start, start + length), 'latin1')).toString('latin1'));
  }
  return streams.filter((s) => s.includes('0 g 0 G'));
}

/** The columns where text starts on the pages. */
const columns = (pages: string[]): Set<number> => new Set(pages.flatMap((p) => [...p.matchAll(/1 0 0 1 (\S+) \S+ Tm/g)].map((m) => Math.round(Number(m[1]) / 7.2))));

/**
 * Runs `export_` with the save dialog answered by "Cancel": the names of the files it offered.
 * Nothing is written.
 */
async function offeredNames(export_: () => Thenable<unknown>): Promise<string[]> {
  const window = vscode.window as { showSaveDialog: typeof vscode.window.showSaveDialog };
  const real = window.showSaveDialog;
  const names: string[] = [];
  window.showSaveDialog = (options) => {
    names.push(path.basename(options?.defaultUri?.path ?? ''));
    return Promise.resolve(undefined);
  };
  try {
    assert.strictEqual(await export_(), undefined, 'nothing is exported when the dialog is cancelled');
  } finally {
    window.showSaveDialog = real;
  }
  return names;
}

interface VersionItem {
  readonly version: string;
  readonly description?: string;
}

/**
 * Runs `run` with the question about the version answered by `answer`: a version, 'enter' for the
 * first of the list, or nothing for Escape. Returns the versions offered, question by question;
 * the one said to be that of the preview has a star.
 */
async function askedVersions(answer: string | undefined, run: () => Thenable<unknown>): Promise<string[][]> {
  const window = vscode.window as unknown as { showQuickPick: unknown };
  const real = window.showQuickPick;
  const asked: string[][] = [];
  window.showQuickPick = (items: VersionItem[]) => {
    asked.push(items.map((it) => it.version + (it.description ? '*' : '')));
    return Promise.resolve(answer === 'enter' ? items[0] : items.find((it) => it.version === answer));
  };
  try {
    await run();
  } finally {
    window.showQuickPick = real;
  }
  return asked;
}

const EXPORTS: readonly (readonly [string, string])[] = [
  [EXPORT_PDF, 'pdf'],
  [EXPORT_HTML, 'html'],
  ['fountainScreenplayStudio.export.fdx', 'fdx'],
  ['fountainScreenplayStudio.export.fadein', 'fadein'],
];

suite('Bilingual scripts: exports', () => {
  const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('fountainScreenplayStudio');
  const reset = async (): Promise<void> => {
    await config().update('page.translations', undefined, vscode.ConfigurationTarget.Global);
  };
  setup(reset);
  suiteTeardown(async () => {
    await reset();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('with a file given, the PDF is in the version of the preview, and a version given for one export wins without changing it', async () => {
    const doc = await open(SCRIPT);
    const side = await exportedPdf(doc);
    assert.ok(columns(side).has(46), 'translations in the right column');
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await exportedPdf(doc);
    assert.ok(!columns(none).has(46) && !columns(none).has(15 + 8), 'no column on the right, the name in its usual place');
    await vscode.commands.executeCommand(CHOOSE, 'only');
    const only = await exportedPdf(doc);
    assert.ok(!columns(only).has(46));
    assert.notDeepStrictEqual(only, none);
    // Asked for this export only, whatever the settings say.
    assert.deepStrictEqual(await exportedPdf(doc, { translations: 'side' }), side);
    assert.deepStrictEqual(await exportedPdf(doc, { translations: 'none' }), none);
    assert.strictEqual(config().get('page.translations'), 'only');
    await vscode.commands.executeCommand(CHOOSE, 'side');
    assert.deepStrictEqual(await exportedPdf(doc, { translations: 'only' }), only);
    assert.deepStrictEqual(await exportedPdf(doc, { translations: 'something else' }), side);
    assert.strictEqual(config().get('page.translations'), 'side');
  });

  test('the sides of a character follow the version', async () => {
    const doc = await open(SCRIPT);
    assert.ok(columns(await exportedPdf(doc, { characters: ['HANS'] })).has(46));
    assert.ok(!columns(await exportedPdf(doc, { characters: ['HANS'], translations: 'none' })).has(46));
    assert.notDeepStrictEqual(await exportedPdf(doc, { characters: ['HANS'], translations: 'only' }), await exportedPdf(doc, { characters: ['HANS'], translations: 'none' }));
  });

  test('the name offered for the file says the version, so that one does not overwrite another', async () => {
    const doc = await open(SCRIPT);
    for (const [version, name] of [['side', 'script - bilingual'], ['only', 'script - translation'], ['none', 'script']] as const) {
      for (const [command, extension] of EXPORTS) {
        let names: string[] = [];
        await askedVersions(version, async () => (names = await offeredNames(() => vscode.commands.executeCommand(command, doc.uri))));
        assert.deepStrictEqual(names, [`${name}.${extension}`]);
      }
    }
    // A version already chosen is not asked for again.
    const pdf = async (extras: object): Promise<string[]> => {
      let names: string[] = [];
      assert.deepStrictEqual(await askedVersions('enter', async () => (names = await offeredNames(() => vscode.commands.executeCommand(EXPORT_PDF, doc.uri, undefined, extras)))), []);
      return names;
    };
    assert.deepStrictEqual(await pdf({ translations: 'only' }), ['script - translation.pdf']);
    assert.deepStrictEqual(await pdf({ translations: 'none' }), ['script.pdf']);
    assert.deepStrictEqual(await pdf({ translations: 'side', characters: ['Hans'] }), ['script - bilingual-HANS.pdf']);
  });

  test('every export asks which version to write, the one of the preview first, and changes nothing else', async () => {
    const doc = await open(SCRIPT);
    const orders = { side: ['side*', 'none', 'only'], none: ['none*', 'side', 'only'], only: ['only*', 'side', 'none'] };
    for (const [version, order] of Object.entries(orders)) {
      await vscode.commands.executeCommand(CHOOSE, version);
      for (const [command] of EXPORTS) {
        let names: string[] = [];
        assert.deepStrictEqual(await askedVersions('side', async () => (names = await offeredNames(() => vscode.commands.executeCommand(command, doc.uri)))), [order]);
        assert.match(names[0]!, /^script - bilingual\./);
        assert.strictEqual(config().get('page.translations'), version, 'the preview keeps its version');
      }
    }
    // Enter keeps the version of the preview; Escape exports nothing, and no file is asked for.
    let names: string[] = [];
    await askedVersions('enter', async () => (names = await offeredNames(() => vscode.commands.executeCommand(EXPORT_PDF, doc.uri))));
    assert.deepStrictEqual(names, ['script - translation.pdf']);
    await askedVersions(undefined, async () => (names = await offeredNames(() => vscode.commands.executeCommand(EXPORT_PDF, doc.uri))));
    assert.deepStrictEqual(names, []);
  });

  test('the file holds the version answered, not that of the preview', async () => {
    const doc = await open(SCRIPT);
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const window = vscode.window as { showSaveDialog: typeof vscode.window.showSaveDialog; showInformationMessage: unknown };
    const real = { save: window.showSaveDialog, information: window.showInformationMessage };
    window.showInformationMessage = () => Promise.resolve(undefined);
    try {
      for (const [command, extension] of EXPORTS.filter(([, e]) => e === 'html' || e === 'fdx')) {
        for (const version of ['side', 'only', 'none']) {
          const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-asked-${Date.now()}-${version}.${extension}`));
          window.showSaveDialog = () => Promise.resolve(target);
          await askedVersions(version, () => vscode.commands.executeCommand(command, doc.uri));
          const file = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('utf8');
          await vscode.workspace.fs.delete(target);
          assert.strictEqual(file.includes('Where is he?'), version !== 'none', `${extension}, ${version}: the translation`);
          assert.strictEqual(file.includes('Wo ist er?'), version !== 'only', `${extension}, ${version}: the words as spoken`);
        }
      }
    } finally {
      window.showSaveDialog = real.save;
      window.showInformationMessage = real.information;
    }
    assert.strictEqual(config().get('page.translations'), 'none');
  });

  test('a script without translations keeps its plain file name, whatever the version, and nothing is asked', async () => {
    const doc = await open('INT. STATION - NIGHT [[tr: not a translation here]]\n\nHANS\nWo ist er?\n\nHe waits.\n');
    for (const version of ['side', 'only', 'none']) {
      await vscode.commands.executeCommand(CHOOSE, version);
      const questions = await askedVersions('enter', async () => {
        for (const [command, extension] of EXPORTS) assert.deepStrictEqual(await offeredNames(() => vscode.commands.executeCommand(command, doc.uri)), [`script.${extension}`]);
        assert.deepStrictEqual(await offeredNames(() => vscode.commands.executeCommand(EXPORT_PDF, doc.uri, undefined, { characters: ['HANS'] })), ['script-HANS.pdf']);
      });
      assert.deepStrictEqual(questions, []);
    }
  });

  test('"Export to PDF with Options…" asks for the version, for that PDF only', async () => {
    await open(SCRIPT);
    const names = await offeredNames(async () => {
      const run = vscode.commands.executeCommand<vscode.Uri | undefined>(PDF_OPTIONS);
      await wait(700);
      // Export, Header, Footer, Scene numbers, Notes, Watermark, Characters, Translations: the eighth line.
      for (let i = 0; i < 7; i++) await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      await wait(700);
      // On the side, without translations, translation only: the third.
      for (let i = 0; i < 2; i++) await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      await wait(700);
      // Back in the list, on the same line; Export is the first line, one step down from the last.
      await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      return run;
    });
    assert.deepStrictEqual(names, ['script - translation.pdf']);
    assert.strictEqual(config().get('page.translations'), 'side', 'the settings keep their version');
  });

  test('"Export to PDF with Options…" does not ask for a version when the script has no translation', async () => {
    await open('INT. STATION - NIGHT\n\nHANS\nWo ist er?\n');
    const names = await offeredNames(async () => {
      const run = vscode.commands.executeCommand<vscode.Uri | undefined>(PDF_OPTIONS);
      await wait(700);
      // Seven lines only: one step down from the seventh is Export again.
      for (let i = 0; i < 7; i++) await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      return run;
    });
    assert.deepStrictEqual(names, ['script.pdf']);
  });
});

async function exportedFdx(doc: vscode.TextDocument): Promise<string> {
  const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-bilingual-${Date.now()}-${Math.random().toString(36).slice(2)}.fdx`));
  const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.fdx', doc.uri, target);
  assert.strictEqual(written?.fsPath, target.fsPath);
  const xml = Buffer.from(await vscode.workspace.fs.readFile(target)).toString('utf8');
  await vscode.workspace.fs.delete(target);
  return xml.split('<TitlePage>')[0]!;
}

suite('Bilingual scripts: Final Draft and Fade In exports', () => {
  const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('fountainScreenplayStudio');
  const reset = async (): Promise<void> => {
    await config().update('page.translations', undefined, vscode.ConfigurationTarget.Global);
    await config().update('finalDraft.translations', undefined, vscode.ConfigurationTarget.Global);
  };
  setup(reset);
  suiteTeardown(async () => {
    await reset();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('a translated speech is a dual dialogue with the same name on both sides, the translation in italics', async () => {
    const doc = await open(SCRIPT);
    assert.strictEqual(config().get('finalDraft.translations'), 'dual');
    const xml = await exportedFdx(doc);
    const pair = /<DualDialogue>([\s\S]*?)<\/DualDialogue>/.exec(xml)?.[1] ?? '';
    assert.deepStrictEqual([...pair.matchAll(/<Paragraph Type="Character">\s*<Text>([^<]*)<\/Text>/g)].map((m) => m[1]), ['HANS', 'HANS']);
    assert.ok(pair.includes('<Text>Wo ist er?</Text>'));
    assert.ok(pair.includes('<Text Style="Italic">Where is he?</Text>'));
    assert.strictEqual(pair.split('<Text>(beat)</Text>').length - 1, 2, 'the parenthetical is on both sides');
    // Outside a speech a mark is an ordinary note; inside, it is never written as a note.
    assert.ok(xml.includes('<Text>tr: not a translation here</Text>'));
    assert.ok(!xml.includes('tr: Where') && !xml.includes('tr: lost'), 'no mark of a speech is written as a note');
    // The speech that has no translation is an ordinary speech.
    assert.strictEqual(xml.split('<DualDialogue>').length - 1, 1);
  });

  test('the file follows the version chosen for everything: without translations, translation only', async () => {
    const doc = await open(SCRIPT);
    const side = await exportedFdx(doc);
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await exportedFdx(doc);
    assert.ok(none.includes('<Text>Wo ist er?</Text>') && !none.includes('Where is he?') && !none.includes('<DualDialogue>'));
    await vscode.commands.executeCommand(CHOOSE, 'only');
    const only = await exportedFdx(doc);
    assert.ok(only.includes('<Text Style="Italic">Where is he?</Text>') && !only.includes('Wo ist er?') && !only.includes('<DualDialogue>'));
    assert.ok(only.includes("I don't speak German."));
    await vscode.commands.executeCommand(CHOOSE, 'side');
    assert.strictEqual(await exportedFdx(doc), side);
  });

  test('with translations on the side, a setting of the file chooses underneath; it changes nothing in the other versions', async () => {
    const doc = await open(SCRIPT);
    await config().update('finalDraft.translations', 'under', vscode.ConfigurationTarget.Global);
    const under = await exportedFdx(doc);
    assert.ok(!under.includes('<DualDialogue>'));
    assert.match(under, /<Text>Wo ist er\?<\/Text>\s*<\/Paragraph>\s*<Paragraph Type="Dialogue">\s*<Text Style="Italic">Where is he\?<\/Text>/);
    for (const version of ['none', 'only']) {
      await vscode.commands.executeCommand(CHOOSE, version);
      const withUnder = await exportedFdx(doc);
      await config().update('finalDraft.translations', 'dual', vscode.ConfigurationTarget.Global);
      assert.strictEqual(await exportedFdx(doc), withUnder);
      await config().update('finalDraft.translations', 'under', vscode.ConfigurationTarget.Global);
    }
    // A value of the setting as it was before (it held the versions too) is the dual dialogue.
    await vscode.commands.executeCommand(CHOOSE, 'side');
    await config().update('finalDraft.translations', 'none', vscode.ConfigurationTarget.Global);
    assert.ok((await exportedFdx(doc)).includes('<DualDialogue>'));
  });

  test('outside a speech the translation is written under the words it translates, and follows the version too', async () => {
    const doc = await open(['On the screen, the minister: [[tr]]"Nein."[[tr: "No."]] He leaves. [[a note]]', '', '> ENDE <', '[[tr: THE END]]', ''].join('\n'));
    const texts = (xml: string): string[] => [...xml.matchAll(/<Text( Style="Italic")?>([^<]*)<\/Text>/g)].map((m) => (m[1] ? `/${m[2]!}/` : m[2]!).replace(/\n/g, '⏎')).filter((t) => /Nein|No\.|leaves|END/.test(t));
    const side = await exportedFdx(doc);
    assert.deepStrictEqual(texts(side), ['On the screen, the minister: "Nein."', '/⏎"No."/', '⏎He leaves. ', 'ENDE', '/⏎THE END/']);
    // No second column outside a speech: the setting of the file changes nothing there.
    await config().update('finalDraft.translations', 'under', vscode.ConfigurationTarget.Global);
    assert.deepStrictEqual(texts(await exportedFdx(doc)), texts(side));
    await vscode.commands.executeCommand(CHOOSE, 'only');
    assert.deepStrictEqual(texts(await exportedFdx(doc)), ['/"No."/', ' He leaves. ', '/THE END/']);
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await exportedFdx(doc);
    assert.deepStrictEqual(texts(none), ['On the screen, the minister: "Nein." He leaves. ', 'ENDE']);
    // A mark is never a script note; the ordinary note still is.
    for (const xml of [side, none]) {
      assert.ok(!/tr:|\[\[/.test(xml));
      assert.ok(xml.includes('<Text>a note</Text>'));
    }
  });

  test('the Fade In export follows the same version', async () => {
    const doc = await open(SCRIPT);
    const exported = async (): Promise<number> => {
      const target = vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-bilingual-${Date.now()}-${Math.random().toString(36).slice(2)}.fadein`));
      const written = await vscode.commands.executeCommand<vscode.Uri | undefined>('fountainScreenplayStudio.export.fadein', doc.uri, target);
      assert.strictEqual(written?.fsPath, target.fsPath);
      const bytes = await vscode.workspace.fs.readFile(target);
      await vscode.workspace.fs.delete(target);
      // The document is the one entry of the archive, deflated: its size before compression.
      return Buffer.from(bytes).readUInt32LE(22);
    };
    const dual = await exported();
    await vscode.commands.executeCommand(CHOOSE, 'none');
    const none = await exported();
    assert.ok(dual > none, `${dual} bytes with the translations, ${none} without`);
  });
});

suite('Bilingual scripts: Add Translation', () => {
  const ADD = 'fountainScreenplayStudio.translations.add';
  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  /** Opens the text, selects from one place to another (line, character), and runs the command. */
  async function added(content: string, from: [number, number], to: [number, number] = from): Promise<{ doc: vscode.TextDocument; done: unknown; cursor: string; messages: string[] }> {
    const doc = await open(content);
    const editor = vscode.window.activeTextEditor!;
    editor.selection = new vscode.Selection(new vscode.Position(...from), new vscode.Position(...to));
    const window = vscode.window as { showInformationMessage: (message: string, ...rest: unknown[]) => Thenable<unknown> };
    const real = window.showInformationMessage;
    const messages: string[] = [];
    window.showInformationMessage = (message) => {
      messages.push(message);
      return Promise.resolve(undefined);
    };
    try {
      const done = await vscode.commands.executeCommand(ADD);
      const s = editor.selection;
      return { doc, done, cursor: `${s.active.line}:${s.active.character}${s.isEmpty ? '' : ' (selection)'}`, messages };
    } finally {
      window.showInformationMessage = real;
    }
  }

  test('marks the words selected in action, the cursor where the translation is typed; one Undo takes the marks out', async function () {
    const text = 'The minister: "Nein." He leaves.\n';
    const { doc, done, cursor, messages } = await added(text, [0, 14], [0, 21]);
    assert.strictEqual(done, true);
    assert.strictEqual(doc.getText(), 'The minister: [[tr]]"Nein."[[tr: ]] He leaves.\n');
    assert.strictEqual(cursor, '0:33');
    assert.deepStrictEqual(messages, []);
    // Typed there, the translation is one: the editor shows the marks and tints the words.
    await vscode.window.activeTextEditor!.edit((b) => b.insert(new vscode.Position(0, 33), '"No."'));
    const { translationMarks } = await api();
    assert.deepStrictEqual(translationMarks.rangesFor(doc).map(show), ['0:14-0:20', '0:27-0:40']);
    assert.deepStrictEqual(translationMarks.wordsFor(doc).map(show), ['0:20-0:27']);
    await vscode.commands.executeCommand('undo');
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, doc.getText().includes('[[tr: "No."]]'));
    assert.strictEqual(doc.getText(), text);
  });

  test('in a speech, adds the mark under the lines selected', async () => {
    const { doc, done, cursor } = await added('HANS\n(low)\nWo ist er?\nHier?\n(beat)\nNein.\n', [2, 3], [3, 2]);
    assert.strictEqual(done, true);
    assert.strictEqual(doc.getText(), 'HANS\n(low)\nWo ist er?\nHier?\n[[tr: ]]\n(beat)\nNein.\n');
    assert.strictEqual(cursor, '4:6');
  });

  test('changes nothing where there is nothing to translate, and says what to select', async () => {
    const text = 'INT. STATION - NIGHT\n\nHe waits.\n\nHANS\n(low)\nJa.\n';
    const heading = await added(text, [0, 5], [0, 12]);
    assert.strictEqual(heading.done, false);
    assert.strictEqual(heading.doc.getText(), text);
    assert.strictEqual(heading.messages.length, 1);
    const parenthetical = await added(text, [5, 2]);
    assert.strictEqual(parenthetical.done, false);
    assert.strictEqual(parenthetical.doc.getText(), text);
    assert.strictEqual(parenthetical.messages.length, 1);
    assert.notStrictEqual(parenthetical.messages[0], heading.messages[0]);
  });

  test('is in the Command Palette and in the menu of the editor, for Fountain files', () => {
    const manifest = vscode.extensions.getExtension('ericcardere.fountain-screenplay-studio')!.packageJSON as {
      contributes: { commands: { command: string; title: string }[]; menus: Record<string, { command?: string; when?: string }[]> };
    };
    assert.ok(manifest.contributes.commands.some((c) => c.command === ADD && c.title.length > 0 && !c.title.startsWith('%')));
    for (const menu of ['commandPalette', 'editor/context']) {
      assert.match(manifest.contributes.menus[menu]!.find((m) => m.command === ADD)?.when ?? '', /editorLangId == fountain/, menu);
    }
  });
});

/** Runs `import_` and returns the warnings it showed. */
async function warningsOf(import_: () => Thenable<unknown>): Promise<string[]> {
  const window = vscode.window as { showWarningMessage: (message: string, ...rest: unknown[]) => Thenable<unknown> };
  const real = window.showWarningMessage;
  const shown: string[] = [];
  window.showWarningMessage = (message) => {
    shown.push(message);
    return Promise.resolve(undefined);
  };
  try {
    await import_();
  } finally {
    window.showWarningMessage = real;
  }
  return shown;
}

suite('Bilingual scripts: Final Draft and Fade In imports', () => {
  const temporary = (name: string): vscode.Uri => vscode.Uri.file(path.join(os.tmpdir(), `fountain-screenplay-studio-${Date.now()}-${Math.random().toString(36).slice(2)}-${name}`));
  suiteTeardown(async () => {
    await vscode.workspace.getConfiguration('fountainScreenplayStudio').update('finalDraft.translations', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  for (const [format, extension] of [
    ['fdx', 'fdx'],
    ['fadein', 'fadein'],
  ] as const) {
    test(`a bilingual script exported to .${extension} comes back with its marks`, async () => {
      const doc = await open(SCRIPT);
      const target = temporary(`bilingual.${extension}`);
      await vscode.commands.executeCommand(`fountainScreenplayStudio.export.${format}`, doc.uri, target);
      let back: vscode.TextDocument | undefined;
      const warnings = await warningsOf(async () => {
        back = await vscode.commands.executeCommand<vscode.TextDocument>(`fountainScreenplayStudio.import.${format}`, target);
      });
      await vscode.workspace.fs.delete(target);
      assert.ok(back);
      const text = back.getText().replace(/\r/g, ''); // on Windows a new document has the line endings of Windows
      // The note of the speech stays on its line; the translation keeps its two lines.
      assert.ok(text.includes('HANS\nWo ist er?\n[[tr: Where is he?]]\n(beat)\nIch habe dich was gefragt. [[a thought]]\n[[tr: I asked you\na question.]]\n'), text);
      assert.ok(!text.includes('HANS ^'), 'no dual dialogue is left');
      assert.deepStrictEqual(warnings, []);
      // The editor shows them as translations again.
      const { translationMarks } = await api();
      assert.strictEqual(translationMarks.rangesFor(back).length, 2);
    });
  }

  test('a dual dialogue whose two sides do not match up is left as it is, and the import says so', async () => {
    const paragraph = (type: string, text: string): string => `<Paragraph Type="${type}"><Text>${text}</Text></Paragraph>`;
    const pair = (...right: string[]): string =>
      `<Paragraph><DualDialogue>${paragraph('Character', 'HANS')}${paragraph('Dialogue', 'Eins.')}${paragraph('Character', 'HANS')}${right.map((t) => paragraph('Dialogue', t)).join('')}</DualDialogue></Paragraph>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Version="5"><Content>${pair('One.')}${paragraph('Action', 'Then.')}${pair('One.', 'More.')}</Content></FinalDraft>`;
    const target = temporary('by hand.fdx');
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(xml));
    let back: vscode.TextDocument | undefined;
    const warnings = await warningsOf(async () => {
      back = await vscode.commands.executeCommand<vscode.TextDocument>('fountainScreenplayStudio.import.fdx', target);
    });
    await vscode.workspace.fs.delete(target);
    assert.strictEqual(back?.getText().replace(/\r/g, ''), 'HANS\nEins.\n[[tr: One.]]\n\nThen.\n\nHANS\nEins.\n\nHANS ^\nOne.\nMore.\n');
    assert.deepStrictEqual(warnings, ['1 dual dialogue with the same name on both sides could not be read as a speech and its translation: it is left as a dual dialogue.']);
  });
});
