# Parser decisions

The parser follows the [Fountain 1.1 specification](https://fountain.io/syntax). Where the
specification is silent or ambiguous, the choice made is recorded here. When in doubt, the
parser picks the reading other Fountain tools are most likely to make, and the linter
(step 3) points out places where that reading probably differs from what the writer meant.

The parser never throws. Anything doubtful is reported in `Script.issues`.

## Pipeline

1. **Boneyard removal.** Every `/* … */` is removed before anything else, like other Fountain
   tools do with a regular expression. A line that contained only boneyard becomes an empty
   line, so it counts as a blank line. The specification's own boneyard example relies on
   this. Boneyard can join two lines when it starts in the middle of one line and ends in the
   middle of another. An unclosed `/*` is kept as normal text and reported
   (`unclosed-boneyard`); a stray `*/` is reported too (`unopened-boneyard`).
2. **Title page** (see below).
3. **Body**, line by line (see below).
4. **Inline content**: escapes, notes, emphasis.

All positions refer to the original text (boneyard included): zero-based lines, characters
counted in UTF-16 code units (exactly like VS Code), and absolute offsets. Line endings `\n`,
`\r\n` and `\r` are all accepted.

## Blank lines

- A line containing only spaces and tabs is blank.
- **Exception:** a line of exactly two spaces does not end the current element when that
  element is a dialogue block, or when a note `[[` is still open. It stands for an empty line
  inside the dialogue or note. Everywhere else it is a blank line. (The specification
  describes it only for dialogue and notes. Treating it as blank elsewhere avoids surprises:
  a scene heading followed by a line of two spaces is still a scene heading.)

## Title page

- It must be the first thing in the document (blank lines before it are allowed).
- To avoid reading an opening line like `EXT. BEACH: DAY` or `Note: …` as a title page,
  **the first key must be a recognised one**: Title, Credit, Author/Authors, Source, Draft
  date, Date, Contact, Contact info, Copyright, Notes, Revision, Header, Footer, Watermark, Title
  Font, plus French aliases Titre, Crédit, Auteur(s), Autrice(s), Auteure(s), Révision, En-tête (de
  page), Pied de page, Filigrane, Police du titre. Later keys may be anything.
- A space before the colon is accepted (`Titre : …`, French typography).
- Values: inline after the colon and/or on following lines indented by 3+ spaces or a tab.
- It ends at the first blank line. A line that is neither `Key: value` nor indented stays in
  the title page as a value of the previous key and is reported (`title-page-stray-line`);
  this usually means a blank line is missing after the title page.

## Body elements

Outside a dialogue block, each line is checked in this order:

| Order | Element | Rule |
|---|---|---|
| 1 | Page break | `===` (three or more `=`) and nothing else |
| 2 | Section | starts with `#`; depth = number of `#` |
| 3 | Synopsis | starts with a single `=` |
| 4 | Forced action | starts with `!` |
| 5 | Forced scene heading | starts with a single `.` followed by a letter or digit (`...` is not a heading; `.5 seconds` is, as the spec says) |
| 6 | Centered | starts with `>` and ends with `<` |
| 7 | Forced transition | starts with `>` |
| 8 | Lyrics | starts with `~` |
| 9 | Forced character | starts with `@` |
| 10 | Scene heading | blank line before **and** after; starts with INT, EXT, EST, INT./EXT, INT/EXT or I/E followed by a dot or a space; case-insensitive |
| 11 | Transition | blank line before and after; uppercase; ends with `TO:` |
| 12 | Character | blank line before, **no** blank line after; uppercase name |
| 13 | Action | everything else |

Notes:

- Forced elements (rows 1–9) are recognised on any line outside a dialogue block, even
  without blank lines around them.
- Leading whitespace is ignored for recognition (spec: "leading tabs or spaces in elements
  other than Action will be ignored") but kept in action.
- **Uppercase** uses Unicode letter case: `ÉLODIE` is uppercase. A name needs at least one
  uppercase letter (`R2D2` yes, `23` no; scripts without letter case, such as Chinese, never
  count as uppercase). Extensions in parentheses may be lowercase (`HANS (on the radio)`);
  text outside parentheses may not.
- Following the specification literally, an uppercase line followed directly by text is a
  character, even if it looks like a scene heading (`INT. HOUSE - DAY` + text on the next
  line). The linter will flag these.
- Consecutive action lines form one action element; consecutive centered lines and
  consecutive lyrics lines are grouped the same way. A forced action line starts a new
  action element.
- A paragraph made only of notes becomes a `noteBlock` (spec: "the empty lines around the
  Note on its own line would be removed in parsing"). A forced action is never a note block.
- French transitions (`FONDU AU NOIR.`, `CUT TO :` with a space) are **not** transitions,
  for compatibility with other Fountain tools. They must be forced with `>`; the linter will
  suggest it.

## Dialogue blocks

- After a character cue, each line is a parenthetical (`(…)` on its own line), lyrics (`~`)
  or dialogue, until a blank line. A page break ends the block.
- `#`, `=`, `>`, `!`, `.` and `@` at the start of a line inside dialogue are dialogue text.
- A parenthetical must open and close on the same line; `(sighs` without `)` stays dialogue
  (other tools do the same). The linter will flag it.
- **Dual dialogue:** a cue ending in `^` is paired with the dialogue block right before it.
  Without one (or if that block is already paired), the block stays single and the caret is
  reported (`orphan-dual-marker`).

## Scene headings

- Scene number: `#…#` at the end of the line, made of letters, digits, `.` and `-`.
- `parts` is a best-effort split, outside the specification, used for checks and
  completion: the prefix (`INT.`, `INT./EXT.`, `I/E`…), then segments separated by a dash
  surrounded by spaces (` - `, ` -- `, ` – `, ` — `). Hyphens inside words
  (`JEAN-PIERRE`) never split. Dashes inside notes are ignored.

## Inline content

- **Escapes:** a backslash before any ASCII punctuation makes it literal (`\*`, `\_`, `\[`).
  A backslash before anything else is kept.
- **Notes** `[[…]]` may span lines of the same paragraph. An unclosed `[[` or a stray `]]` is
  kept as text and reported (`unclosed-note`, `unopened-note`). A second `[[` inside an open
  note is text.
- **Translation marks:** a note that begins with `tr:`, `translation:` or `traduction:`
  (capitals or not) is the translation of the lines of dialogue above it, in a bilingual
  script. Its note node also carries `translation`: what it says, read like lines of dialogue
  (each line trimmed, emphasis inside a line, every piece placed in the source). The parser
  marks such a note wherever it is; `translation.ts` decides what it translates. Inside a
  speech: the lines of dialogue or lyrics just above it, back to the previous mark, the
  previous parenthetical or the character's name. In action, centred lines and lyrics: the
  words before it, back to the previous mark or the start of the paragraph, or to the
  opening mark `[[tr]]` (a note like any other for the parser). Two marks in a row are one
  translation over two lines. Anywhere else the mark is an ordinary note, and
  `translation-mark` reports it.
- **Emphasis** `*italic*`, `**bold**`, `***bold italic***`, `_underline_`, nestable. It never
  crosses a line break (spec). Like Markdown, spacing matters: an opening marker must be
  followed by a non-space, a closing one preceded by a non-space. `_` does not open or close
  inside a word (`john_doe_smith` stays literal); `*` does (`un*believ*able`). Unpaired
  markers stay literal and are reported (`unclosed-emphasis`, `unopened-emphasis`) unless
  surrounded by spaces (`5 * 3`). Leftover boneyard markers `/*` and `*/` are never emphasis.
- **Leniency (not in the spec):** a closing marker after a space still closes, when it is
  followed by a space, the end of the line or punctuation (`*Attends. *`, `**Non **`,
  `_Dehors _`), and no later marker of the same length on the line could close the same
  emphasis the strict way (`*2 * 3 = 6*` stays one italic). A marker that starts a word never
  closes (`He dialed *69 and then *23` stays literal, as in the spec). Other Fountain apps may
  print such markers as they are: the check `emphasis-space-before-close` (information, obvious
  fix) offers to remove the space. The editor colouring (TextMate grammar) follows the same
  rule.

## Highlights (editor colouring)

`highlights()` returns the ranges that only the parser can know (scene headings, scene
numbers, character names and extensions, parentheticals, dialogue, natural and forced
transitions, title page keys and values). Ranges are single-line, sorted, non-overlapping,
and never cover boneyard. Everything that can be recognised line by line is coloured by the
TextMate grammar instead.

Known, accepted difference: inside a dialogue block, the grammar may colour a line starting
with `#`, `=`, `>`, `!`, `.` or `@` as a forced element, while the parser reads it as dialogue.
