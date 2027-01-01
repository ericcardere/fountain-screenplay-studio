/**
 * Integration tests for the form of the title page: what it shows, the page beside it, and that it
 * writes in the script only on Apply, everything at once.
 */
import * as assert from 'node:assert';
import { existsSync } from 'node:fs';
import * as vscode from 'vscode';

const OPEN = 'fountainScreenplayStudio.titlePage.edit';
const ARIAL = '/System/Library/Fonts/Supplemental/Arial.ttf';

interface Font { readonly family: string; readonly usable: boolean; readonly styles: string[] }
interface Changes { readonly fields?: Record<string, string>; readonly font?: { family: string; size: number; bold: boolean; italic: boolean } | null }
interface Shown { readonly fields: Record<string, string>; readonly font: string; readonly fonts: number; readonly greyFonts: number; readonly rows: number; readonly page: string; readonly around: string[]; readonly problem: boolean }
interface Form {
  readonly sent: { form?: { emptyHeader: string }; fonts?: { fonts: Font[] }; page?: { layout: { pages: { kind: string; number: string | null; entries: unknown[] }[] }; texts: { header: string; footer: string; watermark: string }; problem: boolean } };
  readonly shown: Shown | undefined;
  readonly activeDocument: vscode.TextDocument | undefined;
  handleMessage(m: { type: 'change' | 'apply'; changes: Changes } | { type: 'cancel' }): Promise<void>;
}
interface Api { readonly titlePages: { formOf(doc: vscode.TextDocument): Form | undefined; readonly activeDocument: vscode.TextDocument | undefined } }

async function api(): Promise<Api> {
  return (await vscode.extensions.getExtension<Api>('ericcardere.fountain-screenplay-studio')!.activate())!;
}

/** Undo needs the window to have the focus, except on 1.90: without it, the test is skipped. */
function skipWithoutFocus(ctx: Mocha.Context, nothingHappened: boolean): void {
  if (nothingHappened && !vscode.window.state.focused && !vscode.version.startsWith('1.90.')) ctx.skip();
}

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`never happened: ${what}`);
}

const SCRIPT = 'Title: THE FILM\nEpisode: 3\nAuthor: A\n\nINT. PIER - DAY\n\nWaves.\n';
const text = (doc: vscode.TextDocument): string => doc.getText().replace(/\r/g, '');
const isInFront = (doc: vscode.TextDocument): boolean => vscode.window.activeTextEditor?.document === doc;

/** Opens a script, and its form with the words in it. */
async function openForm(content: string): Promise<{ doc: vscode.TextDocument; form: Form }> {
  const { titlePages } = await api();
  const doc = await vscode.workspace.openTextDocument({ language: 'fountain', content });
  await vscode.window.showTextDocument(doc, { preview: false });
  await vscode.commands.executeCommand(OPEN);
  const form = titlePages.formOf(doc);
  assert.ok(form);
  await until(() => form.shown !== undefined, 'the form shows the script');
  return { doc, form };
}

suite('The form of the title page', () => {
  suiteSetup(api);
  teardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
  });

  test('opens in a tab over the script, with what the script has and the page beside it', async () => {
    const { titlePages } = await api();
    const { doc, form } = await openForm(SCRIPT);
    await until(() => titlePages.activeDocument === doc, 'the form is the active page');
    await until(() => (form.shown?.rows ?? 0) === 2, 'the page is drawn');
    assert.strictEqual(form.shown!.fields['title'], 'THE FILM');
    assert.strictEqual(form.shown!.fields['author'], 'A');
    assert.strictEqual(form.shown!.fields['contact'], '');
    assert.strictEqual(form.shown!.font, '');
    assert.strictEqual(vscode.window.tabGroups.all.length, 1);
    // Asked again, the same form comes back: there is one for each script.
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand(OPEN);
    assert.strictEqual(titlePages.formOf(doc), form);
    assert.strictEqual(vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview).length, 1);
  });

  test('draws the page while the writer types, and writes only on Apply, in one step', async function () {
    const { titlePages } = await api();
    const { doc, form } = await openForm(SCRIPT);
    const changes: Changes = { fields: { title: 'THE FIRST\nFILM', contact: 'me@example.com' }, font: { family: 'Arial', size: 40, bold: true, italic: false } };
    await form.handleMessage({ type: 'change', changes });
    await until(() => form.shown?.rows === 4, 'the page has the four lines');
    assert.strictEqual(text(doc), SCRIPT);
    await form.handleMessage({ type: 'apply', changes });
    const wanted = 'Title:\n    THE FIRST\n    FILM\nTitle Font: Arial 40 bold\nEpisode: 3\nAuthor: A\nContact: me@example.com\n\nINT. PIER - DAY\n\nWaves.\n';
    assert.strictEqual(text(doc), wanted);
    assert.ok(isInFront(doc));
    await until(() => titlePages.formOf(doc) === undefined, 'the form closes');
    await vscode.commands.executeCommand('undo');
    skipWithoutFocus(this, text(doc) === wanted);
    assert.strictEqual(text(doc), SCRIPT);
  });

  test('draws what goes on every page with what is typed, and writes it on the title page', async () => {
    const script = `${SCRIPT}\n===\n\nRain.\n`;
    const { doc, form } = await openForm(script);
    assert.strictEqual(form.sent.form!.emptyHeader, `For example: {title} ${String.fromCharCode(0xb7)} {draft date}`);
    const fields = { title: 'THE OTHER FILM', header: '{title}', footer: 'For {author} only', watermark: 'DRAFT' };
    await form.handleMessage({ type: 'change', changes: { fields } });
    // The title page, then the second page of the script, where the header starts.
    assert.deepStrictEqual(form.sent.page!.layout.pages.map((p) => [p.kind, p.number]), [['title', null], ['body', '2.']]);
    assert.deepStrictEqual(form.sent.page!.texts, { header: 'THE OTHER FILM', footer: 'For A only', watermark: 'DRAFT' });
    await until(() => form.shown?.around.join() === 'DRAFT', 'the watermark on the title page');
    assert.strictEqual(form.shown!.page, 'title');
    await form.handleMessage({ type: 'apply', changes: { fields } });
    assert.strictEqual(text(doc), script.replace('THE FILM', 'THE OTHER FILM').replace('Author: A\n', 'Author: A\nHeader: {title}\nFooter: For {author} only\nWatermark: DRAFT\n'));
  });

  test('says in the empty field which header prints: that of the settings, or none', async () => {
    const config = vscode.workspace.getConfiguration('fountainScreenplayStudio');
    await config.update('pdfAndHtml.header', '{title} everywhere', vscode.ConfigurationTarget.Global);
    try {
      const { form } = await openForm(SCRIPT);
      assert.strictEqual(form.sent.form!.emptyHeader, 'From your settings: THE FILM everywhere');
      await config.update('pdfAndHtml.header', 'New', vscode.ConfigurationTarget.Global);
      await until(() => form.sent.form!.emptyHeader === 'From your settings: New', 'the header changed in the settings');
      assert.strictEqual((await openForm('Title: T\nHeader:\n\nRain.\n')).form.sent.form!.emptyHeader, 'None in this script');
    } finally {
      await config.update('pdfAndHtml.header', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  test('leaves the script alone on Cancel, and when nothing changed', async () => {
    const { titlePages } = await api();
    const { doc, form } = await openForm(SCRIPT);
    const version = doc.version;
    await form.handleMessage({ type: 'change', changes: { fields: { title: 'OTHER' } } });
    await form.handleMessage({ type: 'cancel' });
    await until(() => titlePages.formOf(doc) === undefined, 'the form closes');
    assert.strictEqual(doc.version, version);
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand(OPEN);
    await titlePages.formOf(doc)!.handleMessage({ type: 'apply', changes: { fields: { title: 'THE FILM' } } });
    assert.strictEqual(doc.version, version);
    assert.ok(isInFront(doc));
  });

  test('gives a title page to a script that has none', async () => {
    const { doc, form } = await openForm('INT. PIER - DAY\n\nWaves.\n');
    assert.strictEqual(form.shown!.rows, 0);
    await form.handleMessage({ type: 'apply', changes: { fields: { title: 'THE FILM', author: 'A' } } });
    assert.strictEqual(text(doc), 'Title: THE FILM\nAuthor: A\n\nINT. PIER - DAY\n\nWaves.\n');
  });

  test('does not write what would hide the script, says so and stays open', async () => {
    const { titlePages } = await api();
    const before = 'Title: T\n\nRain. /* a */ Wind.\n';
    const { doc, form } = await openForm(before);
    await form.handleMessage({ type: 'apply', changes: { fields: { title: 'T /*' } } });
    await until(() => form.shown?.problem === true, 'the form says it');
    assert.strictEqual(text(doc), before);
    assert.strictEqual(titlePages.formOf(doc), form);
  });

  test('follows the script when it changes meanwhile', async () => {
    const { doc, form } = await openForm(SCRIPT);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(2, 8, 2, 9), 'Someone else');
    await vscode.workspace.applyEdit(edit);
    await until(() => form.shown?.fields['author'] === 'Someone else', 'the new author is in the form');
  });

  test('lists the fonts of the computer, those the PDF cannot hold in grey', async function () {
    if (!existsSync(ARIAL)) this.skip();
    const { form } = await openForm('Title: T\nTitle Font: Arial 40 bold\n\nRain.\n');
    await until(() => (form.shown?.fonts ?? 0) > 0, 'the fonts');
    const { fonts } = form.sent.fonts!;
    assert.deepStrictEqual(fonts.find((f) => f.family === 'Arial'), { family: 'Arial', usable: true, styles: ['', 'b', 'i', 'bi'] });
    assert.ok(fonts.every((f) => !f.family.startsWith('.')));
    assert.strictEqual(form.shown!.fonts, fonts.length);
    assert.strictEqual(form.shown!.greyFonts, fonts.filter((f) => !f.usable).length);
    assert.strictEqual(form.shown!.font, 'Arial 40 bold');
  });
});
