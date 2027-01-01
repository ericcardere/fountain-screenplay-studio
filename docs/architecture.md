# Architecture

AI agents: read `AGENTS.md`, at the root of the repository, first.

## Principles

- **One parser.** `src/core/parser` turns Fountain text into a typed syntax tree
  (`src/core/ast.ts`). Every feature (colouring, outline, preview, linter, exports,
  statistics, completion) reads that tree. No feature parses the text on its own.
- **Pure core.** `src/core` uses no VS Code API, no Node.js API and no DOM. Its own
  `tsconfig.json` has no type definitions for them, so such an import fails to compile.
  The core can later power a command-line tool or another editor.
- **Tolerant.** The parser never throws, always returns a tree, and reports ambiguities
  in `Script.issues` instead of hiding them.
- **Positions everywhere.** Every node has a range in the original text (zero-based lines,
  UTF-16 characters like VS Code, and offsets).
- **No runtime dependencies, no network, no telemetry.** Development tools only.

## Layout

```
src/
  core/                    pure module
    ast.ts                 syntax tree types
    zip.ts                 ZIP archives, read and written (a Fade In file is one)
    fonts.ts               fonts the writer chose for the title: markers, specs, estimated widths
    pageTexts.ts           the header, the footer and the watermark: what they say, where they print
    translation.ts         bilingual scripts: translation marks, the passages they translate (see bilingual.md)
    utf8.ts                UTF-8 to and from text (the core has no TextEncoder)
    syntaxReminder.ts      the Syntax Reminder: what to write, with examples checked and coloured by the parser
    parser/
      source.ts            boneyard removal, line splitting, position mapping
      patterns.ts          line recognisers (shared with the linter)
      titlePage.ts         title page
      blocks.ts            body elements
      inline.ts            escapes, notes, emphasis
      context.ts           helpers shared by the stages
      parse.ts             entry point: parse(text) → Script
    query/
      highlights.ts        context-dependent colouring ranges
      outline.ts           sections and scenes
      folding.ts           foldable regions
      stats.ts             statistics: length, scenes, characters, places (see stats.md)
      sides.ts             the scenes of chosen characters, as a script of its own
      characters.ts        character under the cursor, renaming, speeches
    lint/                  formatting checks (see linter.md)
      engine.ts            runs the rules, severities, local switches
      context.ts           source lines, what each line is, boneyard and note regions
      directives.ts        /* lint-ignore */, /* lint-disable */, /* lint-enable */
      obvious.ts           "Fix obvious problems": the certain fixes, applied in one step
      rules/               rules grouped by theme, messages in English and French
    editing/
      completion.ts        context-aware suggestions and snippets
      format.ts            bold/italic/underline, note and boneyard toggles
      translate.ts         "Add Translation": the marks of a translation typed around a selection or under lines of a speech
      formatter.ts         the cautious formatter: tidying rules, checked against the script and its pages (see formatter.md)
      sceneNumbers.ts      scene numbers as Final Draft gives them (12A, A1), one scene or all
      headingReview.ts     scene headings one by one, with their problems and fixes
      timesOfDay.ts        times of day to complete a heading, badly separated times
      enter.ts             what Enter should insert
      newScript.ts         the text of a new script
      titlePageForm.ts     the title page as a form: its fields as typed, the edit that writes what changed
    import/
      xml.ts               forgiving XML reader for files written by other programs
      fdx.ts               Final Draft import (see fdx-import.md)
      fadein.ts            Fade In import: the document put in Final Draft's shape (see fadein.md)
      pageTexts.ts         the words of an imported header or footer, without the page number
    export/
      xml.ts               escaping, forbidden characters, indented writer
      paragraphs.ts        the script as the paragraphs these programs hold, title page rows, lists
      fdx.ts               Final Draft export (see fdx.md)
      fadein.ts            Fade In export (see fadein.md)
      html.ts              HTML export: the pages of the PDF as one web page (see html.md)
      notesFont.ts         the font of the musical notes, for the preview and the HTML export
      pdf/                 PDF export (see pdf.md)
        pdf.ts             pages from the layout, fonts, bookmarks, header, watermark, highlights
        truetype.ts        TrueType reading and subsetting
        fontFaces.ts       family and style of the faces of a font file, the best one for a style, the list of families
        writer.ts          PDF objects, streams, cross-reference table
        symbols.ts         musical notes drawn as shapes (those of notes.ts)
    layout/                pagination on a character grid (see layout.md)
      geometry.ts          paper, margins, element indents
      region.ts            the paper of a region, from the language of the system and the time zone
      text.ts              styled text and word wrap
      blocks.ts            elements → blocks of rows
      paginate.ts          blocks → pages, (MORE)/(CONT'D)
      titlePage.ts         title page
      fontLines.ts         lines in a font the writer chose: wrapped, centred, as high as their size
      positions.ts         where scenes and sections fall; lengths in eighths
      pageStarts.ts        where each page begins in the source text
  extension/               VS Code adapter (no Fountain logic)
    extension.ts           activation, commands
    config.ts              settings, the automatic paper (found once, then remembered)
    currentScript.ts       the script a command works on (the active one, the one of the preview, or the last one) and its editor
    otherExtension.ts      the notice shown once when Better Fountain is on too
    fonts.ts               the installed files of the fonts a script chose, for the PDF; the list of fonts, for the form of the title page
    nonce.ts               the word that lets a page run its own script (Content Security Policy)
    documentCache.ts       one tree per document version
    pageTexts.ts           the header, the footer and the watermark of a document, today's date and the file's name included
    language/              semantic tokens, outline symbols, folding, bold headings, page breaks
    lint/                  diagnostics (debounced), quick fixes, "Fix obvious problems" command
    commands/              PDF, HTML, Final Draft and Fade In export commands, Final Draft and Fade In import,
                           New Script, Open the Example, First Steps, Choose Paper, Settings, the lists Export… and Tidy…,
                           Guide and Report a Problem… (help.ts)
    editing/               completion provider, smart Enter, formatting, Add Translation, scene numbers, heading review,
                           Format Script (formatScript.ts: comparison, Apply or Cancel, one Undo)
    preview/               preview panel, HTML shell with CSP
    stats/                 statistics panel, status bar item
    titlePage/             the form of the title page: one tab per script, Apply
    characters/            rename (F2), references (Shift+F12), speeches list and document
    views/                 side views: actions, scenes, characters, places (from the statistics), scene headings (the review), Syntax Reminder
  webview/                 preview page (runs in the webview)
    protocol.ts            messages between extension and preview
    render.ts              pages → HTML (pure, unit-tested)
    bar.ts                 the bar at the top: versions of a bilingual script, exports → HTML (pure, unit-tested)
    pages.ts               the pages put in place (columns, fonts, measures, colours), for the preview and the form
    main.ts                rendering, scroll sync, click, active line, the bar at work
    syntax.ts              the Syntax Reminder → HTML (pure, unit-tested; the page has no script)
    stats/                 statistics page: render.ts (pure, unit-tested), main.ts (pointer, keyboard, sorting)
    titlePage/             form of the title page: form.ts (HTML) and fonts.ts (search, styles, sizes), pure and unit-tested, main.ts
media/                     preview and statistics stylesheets, Courier Prime (SIL OFL 1.1), the font of the musical notes (made by `npm run notes-font`), icons
  walkthrough/             the pages of the first steps, in English (x.md) and French (x.nls.fr.md)
syntaxes/                  TextMate grammar (line-by-line colouring)
language-configuration.json
test/
  core/                    unit tests (Vitest): spec/, edge/, grammar, highlights,
                           fixtures snapshots, performance
  bench/                   synthetic 120-page script generator + benchmark
  integration/             tests inside a real VS Code (@vscode/test-cli)
  fixtures/                sample files
examples/                  demo.fountain (every part of the syntax) and bilingual.fountain; both are packaged
docs/                      decisions, and guide.md, the guide of the writer: it is packaged, and **Fountain: Guide** opens it
  images/                  the pictures of the guide and of the README, packaged too, taken by `npm run pictures`
scripts/                   what makes the generated files
  pictures/                takes the pictures: list.mjs says what is in each one, The Last Train.fountain is the script they show
.github/                   the public form for reporting a problem
```

`scripts/manifest.ts` generates the linter settings in `package.json`, their translations
and the list of checks in the guide from the rules themselves (`npm run sync:manifest`);
a unit test fails if they are out of date.

`npm run pictures` takes the pictures of the guide and of the README again, all of them or those
named (`npm run pictures -- scenes quick-fix`). It opens a VS Code with an empty profile and the
packaged extension alone, so run `npm run package` first, and drives it through its debugging
port: nothing of the screen or of the settings of the computer is in a picture, and a picture
stops with an error if a name, a path or a font of the computer would show. Pictures have two
pixels for one point, 256 colours and no hidden information; a unit test checks them. It works on
macOS only, and needs Google Chrome for the picture of the phone.

The icons are in `media/`. `icon.svg` is the drawing; the Marketplace only accepts PNG, so
`npm run icon` renders it to `icon.png` (256 × 256) with a local headless Chrome. The Script
button (`views-icon.svg`) is drawn in outline on VS Code's 24-pixel grid, like VS Code's own
icons; the `.fountain` file icon has a light and a dark version. A unit test checks that every
icon the manifest names exists and is packaged.

## The form of the title page

**Title Page…** opens a tab (`src/extension/titlePage`) whose fields hold the text of the title page
as typed, bold marks and hidden text included. The page of the form never touches the script: it
sends what differs from the script, and the extension answers with the title page laid out with
these changes, by the same layout as the preview. With it goes the second page of the script, where
the header starts: it takes the place of the title page while the writer is in the fields of the
header, the footer or the watermark, which would otherwise show nothing of what they do.

`titlePageEdit` (`src/core/editing/titlePageForm.ts`) makes the edit. Only the entries that change are
rewritten, in the way they were (key, indent, line endings); an added field goes in its place in the
order of the page. The result is then parsed: when a field does not come back as asked, or anything
after the title page would be read differently (`/*` typed in a field, a first line of action that
would become a title page), there is no edit and the form says so.

The list of fonts reads the names in every font file of the system (about a second for 700 files the
first time, then they are remembered until VS Code closes; the folders are looked at again each time
the form opens). Files over 40 MB, collections of Asian or emoji fonts, are not read, here as in the
PDF export. A family with TrueType outlines can be chosen; the others are in the list too, in grey:
left out, they would leave the writer wondering where the font went.

## Preview

The extension lays out the document (debounced, 200 ms after typing stops) and sends the
pages to the webview as data. The webview turns them into HTML and positions each piece of
text on the grid. Every printed row carries the source lines it comes from and every text
run its source offset, which gives two-way scroll sync, click-to-cursor and the active-line
highlight without any extra parsing.

The Content Security Policy allows only the extension's own stylesheet, fonts and script
(with a nonce); nothing remote, no inline styles. The preview never reads files itself.

## First steps

The page of first steps is a VS Code walkthrough (`contributes.walkthroughs`). VS Code opens it
by itself after a first install, not after an update, and not when `workbench.startupEditor` is
`none` (seen in 1.151); when an editor has the focus, it opens behind it. The command **First
Steps** opens it at any time, and the empty Script side panel has a link to it. Its buttons are links to commands, and its steps are ticked when those commands run.

Clicking in it takes the focus away from the script, so a command given no file asks
`currentScript()`: the script in the active editor; when no text editor is active, the one the
active preview or statistics show, else the last script the writer was in. In a file that is not a
script there is none: a command never works on another script behind the writer's back.

`fountainScreenplayStudio.page.size` is `auto` until the writer chooses. The language of the
system and the time zone must both say the United States or Canada for US Letter: many
computers elsewhere are set to American English. The answer is kept the first time, so that a
trip does not change the number of pages.

The extension declares that it works in untrusted folders: it runs nothing from the folder it
is in, and only reads and writes the files the writer chooses.

## Actions, menus and settings

- A command that works at the cursor or changes the script asks `currentScriptEditor()`, which
  brings the script to the front when another page is active. The menus above the preview hand
  a command the address of the page (`webview-panel:`), not a file: `givenFile()` leaves it out.
- **Actions** (`views/actionsView.ts`) runs commands that exist elsewhere, on the script of the
  lists under it (`ScriptModel`): if the writer is in another file, that script comes to the
  front first. Without a script the list is empty and VS Code shows the buttons of
  `viewsWelcome`.
- The height of the lists is `initialSize` in the manifest: VS Code ignores a property it does not
  know, and then gives every list its least height (120 px and its title). With nine lines,
  Actions is seen whole in a window 768 px high only if no more than two other lists are open:
  Places, Scene Headings and the Syntax Reminder start closed. VS Code remembers what the writer
  opens, closes and drags; an update does not change it.
- The settings are an array of sections in the manifest. A section whose `id` is the beginning of
  its settings' identifiers makes VS Code leave that word out of the names, but only when the
  writer browses to the section: in a search, and in the list **Settings** opens (`@ext:`), the
  name always comes from the identifier (`Checks: Enabled`), in English in every language. Seen in
  1.90 and in 1.151. A setting cannot be given a title: the identifiers are therefore chosen to be
  read (renamed in 0.27.0: `lint`, `pdf`, `fdx`, `formatter` before).

## Data flow

```
text ──parse()──▶ Script (tree + issues)
                    ├─▶ semantic tokens, outline, folding, completion
                    ├─▶ lint(script, text, config) ─▶ diagnostics + quick fixes
                    ├─▶ layout(script, options) ─▶ pages ─▶ preview, PDF
                    ├─▶ toFdx(script, options) ─▶ XML
                    └─▶ stats(script, pages)
```

## Colouring

A TextMate grammar reads one line at a time and cannot know, for instance, that an
uppercase line is a character (that depends on the lines around it). So:

- the grammar colours only what is recognisable line by line: boneyard, notes, emphasis,
  sections, synopses, page breaks, centered text, forced elements, lyrics;
- scene headings, characters, dialogue, parentheticals, natural transitions and the title
  page are coloured by semantic tokens computed from the tree.

The grammar is the only other piece of code that reads Fountain text. Its scope is
deliberately limited to colouring.

## Performance

The whole document is parsed again on change and cached per document version. On a
synthetic 120-page script (191 KB, about 6,000 lines), parsing takes about 10 ms, parsing
plus all checks about 23 ms (budget: 50 ms), and parsing plus layout about 22 ms
(`npm run bench`).

The layout of a tree is kept with it (`layout()` in `core/layout`, one per set of options):
the preview, the status bar, the statistics and the side views of one version of the text
share a single layout. The preview and the statistics panel do nothing while they are behind
another tab.

## Compatibility

VS Code 1.90 or later (Node.js 20). Integration tests run on 1.90 and on the current
stable release, forced to English. `npm run test:l10n` runs VS Code in French (with the
official language pack, in separate folders) and checks translated texts. `npm run screenshot` (macOS) opens the demo with its preview in a test
instance of VS Code and saves a screenshot, to check the look by eye.

Real scripts test the imports and the exports against what Final Draft or Fade In printed
(read from their PDFs with Poppler's `pdftohtml`): the three samples of fountain.io and the
sample document of the Open Screenplay Format, which `npm run samples` downloads into
`test/fixtures/samples/`, and private scripts the author keeps in `test/core/__snapshots__/`. Neither is in the repository; without them the tests are skipped.
