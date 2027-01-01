# Format Script, the cautious formatter

"Format Script" tidies the way a script is typed (blank lines, spaces, line endings, the case
of scene headings, a few typographic characters) and never what it says. The writer runs it
from **Tidy…** in the Actions panel, the `…` menu above the editor or the Command Palette;
nothing else runs it.

- `src/core/editing/formatter.ts`: the rules and the checks, pure (no VS Code).
- `src/extension/editing/formatScript.ts`: the command, the side-by-side comparison, the
  messages.

## What the writer sees

1. The command works out every change first, without touching the document.
2. Nothing to tidy: a message says so (and how many changes the checks left out, if any).
3. Otherwise VS Code's comparison opens, the script on the left and the tidied script on the
   right, with a message listing the changes by rule and two buttons, **Apply** and
   **Cancel**. When the checks left changes out, a third button lists them with their line
   and the reason; picking one shows the line, and the question comes back.
4. **Apply** closes the comparison and makes all the changes in one edit, so a single Undo
   takes them all back. If the script changed while the question was open, nothing is
   applied and the writer is asked to run the command again.

## Not a VS Code formatter

The extension registers no formatting provider for Fountain: "Format Document", "Format
Selection", `editor.formatOnSave` and `editor.formatOnPaste` do nothing to a Fountain file.
Tidying happens only when the writer asks for it, and after they have seen the changes. This
is the same principle as the linter's: no fix is ever made on save or while typing.

## The rules

Each rule (`FormatRule`) has an id, a label and a description in English and French, whether
it is on by default, whether it changes the print on purpose (`changesPrint`), and a function
that proposes changes: groups of text edits, each group one change.

Some rules reuse the preferred fixes of lint rules (`fromLint`), so the linter and the
formatter agree; a place where the writer silenced a lint rule (`/* lint-ignore … */`) is left
alone by the formatter too. Others are the formatter's own, where the lint fix does not suit
(the narrow no-break space becomes a normal no-break space, not a plain space) or where the
linter has no fix (line endings).

The rules run in a fixed order, the order of `FORMAT_RULES`; the guide's table is generated
from it (`npm run sync:manifest`). The setting `fountainScreenplayStudio.formatScript.rules`
turns each one on or off.

What the formatter never touches, whatever the rules:

- the words and their order, character names and extensions, transitions, sections,
  synopses;
- notes `[[…]]` and boneyard `/* … */`, inside and out;
- a line of exactly two spaces, which keeps a speech or a note together;
- several blank lines between two action paragraphs, which leave room on the page;
- spaces inside a line of action or dialogue, which print as typed.

## The checks

Before a change is kept, the text with the change is parsed again and compared with the text
without it:

- **Same script** (`scriptSignature`): the same title page entries, elements in the same
  order, with the same words, notes and boneyard. Runs of spaces count as one; the case of a
  scene heading does not count (headings print in capitals), nor do the spaces around a dash
  in a heading. The typography the rules change on purpose is normalised: `…` and `...`,
  narrow and normal no-break spaces.
- **Same pages** (`pagesSignature`): the layout gives the same pages, row for row, column for
  column and style for style, both on A4 and on US Letter, with the writer's layout settings.
  A rule marked `changesPrint` skips this check: three periods are wider than `…`, and the
  spaces of a heading print.

A rule proposes all its changes at once. They are tried together; when the checks fail, the
changes are split in halves, and each half tried again, until the faulty ones are found. The
faulty ones are left out and reported with their line and the reason (`script` or `pages`);
the others are kept. A rule runs again on its own result (at most ten passes) for the changes
that overlapped others, and a change left out once is not tried again.

The edits returned are against the original text, so the editor applies them in one step.

## Tests

`test/core/editing/formatter.test.ts` covers each rule, the settings, the checks (a change
that would alter the script or the pages is left out and reported), and runs the formatter on
the demo script, the Fade In reference script, the fountain.io samples and any private
scripts present: the script and the pages are the same before and after, and a second run
changes nothing. A long script with many changes is formatted in a few seconds.
`test/integration/formatScript.test.ts` runs the command in VS Code: the comparison shows the
tidied script and a dismissed question changes nothing; applied, one Undo takes it back;
"Format Document" does nothing to a Fountain file.
