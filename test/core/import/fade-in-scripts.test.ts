/**
 * Real scripts written in Fade In, checked against what Fade In printed.
 *
 * The scripts are private: the author keeps them on their own machine, never in the
 * repository. Each is a Fade In file and the PDF Fade In printed from it (saved as PDF from
 * Fade In or from its print dialog), under the same name ("Script.fadein", "Script.pdf"), in
 * test/core/__snapshots__/ or a folder inside it. A file our export wrote and Fade In then
 * printed checks the export: the import of it must print what Fade In printed.
 * A Final Draft file or a Fountain file of the same name is the same script as Fade In
 * exported it. Files produced by the tests go to test/core/__snapshots__/private/, which
 * git ignores, as it does the scripts. Without such files, or without Poppler's pdftohtml
 * to read the PDF, the tests are skipped.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fadeInDocument, fadeInFile, fromFadeIn, fromFdx, layout, layoutToText, parse, toFadeIn, type LayoutOptions } from '../../../src/core';
import { differences, fadeInPage, layoutPieces, pdfPieces, readPdf, straightQuotes } from './printedScript';

const DIR = 'test/core/__snapshots__';

interface Script {
  readonly name: string;
  readonly fadein: string;
  readonly pdf: string;
  /** The same script as Fade In exported it to Final Draft and to Fountain, when they are there. */
  readonly fdx?: string;
  readonly fountain?: string;
}

/** Each Fade In file that has the PDF Fade In printed from it beside it. */
function privateScripts(): Script[] {
  if (!existsSync(DIR)) return [];
  const folders = [DIR, ...readdirSync(DIR).filter((f) => f !== 'private').map((f) => join(DIR, f)).filter((f) => statSync(f).isDirectory())];
  return folders.flatMap((folder) => {
    const files = readdirSync(folder);
    return files.flatMap((file): Script[] => {
      if (!file.toLowerCase().endsWith('.fadein')) return [];
      const name = file.slice(0, -'.fadein'.length);
      // Names compared as text: macOS may write the accents of one file decomposed (e + ´) and not of another.
      const beside = (extension: string): string | undefined => {
        const found = files.find((f) => f.normalize('NFC') === `${name}.${extension}`.normalize('NFC'));
        return found === undefined ? undefined : join(folder, found);
      };
      const pdf = beside('pdf');
      if (!pdf) return [];
      return [{ name, fadein: join(folder, file), pdf, fdx: beside('fdx'), fountain: beside('fountain') }];
    });
  });
}

/** The printed body pages, as text (title page and non-printing annotations left out). */
function pages(src: string, options: Partial<LayoutOptions>): string {
  const r = layout(parse(src), options);
  return layoutToText({ ...r, pages: r.pages.filter((p) => p.kind === 'body') })
    .split('\n')
    .filter((l) => !l.startsWith('»'))
    .join('\n');
}

/**
 * A centred line may happen to start where another element starts, and the PDF says no
 * more than where a line stands: the same text, centred here and of another kind there,
 * is not a difference.
 */
function butCentredLines(report: readonly string[]): string[] {
  const text = (line: string): string => line.replace(/^[-+] [^:]+: [^:]+: /, '');
  return report.filter((line, i) => {
    const other = line.startsWith('+ here: centered: ') ? report[i + 1] : line.startsWith('- ') ? report[i - 1] : undefined;
    const pair = other !== undefined && (line.startsWith('+') ? other.startsWith('- ') : other.startsWith('+ here: centered: '));
    return !(pair && text(other) === text(line));
  });
}

const scripts = privateScripts();

describe.skipIf(!scripts.length)('Real scripts written in Fade In (private files)', () => {
  for (const script of scripts) {
    describe(script.name, () => {
      const xml = fadeInDocument(new Uint8Array(readFileSync(script.fadein)), (d) => new Uint8Array(inflateRawSync(d)));
      const page = fadeInPage(xml);
      const options: Partial<LayoutOptions> = { paper: page.paper, boldSceneHeadings: page.boldSceneHeadings };
      const imported = fromFadeIn(xml);
      // Read once, lazily: pdftohtml takes a moment on a long script.
      let pdf: ReturnType<typeof readPdf> | undefined;
      const printed = (): NonNullable<ReturnType<typeof readPdf>> | null => (pdf === undefined ? (pdf = readPdf(script.pdf)) : pdf);

      it('imports as before (the Fountain text, kept apart)', async () => {
        await expect(imported.fountain).toMatchFileSnapshot(`../__snapshots__/private/${script.name}.fadein.imported.fountain`);
        expect(imported.unknownTypes).toEqual([]);
      });

      it('prints what Fade In printed: same text, same elements, same bold and italics', (ctx) => {
        const theirs = printed();
        if (!theirs) return ctx.skip('pdftohtml (Poppler) is not installed');
        const ours = layoutPieces(layout(parse(imported.fountain), options), page);
        expect(butCentredLines(differences(pdfPieces(theirs, page), ours, 'Fade In'))).toEqual([]);
      });

      it('takes about as many pages as in Fade In (pages break by its rules there, by ours here)', (ctx) => {
        const theirs = printed();
        if (!theirs) return ctx.skip('pdftohtml (Poppler) is not installed');
        const title = layout(parse(imported.fountain), options).pages.filter((p) => p.kind !== 'body').length;
        const ours = layout(parse(imported.fountain), options).pages.length - title;
        const fadeIn = theirs.length - (page.titleText ? 1 : 0);
        expect(Math.abs(ours - fadeIn) / fadeIn).toBeLessThan(0.03);
      });

      it('gives back the same pages after an export to Fade In', () => {
        const file = fadeInFile(toFadeIn(parse(imported.fountain), { paper: page.paper }), (d) => new Uint8Array(deflateRawSync(d)));
        const back = fromFadeIn(fadeInDocument(file, (d) => new Uint8Array(inflateRawSync(d)))).fountain;
        expect(pages(back, options)).toBe(pages(imported.fountain, options));
      });

      it.skipIf(!script.fdx)('reads the same script from the Final Draft file Fade In exported, but for what that export changed', async () => {
        const fromFinalDraft = layoutPieces(layout(parse(fromFdx(readFileSync(script.fdx!, 'utf8')).fountain), options), page);
        const ours = layoutPieces(layout(parse(imported.fountain), options), page);
        const report = differences(straightQuotes(fromFinalDraft), straightQuotes(ours), 'from its Final Draft export').join('\n');
        await expect(`${report}\n`).toMatchFileSnapshot(`../__snapshots__/private/${script.name}.fadein-fdx.differences.txt`);
      });

      it.skipIf(!script.fountain)('reads the same script as the Fountain file Fade In exported, but for what that export changed', async () => {
        const theirs = layoutPieces(layout(parse(readFileSync(script.fountain!, 'utf8')), options), page);
        const ours = layoutPieces(layout(parse(imported.fountain), options), page);
        const report = differences(straightQuotes(theirs), straightQuotes(ours), 'its Fountain export').join('\n');
        await expect(`${report}\n`).toMatchFileSnapshot(`../__snapshots__/private/${script.name}.fadein-fountain.differences.txt`);
      });
    });
  }
});
