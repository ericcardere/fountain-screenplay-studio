# Bilingual scripts

Some or all of the dialogue is spoken in one language, and the script carries its
translation in another: the lines as the actors say them, and what they mean. This page
gathers the whole feature. The details of each part are in the page of that part: parser.md,
layout.md, fdx.md, fdx-import.md.

## In the file

A translation is a note inside a speech that begins with `tr:`, `translation:` or
`traduction:` (capitals or not), under the lines it translates or at the end of the last one:

```fountain
HANS
(in German)
Wo ist er?
[[tr: Where is he?]]
(beat)
Ich habe dich was gefragt. [[tr: I asked you a question.]]
```

It is a note on purpose: every other Fountain program hides it and shows the script as it is
spoken, and a writer who never uses the feature sees nothing of it.

The parser marks such a note wherever it is (`Note.translation`: what it says, read like
lines of dialogue, each piece placed in the source). `src/core/translation.ts` decides what a
mark translates, and everything else asks it:

| Function | Gives |
|---|---|
| `speechParts(block)` | The speech in order: parentheticals, and *passages* between them. A passage is the lines a mark translates, with its translation (or none). Also the marks that translate nothing, and the ordinary notes. |
| `printedContent(content, line)` | A line of the speech as it prints without translations: marks out, lines holding only notes dropped. |
| `paragraphParts(content, under)` | Outside a speech (action, centred lines, lyrics): the paragraph in order, its own text and the *passages* its marks translate. Null when it has no mark. |
| `paragraphPieces(parts, version)` | What one version prints of such a paragraph: its own text, and the translations, in place or on lines of their own. |
| `marksUnder(el, next)` | The marks on the line under centred lines or lyrics, which the parser reads as a block of notes. |
| `translationMarks(script)`, `hasTranslations(script)` | Every mark, opening marks included; whether one of them prints. |
| `translatedWords(script)` | Where the words translated outside speeches stand (the tint of the editor). |
| `misplacedMarks(script)` | The marks that do nothing, and why (for the check `translation-mark`). |

`src/core/editing/translate.ts` (`addTranslation`) types the marks for the writer: the
command **Add Translation**, below.

The rules:

- A mark translates the lines of dialogue or lyrics just above it, back to the previous
  mark, the previous parenthetical or the character's name.
- Two marks in a row are one translation over two lines. A mark may also run over several
  lines itself.
- An empty mark (`[[tr:]]`) ends a passage without translating it.
- A mark with no line above it (right after the name or a parenthetical, inside a
  parenthetical) translates nothing. Outside a speech, a mark is an ordinary note.
- Inside a translation, `**bold**` and `_underline_` are what they are, and `*…*` makes a
  word upright: the translation is in italics by nature, so italic markup switches italics
  off, as `\emph` does in LaTeX. This holds everywhere a translation is shown.
- A mark is never printed as a note and never exported as one. A line holding only a note
  takes no row of the speech.

## Three versions

The layout option `translations` (`TranslationVersion`) says what becomes of the
translations; the extension's setting `page.translations` and the command **Choose
Translation Version…** set it.

| Value | Page |
|---|---|
| `side` (the extension's default) | A speech with at least one translation takes the two columns of dual dialogue: name, parentheticals and spoken lines on the left, each translation on the right in italics, level with the first line it translates. |
| `none` (the core's default) | The script as if the marks were not there, to the letter. |
| `only` | Each translation in place of the lines it translates, in italics, in the usual dialogue columns. Lines without a translation as they are spoken. |

A speech without translation is laid out as ever in every version. In a dual dialogue there
is no room for four columns: with `side` each translation goes under its lines, in the same
column. Translated rows are items of kind `translation`, placed in the source: a click on
one in the preview goes to its mark. See layout.md, "Bilingual scripts", for the columns and
for how a speech in two columns is cut between two pages (both columns at the same row; at
the end of a passage when one is near, else where both columns end a sentence, else where
the spoken one does).

What follows the version: the preview, the page marks in the editor and the page named in
the status bar. What asks for its own: every export (PDF, with the sides of a character;
HTML, Final Draft, Fade In). What has none: statistics (pages, running time, scene lengths, words), always those of the
script as it is spoken.

One setting, `page.translations`, is the version shown. It is changed without opening the
settings. The bar at the top of the preview (`webview/bar.ts`) has the three versions, the
current one marked, when the script has translations: the message `render` says which, or null
when there is nothing to choose, and a click sends `version`, which runs the same code as the
command. `language/translationStatus.ts` shows the version in the status bar
while the script being written has translations (or the one in view, when the preview has
the focus), and a click runs the command that asks. The same condition (context key
`fountainScreenplayStudio.editor.hasTranslations`) shows the globe button at the top of the
editor; the preview has had its own since the start.

An export asks which version to write (`askExportVersion`, called by `runExport` alone): the
version of the preview comes first, so that Enter keeps it; the answer is for that file, and
changes neither the setting nor the preview; closing the list cancels the export. Nothing is
asked when the script has no translation (`hasTranslations`), when the version is already
chosen (**Export to PDF with Options…** has it among its lines), or when a command is given the
file to write, as in the tests. The version is then an argument of `render`, and of the
functions of `config.ts` that make the options of an export: none of them reads the setting
once the export has started.

The file name offered says the version (` - bilingual`, ` - translation`, nothing without
translations or for a script that has none).

## Final Draft and Fade In

Neither program has anything for a translation. The export option `translationsAs` of the
core has four forms; fdx.md describes them. The extension gives it the version chosen for
the file: `none` and `only` as they are, and for `side` the form of the setting
`finalDraft.translations`, `dual` or `under`. (Until 0.22.7 that setting, then named
`fdx.translations`, held the four forms and the file did not follow the version; a value of that
time other than `under` is read as `dual`.)

- `dual` (default): a dual dialogue with the same name on both sides, the speech on the left
  and its translation on the right in italics. One paragraph per passage on both sides, the
  parentheticals on both sides.
- `under`: each translation under its lines, in italics, in the same speech.
- `none`, `only`: as the versions of the same name above.
- Outside a speech there is no second column: `dual` and `under` both write the translation
  under the words it translates, in the same paragraph, as on the page; the marks are never
  script notes.

The import reads a dual dialogue with the same name on both sides as a speech and its
translation, whoever wrote the file, and writes the marks back (fdx-import.md, "A speech and
its translation"). When the two sides do not match up it leaves the dual dialogue as it is
and says so. Fade In files go through the same code: the Fade In document is first put in
Final Draft's shape. Only that dual dialogue comes back as marks: a translation written
under its lines or its words (the form `under`, and everything outside a speech) comes back
as the italic text it is.

## Outside speeches

A quote in a sentence of action, a title on the screen, a song: the line in another language
is part of a paragraph, and the paragraph has no second column. Since 0.23.0 the same mark
works in action, centred lines and lyrics (`paragraphParts`).

```fountain
On the television, the minister is drowning: [[tr]]*"Das ist nicht mein Problem."*
[[tr: "That is not my problem."]]
```

**What a mark translates.** The words before it, back to the previous mark or to the start
of the paragraph. An *opening mark* (`[[tr]]`, the same three words as a mark, with nothing
said) narrows that down: the words between the two. Nothing is guessed from italics or
quotation marks; the writer wanted what "translation only" replaces to be delimited exactly.

- The spaces and line breaks at both ends are not part of the words. Those between the
  words and their mark go with the mark, so that a line holding only marks leaves no gap; a
  line break stays when words follow the mark on its line.
- A mark right after another continues it on a new line. An empty mark translates nothing,
  and starts the next passage after it.
- The marks may stand anywhere in the emphasis: a passage cut out of `*…*` keeps its italics
  (the tree is flattened into pieces with the emphasis around each, cut, and built again).
- Centred lines and lyrics: a mark on the line below has neither `> <` nor `~`, so the parser
  makes it a block of notes. `marksUnder` gives it back to the element above when it is on
  the very next line and holds only marks; the layout and the checks then skip that block.
- A line in capitals with a mark under it is, for Fountain, a name and its speech: a title
  on the screen needs `!`. The check then says the mark has no line of dialogue above it.

**On the page** (`translatedParagraphRows` in `layout/blocks.ts`).

| Version | A translated passage |
|---|---|
| `none` | The words, as if the marks were not there. |
| `side` | The words where they are, then the translation on rows of its own under them, in italics, at the width of the element (centred under centred lines). Under lyrics it is upright: see below. The rest of the paragraph goes on under it, on a new row; closing punctuation typed right after the mark (`"…"[[tr: …]],`) stays with the words. |
| `only` | The translation in place of the words, in italics, in the flow of the paragraph. |

Rows of a translation under its words are items of kind `translation`; in place, they are
part of the rows of the paragraph. Both are placed in the source, in the mark. Each piece is
flattened with its own style and the lines joined (`appendStyled`), since a translation is
italic text in which `*…*` is upright. No page is cut between the words and their
translation, nor inside the translation: the row before it and its rows but the last are not
ends of sentences for the paginator. In a font the writer chose, a translation is a line in
that font like the others.

**Under lyrics a translation is upright.** A translation is in italics so that the reader
tells it from the script; lyrics are in italics already, and under them an italic
translation would look like one more line of the song. So wherever a translation stands
*under* lyrics it is upright, and `*…*` inside it is in italics, the ordinary way: lyrics
outside a speech with translations on the side, a passage made only of lyrics inside a dual
dialogue (where translations go under their lines), and the same two cases in the Final
Draft and Fade In files. Beside the lyrics (the second column of a speech) and in their
place (translation only) a translation is in italics like the others.

**The translation of lyrics has the note of lyrics.** Since 0.24.0 each line of lyrics is
printed with a note before it (layout.md), and so is each line of their translation,
wherever it stands: every printed line of a song has the note. In a speech, a translation is
"of lyrics" when every line it translates is sung, the same rule as above; outside a speech,
when it is in a paragraph of lyrics. Since 0.24.1 the Final Draft and Fade In files hold the
note as text, before each line of the lyrics and of their translation in every form, and
the import takes it out again (fdx.md, fdx-import.md).

**Final Draft and Fade In** (since 0.23.1, `Builder.translatedParagraph` in
`export/paragraphs.ts`): the same three versions, in the same paragraph. With translations
on the side, whichever form the speeches take, the translation is a line of its own under
the words, in italics, and the paragraph goes on under it. The marks are never script
notes. The import does not put them back (fdx-import.md).

**Add Translation** (`fountainScreenplayStudio.translations.add`; `addTranslation` in
`core/editing/translate.ts`, the editor part in `extension/editing/translate.ts`). The
command of the editor's menu and of the Command Palette types marks and nothing else; the
cursor ends inside the mark.

- A selection in action, a centred line or lyrics: `[[tr]]` before it, `[[tr: ]]` after it.
  The spaces at both ends are left out. The marks never go into what makes the line what it
  is (`!`, `~`, `>` and `<`), into a note, between the two asterisks of `**`, or between a
  backslash and its character: the ends of the selection move to the nearest place that
  keeps the paragraph as Fountain read it.
- No selection there: a mark at the end of the line of the cursor (before the `<` of a
  centred line), which translates everything before it.
- In a speech, whatever is selected: a mark on a line of its own under the last line
  selected, at its indent. Nothing on the name or on a parenthetical.
- Anywhere else, or over two elements: nothing, and a message saying what to select.

## In the editor

`src/extension/language/translationMarks.ts` shows the marks (opening marks included) in
italics and in a colour of their own (`fountainScreenplayStudio.translation`), and gives the
words translated outside speeches a light background
(`fountainScreenplayStudio.translatedWords`): what "translation only" takes out. In a speech
a mark translates whole lines, and nothing is tinted. The check `translation-mark` (a
warning, without a fix) reports a mark that does nothing: where marks mean nothing (a scene
heading, a transition, a block of notes, the title page), with nothing to translate, an
opening mark without its translation or outside the three elements above, or empty.

## Decisions

Taken with the user in the work plan, and worth knowing before changing anything:

- Latin alphabet only: the page is a grid of characters of one width.
- One translation per script, typed as a mark under the lines.
- The name stands once, over the left column, in the version on the side.
- Translations are not counted in the statistics: what is shot is what is spoken.
- In Final Draft and Fade In a translated speech is a dual dialogue with the same name, both
  ways; a dual dialogue between the same character twice is therefore always read as a
  translation.
- When an imported dual dialogue does not match up, nothing is guessed.
- Outside a speech, the writer says exactly which words a translation replaces (the opening
  mark): nothing is guessed from italics or quotation marks. Text written before the feature
  is rewritten by hand; there is no converter.
- Outside a speech the translation goes under the words, not beside them.
- A translation under lyrics is upright (0.23.1), since lyrics are in italics.
- Every printed line of a song has the note of lyrics, its translation too (0.24.0); the note
  stands in the column, at the left of the words, not in the margin, which the right-hand
  column of a speech does not have.
- A Final Draft or Fade In file shows a song as the page does: it holds the note as text
  (0.24.1). The import takes out the note the page prints, and reads a line of dialogue in
  italics that starts with a note as lyrics; a note the writer typed stays.
- A command may type marks; it never writes or guesses a translation.
- An export asks which version to write, only on a script with translations, and never writes
  several at once (0.27.0). Before, it followed the version of the preview without a word.
- The three versions are at the top of the preview, where the writer sees what they change
  (0.27.0). The globe of the status bar stays, for those who work without the preview.

## What is checked

- `test/core/bilingual.test.ts`: reading marks, passages, the three versions, the cut of a
  speech in two columns (a few thousand random speeches), the check. On every script we have,
  with a mark added under each line of dialogue: the marks change no page; on the side every
  spoken word and every translated word is printed once; the translation alone prints like
  the script rewritten in the other language; the exported paragraphs hold everything once;
  exported to Final Draft and to Fade In and imported again, every translation is back under
  its lines.
- `test/core/export/translations.test.ts`, `test/core/import/translations-import.test.ts`:
  the forms of the export, in speeches and outside them, the import of files written by
  hand, the round trip, and the real files we have, none of whose dual dialogues is read as
  a translation.
- `test/core/bilingual-paragraphs.test.ts`: outside speeches, what a mark translates, the
  three versions on the page and in the Final Draft paragraphs (a few hundred generated
  paragraphs against the same paragraphs typed by hand), page cuts, the checks, PDF and HTML.
- `test/core/editing/translate.test.ts`: Add Translation, each result read again by the
  parser and printed.
- `test/integration/bilingual.test.ts`: the editor, the versions, the exports and imports as
  commands.
- By hand, with a browser: the HTML export printed from Chrome against our PDF (html.md).
- Not checked here: the exported files opened in Final Draft and in Fade In themselves.

## Known limits

- With the cursor in the mark of a passage cut across two pages, the status bar names the
  later page.
- In the version on the side the two columns are one character apart when a spoken line is
  full, as in a dual dialogue.
- After an export and an import: a mark typed at the end of a line is on a line of its own;
  a translation stressed from end to end, alone in its speech, has lost its stress; a
  translation inside a real dual dialogue stays under its lines, in italics; a translation
  written under lyrics (in a real dual dialogue, or with **Final Draft: Translations** set to
  `under`) is a line of dialogue with its note typed.
