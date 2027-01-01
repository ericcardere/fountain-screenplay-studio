/** What people see on GitHub and on the Marketplace: links that lead somewhere, one address everywhere. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { problemFormAddress } from '../../src/core';

const read = (p: string): string => readFileSync(p, 'utf8');
const pkg = JSON.parse(read('package.json')) as { homepage: string; repository: { url: string }; bugs: { url: string } };
const REPOSITORY = pkg.repository.url.replace(/\.git$/, '');

/** The name GitHub and VS Code give a heading in a link. */
const anchor = (heading: string): string => heading.toLowerCase().replace(/[^\p{L}\p{N}\- ]/gu, '').trim().replace(/ /g, '-');

it('leads every link of the public pages to a file or a heading that exists', () => {
  for (const page of ['README.md', 'CHANGELOG.md', 'docs/guide.md']) {
    const text = read(page).replace(/^```[\s\S]*?^```/gm, '');
    const headings = new Set([...text.matchAll(/^#+ (.+)$/gm)].map((m) => anchor(m[1]!)));
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (target!.startsWith('#')) expect([...headings], `${page}: ${target}`).toContain(target!.slice(1));
      else if (!/^https:/.test(target!)) expect(existsSync(join(dirname(page), target!)), `${page}: ${target}`).toBe(true);
    }
  }
});

it('keeps each paragraph on one line, since some programs show every line break of the file', () => {
  const pages = ['README.md', 'CHANGELOG.md', 'docs/guide.md', ...readdirSync('media/walkthrough').map((f) => `media/walkthrough/${f}`)];
  const startsBlock = /^\s*([-*+] |\d+\. |#{1,6} |\||<!--|> )/;
  for (const page of pages) {
    const lines = read(page).replace(/^\s*```[\s\S]*?^\s*```/gm, '').split('\n');
    const cut = lines.filter((line, i) => i > 0 && line.trim() !== '' && lines[i - 1]!.trim() !== '' && (!startsBlock.test(line) || (line.startsWith('> ') && lines[i - 1]!.startsWith('> '))));
    expect(cut.map((l) => l.slice(0, 60)), page).toEqual([]);
  }
});

it('names every part and every subject of the guide at its top', () => {
  const guide = read('docs/guide.md').replace(/^```[\s\S]*?^```/gm, '');
  const contents = guide.slice(0, guide.indexOf('\n## '));
  expect([...guide.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]!).filter((h) => !contents.includes(`[${h}](#${anchor(h)})`))).toEqual([]);
});

it('shows pictures that are described, sharp, used and packaged, with nothing hidden in them', () => {
  const used = new Set<string>();
  for (const page of ['README.md', 'docs/guide.md']) {
    const text = read(page);
    expect(text, `${page}: VS Code stretches the pictures written ![…](…), use <img>`).not.toContain('![');
    for (const [tag] of text.matchAll(/<img[^>]*>/g)) {
      const [, src, width] = /^<img src="([^"]+)" width="(\d+)" alt="[^"]{20,}">$/.exec(tag) ?? [];
      expect(src, `${page}: ${tag}`).toBeDefined();
      const file = join(dirname(page), src!);
      used.add(file);
      // Twice as many pixels as its size on the page, for the screens of today.
      expect(readFileSync(file).readUInt32BE(16), file).toBeGreaterThanOrEqual(2 * Number(width));
    }
  }
  const files = readdirSync('docs/images').map((f) => join('docs/images', f));
  expect(files.filter((f) => !used.has(f))).toEqual([]);
  let weight = 0;
  for (const file of files) {
    const png = readFileSync(file);
    weight += png.length;
    const parts = new Set<string>();
    for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) parts.add(png.toString('latin1', at + 4, at + 8));
    // The picture and its colours: no text, date or name of a program.
    expect([...parts].filter((p) => !['IHDR', 'sRGB', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(p)), file).toEqual([]);
  }
  expect(weight).toBeLessThan(3_000_000);
  expect(read('.vscodeignore').split('\n')).toContain('!docs/images/**');
});

it('names only commands that exist', () => {
  const { contributes } = JSON.parse(read('package.json')) as { contributes: { commands: { title: string }[] } };
  const nls = JSON.parse(read('package.nls.json')) as Record<string, string>;
  const titles = contributes.commands.map((c) => nls[c.title.replace(/%/g, '')] ?? c.title);
  for (const page of ['README.md', 'docs/guide.md', ...readdirSync('media/walkthrough').filter((f) => !f.includes('.nls.')).map((f) => `media/walkthrough/${f}`)]) {
    for (const [, name] of read(page).matchAll(/\*\*Fountain: ([^*]+)\*\*/g)) expect(titles, page).toContain(name);
  }
});

it('has one address, in the manifest and in the pages', () => {
  expect(pkg.homepage).toBe(`${REPOSITORY}#readme`);
  expect(pkg.bugs.url).toBe(`${REPOSITORY}/issues`);
  const ours = [...read('README.md').matchAll(/https:\/\/github\.com\/[\w-]+\/[\w-]+/g)].map((m) => m[0]);
  expect(ours.length).toBeGreaterThan(0);
  expect(new Set(ours)).toEqual(new Set([REPOSITORY]));
});

it('fills in the form for a problem with two versions and the system, and nothing else', () => {
  const address = new URL(problemFormAddress(pkg.bugs.url, { extension: '1.2.3', vscode: '1.90.0', system: 'macOS' }));
  expect(address.origin + address.pathname).toBe(`${REPOSITORY}/issues/new`);
  expect(Object.fromEntries(address.searchParams)).toEqual({ template: 'problem.yml', extension: '1.2.3', vscode: '1.90.0', system: 'macOS' });
  const form = read('.github/ISSUE_TEMPLATE/problem.yml');
  for (const field of ['extension', 'vscode', 'system']) expect(form).toContain(`\n    id: ${field}\n`);
  expect(form).toContain('do not attach your script');
});
