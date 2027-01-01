# PDF export

`src/core/export/pdf/` turns a parsed script into a PDF file, with no dependency: the PDF
syntax, the font embedding and the drawing are written here. The extension only reads the
font files and passes Node's `zlib` deflate to compress the streams.

## Same pages as the preview

The export calls the same layout engine as the preview (`layout()`, with the page settings),
so page breaks, line breaks, `(MORE)` and `(CONT'D)` are identical. The layout is a grid:
one column is 1/10 inch, one row is 1/6 inch (12 pt). Every character is written at its
column and row:

- x = column × 7.2 pt, from the left edge of the paper;
- each row's baseline sits where a browser puts it in a 12 pt line: the font's ascent and
  descent (from `hhea`) centred in the row, 8.64 pt below the row top for Courier Prime;
- page numbers on row 3 from the top edge, body rows from row 6 (1 inch);
- the font is declared with a fixed advance of 600/1000 em (`/DW 600`), so every character,
  even one the font lacks, advances exactly one column, as in the layout.

A unit test rebuilds every page from the positions of the text in the PDF and compares it,
character by character, with the layout; it also does so for 150 random documents.

Paper: exact A4 (595.28 × 841.89 pt) or US Letter (612 × 792 pt), from the setting
**Page: Size**. The file asks viewers not to resize pages when printing
(`/PrintScaling /None`): a screenplay must print at its real size.

## What is printed

What the layout prints: scene headings, action, characters, parentheticals, dialogue, dual
dialogue, lyrics, transitions, centered text, the title page, page numbers, and the scene
numbers written in the script (setting **Pdf And Html: Scene Numbers**, on by default). Notes are printed only with the setting **Pdf And Html: Notes** (for drafts): the layout then turns each
note into italic rows at the action indent, after the element it belongs to, drawn in grey; they
take room, so pages break differently. Synopses, sections and boneyard are never printed; sections and scenes become **bookmarks**
(sections nested by depth, scenes inside them, with their numbers).

Document properties: title and author from the title page, creator "Fountain Screenplay Studio", and the
creation date.

## What is added to the pages

None of it moves a line: the layout is the preview's.

- **Header, footer and watermark** (`core/pageTexts.ts`, for the PDF, the HTML export and the
  preview alike). Each comes from the title page of the script (`Header:`, `Footer:`,
  `Watermark:`, as in Better Fountain), on one line whatever the lines typed. A script without a
  `Header:` line takes the header of the settings (`pdfAndHtml.header`); an empty `Header:` line
  means none, and is the one empty field that `title-page-empty-key` does not report. The places in
  braces are filled in by `fillPlaces`: a title page key, known or the writer's own, matched
  without case or spaces (`{draft date}`, `{Revision}`), but never one of the three texts;
  `{date}` and `{file}` come from the caller (today as the interface language writes dates, the
  file's name). A place with no value is left out with the separator next to it.
- **Where the header and the footer print** (`textsAround`). The header at the left margin on the row
  of the page number, on the pages that carry a number (Final Draft's default: not on the first
  page), cut with an ellipsis two columns before the number. The footer at the left margin, its
  row half an inch from the bottom, on every page of the script, the first one too (Final Draft's
  default), cut at the width of action. Neither on the title page.
- **The watermark** (`watermarkPlace`). An export may replace that of the script, for that PDF only:
  it is never a setting, since a recipient's name left there would be printed on the next PDF
  by surprise. Bold, grey 0.9, along the
  diagonal from bottom left to top right, centred, as large as fits 72% of the diagonal and at
  most 110 pt. Drawn first in the content stream, so the text prints over it. It is text: it
  can be searched, and it embeds its glyphs in the bold subset.
- **Sides** (asked for each export). `sidesOf` (`query/sides.ts`) keeps the scenes where one
  of the chosen characters speaks or is named in the action (the cast of the statistics),
  drops the title page and the forced page breaks, and gives the source lines of their
  speeches. The reduced script is laid out on its own: pages are numbered from 1, scene
  numbers are those written in the script. Each row of their speeches (name, parentheticals,
  dialogue; one side of a dual dialogue) gets a yellow rectangle under the text. The header,
  on the first page too, is the names, then the writer's header or the title. The repeated
  `NAME (CONT'D)` and `(MORE)` of a split speech are not highlighted.

In VS Code, **Export to PDF with Options…** (`commands/exportPdfOptions.ts`) is a list at the
top of the window, shown again after each change until Export or Escape. Header and footer are
written on the title page of the script, by the edit of the form (`titlePageEdit`). Scene
numbers and notes write the settings (where the writer already has them: folder, workspace,
else user); watermark and characters live for that export. The plain **Export to PDF**
command takes the same extras as a third argument (used by the tests).

## Fonts

The four Courier Prime files shipped with the extension (SIL Open Font License 1.1, which
allows embedding) give regular, bold, italic and bold italic. Each style used is embedded as
a `CIDFontType2` font with `Identity-H` encoding:

- **Subset**: only the glyphs used are kept (plus the missing-glyph box and the parts of
  composite glyphs such as `é`). Glyph numbers are kept, unused outlines emptied; only the
  tables PDF needs are written (`head`, `hhea`, `maxp`, `hmtx`, `loca`, `glyf`, `cvt `,
  `fpgm`, `prep`), and `name`, with valid checksums. The font name gets the usual six-letter
  subset tag.
- **Character codes** are the glyph numbers (`/CIDToGIDMap /Identity`), and a `ToUnicode`
  map gives back the text, so it can be searched and copied. Codes, glyphs and text all go by
  one number, as in the PDFs browsers print.
- **A glyph stands for one character**: the one the font gives it to (the lowest, when it
  gives it to several). Any other character drawn with it takes a code past the font's last
  glyph, and a `CIDToGIDMap` stream then maps the codes to the glyphs: every glyph to
  itself, those codes to the glyph they borrow. That is the narrow no-break space, drawn with
  the space; a character the font lacks, drawn with the empty box; and a musical note, which
  we draw ourselves.

### A PDF saved again by another program

Preview, and anything else that saves through macOS (changing a page, "Export as PDF",
printing to PDF), writes the fonts again: it renumbers the text by glyph, and reads our
`ToUnicode` map with the glyph numbers. Up to 0.22.5 the codes were numbered in order of
first use, so that map was read with the wrong numbers: the pages looked right, but text
copied or searched in the saved file was other letters altogether, and the fonts, whose
`name` table was left out, were called `font000…`.

With codes that are glyph numbers the text and the font names come through. What does not
is the little that has a code of its own: in a file saved again, a narrow no-break space is
copied as a plain space, and a character the font lacks, or a drawn musical note, is not
copied at all. The export itself is unchanged in every reader.

This is checked by hand, with a script of a hundred pages saved again through PDFKit with
its first page replaced by one from another file: every line of text the same as in the
export. The tests check what it rests on (`numbers each character by its glyph`).

Characters Courier Prime does not have:

- **musical notes** `♩ ♪ ♫ ♬`, common around lyrics, are drawn as shapes in their character
  cell, and written invisibly so the text still contains them. That is the note the layout
  puts before each line of lyrics (layout.md) and any note the writer types. The shapes are
  described once, in `src/core/notes.ts` (`noteShapes`): `symbols.ts` turns them into
  drawing operators, and the font of the preview and of the HTML export is made from the
  same ones (html.md);
- the narrow no-break space (U+202F) and other invisible spaces use the space glyph;
- anything else (emoji, Chinese…) prints as the font's empty box, and the command lists those
  characters in a warning after the export.

### Fonts the writer chose

The title on the title page (`Title Font:`) and centred lines with `[[font: …]]` print in the
font named, read by the extension from the fonts installed (`src/extension/fonts.ts`: the
user's and the system's font folders on macOS, Windows and Linux; files whose name looks like
the family first, then every font file under 40 MB, their names read from the `name` table;
`.ttc` collections included). Each style used (regular, bold, italic, bold italic) is embedded
like Courier Prime, as a subset, with a `/W` array giving the width of each glyph. The line is
centred on the page with these widths, in the middle of the rows the layout gave it, and made
smaller if wider than a line of action.

A style not installed prints in another style of the family; a family not installed (or
installed only with PostScript outlines, `.otf`, which are not embedded yet) prints in Courier
Prime. Either way the export says which fonts were missing. The form of the title page shows it
before: these fonts are in grey in its list, and cannot be chosen.

## Determinism

The same script, settings and date give the same bytes: object order is fixed, the subset
tag and the file identifier are computed from the content. A demo file is written to
`test/core/__snapshots__/demo.pdf` by the tests, to open in any viewer.

## Checked with other programs

- **poppler** (`pdfinfo`, `pdffonts`, `pdftotext`, `pdftoppm`): the file is read without
  warnings, fonts are embedded subsets with Unicode maps, the text is extracted, pages render
  like the preview. The unit tests run these checks when poppler is installed.
- **The fountain.io samples** (`npm run samples`, up to Big Fish's 122 pages): the PDF of each,
  read back with poppler's `pdftohtml`, prints exactly the text of the layout, element by
  element, with the same bold and italics (`test/core/fountain-io-samples.test.ts`).
- **Apple PDFKit** (the engine of Preview on macOS): opens the file, extracts the text, shows
  the bookmarks (checked by hand on 7 November 2026, with the demo and a 108-page French script).
