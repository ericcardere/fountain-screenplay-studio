/**
 * Export to Final Draft (.fdx).
 *
 * The structure follows a real file exported by FadeIn
 * (test/fixtures/fdx/fadein-reference.fdx): only elements and attributes found in
 * that file are written (a test checks it), and the tab stop of Final Draft's own headers.
 * See docs/fdx.md for every mapping decision.
 */

import type { Script, TitlePage } from '../ast';
import { titleFont, type FontSpec } from '../fonts';
import { FORMAT } from '../layout/geometry';
import { layout } from '../layout';
import { eighthsOf, formatEighths, layoutPositions } from '../layout/positions';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutOptions } from '../layout/types';
import { BEAMED_NOTES, EIGHTH_NOTE } from '../notes';
import type { PageTexts } from '../pageTexts';
import { completionLists, DEFAULT_PARAGRAPH_OPTIONS, paragraphsOf, titlePageRows, type Para, type ParagraphOptions, type Run } from './paragraphs';
import { XmlWriter, type Attributes } from './xml';

/**
 * Page settings (paper, labels, bold scene headings) shared with the preview, plus export
 * choices, and the header and the footer as printed (see pageTexts.ts).
 */
export interface FdxOptions extends LayoutOptions, ParagraphOptions, Partial<Pick<PageTexts, 'header' | 'footer'>> {}

export const DEFAULT_FDX_OPTIONS: FdxOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...DEFAULT_PARAGRAPH_OPTIONS };

/** Page and length (in eighths) of each scene, from the layout engine. */
function sceneMetrics(script: Script, options: FdxOptions): Map<number, { page: number; length: string }> {
  const result = layout(script, {
    paper: options.paper,
    moreLabel: options.moreLabel,
    continuedLabel: options.continuedLabel,
    boldSceneHeadings: options.boldSceneHeadings,
    lyricsSymbol: options.lyricsSymbol,
  });
  const { linesPerPage: lpp, headings, totalRows } = layoutPositions(result);
  const starts = [...headings.entries()].sort((a, b) => a[1] - b[1]);
  const out = new Map<number, { page: number; length: string }>();
  starts.forEach(([line, from], i) => {
    const to = starts[i + 1]?.[1] ?? totalRows;
    out.set(line, { page: Math.floor(from / lpp) + 1, length: formatEighths(eighthsOf(Math.max(1, to - from), lpp)) });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Writing

function inches(columns: number): string {
  return (columns / 10).toFixed(2);
}

/**
 * Final Draft's Courier has no musical note and prints a blank in its place. Courier New has these
 * two, as wide as the letters around them: Final Draft writes them in it when they are typed there.
 */
const NOTE_FONT = 'Courier New';
const NOTES = new RegExp(`([${EIGHTH_NOTE}${BEAMED_NOTES}]+)`);

/** Runs, in a font the writer chose when there is one (its style added to that of each run). */
function writeRuns(w: XmlWriter, r: readonly Run[], font?: FontSpec): void {
  for (const run of r) {
    if (!font) {
      const style: Attributes = run.style ? [['Style', run.style]] : [];
      run.text.split(NOTES).forEach((part, i) => {
        // Cut this way, the odd parts are the notes and the even ones what stands around them.
        if (part || !run.text) w.text('Text', part, i % 2 ? [['Font', NOTE_FONT], ...style] : style);
      });
      continue;
    }
    const style = [...new Set([...(font.bold ? ['Bold'] : []), ...(font.italic ? ['Italic'] : []), ...run.style.split('+').filter(Boolean)])].join('+');
    w.text('Text', run.text, [['Font', font.family], ['Size', String(font.size)], ['Style', style]]);
  }
}

function writeNote(w: XmlWriter, text: string): void {
  w.open('ScriptNote');
  for (const line of text.split('\n')) {
    w.open('Paragraph');
    w.text('Text', line);
    w.close('Paragraph');
  }
  w.close('ScriptNote');
}

function writePara(w: XmlWriter, p: Para): void {
  const attributes: Attributes = p.dual
    ? []
    : [
        ['Type', p.type],
        ['Number', p.number],
        ['Alignment', p.center ? 'Center' : undefined],
        ['StartsNewPage', p.startsNewPage ? 'Yes' : undefined],
      ];
  if (p.dual) {
    w.open('Paragraph', p.startsNewPage ? [['StartsNewPage', 'Yes']] : []);
    for (const n of p.notes) writeNote(w, n);
    w.open('DualDialogue');
    for (const d of p.dual) writePara(w, d);
    w.close('DualDialogue');
    w.close('Paragraph');
    return;
  }
  if (p.runs.length === 0 && p.notes.length === 0 && !p.scene) {
    w.empty('Paragraph', attributes);
    return;
  }
  w.open('Paragraph', attributes);
  if (p.scene) {
    const props: Attributes = [
      ['Length', p.scene.length],
      ['Page', p.scene.page],
      ['Title', ''],
    ];
    if (p.summary?.length) {
      w.open('SceneProperties', props);
      w.open('Summary');
      for (const line of p.summary) {
        w.open('Paragraph');
        w.text('Text', line);
        w.close('Paragraph');
      }
      w.close('Summary');
      w.close('SceneProperties');
    } else {
      w.empty('SceneProperties', props);
    }
  }
  for (const n of p.notes) writeNote(w, n);
  writeRuns(w, p.runs, p.font);
  w.close('Paragraph');
}

/** Where the page number ends when a header stands before it, in inches: the tab stop of Final Draft's own templates. */
const NUMBER_TAB = '7.25';

/**
 * What the pages of the script have around them: the page number at the top right, from the
 * second page on, and the header of the script at the left of the same line; its footer, on
 * every page.
 */
function writeHeaderAndFooter(w: XmlWriter, header: string, footer: string): void {
  const paragraph = (alignment: 'Left' | 'Right'): Attributes => [
    ['Alignment', alignment],
    ['FirstIndent', '0.00'],
    ['Leading', 'Regular'],
    ['LeftIndent', inches(FORMAT.action.left)],
    ['RightIndent', '-1.00'],
    ['SpaceBefore', 0],
    ['Spacing', 1],
    ['StartsNewPage', 'No'],
  ];
  const visible = footer ? 'Yes' : 'No';
  w.open('HeaderAndFooter', [['HeaderFirstPage', 'No'], ['HeaderVisible', 'Yes'], ['FooterFirstPage', visible], ['FooterVisible', visible], ['StartingPage', 1]]);
  w.open('Header');
  w.open('Paragraph', paragraph(header ? 'Left' : 'Right'));
  if (header) w.text('Text', `${header}\t`);
  w.empty('DynamicLabel', [['Type', 'Page #']]);
  w.text('Text', '.');
  if (header) {
    w.open('Tabstops');
    w.empty('Tabstop', [['Position', NUMBER_TAB], ['Type', 'Right']]);
    w.close('Tabstops');
  }
  w.close('Paragraph');
  w.close('Header');
  w.open('Footer');
  if (footer) {
    w.open('Paragraph', paragraph('Left'));
    w.text('Text', footer);
    w.close('Paragraph');
  } else {
    w.empty('Paragraph', paragraph('Right'));
  }
  w.close('Footer');
  w.close('HeaderAndFooter');
}

/**
 * The title page as Final Draft stores it: one General paragraph per line, empty
 * paragraphs placing the blocks vertically (centred block a third of the way down,
 * the others at the bottom).
 */
function writeTitlePage(w: XmlWriter, tp: TitlePage | null, font: FontSpec | null): void {
  w.open('TitlePage');
  w.open('HeaderAndFooter', [
    ['FooterFirstPage', 'Yes'],
    ['FooterVisible', 'No'],
    ['HeaderFirstPage', 'No'],
    ['HeaderVisible', 'Yes'],
    ['StartingPage', 1],
  ]);
  w.open('Header');
  w.open('Paragraph', [['Alignment', 'Right'], ['FirstIndent', '0.00'], ['Leading', 'Regular'], ['LeftIndent', inches(FORMAT.action.left)], ['RightIndent', '-1.00'], ['SpaceBefore', 0], ['Spacing', 1], ['StartsNewPage', 'No']]);
  w.empty('DynamicLabel', [['Type', 'Page #']]);
  w.text('Text', '.');
  w.close('Paragraph');
  w.close('Header');
  w.open('Footer');
  w.empty('Paragraph', [['Alignment', 'Right'], ['FirstIndent', '0.00'], ['Leading', 'Regular'], ['LeftIndent', inches(FORMAT.action.left)], ['RightIndent', '-1.00'], ['SpaceBefore', 0], ['Spacing', 1], ['StartsNewPage', 'No']]);
  w.close('Footer');
  w.close('HeaderAndFooter');
  w.open('Content');
  for (const row of titlePageRows(tp, font)) {
    const a: Attributes = [['Type', 'General'], ['Alignment', row.align], ['LeftIndent', inches(FORMAT.action.left)], ['RightIndent', inches(FORMAT.action.right)], ['SpaceBefore', 0], ['Spacing', '1.0'], ['StartsNewPage', 'No']];
    if (!row.runs || row.runs.length === 0) {
      w.empty('Paragraph', a);
      continue;
    }
    w.open('Paragraph', a);
    writeRuns(w, row.runs, row.font);
    w.close('Paragraph');
  }
  w.close('Content');
  w.close('TitlePage');
}

const FONT: Attributes = [
  ['AdornmentStyle', 0],
  ['Background', '#FFFFFFFFFFFF'],
  ['Color', '#000000000000'],
  ['RevisionID', 0],
  ['Font', 'Courier Final Draft'],
  ['Size', 12],
];

function writeElementSettings(w: XmlWriter, boldHeadings: boolean): void {
  const settings: { type: string; caps: boolean; bold?: boolean; left: number; right: number; first?: string; align?: string; space: number; paginate: string; ret: string; shortcut: number }[] = [
    { type: 'General', caps: false, left: FORMAT.action.left, right: FORMAT.action.right, space: 0, paginate: 'General', ret: 'General', shortcut: 0 },
    { type: 'Scene Heading', caps: true, bold: boldHeadings, left: FORMAT.sceneHeading.left, right: FORMAT.sceneHeading.right, space: 24, paginate: 'Scene Heading', ret: 'Action', shortcut: 1 },
    { type: 'Action', caps: false, left: FORMAT.action.left, right: FORMAT.action.right, space: 12, paginate: 'Action', ret: 'Action', shortcut: 2 },
    { type: 'Character', caps: false, left: FORMAT.character.left, right: FORMAT.character.right, space: 12, paginate: 'Character', ret: 'Dialogue', shortcut: 3 },
    { type: 'Parenthetical', caps: false, left: FORMAT.parenthetical.left, right: FORMAT.parenthetical.right, first: '-0.10', space: 0, paginate: 'Parenthetical', ret: 'Dialogue', shortcut: 4 },
    { type: 'Dialogue', caps: false, left: FORMAT.dialogue.left, right: FORMAT.dialogue.right, space: 0, paginate: 'Dialogue', ret: 'Action', shortcut: 5 },
    { type: 'Transition', caps: false, left: FORMAT.transition.left, right: FORMAT.transition.right, align: 'Right', space: 12, paginate: 'Transition', ret: 'Scene Heading', shortcut: 6 },
    { type: 'Shot', caps: true, left: FORMAT.action.left, right: FORMAT.action.right, space: 12, paginate: 'Scene Heading', ret: 'Action', shortcut: 7 },
  ];
  for (const s of settings) {
    w.open('ElementSettings', [['Type', s.type]]);
    w.empty('FontSpec', [...FONT, ['Style', [s.bold ? 'Bold' : '', s.caps ? 'AllCaps' : ''].filter(Boolean).join('+')]]);
    w.empty('ParagraphSpec', [
      ['FirstIndent', s.first ?? '0.00'],
      ['Leading', 'Regular'],
      ['Alignment', s.align ?? 'Left'],
      ['LeftIndent', inches(s.left)],
      ['RightIndent', inches(s.right)],
      ['SpaceBefore', s.space],
      ['Spacing', '1.0'],
      ['StartsNewPage', 'No'],
    ]);
    w.empty('Behavior', [['PaginateAs', s.paginate], ['ReturnKey', s.ret], ['Shortcut', s.shortcut]]);
    w.close('ElementSettings');
  }
}

/** Final Draft's auto-completion lists, filled from the script. */
function writeSmartType(w: XmlWriter, script: Script): void {
  const lists = completionLists(script);
  const list = (container: string, item: string, values: readonly string[], separator?: string): void => {
    w.open(container, separator ? [['Separator', separator]] : []);
    for (const v of values) w.text(item, v);
    w.close(container);
  };
  w.open('SmartType');
  list('Characters', 'Character', lists.characters);
  list('Extensions', 'Extension', lists.extensions);
  list('SceneIntros', 'SceneIntro', lists.sceneIntros, '. ');
  list('Locations', 'Location', lists.locations);
  list('TimesOfDay', 'TimeOfDay', lists.timesOfDay, ' - ');
  list('Transitions', 'Transition', lists.transitions);
  w.close('SmartType');
}

export function toFdx(script: Script, options: Partial<FdxOptions> = {}): string {
  const o: FdxOptions = { ...DEFAULT_FDX_OPTIONS, ...options };
  const paras = paragraphsOf(script, o);
  const metrics = sceneMetrics(script, o);
  for (const p of paras) {
    if (p.type !== 'Scene Heading') continue;
    p.scene = metrics.get(p.line) ?? { page: 1, length: '1/8' };
  }

  const w = new XmlWriter();
  w.open('FinalDraft', [['DocumentType', 'Script'], ['Template', 'No'], ['Version', 2]]);
  w.open('Content');
  for (const p of paras) writePara(w, p);
  w.close('Content');

  writeHeaderAndFooter(w, o.header ?? '', o.footer ?? '');
  w.open('PageLayout', [
    ['BackgroundColor', '#FFFFFFFFFFFF'],
    ['DocumentLeading', 'Normal'],
    ['FooterMargin', 36],
    ['ForegroundColor', '#000000000000'],
    ['HeaderMargin', 36],
    ['InvisiblesColor', '#808080808080'],
    ['TopMargin', 72],
    ['BottomMargin', 72],
    ['BreakDialogueAndActionAtSentences', 'True'],
    ['UsesSmartQuotes', 'No'],
  ]);
  w.empty('AutoCastList', [['AddParentheses', 'Yes'], ['AutomaticallyGenerate', 'No'], ['CastListElement', 'Cast List']]);
  w.close('PageLayout');
  writeElementSettings(w, o.boldSceneHeadings);
  writeTitlePage(w, script.titlePage, titleFont(script));
  writeSmartType(w, script);

  w.open('MoresAndContinueds');
  w.empty('FontSpec', [...FONT, ['Style', '']]);
  w.empty('DialogueBreaks', [
    ['AutomaticCharacterContinueds', 'No'],
    ['BottomOfPage', 'Yes'],
    ['TopOfNext', 'Yes'],
    ['DialogueBottom', o.moreLabel],
    ['DialogueTop', o.continuedLabel],
  ]);
  w.empty('SceneBreaks', [['ContinuedNumber', 'No'], ['SceneBottomOfPage', 'No'], ['SceneTopOfNext', 'No'], ['SceneBottom', '(CONTINUED)'], ['SceneTop', 'CONTINUED:']]);
  w.close('MoresAndContinueds');

  w.open('SceneNumberOptions', [['LeftLocation', '0.75'], ['RightLocation', '7.38'], ['ShowNumbersOnLeft', 'Yes'], ['ShowNumbersOnRight', 'Yes']]);
  w.empty('FontSpec', [...FONT, ['Style', '']]);
  w.close('SceneNumberOptions');
  w.close('FinalDraft');
  return w.toString();
}
