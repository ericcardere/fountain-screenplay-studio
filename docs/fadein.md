# Fade In import and export

A Fade In file (`.fadein`) is a ZIP archive holding one XML document, `document.xml`, in the
Open Screenplay Format. The format has no written specification: what is known comes from
its sample document ([osf-sdk](https://github.com/OpenScreenplayFormat/osf-sdk), `v4/OSF-4.0.xml`,
which shows each feature once and says in its own text how locked numbers work) and from
files saved by Fade In 5.

- `src/core/zip.ts` reads and writes the archive (stored or deflated entries; the caller
  passes raw deflate and inflate, as the core has no compression of its own), `src/core/utf8.ts`
  the bytes of the document.
- `src/core/import/fadein.ts` turns the document into Fountain text.
- `src/core/export/fadein.ts` writes a document from a script.

The commands are `Import from Fade In (.fadein)…` and `Export to Fade In (.fadein)`; they
work like the Final Draft ones (a new, unsaved document for an import; a save dialog for an
export).

## The document

```xml
<document type="Open Screenplay Format document" version="50">
  <info uuid="…" draft_uuid="…" pagecount="3"/>
  <settings page_width="2159" page_height="2794" margin_left="381" … />
  <styles>
    <style name="Scene Heading" builtin="1" builtin_index="1" basestyle="Normal Text" bold="1" allcaps="1" numbering="true" … />
    …
  </styles>
  <paragraphs>
    <para number="1" note="…" synopsis="…">
      <style basestyle="Scene Heading" align="center" pagebreakbefore="1"/>
      <text bold="1" italic="1" underline="1">…</text>
    </para>
    …
  </paragraphs>
  <titlepage> <para>…</para> … </titlepage>
  <lists> <characters>…</characters> … </lists>
</document>
```

Lengths are tenths of a millimetre; indents count from the margins. A paragraph names a
style and may change some of its attributes; a text may be several `<text>` runs, a line
break inside a paragraph is a line break in the text. There are eight built-in styles
(Normal Text, Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot);
a writer can add styles, each based on another (`basestyle`).

## Import

The paragraphs are the same kinds as Final Draft's, so the document is put in the shape of a
Final Draft one (`Paragraph`, `Text`, `ScriptNote`, `DualDialogue`, `TitlePage`…) and
imported by the same code: every rule of [fdx-import.md](fdx-import.md) applies (forcing
marks, escapes, emphasis, boneyard, empty paragraphs, the title page read by place and
content). What is particular to Fade In:

| Fade In | Fountain |
|---|---|
| A built-in style | The element of the same kind (Normal Text and Shot are action). |
| A style of the writer | The first built-in style it is based on, with its own bold, italics, underline, capitals, alignment. A style whose name speaks of lyrics or singing is lyrics. |
| A style the file does not define | Action, and the command lists it in a warning. |
| `bold`, `italic`, `underline` on a text or its style | `**…**`, `*…*`, `_…_`. A text can say `0` to leave the style of its paragraph. Bold over a whole scene heading is the style of headings, not markup. |
| `strikethrough` | Boneyard: cut by the writer, kept, not printed. |
| `allcaps` on a style | The text in capitals. |
| Parenthetical | Fade In keeps the words and prints the parentheses itself: they are added, outside any emphasis (`(*low*)`), so Fountain reads a parenthetical. |
| `number` on a scene heading | ` #12A#`, when the Scene Heading style says numbers are shown (`numbering="true"`). |
| `align="center"` | `> text <` (a centred scene heading is a title: `> **THE END** <`). |
| `pagebreakbefore="1"` | `===` before the paragraph. |
| `dualdialogue="1"` on a character | The speech is the left one; the next speech is the right one (` ^`). The sample marks the first character only, Fade In 5 marks both: either is read. A marked speech no speech follows is an ordinary one. When both speeches have the same name, they are a speech and its translation: one speech with marks (fdx-import.md, "A speech and its translation"). |
| `note` on a paragraph | A Fountain note; an empty line in it starts another note. Notes that hold only `# …` and `= …` lines are the sections and synopses our export stored there: they come back as such. |
| `synopsis` on a paragraph | A synopsis (`= …`): after a scene heading, before any other paragraph. |
| A line of dialogue in italics that starts with a musical note | Lyrics (`~`), without the note the page prints, as in the Final Draft import (fdx-import.md, "Lyrics and their note"). |
| Dialogue with no character before it (a card, a quotation: Fade In lets a Character paragraph be empty) | Action that prints the same: each row the text takes at the width of dialogue, indented with spaces to where dialogue starts. |
| Title page | One paragraph per row, read as in the Final Draft import. |
| `page_header`, `page_footer` in the settings | The lines `Header:` and `Footer:`, by the rules of the Final Draft import (fdx-import.md, "Header and footer"). See below for the signs. |
| A font of its own (`font`, `size` on the text, or on the paragraph's own style) on a centred paragraph or the title | `[[font: …]]` before the `<`, or `Title Font:`, as in the Final Draft import. |

In a header or a footer, Fade In's help ("Header and Footer", Document menu) gives a meaning to some
signs: `#` is the page number, `*` the colour of the page, `**` the revision, `@` the date; a
backslash before one makes it itself (`\?` is a question mark). Fields are in braces. `{Date}` (or a date spelled out, such
as `{yy-mm-dd}`), `{Filename}`, `{Title}`, `{Author}`, `{Contact}`, `{Copyright}` and `{Draft}`
become our places; every other field is left out.

Left out, as Fountain has nothing for them: revisions and their marks, colours, other fonts
and sizes, links, bookmarks, locked pages, tags, the page layout, the lists.

A file that is the bare XML document (unzipped by hand) is accepted too. A file that is
neither, a damaged archive, a document that is not XML or holds no script: each gets its
own message.

## Export

The script is first turned into the list of paragraphs both exports share
(`src/core/export/paragraphs.ts`), with the same choices as the Final Draft export: the
`finalDraft.*` settings decide what happens to sections, synopses, notes, boneyard, lyrics and the
translations of a bilingual script.

| Fountain | Fade In |
|---|---|
| Scene heading, action, character, parenthetical, dialogue, transition | The built-in style of the same name. |
| Parenthetical | Without its parentheses: Fade In prints them itself. |
| Centred text | Action with `align="center"`. |
| Lyrics | Dialogue (or action, by the setting) in italics, the note of lyrics before each line (fdx.md, "The note before lyrics"). |
| Bold, italics, underline | Attributes of the text runs. |
| Font of its own (`Title Font:`, `[[font: …]]` on a centred line) | `font`, `size` (and `bold`, `italic`) on the text runs of that line, as the sample writes them. |
| Scene numbers | `number` on each heading (empty for a scene without), and the Scene Heading style set to `numbering="true" number_locked="true"`: locked, Fade In prints the numbers given instead of counting itself. A script without numbers: `numbering="false"`. |
| Page break | `pagebreakbefore="1"` on the next paragraph. |
| Dual dialogue | The two speeches one after the other, the first character marked `dualdialogue="1"` (as the sample does). |
| Speech with translations | By default a dual dialogue with the same name on both sides: the speech, then its translation in italics, one paragraph per translated passage, the parentheticals on both sides (see fdx.md, "Bilingual scripts", for this form and the others). |
| Translations outside a speech | Under the words they translate, in the same paragraph, in italics (upright under lyrics); without translations and translation only as on the page (fdx.md). Never a note. |
| Notes | The `note` of their paragraph, several set apart by an empty line. |
| Sections | By default in the note of the next paragraph (`# Act One`), where the import finds them. |
| Synopses | The `synopsis` of their scene heading. |
| Header and footer | `page_header` and `page_footer`, the places filled in, with a backslash before the signs Fade In reads. The footer is at the left, on every page (`footer_first_page`); the header from the second page on, see below. |
| Title page | One paragraph per row, as in the Final Draft export: the centred block a third of the way down, draft date and contact at the bottom left, the rest at the bottom right. |

**The header line** is one text with one alignment (`header_alignment`, `footer_alignment`: 1 is
left, 2 centred, 3 right, as the buttons of Fade In's **Header and Footer** window), and holds the
page number. To have the header at the left and the number at the right, the line is aligned on
the left and filled with spaces up to 60 columns: `THE LAST TRAIN` + spaces + `#.`. Fade In prints it
in the font of Normal Text, which has one width, on one line, and keeps the spaces. Room is kept
for the number of the last page, so a shorter number ends a column or two before the margin and
the header never moves. When header and number do not fit, two spaces set them apart and the line
is aligned on the right. Without a header it is `#.` on the right, as Fade In writes it. The import
takes three spaces or more for the end of a part of the line, so nothing of this comes back.

The page is the layout's: the paper of the settings, margins that give 60 characters across
and the same rows down the page, the eight built-in styles at the indents of
`layout/geometry.ts` (which are Fade In's own defaults), scene headings bold or not as the
setting says, the labels for split speeches, and `break_on_sentences="true"`: Fade In then
splits action and speeches only at the end of a sentence, as the preview does (Fade In's own
default is `false`; kept `true` by decision of the user). `pagecount` is the layout's count. The two
identifiers are derived from the text, so the same script gives the same file. The lists
(characters, locations, times of day, extensions, transitions) are filled from the script.

The document says version 50, as Fade In 5 saves it: Fade In opens a document saying 40
(the version of the sample) with a warning that it comes from an older version of Fade In.
It holds only elements and attributes found in the sample, and the settings of version 50
as Fade In 5 writes them (`pages_combine`, `document_revision`, `revision_mode`,
`show_revisions="all"`). A test checks this against the sample when `npm run samples` has
fetched it, and against a recorded list otherwise.

## What is checked, and what is not

- Unit tests on made-up documents for every row above; the sample document of the format;
  round trips (Fountain → Fade In → Fountain prints the same pages, on the demo, on long
  generated scripts and on random documents).
- A real script written in Fade In, when the author has put one beside the snapshots
  (`test/core/import/fade-in-scripts.test.ts`, private files, never committed): the import,
  laid out, is compared piece by piece with the PDF Fade In printed (same text, same kind
  of element, same bold and italics), with the Final Draft file and the Fountain file Fade
  In exported, and exported back.
- Pages do not break at the same places as in Fade In: it can split a speech in the middle
  of a sentence and prints `(MORE)` in the bottom margin; our layout splits at the end of a
  sentence, inside the page. On a 120-page script the difference was two pages.
- Checked in Fade In by the author (1 January 2027): an exported file opens, the header and the
  footer print on one line each, accents and the signs after a backslash as typed. Both were at
  the right then; the header at the left, filled with spaces, is not checked yet.
- A watermark is an option of Fade In's print and PDF commands, with nothing in the document.
- **Not checked: opening an exported file in Fade In.** The export is checked by reading it
  back and against the format's sample, not in the program itself.
