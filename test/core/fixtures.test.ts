/**
 * Snapshot of how the demonstration and reference files are read.
 * A change in these snapshots means the parser reads a real script differently:
 * review the diff before updating (`npx vitest run -u`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layout, layoutToText, lint, parse } from '../../src/core';
import { summarize } from './helpers';

const FILES = ['examples/demo.fountain', 'test/fixtures/fdx/fadein-reference.fountain'];

describe.each(FILES)('%s', (file) => {
  const script = parse(readFileSync(file, 'utf8'));

  it('is read as expected', async () => {
    const name = file.split('/').pop();
    await expect(summarize(script).join('\n') + '\n').toMatchFileSnapshot(`./__snapshots__/${name}.txt`);
  });

  it.each(['a4', 'letter'] as const)('is laid out as expected on %s paper', async (paper) => {
    const name = file.split('/').pop();
    await expect(layoutToText(layout(script, { paper }))).toMatchFileSnapshot(`./__snapshots__/${name}.layout-${paper}.txt`);
  });

  it('gets the expected checks', async () => {
    const name = file.split('/').pop();
    const source = readFileSync(file, 'utf8');
    const list = lint(script, source).map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity} ${d.ruleId}: ${d.message}`);
    await expect(list.join('\n') + '\n').toMatchFileSnapshot(`./__snapshots__/${name}.lint.txt`);
  });

  it('has no parse issue', () => {
    expect(script.issues).toEqual([]);
  });
});
