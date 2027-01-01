import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FORMAT_RULES, RULES } from '../../src/core';
import { syncManifest, syncGuide } from '../../scripts/manifest';

const read = (p: string): Record<string, unknown> => JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;

it('keeps package.json and its translations in sync with the lint rules (run npm run sync:manifest)', () => {
  const pkg = read('package.json');
  const en = read('package.nls.json');
  const fr = read('package.nls.fr.json');
  const synced = syncManifest(pkg, en, fr);
  expect(pkg).toEqual(synced.pkg);
  expect(en).toEqual(synced.nlsEn);
  expect(fr).toEqual(synced.nlsFr);
});

it('documents every lint rule in the guide', () => {
  const guide = readFileSync('docs/guide.md', 'utf8');
  expect(guide).toBe(syncGuide(guide));
  const missing = RULES.filter((r) => !guide.includes(`\`${r.id}\``)).map((r) => r.id);
  expect(missing).toEqual([]);
});

it("documents every rule of Format Script in the guide", () => {
  const guide = readFileSync('docs/guide.md', 'utf8');
  const table = guide.slice(guide.indexOf('<!-- formatter-rules:start'), guide.indexOf('<!-- formatter-rules:end'));
  expect(FORMAT_RULES.filter((r) => !table.includes(`| \`${r.id}\` |`)).map((r) => r.id)).toEqual([]);
});

it('lists every setting in the guide, by the name VS Code gives it', () => {
  const guide = readFileSync('docs/guide.md', 'utf8');
  const { contributes } = read('package.json') as unknown as { contributes: { configuration: { properties: Record<string, unknown> }[] } };
  const words = (id: string): string => id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  const names = contributes.configuration.flatMap((group) => Object.keys(group.properties)).map((id) => id.split('.').slice(1).map(words).join(': '));
  expect(names.length).toBeGreaterThan(20);
  expect(names.filter((name) => !guide.includes(`\n| ${name} |`))).toEqual([]);
});

it('packages every file the build writes and the pages load (.vscodeignore)', () => {
  const outputs = [...readFileSync('esbuild.mjs', 'utf8').matchAll(/outfile: '([^']+)'/g)].map((m) => m[1]);
  expect(outputs.length).toBeGreaterThanOrEqual(3);
  const kept = readFileSync('.vscodeignore', 'utf8').split('\n').filter((l) => l.startsWith('!')).map((l) => l.slice(1).trim());
  for (const file of outputs) expect(kept, `${file} is built but left out of the package`).toContain(file);
});

it('ships every icon the manifest names, and a 256 px PNG for the Marketplace', () => {
  interface Icons { icon: string; contributes: { languages: { icon?: { light: string; dark: string } }[]; viewsContainers: Record<string, { icon: string }[]>; views: Record<string, { icon?: string }[]> } }
  const pkg = read('package.json') as unknown as Icons;
  const c = pkg.contributes;
  const paths = [
    pkg.icon,
    ...c.languages.flatMap((l) => (l.icon ? [l.icon.light, l.icon.dark] : [])),
    ...Object.values(c.viewsContainers).flat().map((v) => v.icon),
    ...Object.values(c.views).flat().flatMap((v) => (v.icon ? [v.icon] : [])),
  ].map((p) => p.replace(/^\.\//, ''));
  expect(paths.length).toBeGreaterThanOrEqual(4);
  const kept = readFileSync('.vscodeignore', 'utf8').split('\n').filter((l) => l.startsWith('!')).map((l) => l.slice(1).trim());
  for (const file of paths) {
    expect(existsSync(file), `${file} is missing`).toBe(true);
    const shipped = kept.some((k) => k === file || (k.endsWith('/**') && file.startsWith(k.slice(0, -2))));
    expect(shipped, `${file} is left out of the package`).toBe(true);
  }
  // The Marketplace refuses SVG icons: a square PNG, 256 px for sharp screens (npm run icon).
  const png = readFileSync(pkg.icon);
  expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([256, 256]);
});

interface Step { id: string; title: string; description: string; media: { markdown: string }; completionEvents: string[] }
interface MenuEntry { command?: string; submenu?: string; when?: string; group?: string }
interface Contributes {
  commands: { command: string; title: string }[];
  menus: Record<string, MenuEntry[]>;
  submenus: { id: string; label: string }[];
  walkthroughs: { id: string; steps: Step[] }[];
  viewsWelcome: { view: string; contents: string }[];
  views: Record<string, { id: string; name: string; initialSize?: number; visibility?: string }[]>;
  configuration: { id: string; title: string; order: number; properties: Record<string, { order: number }> }[];
}

it('leads the first steps and the empty panel to commands, settings and views that exist', () => {
  const pkg = read('package.json') as unknown as { contributes: Contributes };
  const c = pkg.contributes;
  const commands = new Set(c.commands.map((x) => x.command));
  const views = new Set(Object.values(c.views).flat().map((v) => v.id));
  const settings = Object.assign({}, ...c.configuration.map((s) => s.properties)) as Record<string, unknown>;
  for (const language of ['package.nls.json', 'package.nls.fr.json']) {
    const texts = read(language) as Record<string, string>;
    const text = (key: string): string => texts[key.replace(/%/g, '')] ?? '';
    const shown = [...c.walkthroughs.flatMap((w) => w.steps.map((s) => s.description)), ...c.viewsWelcome.map((v) => v.contents)].map(text);
    const links = shown.flatMap((t) => [...t.matchAll(/\(command:([\w.]+)(\?[^)]*)?\)/g)]);
    expect(links.length).toBeGreaterThanOrEqual(12);
    for (const [, command, args] of links) {
      if (command !== 'workbench.action.openSettings') expect(commands, `${language}: ${command}`).toContain(command);
      if (args) expect(Array.isArray(JSON.parse(decodeURIComponent(args.slice(1))))).toBe(true);
    }
  }
  for (const step of c.walkthroughs.flatMap((w) => w.steps)) {
    for (const event of step.completionEvents) {
      const [kind, name] = event.split(':') as [string, string];
      if (kind === 'onCommand') expect(commands, event).toContain(name);
      if (kind === 'onView') expect(views, event).toContain(name);
      if (kind === 'onSettingChanged') expect(settings, event).toHaveProperty([name]);
    }
    // VS Code finds the French page by its name.
    expect(existsSync(step.media.markdown), step.media.markdown).toBe(true);
    expect(existsSync(step.media.markdown.replace(/\.md$/, '.nls.fr.md')), `${step.media.markdown} in French`).toBe(true);
  }
});

it('ships the example scripts, by name (writers may leave their own beside them)', () => {
  const kept = readFileSync('.vscodeignore', 'utf8').split('\n').filter((l) => l.startsWith('!examples'));
  expect(kept).toEqual(['!examples/demo.fountain', '!examples/bilingual.fountain']);
  for (const file of kept) expect(existsSync(file.slice(1))).toBe(true);
});

it('sorts the settings into sections, each with a name in both languages', () => {
  const { contributes: c } = read('package.json') as unknown as { contributes: Contributes };
  expect(c.configuration.map((s) => s.id.split('.')[1])).toEqual(['page', 'preview', 'checks', 'pdfAndHtml', 'finalDraft', 'editor', 'formatScript']);
  expect(c.configuration.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  // VS Code leaves the prefix out of a setting's name when the section has it as its id.
  for (const s of c.configuration) for (const key of Object.keys(s.properties)) expect(key.startsWith(`${s.id}.`), key).toBe(true);
  for (const language of ['package.nls.json', 'package.nls.fr.json']) {
    const texts = read(language) as Record<string, string>;
    for (const s of c.configuration) expect(texts[s.title.replace(/%/g, '')], `${language}: ${s.title}`).toBeTruthy();
  }
});

it('offers in the menus only commands that exist, and every text of the manifest in both languages', () => {
  const pkg = read('package.json');
  const { contributes: c } = pkg as unknown as { contributes: Contributes };
  const commands = new Set(c.commands.map((x) => x.command));
  const submenus = new Set(c.submenus.map((s) => s.id));
  for (const [menu, entries] of Object.entries(c.menus)) {
    for (const e of entries) {
      if (e.command) expect(commands, `${menu}: ${e.command}`).toContain(e.command);
      if (e.submenu) expect(submenus, `${menu}: ${e.submenu}`).toContain(e.submenu);
    }
  }
  const keys = new Set([...JSON.stringify(pkg).matchAll(/"%([\w.-]+)%"/g)].map((m) => m[1]!));
  expect(keys.size).toBeGreaterThan(100);
  for (const language of ['package.nls.json', 'package.nls.fr.json']) {
    const texts = read(language) as Record<string, string>;
    expect([...keys].filter((k) => !texts[k]), language).toEqual([]);
  }
});

it('shows every command of a script from the preview as from the script', () => {
  const { contributes: c } = read('package.json') as unknown as { contributes: Contributes };
  const conditions = new Set((c.menus['commandPalette'] ?? []).map((e) => e.when));
  expect([...conditions].sort()).toEqual(['editorLangId == fountain || activeWebviewPanelId =~ /^fountainScreenplayStudio\\./', 'false']);
  const above = c.menus['editor/title'] ?? [];
  expect(above.find((e) => e.submenu === 'fountainScreenplayStudio.export')?.when).toBe("editorLangId == fountain || activeWebviewPanelId == 'fountainScreenplayStudio.preview'");
  expect(c.menus['fountainScreenplayStudio.export']?.map((e) => e.command?.split('.').pop())).toEqual(['pdf', 'pdfOptions', 'html', 'fdx', 'fadein']);
});

it('starts the Script panel with Actions, seen whole, and the long lists closed', () => {
  const views = (read('package.json') as unknown as { contributes: Contributes }).contributes.views['fountainScreenplayStudio']!;
  expect(views.map((v) => v.id.split('.')[1])).toEqual(['actions', 'scenes', 'characters', 'places', 'headings', 'syntax']);
  // VS Code gives no height to a view without initialSize, and says nothing of a property it does not know.
  const total = views.reduce((n, v) => n + (v.initialSize ?? Number.NaN), 0);
  // Twelve lines of 22 px and the title in a window 768 px high (676 px for the panel).
  expect((676 * views[0]!.initialSize!) / total).toBeGreaterThanOrEqual(12 * 22 + 22);
  expect(views.filter((v) => v.visibility === 'collapsed').map((v) => v.id.split('.')[1])).toEqual(['places', 'headings', 'syntax']);
});
