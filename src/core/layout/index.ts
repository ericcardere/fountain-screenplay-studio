import type { Script } from '../ast';
import { buildBlocks } from './blocks';
import { pageGeometry } from './geometry';
import { paginate } from './paginate';
import { layoutTitlePage, printsTitlePage } from './titlePage';
import { titleFont } from '../fonts';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutOptions, type LayoutResult, type Page } from './types';

export * from './types';
export { pageGeometry } from './geometry';
export { pageNumberColumn } from './paginate';
export { pageAt, pageStarts, type PageStart } from './pageStarts';

/** Every layout option, so that none is forgotten in the key below. */
const OPTION_NAMES = Object.keys({
  paper: 0,
  moreLabel: 0,
  continuedLabel: 0,
  boldSceneHeadings: 0,
  printNotes: 0,
  translations: 0,
  lyricsSymbol: 0,
} satisfies Record<keyof LayoutOptions, 0>) as readonly (keyof LayoutOptions)[];

/**
 * Layouts already made, per syntax tree and set of options. A tree never changes, so neither
 * do its layouts: the preview, the status bar, the statistics and the page marks of one
 * version of a script share a single layout. Dropped with the tree.
 */
const made = new WeakMap<Script, Map<string, LayoutResult>>();

/** Lays out a script on pages. The title page, if any, comes first and is not numbered. */
export function layout(script: Script, options: Partial<LayoutOptions> = {}): LayoutResult {
  const all: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...options };
  // Only the layout's own options count: callers pass larger sets (those of an export).
  const opts = Object.fromEntries(OPTION_NAMES.map((name) => [name, all[name]])) as unknown as LayoutOptions;
  const key = JSON.stringify(OPTION_NAMES.map((name) => opts[name] ?? null));
  let byOptions = made.get(script);
  if (!byOptions) made.set(script, (byOptions = new Map()));
  let result = byOptions.get(key);
  if (!result) byOptions.set(key, (result = layOut(script, opts)));
  return result;
}

function layOut(script: Script, opts: LayoutOptions): LayoutResult {
  const geometry = pageGeometry(opts.paper);
  const { blocks, trailing } = buildBlocks(script, opts);
  const body = paginate(blocks, trailing, geometry.linesPerPage, opts);
  const pages: Page[] = printsTitlePage(script.titlePage) ? [layoutTitlePage(script.titlePage, geometry.linesPerPage, titleFont(script)), ...body] : body;
  return { geometry, pages };
}

/**
 * Plain-text rendering of a layout (one character per column), for tests and
 * debugging. Annotations are shown as "» section", "= synopsis", "[[note]]".
 */
export function layoutToText(result: LayoutResult): string {
  const out: string[] = [];
  result.pages.forEach((p, i) => {
    out.push(`──── page ${i + 1}${p.kind === 'title' ? ' (title)' : ''}${p.number ? ` [${p.number}]` : ''} ────`);
    for (const e of p.entries) {
      if (e.type === 'annotation') {
        const a = e.annotation;
        out.push(a.kind === 'section' ? `» ${'#'.repeat(a.depth)} ${a.text}` : a.kind === 'synopsis' ? `» = ${a.text}` : `» [[${a.text}]]`);
        continue;
      }
      let line = '';
      for (const it of [...e.row.items].sort((a, b) => a.col - b.col)) {
        const text = it.runs.map((r) => (r.note !== undefined ? '' : r.text)).join('');
        if (line.length < it.col) line += ' '.repeat(it.col - line.length);
        line += text;
      }
      out.push(line.trimEnd());
    }
  });
  return out.join('\n') + '\n';
}
