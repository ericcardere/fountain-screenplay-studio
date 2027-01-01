/**
 * The sample scripts of fountain.io, each in three forms: the Fountain text, a Final Draft
 * file of the same script, and the PDF Final Draft printed from that file. They test the
 * import, both exports and the round trips on real scripts (Big Fish: 122 pages).
 *
 * They are not ours to publish: `npm run samples` downloads them into test/fixtures/samples/,
 * which git ignores. Without them, or without Poppler's pdftohtml, the tests are skipped.
 * The differences found are written to test/core/__snapshots__/private/samples/ (ignored too).
 */
import { existsSync, readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fromFdx, layout, layoutToText, parse, toFdx, toPdf, type LayoutOptions, type PdfFonts } from '../../src/core';
import { elements, parseXml, textContent } from '../../src/core/import/xml';
import { differences, finalDraftPage, layoutPage, layoutPieces, pdfPieces, readPdf, straightQuotes } from './import/printedScript';

const DIR = 'test/fixtures/samples';
const REPORTS = '__snapshots__/private/samples';

/**
 * How many differences each check finds, and why. The Fountain text and the Final Draft file
 * of a sample are two versions of the script, written at different times by different means.
 */
const SAMPLES = [
  { name: 'Brick-&-Steel', importDifferences: 0, sourceDifferences: 0 },
  {
    name: 'The-Last-Birthday-Card',
    importDifferences: 0,
    // Typos corrected in one version only (four), ™ printed "tm", a missing blank line after a
    // speech in the Fountain text, THE END bold in Final Draft only, and three "FADE OUT." that
    // Fountain reads as action (a transition ends in "TO:" unless forced with ">").
    sourceDifferences: 28,
  },
  {
    name: 'Big-Fish',
    // Final Draft's file has FADE IN in bold, its PDF does not.
    importDifferences: 2,
    // The epigraph is on the title page in Final Draft, in the script in Fountain; "INTERCUT WITH:"
    // and "CUT TO BLACK." are action in Fountain (no "TO:" at the end); italics spread over several
    // lines of a song stay asterisks (emphasis does not cross line breaks); one word bold in
    // Fountain only.
    sourceDifferences: 15,
  },
] as const;

const present = SAMPLES.filter((s) => ['fountain', 'fdx', 'pdf'].every((ext) => existsSync(`${DIR}/${s.name}.${ext}`)));

/** The fonts as VS Code reads files: Node Buffers. */
const font = (style: string): Buffer => readFileSync(`media/fonts/CourierPrime-${style}.ttf`);
const FONTS: PdfFonts = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };

/** The printed body pages, as text. */
function pages(src: string, options: Partial<LayoutOptions>): string {
  const r = layout(parse(src), options);
  return layoutToText({ ...r, pages: r.pages.filter((p) => p.kind === 'body') })
    .split('\n')
    .filter((l) => !l.startsWith('»'))
    .join('\n');
}

/** Each paragraph of a Final Draft file: its type, and its text reduced to letters and digits in capitals. */
function paragraphs(fdx: string): { type: string; text: string }[] {
  const content = elements(parseXml(fdx), 'Content')[0];
  if (!content) return [];
  return elements(content, 'Paragraph').flatMap((p) => {
    const text = elements(p, 'Text')
      .map(textContent)
      .join('')
      .replace(/[‘’]/g, "'")
      .toUpperCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
    return text ? [{ type: p.attrs['Type'] ?? 'General', text }] : [];
  });
}

/** Pairs of paragraphs with the same text, in order (longest common subsequence). */
function sameText<T extends { text: string }>(a: readonly T[], b: readonly T[]): [T, T][] {
  const common = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i]![j] = a[i]!.text === b[j]!.text ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
  }
  const pairs: [T, T][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i]!.text === b[j]!.text) pairs.push([a[i++]!, b[j++]!]);
    else if (common[i + 1]![j]! >= common[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

describe.skipIf(!present.length)('fountain.io samples (npm run samples)', () => {
  for (const sample of present) {
    describe(sample.name, () => {
      const source = readFileSync(`${DIR}/${sample.name}.fountain`, 'utf8');
      const fdx = readFileSync(`${DIR}/${sample.name}.fdx`, 'utf8');
      const page = finalDraftPage(fdx);
      const options: Partial<LayoutOptions> = { paper: page.paper, boldSceneHeadings: page.boldSceneHeadings };
      const imported = fromFdx(fdx).fountain;
      let pdf: ReturnType<typeof readPdf> | undefined;
      const printed = (): ReturnType<typeof readPdf> => (pdf === undefined ? (pdf = readPdf(`${DIR}/${sample.name}.pdf`)) : pdf);

      it('imports the Final Draft file as Final Draft printed it', async (ctx) => {
        const fd = printed();
        if (!fd) return ctx.skip('pdftohtml (Poppler) is not installed');
        const found = differences(pdfPieces(fd, page), layoutPieces(layout(parse(imported), options), page));
        await expect(`${found.join('\n')}\n`).toMatchFileSnapshot(`${REPORTS}/${sample.name}.import.txt`);
        expect(found).toHaveLength(sample.importDifferences);
      });

      it('reads the Fountain text as Final Draft printed its own version (quotes aside)', async (ctx) => {
        const fd = printed();
        if (!fd) return ctx.skip('pdftohtml (Poppler) is not installed');
        const found = differences(straightQuotes(pdfPieces(fd, page)), straightQuotes(layoutPieces(layout(parse(source), options), page)));
        await expect(`${found.join('\n')}\n`).toMatchFileSnapshot(`${REPORTS}/${sample.name}.fountain.txt`);
        expect(found).toHaveLength(sample.sourceDifferences);
      });

      it('exports a PDF that prints exactly the layout (read back with Poppler)', (ctx) => {
        const script = parse(source);
        const bytes = toPdf(script, { fonts: FONTS, compress: (d) => new Uint8Array(deflateSync(d)) }, { paper: 'letter' }).bytes;
        const back = readPdf(bytes);
        if (!back) return ctx.skip('pdftohtml (Poppler) is not installed');
        const result = layout(script, { paper: 'letter' });
        const ours = layoutPage(result);
        expect(differences(pdfPieces(back, ours), layoutPieces(result, ours))).toEqual([]);
      });

      it('exports to Final Draft with the elements of the Final Draft version', () => {
        // Where the text is the same, the element is too, but for what Fountain reads as action:
        // transitions without "TO:" and headings without INT./EXT. (A RIVER.), which are typed as such in Final Draft.
        const asAction = new Set(['Transition', 'Scene Heading', 'General']);
        const pairs = sameText(paragraphs(fdx), paragraphs(toFdx(parse(source), { paper: page.paper })));
        const others = pairs.filter(([theirs, ours]) => theirs.type !== ours.type && !(ours.type === 'Action' && asAction.has(theirs.type)));
        expect(others.map(([theirs, ours]) => `${theirs.type} → ${ours.type}: ${theirs.text.slice(0, 40)}`)).toEqual([]);
        expect(pairs.length).toBeGreaterThan(paragraphs(fdx).length * 0.9);
      });

      it('gives back the same pages after an export to Final Draft and an import', () => {
        expect(pages(fromFdx(toFdx(parse(source), { paper: page.paper })).fountain, options)).toBe(pages(source, options));
        expect(pages(fromFdx(toFdx(parse(imported), { paper: page.paper })).fountain, options)).toBe(pages(imported, options));
      });
    });
  }
});
