# Final Draft import

`src/core/import/fdx.ts` turns a Final Draft file (`.fdx`) into Fountain text; `xml.ts` reads
the XML (forgiving about comments, CDATA, doctype, quotes and unknown entities, strict about
the structure). The command opens the result in a new, unsaved document named after the
file (`script.fountain`, or `script (imported).fountain` if that file exists), so nothing is
overwritten.

## Paragraphs

| Final Draft | Fountain |
|---|---|
| Scene Heading | The heading, with ` #12A#` for its number. Forced with `.` when it does not start with INT./EXT. or the like. Bold over the whole heading is the element's style, not markup: dropped (headings are bold here too). A heading the paragraph itself centres (THE END) is a title: centred text, in the style of headings (`> **THE END** <`). |
| Action, General, Shot, Cast List, End of Act | Action. The first line is forced with `!` when Fountain would read it otherwise (a heading, a transition, a character name followed by text). An empty paragraph between two printed ones becomes a `!` line: Final Draft prints it as a blank space, and so does Fountain. A line break at the start of the paragraph becomes a `!` line before it. |
| Action, General, Shot, Cast List, End of Act or New Act centred | `> text <` |
| Character | The name, forced with `@` when it is not in capitals (or starts with a sign). Written as plain text: Fountain reads names as written. |
| Parenthetical | `(text)`, parentheses added when missing, and kept outside any emphasis (`(*aside*)` for a parenthetical in italics): Fountain knows a parenthetical by its first character. |
| Dialogue | Lines of the speech; consecutive Dialogue and Parenthetical paragraphs make one speech. A line break at the start of a paragraph (how FadeIn keeps an empty line) becomes a line of two spaces. A line all in italics that starts with a musical note is lyrics (`~`), see "Lyrics and their note". |
| Dialogue or parenthetical without a character before it | Lyrics (`~`) when all in italics (our export writes lyrics so), without the note of lyrics at the start of their lines. Empty: a `!` line (Final Draft prints space). Otherwise action that prints the same: each row the text takes at the width of its element, indented with spaces to where Final Draft prints it (its indent for the element minus its action indent, 10 spaces to an inch). Fountain keeps spaces at the start of action lines, so a card's text set like dialogue prints where it did, on the same rows. |
| Lyrics | `~` lines. |
| Transition | The text when it ends in `TO:` in capitals, `> text` otherwise. |
| New Act | A section `# …` (not printed), then the text as above (Final Draft centres acts by default). |
| Dual dialogue | The two speeches, the second cue marked ` ^`. |
| Dual dialogue with the same name on both sides | One speech with translation marks (below). |
| StartsNewPage | `===` before the paragraph. |
| Other types | Action, and the command lists them in a warning. |

What a paragraph does not say comes from the element settings (`ElementSettings`), as in
Final Draft: its alignment and `StartsNewPage` from `ParagraphSpec`, and the style of a text
without a `Style` attribute from `FontSpec` (an act printed bold and underlined, for one). A
`Style` attribute gives the whole style of its text, capitals included: Final Draft prints
"WALTER (cont'd)" when "(cont'd)" has `Style=""` in a character paragraph, whose element is in
capitals. Text in capitals (`AllCaps`) is written in capitals, as Final Draft shows it.

## Lyrics and their note

Neither program has lyrics. Our export writes them as dialogue in italics, each line
starting with the note our pages print before lyrics (fdx.md). The import undoes both
(`sungLine`, `withoutSymbol`):

- **Outside a speech**, a Dialogue paragraph all in italics is lyrics, as before; the note is
  taken out of the start of each line.
- **Inside a speech**, a line of a Dialogue paragraph is lyrics when all its text is in
  italics and its first character is a musical note (`♫`, `♪` or the two others): `~`, the
  words without their italics, bold and underline kept. Other lines of the same paragraph
  stay dialogue. Before 0.24.1 nothing told a sung line from a line in italics, and lyrics
  in a speech came back as dialogue in italics; they still do from a file written without a
  symbol.
- **The note taken out is the symbol of the page**, the option `lyricsSymbol` (the commands
  pass the setting **Page: Lyrics Symbol**; two beamed notes when the option is absent, and
  an empty string takes nothing out). The page prints that note again, so the script prints
  as the file did. Only "symbol, space, words" is the symbol: another note than the page's,
  a note alone on its line, or one stuck to the first word, was typed and stays, after the
  `~`. The layout gives such a line no second note.
- **In a speech and its translation** (below), when every line of the spoken paragraph is
  sung, the note is taken out of each line of its translation too: the page prints it again
  there.
- A line of dialogue with a note that is not all in italics, or in italics without a note,
  stays dialogue. Lyrics written as action (setting **Final Draft: Lyrics**) come back as action in
  italics, with the note typed: an action paragraph is never read as lyrics.
- A translation written *under* lyrics is upright text with a note before each line. It comes
  back as text, as every translation written under its words does: in a speech, lines of
  dialogue with the note typed; outside a speech, the whole paragraph as action that prints
  the same rows.

A script with lyrics, exported and imported again, has its `~` lines back without a note in
them, in a speech too (`test/core/lyrics-symbol-files.test.ts`).

## A speech and its translation

Nobody talks over their own voice: a dual dialogue whose two names are the same is a speech
(left) and its translation (right). Our export writes a bilingual script that way (fdx.md),
and writers do it by hand. It becomes one speech, each translation a mark `[[tr: …]]` on a
line of its own under the lines it translates.

- **The same name**: compared without capitals and without `(CONT'D)` (or `(CONTINUED)`,
  `(SUITE)`). `HANS` beside `HANS (ON TV)` is a dual dialogue.
- **Matching**: the paragraphs of the right side translate those of the left side one for
  one, in order, between the same parentheticals (compared without capitals). A parenthetical
  on both sides is written once. The right side may stop early: the end of the speech then
  has no translation. An empty paragraph on the right translates nothing; when a translation
  follows it before the next parenthetical, an empty mark `[[tr:]]` keeps the lines apart. A
  right side without any parenthetical is matched paragraph for paragraph when both sides
  have as many dialogue paragraphs.
- **Italics**: a translation is in italics by nature. When the right side has italics, they
  are dropped and what is upright there is stressed (`*…*`, which our pages print upright
  inside the italics). A right side without italics is taken as it is. Bold and underline
  are kept.
- **Lines**: a line break in the translation is a new line of the mark. A line that Fountain
  would read as lyrics or a page break inside the mark is escaped (`\~`, `\===`), an empty
  line is kept with two spaces.
- **Notes**: the notes of the left side stay where they were; a note on a translation
  follows its mark.
- **When the sides do not match up**, the dual dialogue is left as it is and counted
  (`translations.kept`; the command says how many): more paragraphs on the right than on the
  left between two parentheticals, a parenthetical on the right that the left does not have
  there, a paragraph that is neither dialogue nor parenthetical, text the writer cut on the
  right side, a paragraph the writer cut on either side, a note on the right-hand name, a
  note holding a section or a synopsis, or nothing said on the right.
  Nothing is guessed, and nothing is lost.

A script with marks, exported and imported again, comes back with every translation under
the same lines (`test/core/import/translations-import.test.ts`, and every script we have with
a mark under each line of dialogue in `test/core/bilingual.test.ts`). Known differences: a
mark typed at the end of a line comes back on a line of its own; a translation stressed from
end to end, alone in its speech, comes back without its stress (upright text on the right is
then a right side without italics); a translation inside a real dual dialogue was written
under its lines and stays there, in italics (under lyrics: upright, with its note typed); a
real dual dialogue between the same character twice comes back as a speech and its
translation.

**Translations outside speeches do not come back as marks.** The export writes them under
the words they translate, in the same paragraph (fdx.md), and nothing in the file says that
an italic line is a translation: the import reads the text as it is. `[[tr]]"Nein."[[tr:
"No."]] He leaves.` comes back as three lines of one paragraph, `"Nein."`, `*"No."*` and `He
leaves.`: the page with translations on the side is the same, but the other two versions no
longer know what to take out. The same holds for a speech exported in the form `under`. The
Fountain file is the script; the Final Draft file is a copy of one version of it.

`test/core/import/final-draft-scripts.test.ts` checks the import against real scripts and the
PDF Final Draft printed from them (private files, kept out of the repository): the same text,
elements, bold and italics, in the same order.

## Text

- Bold, italics and underline become `**`, `*`, `_`, nested as needed. Markers never cross a
  line break and never touch a space (spaces at the edge of a styled stretch stay outside).
- Literal `*`, `_`, `\` are escaped, as are `[[`, `]]` and `/*` (which Fountain would read as a
  note or boneyard).
- A line inside a paragraph that starts with a sign Fountain would read (`#`, `~`, `=`, `.`, `!`,
  `@`, `>`, `===`, and `(` in dialogue) gets a backslash before that sign: Fountain then prints
  the sign and keeps the paragraph whole (a `!` there would start a new paragraph).
- Without a title page, a first line such as `Notes: …` is forced with `!` (it would be read
  as a title page).
- Struck-out or hidden text (`Strikeout`, `HiddenText`), which a writer keeps but no longer
  prints, goes to boneyard `/* … */`: kept, not printed. Consecutive cut paragraphs make one
  boneyard block; a cut line inside a speech, or a cut stretch inside a paragraph, stays in
  place between `/*` and `*/`.
- Centred empty lines become `> <`, so the centred block keeps its spacing.
- A centred paragraph in a font of its own (any font but Courier at 12 points, `Text Font`
  and `Size`) gets a marker before its `<`: `[[font: Arial 40 bold]]`, or `[[font: title]]`
  when it is the font of the title page's title. Bold or italics over the whole line go into
  the marker, not into `**`. Fonts are read nowhere else.

## Notes, summaries, sections

- A script note whose lines all start with `#` or `=` is a section or a synopsis stored by our
  export: it comes back as `# …` and `= …` lines before the paragraph.
- Other notes become Fountain notes `[[…]]` at the end of the paragraph, or where Fountain still
  recognises the element: inside a parenthetical's brackets, before the `<` of centred text,
  on their own line before a heading, a cue or a transition.
- Scene summary lines: `# …` lines are sections (before the heading, as FadeIn stores them),
  others become synopses `= …` after the heading.

## Title page

Final Draft's title page is free text. Its lines are matched to Fountain keys:

- centred lines: the title, then a credit line ("Written by", "by", "Écrit par",
  "Scénario de"…), then the author; a line such as "Based on…" or "D'après…" is the source.
  Without a credit line, the first centred paragraph (lines separated by at most one empty
  paragraph) is the title and the rest the author; a title in a font of its own ends with the
  last line in that font, which becomes `Title Font:`;
- lines on the sides: "(c)…" or "©…" is the copyright; a short line with a year or a date is
  the draft date; left-aligned lines, or lines with an e-mail address or a phone number, are the
  contact; other right-aligned lines are notes.

## Header and footer

`HeaderAndFooter` (the one of the script, not of the title page) gives the lines `Header:` and
`Footer:`, after the others of the title page (`pageTextLines` in `fdx.ts`, `pageText` in
`import/pageTexts.ts`). Nothing is written for a part the file hides (`HeaderVisible="No"`), or one
that only has the page number, as most do.

- **The page number** (`DynamicLabel Type="Page #"`) is taken out with what goes with it: `3.`,
  `- 3 -`, `Page 3 of 90`. "Page" goes only when it starts its part of the line or comes after a
  separator: a title such as THE LAST PAGE stays whole.
- **The parts of the line** (set apart by a tab, a line break or three spaces) are put one after
  the other with ` · ` between them: our header is one text, at the left.
- **What Final Draft fills in**: the name of the file is `{file}`, the date `{date}`. The others (`Last
  Revised`, `Collated Revisions`, `Active Revision`, `Label`) are left out with the separator or
  the parentheses around them. `Page #`, `Collated Revisions`, `Label` and `Last Revised` are in
  Final Draft's templates; the name of the label of a date is a guess.
- **Words in braces** are put in parentheses: in braces they would be a place to fill in.
- Text that is struck out or hidden is left out; the style, the font, the alignment and whether the
  first page has them are not kept.

The words come back as printed. That a header says the same as the title does not show that it was
`{title}`: nothing is guessed.

## Left out

Revisions, colours, tags, watermark, page layout, SmartType lists, scene lengths
(recomputed by the layout engine). Several blank lines in a row between action paragraphs
cannot be stored in Final Draft, so they do not come back.

## Checks

- The file written by FadeIn imports with every element (snapshot
  `test/core/__snapshots__/fadein-reference.imported.fountain`).
- The demo and three generated scripts (up to about 70 pages), exported to Final Draft and
  imported back, print exactly the same pages.
- 200 random documents: importing, exporting and importing again prints the same pages.
- A real 88-page script saved by Final Draft 12 (kept out of the repository): every heading,
  speech and transition comes back, no unknown paragraph type, the title page is matched, and
  the 16 struck-out paragraphs go to boneyard. Its first 11 pages break exactly where Final
  Draft's PDF breaks them. Later pages drift because Final Draft's Courier advances 7.0 pt per
  character (61 characters of action per line instead of 60) and splits paragraphs at sentence
  ends in the middle of a row, which our layout does not do (see layout.md).

- The three sample scripts of fountain.io (Brick & Steel, The Last Birthday Card, Big Fish:
  122 pages), each a Fountain text, a Final Draft file and the PDF Final Draft printed
  (`npm run samples` downloads them; not in the repository). The import prints the same text,
  elements, bold and italics as the PDF; the only difference is FADE IN, bold in Big Fish's
  file and not in its PDF. See `test/core/fountain-io-samples.test.ts`, which also checks the
  exports.

Final Draft may use paragraph types or attributes not seen yet; unknown types are imported as
action and listed.
