# For AI agents

You are an AI agent, and someone has asked you to work with **Fountain Screenplay Studio**, a
VS Code extension for writing screenplays in [Fountain](https://fountain.io/syntax). Either
you are editing a writer's script (a `.fountain` file) that is read with this extension, or
you are changing the extension itself. This page tells you how the extension reads a script
and which conventions you must keep. Sections 1 to 6 are for both jobs; section 7 is for work
on the code.

Read section 3 before you touch a translation: bilingual scripts are where a small slip
changes what is printed without any error.

## 1. Rules that always hold

1. **The script is the writer's text.** Change what you were asked to change and nothing
   else. Do not re-wrap lines, change capitals, "tidy" spacing or punctuation, or rewrite a
   line you were only asked to mark.
2. **Blank lines and spaces carry meaning.** A blank line ends a speech and separates
   elements. A line of exactly two spaces keeps a speech together across an empty-looking
   line. Never trim trailing spaces in a Fountain file, and check that your tools do not: the
   extension turns `files.trimTrailingWhitespace` off for Fountain files for this reason.
3. **Never fix a formatting problem you were not asked to fix.** The extension reports
   problems and fixes them only when the writer chooses a fix; it never fixes on save or
   while typing. Do the same: report what you see, and let the writer decide.
4. **Never write or change a translation unless you are asked to translate.** Adding marks
   around existing text is one job; writing the translation is another.
5. **A writer's script is private.** Do not copy it, quote it or name it in the repository,
   in tests, in commit messages, or in a request to an outside service.
6. **Check your work** with the extension's own parser and checks (section 6), not by eye.

## 2. How the extension reads a Fountain file

The extension has one parser (`src/core/parser`). Everything else (colours, preview, checks,
exports, statistics) reads its tree, so the table below is what every feature sees.

| You write | It is read as |
|---|---|
| A line starting with `INT.`, `EXT.`, `EST.`, `INT./EXT.`, `I/E`, after a blank line | A scene heading. `.` at the start forces one: `.THE ROOF`. `#12A#` at the end is its scene number. |
| A line in capitals, after a blank line, with a line right under it | A character's name. The lines under it, up to the next blank line, are the speech. `@` at the start forces a name that is not in capitals. `^` at the end makes it the right side of a dual dialogue. |
| `(…)` on a line of a speech | A parenthetical. |
| A line in capitals ending in `TO:`, alone between blank lines | A transition. `>` at the start forces one: `> FADE OUT.` |
| `> text <` | A centred line. |
| `~text` | Lyrics, printed in italics with a musical note before each line: `♫ text`. The note is added on the page; it is not in the Fountain file. |
| `!text` | Action, whatever it looks like. Needed for a line in capitals that is not a name. |
| Anything else | Action. Line breaks inside a paragraph are kept. |
| `*italics*`, `**bold**`, `***both***`, `_underline_` | Emphasis. It never crosses a line break. `\*` is a plain asterisk. |
| `[[text]]` | A note: never printed. It may run over several lines, but not over an empty one. |
| `/* text */` | Boneyard: hidden text, never printed or exported. |
| `# Title`, `## Title` | Sections. `= text` is a synopsis. Neither is printed in the script. |
| `===` | A page break. |
| `Title:`, `Author:`, `Draft date:` … at the very top | The title page, up to the first blank line. A field with several lines has them under its key, each starting with four spaces. `Title Font: Arial 72 bold` is the font of the title. `Header:`, `Footer:` and `Watermark:` are printed on every page of the script, one line each; what is in braces is filled in (`{title}`, `{draft date}`, `{date}`, `{file}`, or any other key). |

Three consequences agents often miss:

- A line in capitals with any line right under it becomes a name and its speech. This
  includes a title on the screen with a translation mark under it (section 3.3).
- Inside a speech there is no blank line. To show a pause as an empty line, writers use a
  line of exactly two spaces.
- A note alone between two blank lines belongs to no element.
- `{title}` in a `Header:`, a `Footer:` or a `Watermark:` is not a mistake: do not replace it with the
  title. An empty `Header:` line is not one either: it says that this script has no header, whatever
  the settings.
- The musical note before lyrics is printed by the extension (setting
  `fountainScreenplayStudio.page.lyricsSymbol`). Never type `♫` at the start of a `~` line to
  get it, and do not remove a note the writer typed there: that line keeps the writer's note
  and gets no second one.

## 3. Bilingual scripts

Some lines are spoken or shown in one language, and the script carries their translation.
The translation lives in the Fountain file as a **mark**, which is a note. Other Fountain
programs hide it and show the script as it is spoken.

### 3.1 The mark

- `[[tr: Where is he?]]` is a translation mark. `[[translation: …]]` and `[[traduction: …]]`
  are the same thing, in capitals or not. Use `tr` unless the script already uses another.
- `[[tr]]`, with nothing said, is an **opening mark**. It is used only outside speeches
  (section 3.3).
- A mark may run over several lines. Each line of the mark is a line of the translation.
- There is one translation per script: one other language, one mark per passage.

### 3.2 In a speech

```fountain
HANS
(in German)
Wo ist er?
[[tr: Where is he?]]
(beat)
Ich habe dich was gefragt. [[tr: I asked you a question.]]
```

- **A mark translates the whole lines of dialogue above it**, back to the previous mark, the
  previous parenthetical, or the name. It never translates part of a line: a mark typed in
  the middle of a line translates the whole line.
- The mark goes on its own line under the lines, or at the end of the last line. **No blank
  line** between the lines and the mark: a blank line ends the speech, and the mark then
  does nothing.
- To translate a long speech piece by piece, put a mark under each piece.
- Two marks in a row are one translation over two lines.
- Lines without a mark after them are simply not translated. They print as they are.
- Lyrics inside a speech (`~` lines) are translated the same way.
- Do not use `[[tr]]` in a speech. It is reported as a mark that does nothing.

### 3.3 Outside a speech: action, centred lines, lyrics

A quote in the narration, a title on the screen, a song on a radio.

```fountain
On the television, the minister is drowning: [[tr]]*"Das ist nicht mein Problem."*
[[tr: "That is not my problem."]]

!"WIR SCHAFFEN DAS."
[[tr: "WE CAN DO THIS."]]

> ENDE <
[[tr: THE END]]

~Die Gedanken sind frei,
~wer kann sie erraten?
[[tr: Thoughts are free,
who can guess them?]]
```

- **`[[tr]]` … `[[tr: …]]` translates exactly the words between the two marks.** Those words,
  and only those, are replaced in the version with the translation only. The narration
  around them stays.
- **Without `[[tr]]`, a mark translates everything before it**, back to the previous mark or
  to the start of the paragraph. Use this only when all of that is the quote. If narration
  stands before the quote in the same paragraph, you need `[[tr]]`, or the narration is
  replaced too.
- The mark goes right after the words, at the end of the line or on the next line, with
  **no blank line** between. After a blank line it is an ordinary note and does nothing.
- Several quotes in one paragraph each get their own `[[tr]]` … `[[tr: …]]`.
- **A line in capitals needs `!`** when a mark is on the line under it. Without `!`, Fountain
  reads the line as a character's name and the mark as their speech.
- **In a centred line** the mark goes before the closing `<` (`> ENDE [[tr: THE END]] <`) or
  on the next line. After the `<` on the same line, the line stops being centred.
- **In lyrics** the mark goes at the end of a `~` line or on the next line, without `~`.
- Marks do nothing in scene headings, transitions, sections, synopses and the title page.

### 3.4 What goes inside a mark

- **No asterisks around the translation.** A translation is printed in italics already, so
  `*…*` inside a mark makes those words upright. `[[tr: *"No."*]]` prints the whole
  translation upright, which is wrong. Write `[[tr: "No."]]`.
- Use `*…*` inside a mark only to stress a word. `**bold**` and `_underline_` work as usual.
- Keep the quotation marks and punctuation of the translation inside the mark.
- Punctuation that closes the sentence after the quote stays outside, after the mark:
  `[[tr]]"Nein"[[tr: "No"]], he says.`
- The original words keep their own emphasis. If the quote was in italics, leave its
  asterisks where they are, inside the pair of marks: `[[tr]]*"Nein."*[[tr: "No."]]`.

### 3.5 The three versions

One setting chooses what the preview and the page marks in the editor show:
`fountainScreenplayStudio.page.translations`. The writer changes it in the bar at the top of the
preview (**On the side**, **Without**, **Only**), from the status bar (the globe), or with the
command **Fountain: Choose Translation Version…**.

**An export asks which version to write** when the script has at least one translation: the
version of the preview is first in the list, the answer is for that file only, and the setting
does not change. On a script without translations nothing is asked.

| Version | A translated speech | A translated passage outside a speech |
|---|---|---|
| `side`, translations on the side (default) | Two columns: the speech on the left, each translation on the right in italics, level with the lines it translates. | The translation on lines of its own under the words, in italics, and the paragraph goes on under it. |
| `none`, without translations | The speech as if the marks were not there. | The paragraph as if the marks were not there. |
| `only`, translation only | Each translation in place of the lines it translates, in italics. | Each translation in place of the words it translates, in italics. |

- **Under lyrics a translation is upright**, because lyrics are in italics themselves. This
  holds wherever a translation is printed under lyrics: lyrics outside a speech in the
  version on the side, and a song inside a dual dialogue. Beside the lyrics (second column)
  and in their place (translation only) it is in italics.
- **The translation of lyrics has the note of lyrics too**, before each of its lines, in
  every place it is printed. In a speech this needs every line the mark translates to be a
  `~` line: one mark over a spoken line and a sung one gives a translation without a note.
- Inside a dual dialogue there is no room for four columns: each translation goes under its
  lines, in the same column.
- Statistics (pages, running time, words) always measure the script without translations.
- Exported files are named after the version: ` - bilingual` for `side`, ` - translation`
  for `only`, nothing for `none`.

When you change marks, think about all three versions. A mark in the wrong place often looks
fine in one version and wrong in another.

### 3.6 Common mistakes

| Wrong | What happens | Right |
|---|---|---|
| A blank line before the mark | The mark is an ordinary note. Nothing is translated. | The mark on the very next line, or at the end of the line. |
| `Narration: "Zitat." [[tr: "Quote."]]` when only the quote is translated | In the version with the translation only, the narration disappears with the quote. | `Narration: [[tr]]"Zitat."[[tr: "Quote."]]` |
| `[[tr: *"Quote."*]]` | The translation prints upright. | `[[tr: "Quote."]]` |
| `WIR SCHAFFEN DAS` with a mark on the next line | The line becomes a character's name. | `!WIR SCHAFFEN DAS` |
| `> TITEL < [[tr: TITLE]]` | The line is no longer centred. | `> TITEL [[tr: TITLE]] <`, or the mark on the next line. |
| The translation typed as an italic line under the quote, with no mark | It is printed in every version, and the version with the translation only keeps both languages. | A mark. |
| `[[tr]]` with no `[[tr: …]]` after it in the same paragraph | A warning. Nothing is translated. | Close it with `[[tr: …]]`. |
| A mark on a scene heading or a transition | A warning. Nothing is translated. | Move it to the action, or leave it out. |

### 3.7 Turning an old passage into marks

Scripts written before the feature often hold the translation as a second italic line:

```fountain
On the screen, the minister: *"Das ist nicht mein Problem."*
*"That is not my problem."*
```

To convert such a passage:

1. Put `[[tr]]` right before the first translated word (before its asterisk, if it has one).
2. Replace the translation line by a mark holding the same text **without its asterisks**:
   `[[tr: "That is not my problem."]]`.
3. If the quote is the whole paragraph, `[[tr]]` is not needed.
4. Change nothing else, and run the checks (section 6).

Do this only when the writer asks for it, passage by passage. Do not guess which italic
lines are translations.

### 3.8 The command "Add Translation"

**Fountain: Add Translation** (`fountainScreenplayStudio.translations.add`, in the editor's
right-click menu and the Command Palette) types the marks and puts the cursor inside the
new mark. It never writes a translation.

- A selection in action, a centred line or lyrics: `[[tr]]` before it and `[[tr: ]]` after.
- No selection there: `[[tr: ]]` at the end of the line.
- In a speech: `[[tr: ]]` on a new line under the last line selected.

### 3.9 Final Draft and Fade In

Neither program knows translations. The export writes the version chosen:

- With translations on the side, a translated speech becomes a dual dialogue with the same
  name on both sides, the translation on the right in italics. The setting
  `fountainScreenplayStudio.finalDraft.translations` (`dual`, or `under`) can put translations under
  their lines instead.
- Outside a speech, the translation is written under the words, in the same paragraph.
- Lyrics are written as dialogue in italics, each line starting with the note of the page,
  as text (the programs have no lyrics); the lines of their translation have it too. The
  import takes that note out and reads a line of dialogue in italics that starts with a
  musical note as a `~` line. Do not take the note out of an exported file by hand, and do
  not type it in the Fountain file to get it there.
- **Import brings marks back only from such a dual dialogue.** A translation written under
  its lines or its words comes back as ordinary italic text. The Fountain file is the
  script; an exported file is a copy of one version. Do not rebuild a bilingual script from
  an exported file when the Fountain file exists.

The header and the footer are written in both files as plain words, the places in braces filled in,
and come back that way: after an import, `Header: The Last Train` may have been `Header: {title}`.
Do not put braces back unless the writer asks. The watermark is never in these files.

## 4. Checks

The extension reports problems as VS Code diagnostics, each with a rule name (`docs/guide.md`
lists them all). For translations the rule is `translation-mark`, a warning without a fix.
It reports a mark that does nothing:

- outside a speech, action, a centred line or lyrics, or alone after a blank line;
- with nothing to translate before it (right after the name or a parenthetical, or first in
  its paragraph);
- an opening mark without a translation after it, or used in a speech;
- an empty mark.

A script whose marks are right has no `translation-mark` warning. If your change adds one,
your change is wrong.

To silence a check at one place, writers use a boneyard comment: `/* lint-ignore rule-name
*/` at the end of an element's first line, or alone on a line before it with a blank line
above, and `/* lint-disable rule */` … `/* lint-enable rule */` around a stretch. Do not add these
unless asked. Do not remove the ones that are there.

## 5. Settings and commands you may be asked about

| Setting | Values | What it does |
|---|---|---|
| `fountainScreenplayStudio.page.translations` | `side` (default), `none`, `only` | The version of a bilingual script that the preview shows, and the first one an export offers. |
| `fountainScreenplayStudio.finalDraft.translations` | `dual` (default), `under` | In Final Draft and Fade In files, how translations on the side are written for speeches. |
| `fountainScreenplayStudio.page.lyricsSymbol` | `beamedNotes` (default, `♫`), `eighthNote` (`♪`), `none` | The symbol printed before each line of lyrics, in the preview and every export. Final Draft and Fade In files hold it as text, and their import takes out the symbol of this setting. Lyrics are two columns narrower with a symbol, so `none` can change where pages break. |
| `fountainScreenplayStudio.pdfAndHtml.header` | a line of text, empty by default | The header of the scripts that have no `Header:` line on their title page, in the preview and every export. To give a header to one script, write that line; do not change the setting. |
| `fountainScreenplayStudio.page.size` | `auto` (default), `a4`, `letter` | The paper, for the preview and the exports. `auto` is US Letter on a computer set for the United States or Canada the first time the extension ran, A4 elsewhere. |

| Command | Id |
|---|---|
| New Script (also **File > New File…**) | `fountainScreenplayStudio.script.new` |
| Open the Example | `fountainScreenplayStudio.example.open` |
| First Steps | `fountainScreenplayStudio.firstSteps` |
| Guide (opens `docs/guide.md`, which is in the package) | `fountainScreenplayStudio.guide.open` |
| Report a Problem… (opens the public form in the browser; never sends anything of a script) | `fountainScreenplayStudio.problem.report` |
| Syntax Reminder (last list of the Script side panel) | `fountainScreenplayStudio.syntax.open` |
| Title Page… (the title page as a form, with a list of fonts for the title, and the header, footer and watermark; writes only on Apply) | `fountainScreenplayStudio.titlePage.edit` |
| Choose Paper… | `fountainScreenplayStudio.page.choosePaper` |
| Choose Translation Version… | `fountainScreenplayStudio.translations.choose` |
| Add Translation | `fountainScreenplayStudio.translations.add` |
| Export… (asks which one; also the button above the script and above the preview, and **Export** in the bar of the preview) | `fountainScreenplayStudio.export.choose` |
| Export to PDF / with Options… | `fountainScreenplayStudio.export.pdf`, `.export.pdfOptions` |
| Export to HTML | `fountainScreenplayStudio.export.html` |
| Export to Final Draft, to Fade In | `fountainScreenplayStudio.export.fdx`, `.export.fadein` |
| Import from Final Draft, from Fade In | `fountainScreenplayStudio.import.fdx`, `.import.fadein` |
| Import from Final Draft or Fade In… | `fountainScreenplayStudio.import.any` |
| Tidy… (asks: Fix Obvious Problems or Format Script) | `fountainScreenplayStudio.tidy.choose` |
| Fix Obvious Problems | `fountainScreenplayStudio.lint.fixObvious` |
| Format Script | `fountainScreenplayStudio.formatScript` |
| Settings | `fountainScreenplayStudio.settings.open` |

The writer finds most of these in words, one click each, in **Actions**, the first list of the
Script side panel. Every command works from the preview as from the script.

The settings page sorts the settings into seven sections (Page, Preview, Checks, PDF and HTML,
Final Draft and Fade In, Editor, Format Script), whose identifiers begin with `page`, `preview`,
`checks`, `pdfAndHtml`, `finalDraft`, `editor` and `formatScript`. VS Code makes the name it shows
from the identifier (`Checks: Enabled`). Until 0.26.0 four of them were `lint`, `pdf`, `fdx` and
`formatter`: settings written with those names are no longer read.

The writer never sees the words "boneyard", "emphasis" or "lint" in the extension: it says "hidden
text", "bold, italics or underline" and "checks". Use the same words when you talk to them. In
French the writer's text is "le scénario", never "le script".

After a new version of the extension is installed, VS Code must be restarted (or the window
reloaded) before its new settings can be changed. A setting that "is not a registered
configuration" means the window still runs the old version.

Do not run **Fix Obvious Problems** or **Format Script** on a writer's script unless asked.

## 6. Checking a script without VS Code

The core of the extension runs anywhere. From a copy of this repository, after `npm install`,
write a small file outside the repository (here `check.ts`), with the path of the repository
in the import:

```ts
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { layout, lint, pagesSignature, parse } from '/path/to/repository/src/core';

const source = readFileSync(process.argv[2]!, 'utf8');
const script = parse(source);
for (const d of lint(script, source)) console.log(`line ${d.range.start.line + 1}: [${d.ruleId}] ${d.message}`);
for (const translations of ['none', 'side', 'only'] as const) {
  const pages = layout(script, { translations });
  const print = createHash('sha256').update(pagesSignature(pages)).digest('hex').slice(0, 12);
  console.log(`${translations}: ${pages.pages.length} pages, fingerprint ${print}`);
}
```

Then, from the repository:

```sh
npx esbuild /path/to/check.ts --bundle --platform=node --format=esm --outfile=/path/to/check.mjs
node /path/to/check.mjs /path/to/script.fountain
```

It prints the warnings of the checks, then for each version the number of pages and a
fingerprint of what they print, row for row. Run it before and after your change:

- Your change should add no warning.
- When you only added, moved or removed marks, **the fingerprint of `none` must not change**:
  the script as it is spoken is the same. If it changed, you changed the text, or a mark
  turned a line into something else (a name, a transition).
- The fingerprints of `side` and `only` change when the marks do. Look at those versions in
  the preview, or print their rows, to see that each translation stands where it should.

`paragraphParts`, `speechParts` and `misplacedMarks`
(`src/core/translation.ts`) tell you what each mark translates, if you need to look closer.

## 7. Working on the code

Start with [architecture.md](docs/architecture.md), then the page of the part you change:
[parser.md](docs/parser.md), [layout.md](docs/layout.md), [linter.md](docs/linter.md),
[formatter.md](docs/formatter.md), [pdf.md](docs/pdf.md), [html.md](docs/html.md), [fdx.md](docs/fdx.md),
[fdx-import.md](docs/fdx-import.md), [fadein.md](docs/fadein.md), [stats.md](docs/stats.md), and
[bilingual.md](docs/bilingual.md) for everything about translations.

**How it is built**

- `src/core` is pure: no VS Code, Node.js or DOM API. `src/extension` is the VS Code side,
  `src/webview` the preview and the statistics page. A feature is computed in the core and
  only applied by the extension.
- One parser. No feature reads the text on its own. Every node has its place in the source.
- For translations, `src/core/translation.ts` alone decides what a mark translates. The
  layout, the exports, the checks and the editor all ask it.
- The page is a grid of characters of one width (Courier). Layout code counts columns.
- No runtime dependencies, no network, no telemetry.

**Rules of the project**

- **No fix without the writer's choice.** No fix on save or while typing, no
  `source.fixAll`. A command may type marks or apply a fix the writer chose; nothing else
  changes the script.
- **Never lose text.** Exports, imports and the formatter are checked against the script
  they started from. When something cannot be done safely, leave the text as it is and say so.
- **A writer's words** in every text the user reads: see the end of section 5.
- **Every text the user reads exists in English and French**: `package.nls.json` and
  `package.nls.fr.json` for the manifest, `l10n/bundle.l10n.fr.json` for messages
  (`vscode.l10n.t`), and the rule files for the checks. After changing a rule, run
  `npm run sync:manifest`: it regenerates the settings of the checks and the tables of the guide.
- **The examples of the Syntax Reminder are real Fountain** (`src/core/syntaxReminder.ts`): a
  test reads each one with the parser. When the syntax or the translation marks change, change
  them there too, in both languages.
- **The header, the footer and the watermark are decided in `src/core/pageTexts.ts`**: what each says
  and where it prints. The PDF, the HTML export and the preview ask it. They never move a line. The
  Final Draft and Fade In exports write the header and the footer as it fills them in, and their
  imports read them back (`src/core/import/pageTexts.ts`); these files have no watermark.
- **The form of the title page writes only what the writer changed**
  (`src/core/editing/titlePageForm.ts`): every other character stays, and what would change how the
  rest of the script is read is refused. A test changes each field on every script there is. When a
  key is added to the title page, add it there and to the form.
- **Commands find their script in `src/extension/currentScript.ts`**, never in
  `vscode.window.activeTextEditor` alone: they must work from the preview too. A new command
  also gets, in `package.json`, the condition of the others in the Command Palette (a test
  checks it).
- **`examples/` is in the package**: `demo.fountain` and `bilingual.fountain` are what **Open the
  Example** opens. Name a new example in `.vscodeignore`, or it is left out.
- **The pages of the first steps** are in `media/walkthrough/`, each with its French version
  beside it (`paper.md`, `paper.nls.fr.md`). Change both.
- **No formatter.** The project has no Prettier. Match the code around you and do not
  reformat files.
- **No invisible characters in source files.** Write a no-break space or the like as an
  escape (`' '`), and check that your tools did not turn the escape into the character:
  a test fails when one slips in.
- **Fixtures with lines of two spaces** are easy to damage: check them after writing.
- **The musical notes are described once** (`noteShapes` in `src/core/notes.ts`): the PDF
  draws them, and the font of the preview and of the HTML export is made from them. After
  changing them or `src/core/export/notesFont.ts`, run `npm run notes-font`, which writes
  `media/fonts/FountainNotes.ttf`; a test fails while the file is behind.
- **The README is the front page**, on GitHub and on the Marketplace: short, for a writer who has never
  seen the extension. It opens with a paragraph on the whole extension, then a picture. What the
  extension does in detail goes in `docs/guide.md`, which is packaged and opened by **Fountain:
  Guide**. A feature that changes gets its line in the guide, and in the README only if it is one of
  the main ones. On the Marketplace, a relative link of the README leads to the public repository. A
  test checks the links of both pages.
- **The guide is for a writer new to VS Code**: short sentences, one subject at a time, what to do
  before how it works, a picture where it helps, shortcuts for the Mac. Exact lists (settings,
  checks, what each program keeps) go in its last part, *Reference*. Every `##` and `###` is named at
  its top.
- **One paragraph, one line**, in the pages writers read: the README, the changelog, the guide and
  `media/walkthrough/`. Some programs that show Markdown print every line break of the file. A test
  checks it. The other pages of `docs/` and this one may have short lines.
- **The pictures** of the guide and of the README are in `docs/images/`, and are packaged, since the
  guide opens in VS Code. `npm run pictures` takes them (see
  [architecture.md](docs/architecture.md)), in a VS Code with an empty profile and this extension
  alone, on a script made up for them: never on the owner's screen, never with a real script. When
  you change something a picture shows, take it again and look at it. Show a picture with `<img>`, its
  `width` in points and an `alt` that says what is in it.
- **Decisions about bilingual scripts** are listed at the end of [bilingual.md](docs/bilingual.md).
  Read them before changing how translations are typed, printed or exported.

**Tests and versions**

- `npm run check`: type check and unit tests (Vitest, `test/core`).
- `npm run pretest:integration`, then `npx vscode-test --label minimum` and
  `npx vscode-test --label stable`: the extension in VS Code 1.90 and in the current one.
  Run both before a new version.
- `npm run package`: check, build and package. Package before pushing a version.
- `.github/workflows/tests.yml` runs all of it, and the French tests, on Windows and Linux, at each
  push to the public repository. On Windows a new document has the line endings of Windows: a test
  that compares the text of one takes out the `\r` first. To see it on a Mac, run the tests with the
  VS Code setting `"files.eol": "\r\n"`.
- A change that the user sees gets a line in `CHANGELOG.md`, and its part of the docs is
  updated in the same change. The version is in `package.json` and `package-lock.json`.
- Tests on generated scripts compare a feature with the same script typed by hand. Follow
  that pattern for anything that prints or exports.

**Git and private files**

- Stage files by name. Never `git add -A`, `git add .` or `git commit -a`: writers drop
  their own scripts in the working tree to test on them, and those must never be committed.
- `test/core/__snapshots__/` holds such private scripts beside the two snapshots of the
  repository; `test/fixtures/samples/` holds the fountain.io samples fetched by
  `npm run samples`. Both are git-ignored. Tests that use private scripts call them
  "private script 1", "private script 2", and never print their text.
- `.gitignore` refuses every script, and every PDF and HTML file, wherever it is. A new one made
  up for the repository is named there and in `test/core/no-private-scripts.test.ts`. Never take
  an example, in a test, a comment or a page of `docs/`, from a real script: not a line of
  dialogue, not a character, not three words. Invent it.
- Small commits. No force push and no rewriting of history without the owner's go-ahead.
- If the owner keeps a work plan in an untracked `plan.md`, it drives the work: do a phase
  when asked, tick what is done, and do not commit the file (Git ignores it).
