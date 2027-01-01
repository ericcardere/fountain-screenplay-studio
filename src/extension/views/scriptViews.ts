import * as vscode from 'vscode';
import { formatEighths, scriptStats, type CharacterStat, type LocationStat, type SceneCast, type SceneStat, type ScriptStats, type SectionStat } from '../../core';
import { formatSeconds } from '../../webview/stats/render';
import { layoutOptions, lintSettings, SECTION } from '../config';
import type { DocumentCache } from '../documentCache';

export const GO_TO_COMMAND = 'fountainScreenplayStudio.views.goTo';
const UPDATE_DELAY_MS = 700;
const FOLLOW_DELAY_MS = 150;

export type CharacterSort = 'speeches' | 'appearance' | 'name';
export type PlaceSort = 'scenes' | 'name';

export type Node =
  | { readonly kind: 'section'; readonly section: SectionStat; readonly index: number; readonly children: Node[] }
  | { readonly kind: 'scene'; readonly scene: SceneStat }
  | { readonly kind: 'cast'; readonly scene: SceneStat; readonly cast: SceneCast }
  | { readonly kind: 'character'; readonly character: CharacterStat }
  | { readonly kind: 'characterScene'; readonly character: CharacterStat; readonly scene: SceneStat; readonly cast: SceneCast }
  | { readonly kind: 'place'; readonly place: LocationStat }
  | { readonly kind: 'placeScene'; readonly place: LocationStat; readonly scene: SceneStat };

const sceneLabel = (s: SceneStat): string => (s.number ? `${s.number}  ${s.heading}` : s.heading);
const where = (s: SceneStat): string => vscode.l10n.t('p. {0} · {1}', s.page, formatEighths(s.eighths));
const speechCount = (n: number): string => (n === 1 ? vscode.l10n.t('1 speech') : vscode.l10n.t('{0} speeches', n));
const castText = (c: SceneCast): string => (c.mentioned ? vscode.l10n.t('named in the action') : speechCount(c.speeches));

/**
 * The script the views show: the active Fountain document, or the last one (the views
 * stay on it while a preview or the statistics have the focus). Statistics are
 * computed when a view asks for them, at most once per version of the text.
 */
export class ScriptModel implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly attached = new vscode.EventEmitter<void>();
  /** Another script, or none: the lists that do not depend on the text listen to this only. */
  readonly onDidAttach = this.attached.event;
  document: vscode.TextDocument | undefined;
  private cached: { version: number; uri: string; stats: ScriptStats } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [this.changed, this.attached];

  constructor(private readonly cache: DocumentCache) {
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((e) => {
        if (e?.document.languageId === 'fountain' && e.document !== this.document) this.attach(e.document);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document !== this.document) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.changed.fire(), UPDATE_DELAY_MS);
      }),
      vscode.workspace.onDidCloseTextDocument((d) => {
        if (d === this.document) this.attach(undefined);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.page`) || e.affectsConfiguration(`${SECTION}.checks.timesOfDay`)) {
          this.cached = undefined;
          this.changed.fire();
        }
      }),
    );
    const doc = vscode.window.activeTextEditor?.document;
    this.attach(doc?.languageId === 'fountain' ? doc : undefined);
  }

  get stats(): ScriptStats | undefined {
    const doc = this.document;
    if (!doc) return undefined;
    const key = doc.uri.toString();
    if (this.cached && this.cached.uri === key && this.cached.version === doc.version) return this.cached.stats;
    const stats = scriptStats(this.cache.get(doc), { layout: layoutOptions(), timesOfDay: lintSettings().config.timesOfDay });
    this.cached = { version: doc.version, uri: key, stats };
    return stats;
  }

  /** Redraws the views (after a change of sort order). */
  refresh(): void {
    this.changed.fire();
  }

  private attach(doc: vscode.TextDocument | undefined): void {
    this.document = doc;
    void vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.hasScript', doc !== undefined);
    this.attached.fire();
    this.changed.fire();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }
}

function item(label: string, description: string | undefined, icon: string, collapsible: boolean, line: number, model: ScriptModel): vscode.TreeItem {
  const t = new vscode.TreeItem(label, collapsible ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
  if (description) t.description = description;
  t.iconPath = new vscode.ThemeIcon(icon);
  const uri = model.document?.uri.toString();
  if (uri) t.command = { command: GO_TO_COMMAND, title: '', arguments: [uri, line] };
  return t;
}

abstract class Provider implements vscode.TreeDataProvider<Node> {
  readonly onDidChangeTreeData: vscode.Event<void>;
  constructor(protected readonly model: ScriptModel) {
    this.onDidChangeTreeData = model.onDidChange;
  }
  abstract getChildren(node?: Node): Node[];
  abstract getTreeItem(node: Node): vscode.TreeItem;
  getParent(_node: Node): Node | undefined {
    return undefined;
  }
}

/**
 * Scenes in script order, grouped under their sections (# and ##) unless the writer
 * asks for a plain list; each scene opens on who is in it.
 */
export class ScenesProvider extends Provider {
  private nodes: { stats: ScriptStats; grouped: boolean; roots: Node[]; scenes: Node[]; parents: Map<Node, Node> } | undefined;

  constructor(
    model: ScriptModel,
    private readonly grouped: () => boolean,
  ) {
    super(model);
  }

  getChildren(node?: Node): Node[] {
    const stats = this.model.stats;
    if (!stats) return [];
    if (!node) return this.tree(stats).roots;
    if (node.kind === 'section') return node.children;
    if (node.kind === 'scene') return node.scene.cast.map((cast) => ({ kind: 'cast', scene: node.scene, cast }));
    return [];
  }

  /** The nodes, the same objects as long as the statistics do not change (needed to reveal a scene). */
  private tree(stats: ScriptStats): { roots: Node[]; scenes: Node[]; parents: Map<Node, Node> } {
    const grouped = this.grouped() && stats.sections.length > 0;
    if (this.nodes?.stats === stats && this.nodes.grouped === grouped) return this.nodes;
    const scenes: Node[] = stats.scenes.map((scene) => ({ kind: 'scene', scene }));
    const parents = new Map<Node, Node>();
    let roots: Node[] = scenes;
    if (grouped) {
      roots = [];
      const sections = stats.sections.map((section, index): Node & { kind: 'section' } => ({ kind: 'section', section, index, children: [] }));
      const items = [...sections.map((n) => ({ line: n.section.line, node: n as Node })), ...scenes.map((n) => ({ line: (n as { scene: SceneStat }).scene.line, node: n }))].sort(
        (a, b) => a.line - b.line,
      );
      const stack: (Node & { kind: 'section' })[] = [];
      for (const { node } of items) {
        if (node.kind === 'section') while (stack.length && stack[stack.length - 1]!.section.depth >= node.section.depth) stack.pop();
        const parent = stack[stack.length - 1];
        if (parent) {
          parent.children.push(node);
          parents.set(node, parent);
        } else roots.push(node);
        if (node.kind === 'section') stack.push(node);
      }
    }
    this.nodes = { stats, grouped, roots, scenes, parents };
    return this.nodes;
  }

  /** The scene the cursor is in. */
  sceneAt(line: number): Node | undefined {
    const stats = this.model.stats;
    if (!stats) return undefined;
    let found: Node | undefined;
    for (const n of this.tree(stats).scenes) if (n.kind === 'scene' && n.scene.line <= line) found = n;
    return found;
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'section') {
      const s = node.section;
      const pages = new Intl.NumberFormat(vscode.env.language, { maximumFractionDigits: 1 }).format(s.pages);
      const scenes = s.scenes === 1 ? vscode.l10n.t('1 scene') : vscode.l10n.t('{0} scenes', s.scenes);
      const t = item(s.title, vscode.l10n.t('{0} p. · {1}', pages, scenes), 'symbol-namespace', node.children.length > 0, s.line, this.model);
      t.collapsibleState = node.children.length > 0 ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None;
      t.id = `section:${node.index}:${s.title}`;
      t.contextValue = 'section';
      return t;
    }
    if (node.kind === 'scene') {
      const s = node.scene;
      const t = item(sceneLabel(s), where(s), 'symbol-event', s.cast.length > 0, s.line, this.model);
      t.id = `scene:${s.index}`;
      t.tooltip = [sceneLabel(s), vscode.l10n.t('Scene {0}', s.index + 1) + ' · ' + where(s), s.cast.filter((c) => !c.mentioned).map((c) => c.name).join(', ')]
        .filter(Boolean)
        .join('\n');
      t.contextValue = s.number ? 'numberedScene' : 'scene';
      return t;
    }
    if (node.kind === 'cast') {
      const t = item(node.cast.name, castText(node.cast), node.cast.mentioned ? 'eye' : 'person', false, node.cast.line, this.model);
      t.id = `scene:${node.scene.index}/${node.cast.name}`;
      return t;
    }
    return new vscode.TreeItem('');
  }

  override getParent(node: Node): Node | undefined {
    const stats = this.model.stats;
    if (!stats) return undefined;
    const tree = this.tree(stats);
    if (node.kind === 'cast') return tree.scenes.find((n) => n.kind === 'scene' && n.scene.index === node.scene.index);
    return tree.parents.get(node);
  }
}

/** Characters who speak; each opens on the scenes where they speak or are named. */
export class CharactersProvider extends Provider {
  constructor(
    model: ScriptModel,
    private readonly sort: () => CharacterSort,
  ) {
    super(model);
  }

  getChildren(node?: Node): Node[] {
    const stats = this.model.stats;
    if (!stats) return [];
    if (!node) {
      const list = [...stats.characters];
      const by = this.sort();
      if (by === 'speeches') list.sort((a, b) => b.speeches - a.speeches || a.line - b.line);
      else if (by === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
      return list.map((character) => ({ kind: 'character', character }));
    }
    if (node.kind !== 'character') return [];
    return stats.scenes.flatMap((scene) => {
      const cast = scene.cast.find((c) => c.name === node.character.name);
      return cast ? [{ kind: 'characterScene' as const, character: node.character, scene, cast }] : [];
    });
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'character') {
      const c = node.character;
      const scenes = c.scenes === 1 ? vscode.l10n.t('1 scene') : vscode.l10n.t('{0} scenes', c.scenes);
      const t = item(c.name, `${speechCount(c.speeches)} · ${scenes}`, 'person', c.scenes + c.mentions > 0, c.line, this.model);
      t.id = `character:${c.name}`;
      t.tooltip = vscode.l10n.t('{0}: {1} words, speaking time {2}', c.name, c.words, formatSeconds(c.seconds));
      t.contextValue = 'character';
      return t;
    }
    if (node.kind === 'characterScene') {
      const t = item(sceneLabel(node.scene), castText(node.cast), node.cast.mentioned ? 'eye' : 'symbol-event', false, node.cast.line, this.model);
      t.id = `character:${node.character.name}/${node.scene.index}`;
      return t;
    }
    return new vscode.TreeItem('');
  }
}

/** Places; each opens on its scenes. */
export class PlacesProvider extends Provider {
  constructor(
    model: ScriptModel,
    private readonly sort: () => PlaceSort,
  ) {
    super(model);
  }

  getChildren(node?: Node): Node[] {
    const stats = this.model.stats;
    if (!stats) return [];
    if (!node) {
      const list = [...stats.locations];
      if (this.sort() === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
      return list.map((place) => ({ kind: 'place', place }));
    }
    if (node.kind !== 'place') return [];
    return stats.scenes.filter((s) => s.location === node.place.name).map((scene) => ({ kind: 'placeScene', place: node.place, scene }));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'place') {
      const p = node.place;
      const scenes = p.scenes === 1 ? vscode.l10n.t('1 scene') : vscode.l10n.t('{0} scenes', p.scenes);
      const t = item(p.name, `${scenes} · ${formatEighths(p.eighths)}`, 'location', true, p.line, this.model);
      t.id = `place:${p.name}`;
      return t;
    }
    if (node.kind === 'placeScene') {
      const t = item(sceneLabel(node.scene), where(node.scene), 'symbol-event', false, node.scene.line, this.model);
      t.id = `place:${node.place.name}/${node.scene.index}`;
      return t;
    }
    return new vscode.TreeItem('');
  }
}

/** The three side views, the commands that sort them, and "follow the cursor" in the scenes. */
export class ScriptViews implements vscode.Disposable {
  readonly model: ScriptModel;
  readonly scenes: ScenesProvider;
  readonly characters: CharactersProvider;
  readonly places: PlacesProvider;
  private readonly scenesView: vscode.TreeView<Node>;
  private followTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    cache: DocumentCache,
    private readonly state: vscode.Memento,
  ) {
    this.model = new ScriptModel(cache);
    this.scenes = new ScenesProvider(this.model, () => this.groupScenes);
    this.characters = new CharactersProvider(this.model, () => this.characterSort);
    this.places = new PlacesProvider(this.model, () => this.placeSort);
    this.scenesView = vscode.window.createTreeView('fountainScreenplayStudio.scenes', { treeDataProvider: this.scenes });
    const charactersView = vscode.window.createTreeView('fountainScreenplayStudio.characters', { treeDataProvider: this.characters, showCollapseAll: true });
    const placesView = vscode.window.createTreeView('fountainScreenplayStudio.places', { treeDataProvider: this.places, showCollapseAll: true });
    const r = vscode.commands.registerCommand;
    this.disposables.push(
      this.model,
      this.scenesView,
      charactersView,
      placesView,
      r(GO_TO_COMMAND, (uri: unknown, line: unknown) => this.goTo(uri, line)),
      r('fountainScreenplayStudio.views.characters.sortBySpeeches', () => this.setCharacterSort('speeches')),
      r('fountainScreenplayStudio.views.characters.sortByAppearance', () => this.setCharacterSort('appearance')),
      r('fountainScreenplayStudio.views.characters.sortByName', () => this.setCharacterSort('name')),
      r('fountainScreenplayStudio.views.places.sortByScenes', () => this.setPlaceSort('scenes')),
      r('fountainScreenplayStudio.views.scenes.groupBySection', () => this.setGroupScenes(true)),
      r('fountainScreenplayStudio.views.scenes.flatList', () => this.setGroupScenes(false)),
      r('fountainScreenplayStudio.views.places.sortByName', () => this.setPlaceSort('name')),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor.document !== this.model.document || !this.scenesView.visible) return;
        clearTimeout(this.followTimer);
        this.followTimer = setTimeout(() => void this.follow(e.textEditor.selection.active.line), FOLLOW_DELAY_MS);
      }),
    );
    void vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.characterSort', this.characterSort);
    void vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.placeSort', this.placeSort);
    void vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.groupScenes', this.groupScenes);
  }

  get characterSort(): CharacterSort {
    return this.state.get<CharacterSort>('fountainScreenplayStudio.characterSort', 'speeches');
  }

  get groupScenes(): boolean {
    return this.state.get<boolean>('fountainScreenplayStudio.groupScenes', true);
  }

  async setGroupScenes(grouped: boolean): Promise<void> {
    await this.state.update('fountainScreenplayStudio.groupScenes', grouped);
    await vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.groupScenes', grouped);
    this.refresh();
  }

  get placeSort(): PlaceSort {
    return this.state.get<PlaceSort>('fountainScreenplayStudio.placeSort', 'scenes');
  }

  async setCharacterSort(sort: CharacterSort): Promise<void> {
    await this.state.update('fountainScreenplayStudio.characterSort', sort);
    await vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.characterSort', sort);
    this.refresh();
  }

  async setPlaceSort(sort: PlaceSort): Promise<void> {
    await this.state.update('fountainScreenplayStudio.placeSort', sort);
    await vscode.commands.executeCommand('setContext', 'fountainScreenplayStudio.placeSort', sort);
    this.refresh();
  }

  dispose(): void {
    clearTimeout(this.followTimer);
    for (const d of this.disposables) d.dispose();
  }

  private refresh(): void {
    this.model.refresh();
  }

  /** Selects the scene the cursor is in, without taking the focus. */
  private async follow(line: number): Promise<void> {
    const node = this.scenes.sceneAt(line);
    if (node && this.scenesView.visible) await this.scenesView.reveal(node, { select: true, focus: false, expand: false });
  }

  /** Opens the script at a line, leaving the focus in the view (arrow keys keep working). */
  private async goTo(uri: unknown, line: unknown): Promise<void> {
    const doc = this.model.document;
    if (!doc || doc.uri.toString() !== uri || typeof line !== 'number') return;
    const column = vscode.window.visibleTextEditors.find((e) => e.document === doc)?.viewColumn ?? vscode.ViewColumn.One;
    const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: true, preview: false });
    const at = new vscode.Position(Math.min(line, doc.lineCount - 1), 0);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
  }
}
