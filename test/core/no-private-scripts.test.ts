/**
 * Writers test on their own scripts, which they drop in the project. None may enter the
 * repository: `.gitignore` refuses every script, and this test names the ones made up for it.
 */
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

const SCRIPT = /\.(fountain|fdx|fadein|highland|pdf|html)$/i;

const MADE_UP = [
  'examples/bilingual.fountain',
  'examples/demo.fountain',
  'scripts/pictures/The Last Train.fountain',
  'test/core/__snapshots__/demo.fdx',
  'test/core/__snapshots__/demo.pdf',
  'test/core/__snapshots__/fadein-reference.fdx',
  'test/core/__snapshots__/fadein-reference.imported.fountain',
  'test/fixtures/fdx/fadein-reference.fdx',
  'test/fixtures/fdx/fadein-reference.fountain',
  'test/fixtures/workspace/outline.fountain',
  'test/fixtures/workspace/sample.fountain',
];

const git = (...args: string[]) => spawnSync('git', args, { encoding: 'utf8' });
const inGit = git('rev-parse', '--is-inside-work-tree').status === 0;

it.skipIf(!inGit)('holds no script but those made up for the repository', () => {
  const scripts = git('ls-files', '-z').stdout.split('\0').filter((f) => SCRIPT.test(f));
  // The names of the others are not printed: they may be private.
  expect(scripts.filter((f) => !MADE_UP.includes(f)).length).toBe(0);
  expect(MADE_UP.filter((f) => !scripts.includes(f))).toEqual([]);
});

it.skipIf(!inGit)('refuses a script dropped anywhere', () => {
  const dropped = ['', 'examples/', 'docs/', 'test/fixtures/', 'test/fixtures/fdx/', 'test/fixtures/workspace/', 'test/core/__snapshots__/', 'test/core/__snapshots__/private/']
    .flatMap((dir) => ['fountain', 'fdx', 'fadein', 'highland', 'pdf', 'html'].map((ext) => `${dir}My script.${ext}`));
  const refused = git('check-ignore', '--no-index', ...dropped).stdout.split('\n').filter(Boolean);
  expect(dropped.filter((f) => !refused.includes(f))).toEqual([]);
});
