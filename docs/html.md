# HTML export

`src/core/export/html.ts` turns a parsed script into one web page: the pages of the PDF, to
send to someone who has no screenwriting software, or to read on a phone or a tablet. The
extension (`src/extension/commands/exportHtml.ts`) reads the Courier Prime files and the
PDF settings, and writes the file.

## Same pages as the PDF

The export calls the same layout engine as the preview and the PDF, with the PDF's settings
(paper, bold scene headings, `(MORE)` and `(CONT'D)`, printed notes), so the page breaks and
line breaks are the same. The page is built on the layout's grid:

- one row is 1 em, and the font size is 12 pt: a row is 1/6 inch, as on paper;
- one column is 0.6 em (7.2 pt, 1/10 inch), the advance of every Courier Prime character;
- each page is a box of the paper's size (in em: inches × 6), with the body starting
  `topRows` em from its top; each row is a 1 em block, and each item on it is placed at its
  column (`left: col × 0.6em`);
- the page number, the header and the footer sit at the row and column `textsAround` gives
  (`core/pageTexts.ts`), as in the PDF;
- the watermark is a box over the whole page, under its text, with one line in its middle, turned by
  the angle of the diagonal. A browser centres that line on the metrics of the font, the PDF on its
  capitals: it is moved by the difference (`watermarkCss`). Printed, it keeps its grey
  (`print-color-adjust: exact`), and it can be neither selected nor read aloud, being the same on
  every page.

Only what is printed goes in, as in the PDF: no sections, synopses, notes (unless printed,
in grey) or note markers. Scene numbers follow **Pdf And Html: Scene Numbers**.

## On a screen

Pages are shown as in the preview, white on a grey desk. The font size is
`min(16px, (100vw − 24px) / page width in em)`: real size on a wide screen, smaller on a
narrower one so that a page fits the width. Everything is in em, so the whole page scales.

## In print

`@page` asks for the paper size of the settings and no margins; in print the font size is
12 pt, each page breaks after it, and the shadows go. Printed to PDF from Chrome with these
settings, every word of the demo script and of the Fade In reference script lands within
0.4 pt of where the extension's own PDF puts it, on A4 and on US Letter (checked by hand with
`pdftotext -bbox`, not in the tests, which have no browser). Each page is 1 pt shorter than
the paper, so rounding never pushes a page onto two sheets.

The same check was made for bilingual scripts (bilingual.md), in the versions with
translations on the side and with the translation only: the example script and a script of
some twenty pages with speeches cut across pages, on both papers. Same pages, the same words
in italics and in bold, every word within 0.4 pt.

## Fonts

Courier Prime's four files are embedded as `data:` URLs in `@font-face` rules; its licence
(SIL Open Font License 1.1) allows it, and a comment in the stylesheet names it. The page
loads nothing from anywhere else: no `src`, no `href`, every `url()` is `data:`.

**Musical notes.** Courier Prime has none, and a browser would take one from whatever font
the reader's computer has: another shape on each computer, of an unknown width. A page that
has a note (the note before lyrics, or one the writer typed) carries a second font, *Fountain
Notes*, of about 1.5 KB: the four notes `♩ ♪ ♫ ♬` and nothing else. It is made by the
extension itself (`src/core/export/notesFont.ts`) from the shapes the PDF draws (`noteShapes`
in `src/core/notes.ts`), as a TrueType file with the measurements of Courier Prime (units
per em, advance, ascent and descent), so a row with a note is as high and as wide as any
other. In the font stack it comes after Courier Prime and before the fonts of the computer.
One `@font-face` rule for upright text and one for italics, each for every weight, point to
the same file: the browser then neither slants nor thickens the note, which looks as in the
PDF. The note is plain text of the page: it is selected, copied and found like any other
character. A browser that refused the font would show the note of a system font, as before
0.24.0. The preview loads the same file from `media/fonts/FountainNotes.ttf`, written by
`npm run notes-font`; a test fails while that file is behind the code.

**No ligatures** (`font-variant-ligatures: none`, in the preview too): Courier Prime Italic
joins "fi" and "fl" into one character one column wide, which shifted the rest of an italic
row by a column (found in 0.24.0, with lyrics).

A line in a font of its own (`Title Font:`, `[[font: …]]`) asks the reader's computer for the
font by name, then Courier Prime: most font licences forbid embedding a system font in a file
sent to others (decision recorded in the work plan). The line is centred on the page, in the
middle of the rows its height takes. As in the PDF, a line wider than a line of action is
made smaller; this needs the real width of the text, so a few lines of script measure it once
the fonts are loaded. A page without such a line has no script at all, and the page reads
fine without it.

## Tests

`test/core/export/html.test.ts` reads the pages back from the HTML (every item at its column)
and compares them with the layout's, on A4 and US Letter; checks the four embedded fonts byte
for byte, that nothing is loaded from elsewhere, the PDF settings, the header cut short, the
font of the title, and escaping; that a page with a note carries the font of the notes and a
page without one does not. `test/core/export/notes-font.test.ts` checks that font: its
glyphs and measurements against Courier Prime, its tables and checksums, each outline
against the shapes of the PDF, and the file of the preview. `test/integration/exportHtml.test.ts`
runs the command, with the three values of **Page: Lyrics Symbol**.

By eye (0.24.0): a page with lyrics, translated lyrics, a dual dialogue and the four notes
typed in plain, bold, italic and underlined text, printed from Chrome and set beside the PDF:
the same notes at the same places.
