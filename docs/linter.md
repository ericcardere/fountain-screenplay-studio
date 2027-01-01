# Linter

`src/core/lint` checks a parsed script. It reports places where Fountain's reading probably
differs from what the writer meant, and characters that cause trouble in other software.
The list of checks, with their default severity, is generated into the guide.

## How a rule works

A rule (`LintRule`) has an id, a default severity (`error`, `warning`, `info` or `off`), a
one-sentence description in English and French, its message and fix texts in both
languages, and a `check(ctx, report)` function. `ctx` (`LintContext`) gives:

- the source lines with their offsets and line endings;
- what each line is according to the parser (`roles`: heading, action, cue, dialogue…);
- the element covering each line, every dialogue block, character cues grouped by name;
- whether an offset is inside boneyard or a note.

Rules never parse the text themselves: they use the syntax tree and the parser's own line
recognisers (`parser/patterns.ts`), so they always agree with what the preview shows.

Fixes are plain text edits (range + new text) computed in the core; the editor only applies
them. A rule whose check throws is skipped (and reported in tests with `throwOnRuleError`).

Several problems sit on blank lines (two blank lines in a row, a missing blank line). VS Code
does not show the light bulb on empty lines by default, so the extension sets
`editor.lightbulb.enabled` to `on` for Fountain files. VS Code also only asks for the fixes of
the problems under the cursor, and many are hard to reach (a `*`, a space at the end of a
line): the light bulb offers the fixes of every problem on the cursor's line, those under the
cursor first.

## Obvious fixes

Decided with the user: **a fix is applied only when the writer chooses it** (a quick fix, or
the command below). Nothing is fixed while typing or on save, and Fountain Screenplay Studio does not
offer `source.fixAll`, which VS Code can run on save through `editor.codeActionsOnSave`.

A rule marked `obviousFix` has a preferred fix that cannot go against what the writer meant.
Its fixes can be applied all at once with "Fix Obvious Problems" (Command Palette, **Tidy…** in
the Actions panel, editor `…` menu, or "Fix all obvious problems in the file" in the light bulb, shown when the file
has more than one obvious problem). These rules are:

| Rule | Fix |
|---|---|
| `ellipsis-character` | `…` becomes `...` |
| `emphasis-space-before-close` | `*Wait. *` becomes `*Wait.*` (read the same here, portable to other Fountain apps) |
| `line-separator` | U+2028 / U+2029 become a line break |
| `narrow-no-break-space` | U+202F becomes a normal space |
| `no-break-space-emphasis` | U+00A0 next to `*` or `_` becomes a normal space |
| `trailing-whitespace` | spaces at the end of a line are removed (this check is off by default: turned off, nothing is removed) |
| `whitespace-only-line` | a line of spaces is emptied (never the two-space line that holds a speech together) |
| `transition-trailing-space` | spaces after `TO:` are removed |
| `transition-space-before-colon` | `TO :` becomes `TO:` |

Left out because the writer may have meant them: indents (an indent in action is printed),
blank lines (they are printed), tabs, names, scene headings, parentheses, forcing marks.

`fixObvious` (`obvious.ts`) lints, applies the preferred fixes that do not overlap, and
starts again until nothing obvious is left (at most 10 passes): a fix can reveal another
(spaces before a line separator end up at the end of a line), and two rules can report the
same character (a U+202F at the end of a line). It returns the whole change as edits against
the original text, so the editor applies it as one step, undone with a single Undo. Rules
turned off and `lint-ignore` comments are respected.

Replacing U+202F or U+00A0 with a normal space does not let the preview break the line
before `!`, `?`, `:`, `;` or `»`, nor after `«`: the layout never breaks there (see
[layout.md](layout.md)).

## Local switches

Written as boneyard, so they are never printed or exported:

- `/* lint-ignore a, b */` at the end of an element's first line: that element; on its own
  line: the next element; at the end of a title page line: that line.
- `/* lint-disable a */` … `/* lint-enable a */`: everything in between (to the end of the
  file if never re-enabled).
- No names: every check. Unknown names are reported by `lint-directive`.
- The checks about blank lines (`whitespace-only-line`, `consecutive-blank-lines`,
  `mixed-line-endings`) cannot be ignored locally: a comment on a blank line would change it.

## Interpretations worth knowing

- **"Two line breaks in a row"** (requested check) is read as *two blank lines in a row*:
  one blank line between paragraphs is normal Fountain. The final line break of the file
  does not count.
- **Whitespace-only lines**: a line of exactly two spaces inside a speech or a note is
  meaningful (it keeps an empty line in the element) and is not reported.
- **Leading spaces**: reported everywhere except the indented values of the title page,
  which need them. In action, the message says the indent is printed.
- **Odd number of `*` or `_`**: escaped characters (`\*`) and those inside notes or boneyard
  do not count; a line already reported by `unclosed-emphasis` is not reported twice.
- **Character name typos**: a name used at most twice that is one edit away from a more
  frequent name (two edits for names of 8 letters or more, accents ignored). Names that
  differ only by digits (`GUARD 1`, `GUARD 2`) are not compared.
- **A character's first appearance** (`character-introduction`): only characters who speak are
  known, so a character who never speaks is not checked. Their first mention in the action
  (not in dialogue, notes or boneyard), wherever it is, should be in capitals. Mentions that
  start with a lowercase letter are ignored ("un jean" is not JEAN), and so is a one-word name
  at the start of a sentence when the script also uses it as an ordinary word ("Petit portail
  rouillé." when PETIT is a character and "petit" appears elsewhere). Group cues (`ALL`, `TOUS`,
  `LES DEUX`, `VOIX`…) are not checked. A forced name such as `@McCLANE` keeps its lowercase
  letters. Checked on a real 88-page script: 8 reports, all justified, after one false alarm
  (a sentence like that one) led to the sentence rule.
- **The same place written two ways** (`scene-heading-place-variant`): the place is the first
  part of a heading with INT./EXT. (as in the Places view). Two places are the same when they
  differ only by capitals, accents, punctuation or a leading article (`THE`, `A`, `LE`, `LA`,
  `L'`, `LES`, `UN`, `UNE`, `DES`); the form used most often is the reference (the first one on
  a tie). A place used at most twice that is one edit away from a more frequent one (two edits
  from 8 letters) is reported as a probable typo, except when the two differ only by a number or
  a single letter (`CHAMBRE 1`, `CHAMBRE 2`; `SALLE A`, `SALLE B`). The quick fixes write the
  reference form here, or this form in every scene.
- **A heading without a time of day** (`scene-heading-time`) is off by default: "Review Scene
  Headings" (`editing/headingReview.ts`, see below) goes through these headings when the writer
  asks. It offers, in this order, the time of the latest earlier
  scene that has one, of the next such scene, the times already in the script by use, then the
  list (the interface language's, or the writer's own), and writes it after the place with the
  same separator (`INT. CUISINE` after `EXT. RUE – NUIT` becomes `INT. CUISINE – NUIT`).
  Relative times (`CONTINUOUS`, `LATER`, `SUITE`, `PLUS TARD`…) and times outside the list of
  the setting "Times Of Day" are never taken from a neighbouring scene. When the check is turned
  on, its fix adds the earlier scene's time. A time outside the list is not reported: the text
  after the place may be a sub-place (`INT. SIÈGE - BUREAU DU DIRECTEUR`). A time after a mark
  that does not separate it (`EXT. JARDIN, NUIT`, `INT. ROOM. NIGHT`, `INT. HOUSE-DAY`) is not
  missing: `scene-heading-separator` reports it and writes the separator most headings use. The
  longest time wins (`CUISINE, APRÈS-MIDI` is not read as `MIDI`); a comma inside the place
  (`INT. JOHN'S HOUSE, KITCHEN`) is left alone.
- **A heading with a typo** (`scene-heading-typo`): a line read as action or as a character
  name whose first word is one edit away from `INT`, `EXT` or `EST` (`ITN.`, `EXR`, `INTT.`;
  a swap counts as one edit), or the right prefix followed by a mark Fountain does not accept
  (`INT,` `EXT:` `INT-HOUSE`, a tab or a no-break space), or `EXT/INT` and `E/I`, which Fountain
  reads only as `EXT./INT.` or forced. A first word alone is not enough, since `IN`, `IT` or
  `INC.` start ordinary lines: the line must end with a separator and a time of day of the
  list (`- NIGHT`), or be in capitals and alone between blank lines. Two-letter words (`IN.`)
  need a period and a time of day; a misspelled prefix without a period needs a time of day;
  words of their own (`INTO`, `EXIT`, `NEXT`, `WEST`…) are never taken for a prefix, nor are
  lines in lowercase. The fixes write the likeliest prefix (same first letter, then same last
  letter; `IXT.` offers `INT.` then `EXT.`), or keep the line as written with a period at the
  start (the only fix for `E/I`); each also adds the blank lines a heading needs. Run on the
  fountain.io samples and the private scripts: two reports, both real (`EXT/INT.` in Big Fish).
  `INT.HOUSE` and `EXT HOUSE` are read as headings by Fountain, so they are not typos (the
  second one is `scene-heading-prefix`'s business when most headings have a period).
- **Review Scene Headings** (`editing/headingReview.ts`) runs the heading checks
  (`scene-heading-typo`, `scene-heading-spacing`, `-prefix`, `-case`, `-separator`, `-time`, `-place-variant`,
  `scene-number-duplicate`, `-partial`) whatever their settings, since the writer asked, and
  every other check off. Its stops are the headings and the lines that look like one. "Fix
  everything certain" and "do this in every heading" apply only preferred fixes that cannot go
  against the writer's intent (not a typo, not a time of day, not a place), in passes like "Fix obvious
  problems", since a fix can reveal another (a line becomes a heading, then gets its period).
- **Scene numbers** (`scene-number-duplicate`, `scene-number-partial`, `scene-number-order`)
  follow Final Draft's way of numbering (`editing/sceneNumbers.ts`, shared with the Scene
  Numbers menu): once scenes are numbered, numbers stay, and new scenes take a letter after the
  scene before them (12A, 12B; 12AA between 12A and 12B; A1, B1 before the first scene). The
  fixes give the scene the number "Complete and fix the numbers" would give it: for a number
  used twice, the later scene gets a new one; for a scene without a number, the next free one in
  its place. Numbers going backwards are only information, with no fix: in production a moved
  scene keeps its number. Their order is Final Draft's (A1 < 1 < 1A < 1AA < 1B < 2), and a
  number used twice is reported once, as such, not also as going backwards.
- **Forcing marks that change nothing** (`unnecessary-force`) are off by default: a `!` or a
  `@` that this extension does not need can help another Fountain app read the line right.
- **Unknown extensions**: only extensions in capitals are checked; lowercase ones such as
  `(on the radio)` are descriptions. Besides the usual ones (`V.O.`, `O.S.`, `CONT'D`, `OFF`,
  `HC`…), the default list accepts where the voice comes from (`AU TÉLÉPHONE`, `EN VISIO`,
  `À LA RADIO`, `SUR LE RÉPONDEUR`, `ON THE PHONE`, `ON SCREEN`…), thoughts, singing and a few
  languages (`EN ANGLAIS`, `IN FRENCH`). Accents, spaces and letter case are ignored.
- **Mixed line endings**: VS Code unifies line endings when it opens a file, so this check
  never fires in the editor; it is kept for other uses of the core (a future command line).
