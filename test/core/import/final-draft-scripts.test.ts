/**
 * Real scripts written in Final Draft, checked against what Final Draft printed.
 *
 * The scripts are private: the author keeps them on their own machine, never in the
 * repository. Each is a Final Draft file and the PDF Final Draft printed from it, put in
 * test/core/__snapshots__/ under names that start alike ("Script.pdf" with "Script.fdx" or
 * "Script (1).fdx"). A Fountain file whose name starts the same way is the same script
 * converted by another program (Highland 2, for one). Files produced by the tests go to
 * test/core/__snapshots__/private/, which git ignores. Without such files, or without
 * Poppler's pdftohtml to read the PDF, the tests are skipped.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fromFdx, layout, layoutToText, parse, toFdx, type LayoutOptions } from '../../../src/core';
import { differences, finalDraftPage, layoutPageStarts, layoutPieces, pdfPageStarts, pdfPieces, readPdf } from './printedScript';

const DIR = 'test/core/__snapshots__';

interface Script {
  readonly name: string;
  readonly fdx: string;
  readonly pdf: string;
  /** The same script in Fountain, written by other programs. */
  readonly others: readonly string[];
}

/** Each PDF printed by Final Draft that has its Final Draft file beside it. */
function privateScripts(): Script[] {
  if (!existsSync(DIR)) return [];
  const files = readdirSync(DIR);
  return files.flatMap((file) => {
    if (!file.endsWith('.pdf')) return [];
    const name = file.slice(0, -'.pdf'.length);
    if (!/\/Creator \(Final Draft/.test(readFileSync(join(DIR, file), 'latin1'))) return [];
    const fdx = files.find((f) => f.endsWith('.fdx') && f.startsWith(name));
    if (!fdx) return [];
    const others = files.filter((f) => f.endsWith('.fountain') && f.startsWith(name));
    return [{ name, fdx: join(DIR, fdx), pdf: join(DIR, file), others: others.map((f) => join(DIR, f)) }];
  });
}

/**
 * Final Draft prints struck-out text, struck through; the import keeps it in boneyard
 * (cut by the writer, kept, not printed). To compare the printed text, the strike is taken off.
 */
const withoutStrikes = (fdx: string): string =>
  fdx.replace(/\bStyle="([^"]*)"/g, (_m, style: string) => `Style="${style.split('+').filter((s) => s !== 'Strikeout').join('+')}"`);

/** The printed body pages, as text (title page and non-printing annotations left out). */
function pages(src: string, options: Partial<LayoutOptions>): string {
  const r = layout(parse(src), options);
  return layoutToText({ ...r, pages: r.pages.filter((p) => p.kind === 'body') })
    .split('\n')
    .filter((l) => !l.startsWith('»'))
    .join('\n');
}

const scripts = privateScripts();

describe.skipIf(!scripts.length)('Real scripts written in Final Draft (private files)', () => {
  for (const script of scripts) {
    describe(script.name, () => {
      const fdx = readFileSync(script.fdx, 'utf8');
      const page = finalDraftPage(fdx);
      const options: Partial<LayoutOptions> = { paper: page.paper, boldSceneHeadings: page.boldSceneHeadings };
      const imported = fromFdx(fdx).fountain;
      // Read once, lazily: pdftohtml takes a moment on a long script.
      let pdf: ReturnType<typeof readPdf> | undefined;
      const printed = (): NonNullable<ReturnType<typeof readPdf>> | null => (pdf === undefined ? (pdf = readPdf(script.pdf)) : pdf);

      it('imports as before (the Fountain text, kept apart)', async () => {
        await expect(imported).toMatchFileSnapshot(`../__snapshots__/private/${script.name}.imported.fountain`);
      });

      it('prints what Final Draft printed: same text, same elements, same bold and italics', (ctx) => {
        const fd = printed();
        if (!fd) return ctx.skip('pdftohtml (Poppler) is not installed');
        // (CONT'D) after a speech broken by action is left out: the import does not add it (the author's choice).
        const ours = layoutPieces(layout(parse(fromFdx(withoutStrikes(fdx)).fountain), options));
        expect(differences(pdfPieces(fd, page), ours)).toEqual([]);
      });

      it('starts a new page where Final Draft starts one with a centred line (an act)', (ctx) => {
        const fd = printed();
        if (!fd) return ctx.skip('pdftohtml (Poppler) is not installed');
        const acts = pdfPageStarts(fd, page).filter((s) => s.startsWith('centered: '));
        expect(layoutPageStarts(layout(parse(imported), options))).toEqual(expect.arrayContaining(acts));
      });

      it('gives back the same pages after an export to Final Draft', () => {
        expect(pages(fromFdx(toFdx(parse(imported), { paper: page.paper })).fountain, options)).toBe(pages(imported, options));
      });

      for (const other of script.others) {
        it(`reads ${basename(other)} as it prints in Final Draft, but for what that conversion lost`, async (ctx) => {
          const fd = printed();
          if (!fd) return ctx.skip('pdftohtml (Poppler) is not installed');
          const ours = layoutPieces(layout(parse(readFileSync(other, 'utf8')), options));
          const report = differences(pdfPieces(fd, page), ours).join('\n');
          await expect(`${report}\n`).toMatchFileSnapshot(`../__snapshots__/private/${basename(other)}.differences.txt`);
        });
      }
    });
  }
});
