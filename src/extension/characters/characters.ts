import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  characterAt,
  characterList,
  cueRanges,
  renameCharacter,
  speechesDocument,
  speechesOf,
  type MentionPlace,
  type Script,
  type Speech,
} from '../../core';
import { currentScriptEditor } from '../currentScript';
import type { DocumentCache } from '../documentCache';

export const RENAME_CHARACTER_COMMAND = 'fountainScreenplayStudio.characters.rename';
export const SPEECHES_COMMAND = 'fountainScreenplayStudio.characters.speeches';
export const SPEECHES_SCHEME = 'fountain-screenplay-studio-speeches';

const toRange = (doc: vscode.TextDocument, start: number, end: number): vscode.Range => new vscode.Range(doc.positionAt(start), doc.positionAt(end));

function placeLabel(place: MentionPlace): string {
  switch (place) {
    case 'action':
      return vscode.l10n.t('Name written in the action');
    case 'dialogue':
      return vscode.l10n.t('Name written in dialogue and parentheticals');
    case 'heading':
      return vscode.l10n.t('Name written in scene headings');
    case 'note':
      return vscode.l10n.t('Name written in notes, synopses and sections');
    default:
      return vscode.l10n.t('Name written in other character names');
  }
}

/**
 * F2 on a character's name renames them. Every cue changes; the name written
 * elsewhere is marked "needs confirmation", so VS Code shows those changes for the
 * writer to accept or not before applying anything.
 */
export class CharacterRenameProvider implements vscode.RenameProvider {
  constructor(private readonly cache: DocumentCache) {}

  prepareRename(doc: vscode.TextDocument, position: vscode.Position): { range: vscode.Range; placeholder: string } {
    const found = characterAt(this.cache.get(doc), doc.getText(), doc.offsetAt(position));
    if (!found) throw new Error(vscode.l10n.t('Put the cursor on a character\'s name to rename them.'));
    return { range: toRange(doc, found.start, found.end), placeholder: doc.getText(toRange(doc, found.start, found.end)) };
  }

  provideRenameEdits(doc: vscode.TextDocument, position: vscode.Position, newName: string): vscode.WorkspaceEdit {
    const script = this.cache.get(doc);
    const found = characterAt(script, doc.getText(), doc.offsetAt(position));
    if (!found) throw new Error(vscode.l10n.t('Put the cursor on a character\'s name to rename them.'));
    const result = renameCharacter(script, doc.getText(), found.name, newName);
    if (result === 'empty') throw new Error(vscode.l10n.t('Type the new name.'));
    if (result === 'invalid') throw new Error(vscode.l10n.t('A character name needs a letter, and cannot hold ( ) ^ [ ] # or start with @ ! . > ~ ='));
    const edit = new vscode.WorkspaceEdit();
    const cueLabel = { needsConfirmation: false, label: vscode.l10n.t('Character cues') };
    for (const e of result.cues) edit.replace(doc.uri, toRange(doc, e.start, e.end), e.newText, cueLabel);
    for (const m of result.mentions) {
      edit.replace(doc.uri, toRange(doc, m.edit.start, m.edit.end), m.edit.newText, { needsConfirmation: true, label: placeLabel(m.place) });
    }
    return edit;
  }
}

/** Shift+F12 on a character's name lists every cue (every speech). */
export class CharacterReferenceProvider implements vscode.ReferenceProvider {
  constructor(private readonly cache: DocumentCache) {}

  provideReferences(doc: vscode.TextDocument, position: vscode.Position): vscode.Location[] {
    const script = this.cache.get(doc);
    const found = characterAt(script, doc.getText(), doc.offsetAt(position));
    if (!found) return [];
    return cueRanges(script, found.name).map((r) => new vscode.Location(doc.uri, toRange(doc, r.start, r.end)));
  }
}

/** The editor of the current script, or a visible one (when the active file is not a script). */
async function fountainEditor(): Promise<vscode.TextEditor | undefined> {
  const editor = (await currentScriptEditor()) ?? vscode.window.visibleTextEditors.find((e) => e.document.languageId === 'fountain');
  if (editor) return editor;
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a Fountain file to use this command.'));
  return undefined;
}

async function pickCharacter(script: Script, placeholder: string): Promise<string | undefined> {
  const list = characterList(script);
  if (!list.length) {
    void vscode.window.showInformationMessage(vscode.l10n.t('No character speaks in this script yet.'));
    return undefined;
  }
  const choice = await vscode.window.showQuickPick(
    list.map((c) => ({ label: c.name, description: c.speeches === 1 ? vscode.l10n.t('1 speech') : vscode.l10n.t('{0} speeches', c.speeches) })),
    { placeHolder: placeholder, matchOnDescription: false },
  );
  return choice?.label;
}

/** A character name given by a side view item ({ character: { name } }) or as text. */
function givenName(arg: unknown): string | undefined {
  if (typeof arg === 'string') return arg;
  const c = (arg as { character?: { name?: unknown } } | undefined)?.character;
  return typeof c?.name === 'string' ? c.name : undefined;
}

/** The character given, the one under the cursor, or one chosen from the list. */
async function characterFor(editor: vscode.TextEditor, script: Script, placeholder: string, given?: string): Promise<{ name: string; underCursor: boolean } | undefined> {
  if (given) return { name: given, underCursor: false };
  const doc = editor.document;
  const under = characterAt(script, doc.getText(), doc.offsetAt(editor.selection.active));
  if (under) return { name: under.name, underCursor: true };
  const name = await pickCharacter(script, placeholder);
  return name ? { name, underCursor: false } : undefined;
}

/** "Rename a Character…": the standard rename, started on one of their cues. */
export async function renameCharacterCommand(cache: DocumentCache, arg?: unknown): Promise<void> {
  const editor = await fountainEditor();
  if (!editor) return;
  const script = cache.get(editor.document);
  const chosen = await characterFor(editor, script, vscode.l10n.t('Which character do you want to rename?'), givenName(arg));
  if (!chosen) return;
  if (!chosen.underCursor) {
    const first = cueRanges(script, chosen.name)[0];
    if (!first) return;
    const at = editor.document.positionAt(first.start);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
  }
  await vscode.commands.executeCommand('editor.action.rename');
}

/** The address of the document of a character's speeches (read-only, kept up to date). */
export function speechesUri(source: vscode.Uri, name: string): vscode.Uri {
  const file = name.replace(/[/\\:*?"<>|]/g, '-');
  return vscode.Uri.from({ scheme: SPEECHES_SCHEME, path: `/${file}.fountain`, query: JSON.stringify({ source: source.toString(), name }) });
}

/** Documents of a character's speeches: their speeches under their scene headings, as Fountain. */
export class SpeechesDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [this.changed];

  constructor(private readonly cache: DocumentCache) {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.scheme === SPEECHES_SCHEME) return;
        const source = e.document.uri.toString();
        for (const doc of vscode.workspace.textDocuments) {
          if (doc.uri.scheme !== SPEECHES_SCHEME || this.parse(doc.uri)?.source !== source) continue;
          const key = doc.uri.toString();
          clearTimeout(this.timers.get(key));
          this.timers.set(
            key,
            setTimeout(() => this.changed.fire(doc.uri), 500),
          );
        }
      }),
    );
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const target = this.parse(uri);
    const source = target && vscode.workspace.textDocuments.find((d) => d.uri.toString() === target.source);
    if (!target || !source) return vscode.l10n.t('The script these speeches come from is no longer open.');
    const speeches = speechesOf(this.cache.get(source), source.getText(), target.name);
    const count = speeches.length === 1 ? vscode.l10n.t('1 speech, after its cue') : vscode.l10n.t('{0} speeches, each after its cue', speeches.length);
    const title = `Title: ${target.name}\nCredit: ${count}\nSource: ${path.basename(source.uri.path)}\n\n`;
    return title + (speeches.length ? speechesDocument(speeches) : '');
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    for (const d of this.disposables) d.dispose();
  }

  private parse(uri: vscode.Uri): { source: string; name: string } | undefined {
    try {
      const v = JSON.parse(uri.query) as { source?: unknown; name?: unknown };
      return typeof v.source === 'string' && typeof v.name === 'string' ? { source: v.source, name: v.name } : undefined;
    } catch {
      return undefined;
    }
  }
}

async function openSpeechesDocument(source: vscode.Uri, name: string): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(speechesUri(source, name));
  if (doc.languageId !== 'fountain') await vscode.languages.setTextDocumentLanguage(doc, 'fountain');
  await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
}

function sceneText(s: Speech): string {
  return s.scene < 0 ? vscode.l10n.t('Before the first scene') : vscode.l10n.t('Scene {0}', s.scene + 1);
}

interface SpeechItem extends vscode.QuickPickItem {
  readonly speech: Speech;
}

/**
 * "Show a Character's Speeches": every speech in a list. Moving through the list
 * shows each speech in the editor; Enter goes there; Escape puts the editor back.
 * A button opens them all as a document (to read, print or export).
 */
export async function showSpeechesCommand(cache: DocumentCache, arg?: unknown): Promise<void> {
  const editor = await fountainEditor();
  if (!editor) return;
  const doc = editor.document;
  const script = cache.get(doc);
  const chosen = await characterFor(editor, script, vscode.l10n.t('Whose speeches do you want to see?'), givenName(arg));
  if (!chosen) return;
  const speeches = speechesOf(script, doc.getText(), chosen.name);
  const before = { selection: editor.selection, top: editor.visibleRanges[0] };
  const pick = vscode.window.createQuickPick<SpeechItem>();
  const docButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('go-to-file'), tooltip: vscode.l10n.t('Open all the speeches as a document') };
  pick.title = speeches.length === 1 ? vscode.l10n.t('{0}: 1 speech', chosen.name) : vscode.l10n.t('{0}: {1} speeches', chosen.name, speeches.length);
  pick.placeholder = vscode.l10n.t('Type to search; Enter goes to the speech');
  pick.matchOnDescription = true;
  pick.matchOnDetail = true;
  pick.buttons = [docButton];
  pick.items = speeches.map((s) => ({
    label: s.text.length > 110 ? `${s.text.slice(0, 109)}…` : s.text || '…',
    description: sceneText(s),
    detail: s.heading ?? undefined,
    speech: s,
  }));
  const show = (s: Speech): void => {
    const at = new vscode.Position(s.line, 0);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };
  let done = false;
  pick.onDidChangeActive((items) => {
    if (items[0]) show(items[0].speech);
  });
  pick.onDidAccept(() => {
    const item = pick.selectedItems[0] ?? pick.activeItems[0];
    done = true;
    pick.hide();
    if (item) {
      show(item.speech);
      void vscode.window.showTextDocument(doc, { viewColumn: editor.viewColumn, preserveFocus: false });
    }
  });
  pick.onDidTriggerButton(() => {
    done = true;
    pick.hide();
    void openSpeechesDocument(doc.uri, chosen.name);
  });
  pick.onDidHide(() => {
    if (!done) {
      editor.selection = before.selection;
      if (before.top) editor.revealRange(before.top, vscode.TextEditorRevealType.AtTop);
    }
    pick.dispose();
  });
  pick.show();
}

export function registerCharacterFeatures(cache: DocumentCache, selector: vscode.DocumentSelector): vscode.Disposable[] {
  const documents = new SpeechesDocuments(cache);
  return [
    documents,
    vscode.workspace.registerTextDocumentContentProvider(SPEECHES_SCHEME, documents),
    vscode.languages.registerRenameProvider(selector, new CharacterRenameProvider(cache)),
    vscode.languages.registerReferenceProvider(selector, new CharacterReferenceProvider(cache)),
    vscode.commands.registerCommand(RENAME_CHARACTER_COMMAND, (arg?: unknown) => renameCharacterCommand(cache, arg)),
    vscode.commands.registerCommand(SPEECHES_COMMAND, (arg?: unknown) => showSpeechesCommand(cache, arg)),
  ];
}
