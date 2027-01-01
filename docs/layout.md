# Page layout

`src/core/layout` places a parsed script on pages. The preview and the PDF export (see
[pdf.md](pdf.md)) draw exactly these pages; the future page count and statistics will use the
same engine.

## Grid

Screenplays use a 12-point Courier font, where every character has the same width. The page
is therefore a grid:

- 1 column = 1/10 inch (10 characters per inch);
- 1 row = 1/6 inch = 12 pt (6 lines per inch).

Text wraps by counting characters, so line breaks do not depend on the screen or browser.
Lines break at spaces or after a hyphen or dash, but never just before `!`, `?`, `:`, `;` or
`»`, nor just after `«`: French typography puts a space there, and a printed line starting
with "!" looks broken. Only a word longer than the whole line is cut.
A character outside the Basic Multilingual Plane (an emoji, for example) counts as one column.

## Paper

A4, unless the writer chose US Letter or the computer is set for the United States or Canada
(`region.ts`). The core itself defaults to A4.

| | A4 | US Letter |
|---|---|---|
| Size | 8.27 × 11.69 in | 8.5 × 11 in |
| Top / bottom margin | 1 in / 1 in | 1 in / 1 in |
| Rows per page | 58 | 54 |

The page number is printed 0.5 in from the top, ending at the right margin (7.5 in), from the
second body page onwards ("2."). The title page is not numbered and not counted. The footer is on the
fourth row from the bottom of the paper, half an inch from its edge. The layout knows neither the
header, nor the footer, nor the watermark: they move no line (see pdf.md).

"One page ≈ one minute" is said of A4 pages in France and of US Letter pages in the US; an A4 page
holds about 7% more rows. The statistics use one A4 page per minute (see stats.md).

## Element indents and spacing

Values are measured from the left edge of the paper. They come from the element settings of
the reference file exported by FadeIn (`test/fixtures/fdx/fadein-reference.fdx`), shifted
right by 0.25 in so that action starts at the usual 1.5 in left margin; widths are unchanged.

| Element | From | To | Width | Blank rows before |
|---|---|---|---|---|
| Scene heading | 1.5 in | 7.5 in | 60 | 2 |
| Action | 1.5 in | 7.5 in | 60 | 1 (or as many blank lines as typed between two action paragraphs; lines that are not printed, such as a note, a section or boneyard, do not count) |
| Character | 4.0 in | 7.5 in | 35 | 1 |
| Parenthetical | 3.5 in (first line 3.4 in) | 5.5 in | 20 | 0 |
| Dialogue, lyrics | 2.8 in | 6.5 in | 37 | 0 |
| Transition | right-aligned, ending at 7.0 in | | 15 | 1 |
| Centered | centred on 4.5 in | | 60 | 1 |

Other choices:

- Scene headings are printed in capitals, and in bold with their numbers (setting **Page: Bold
  Scene Headings**, on by default; the editor, the preview, the PDF and the Final Draft export
  follow it).
  Character names, transitions and the rest are printed as typed (a forced character such as
  `@McCLANE` keeps its lowercase letters).
- Scene numbers are printed in both margins: the left one ends at 1.3 in, the right one starts
  at 7.7 in.
- Dual dialogue: two columns of 29 characters starting at 1.5 in and 4.6 in; in each column the
  name is 0.8 in in and the parenthetical 0.4 in in.
- Tabs count as four spaces. Lyrics are printed in italics.
- **A note before lyrics.** Each line of lyrics is printed with a symbol before it: the note,
  a space, the words (`lyricLine` in `blocks.ts`). The symbol is the option `lyricsSymbol`
  (setting **Page: Lyrics Symbol**): two beamed notes `♫` by default, one note `♪`, or an
  empty string for none, which prints lyrics exactly as before 0.24.0. It is text the layout
  adds, never in the Fountain file: its run has no place in the source (`src` is -1, like
  `(MORE)`), and it is upright while the words are in italics. A run never mixes text the
  layout adds with text of the script, so a click in the preview and the start of a page
  still find the words.
  - The note stands at the left edge of the lyrics; a line that wraps has it once, and its
    other rows start two columns in, under the words. Lyrics are therefore two columns
    narrower: 35 characters, 27 in each column of a dual dialogue or of a translated speech.
  - A line that already starts with a musical note the writer typed (`♩ ♪ ♫ ♬`) gets no
    second one; its rows go on under its words all the same.
  - An empty line of lyrics stays empty. Spaces typed before the words are not printed
    between the note and the words.
  - Without a symbol, a note typed is a character like another.
  - The PDF, the preview and the HTML export print the rows of the layout, so they have the
    note without more. The Final Draft and Fade In exports do not go through the layout:
    they write the note as text by the same rules (`withSymbol`, fdx.md), and their import
    takes it out.
- Title page: Title, Credit, Author and Source are centred, starting about a third of the way
  down; Draft date and Contact sit at the lower left; Copyright, Revision and Notes at the lower
  right. Other keys are not printed (spec: "unsupported keys are ignored"). When none of these is
  there, only `Header:` or `Title Font:` for example, there is no title page at all.

## Page breaks

- No blank rows at the top of a page.
- A scene heading is never the last thing on a page: it moves to the next page unless what
  follows really starts after it, whole or split where the rules below allow (a paragraph
  whose first sentence ends on its fourth row needs those four rows, not two). Headings of
  empty scenes in a row move together with the first one that has something under it.
- Action, centered text and lyrics split only after a row that ends a sentence, keeping at least
  two rows on each page; otherwise the whole paragraph moves to the next page. This is Final
  Draft's rule (`BreakDialogueAndActionAtSentences="True"` in both the FadeIn file and a file
  saved by Final Draft 12, and checked against Final Draft's PDF of that file).
- A speech splits only between dialogue rows, after a row that ends a sentence, with the
  character name and at least two rows on the first page and at least two rows on the next;
  otherwise the whole speech moves. `(MORE)` is printed under it and the name is
  repeated with `(CONT'D)` at the top of the next page (both labels can be changed in the
  settings, for example `(À SUIVRE)` and `(SUITE)`). If the name already carries the
  continued label, it is not added twice.
- Dual dialogue, transitions and scene headings never split.
- A forced page break (`===`) starts a new page.
- A block taller than a whole page is cut where the page ends (last resort).

Compared with Final Draft (its PDF of an 88-page script, A4): the same pages for the first 11,
then a slow drift, for two reasons. Final Draft's Courier advances 7.0 pt per character instead
of 7.2 pt, so its action lines hold 61 characters, not 60. And when a sentence ends in the middle
of a row, Final Draft can split the paragraph there and reflow the rest on the next page; we
split only at the end of a row.

## Page breaks in the editor

`layout/pageStarts.ts` gives the place in the source where each body page begins: the first
character printed on the page that comes from the text (the `src` of its runs; the repeated
`NAME (CONT'D)` does not count), or the line of a section, synopsis or note shown above the
page's first row. It also says whether the page begins with its line and whether the line
above is blank. A test checks, on the 120-page script, that every printed character lies
between the start of its page and the start of the next.

The editor (`extension/language/pageBreaks.ts`) shows them with the layout options of the
preview, so the marks are the pages of the preview and of the PDF (not those of a PDF with
printed notes, which breaks differently):

- A page that begins with a line under a blank line: a dashed border under that blank line,
  with "page 12" on it. A whole-line decoration; a blank line never wraps, so the line is
  drawn once.
- Any other page (it begins inside a paragraph or a speech, or right under another line): an
  inlay hint "page 12" before its first word. Not a decoration: the text of a decoration is
  not counted when VS Code wraps a line, and pushed the end of the row out of sight. Inlay
  hints are turned on for Fountain files for this.

The status bar reads the same list to tell the page of the cursor (`pageAt`); before the first
page, it says "Title page" when the script has one.

## A title in a font of its own

`Title Font:` on the title page and `[[font: …]]` in a centred line (see `core/fonts.ts`)
set a line in another font. Nothing else ever changes font. The layout never reads the font
itself, so the preview, the PDF and the page marks of the editor break pages in the same
places whatever is installed:

- **Width**, to wrap and centre the line: estimated from Helvetica's metrics, which Arial
  shares (0.6 em per character for a monospace family; a letter with an accent as wide as the
  letter; Chinese and Japanese one em), within the 60 columns of action.
- **Height**: the line takes `ceil(size × 1.15 / 12)` rows of the 12-point grid (7 rows at
  72 points): one row with the item (`LayoutItem.font`), then empty rows. A centred line in a
  font is never split across pages.
- The PDF and the preview place the text with the real font, centred on the page and in the
  middle of its rows, and make it smaller if it is wider than a line of action.

## Bilingual scripts

A speech can carry translations (`[[tr: …]]` marks, see parser.md and `translation.ts`). The
layout option `translations` says what becomes of them:

- `none` (the default of the core): nothing is printed for them. The script is laid out
  exactly as if the marks were not there.
- `side`: a speech that has at least one translation is laid out in the two columns of dual
  dialogue. The name, the parentheticals and the spoken lines take the left column (column
  15, 29 wide; name at +8, parentheticals at +4), the translations the right one (column 46,
  29 wide), in italics. Italic markup inside a translation switches italics off, as `\emph`
  does in LaTeX. A speech is cut into passages (the lines a mark translates); each passage
  takes as many rows as the longer of its two sides, so the next passage starts level again.
  A passage without translation leaves the right side empty. A speech without any translation
  keeps its usual place.
- `only`: each translation takes the place of the lines it translates, in italics (same
  rule for italic markup), and the speech keeps the usual dialogue columns. A passage without
  translation prints as it is spoken, upright. The speech is then an ordinary speech: it
  splits across pages by the usual rules, on the sentences of what is printed.
- In a dual dialogue there is no room for four columns: with `side`, each translation goes
  right under its lines, in italics, in the same column; with `only`, it replaces them there.
- Under lyrics a translation is upright, with ordinary emphasis (`*…*` is in italics): lyrics
  are in italics themselves, and two italic rows one under the other could not be told
  apart. That is every place where a translation stands *under* lyrics: lyrics outside a
  speech with `side`, and a passage made only of lyrics in a dual dialogue with `side`.
  Beside the lyrics (the second column) and in their place (`only`) it is in italics.
- The translation of lyrics has the note of lyrics before each of its lines, wherever it
  stands: under the lyrics, beside them, in their place. In a speech that is a passage whose
  lines are all lyrics (the rule that makes a translation upright under them); a mark over a
  spoken line and a sung one gives a translation without a note. Outside a speech, when a
  mark stands inside a line of lyrics, what follows the translation is the rest of that line:
  it gets no second note and goes on under the words.

- Outside a speech (action, centred lines, lyrics) there is no second column: with `side`,
  each translation goes on rows of its own under the words it translates, in italics, and
  the paragraph goes on under it; with `only`, it replaces the words in the flow of the
  paragraph. No page is cut between the words and their translation, nor inside it. See
  bilingual.md, "Outside speeches".

The extension's setting `page.translations` defaults to `side`. Translated rows are items of
kind `translation`, placed in the source like any text (a click in the preview goes to the
mark). Statistics (pages, length, scene lengths) always use `none`: what is shot is
what is spoken; only the page count of the status bar follows the version on screen.
The sides of a character (`sidesOf`) keep the marks of their scenes, so they are laid out in
the version asked for like the whole script, and the translation of a highlighted speech is
highlighted with it.

A speech in two columns splits across pages like any speech (name and two rows at least
before `(MORE)`, two rows at least after `NAME (CONT'D)`, both under the spoken column), with
both columns cut at the same row. Each row of a passage says how good a break after it is:

1. the last row of a passage: nothing is cut;
2. a row where each column ends a sentence, or has nothing left;
3. a row where the spoken column ends a sentence, the translation cut where it is.

Rows where the spoken column is in the middle of a sentence are never a break. The paginator
takes the lowest break that fits, unless a better one is close above it: a break of the first
kind up to four rows higher, else one of the second kind up to two rows higher. A dual
dialogue with translations under its lines is still never split.

A page that begins inside a cut passage begins, for the page marks of the editor, at its
first spoken word. A translation printed on the page before sits later in the file than that
word: with the cursor in such a mark, the status bar names the later page.

## Not printed

Sections, synopses and notes are never printed. In the preview they appear, if enabled, as
coloured annotations between rows; they make the displayed page taller but **never change
where pages break**. An inline note becomes a small marker in the text (its content shows on
hover) plus an annotation after the paragraph. Boneyard is never shown.

Inside a speech, a line that holds nothing but notes takes no row: the note is not printed,
so its line leaves no gap (a line left empty on purpose, with two spaces, still prints as an
empty row). Translation marks (`[[tr: …]]`, see parser.md) are not notes: they are neither
shown as annotations nor printed with the notes.

## Deliberately not done

- No automatic `(CONT'D)` when a character speaks again after action on the same page
  (Final Draft's "automatic continueds"): the writer types it if wanted. Only speeches split
  across pages get one.

## Known limits

- Page breaks will not always match Final Draft or FadeIn line for line: each program has its
  own rules, and these indents come from FadeIn's file, not from Final Draft. Calibrating
  against a PDF exported from Final Draft (with the matching `.fdx`) would narrow the gap.
- Transitions are not kept with the previous paragraph: a transition can open a page.
- Characters wider than one column (Chinese, Japanese…) are counted as one column.
