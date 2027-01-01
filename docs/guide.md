# Fountain Screenplay Studio: the guide

Welcome! This page shows everything the extension does, one thing at a time, with pictures. You do not have to read it all. Take the first part, start writing, and come back when you need something.

Shortcuts are written for the Mac. **On Windows and Linux, press `Ctrl` where you read `Cmd`.**

- **[Start](#start):** [Your first script](#your-first-script) · [Fountain in two minutes](#fountain-in-two-minutes) · [Where everything is](#where-everything-is)
- **[Write](#write):** [See your pages as you type](#see-your-pages-as-you-type) · [Know where your pages end](#know-where-your-pages-end) · [Type less](#type-less) · [Bold, italics, notes and hidden text](#bold-italics-notes-and-hidden-text) · [Find your way](#find-your-way) · [Your characters](#your-characters) · [Number your scenes](#number-your-scenes) · [Check your formatting](#check-your-formatting) · [Review your scene headings](#review-your-scene-headings) · [Tidy the script](#tidy-the-script) · [Statistics](#statistics) · [Check your spelling](#check-your-spelling)
- **[The look of the page](#the-look-of-the-page):** [The title page](#the-title-page) · [A title in a font of your own](#a-title-in-a-font-of-your-own) · [Header, footer and watermark](#header-footer-and-watermark) · [Songs](#songs) · [Bilingual scripts](#bilingual-scripts)
- **[Send and receive](#send-and-receive):** [Export](#export) · [PDF](#pdf) · [PDF with options, and sides](#pdf-with-options-and-sides) · [A web page](#a-web-page) · [Final Draft and Fade In](#final-draft-and-fade-in) · [Import a script](#import-a-script)
- **[Reference](#reference):** [Every setting](#every-setting) · [Every check](#every-check) · [What Format Script tidies](#what-format-script-tidies) · [What Final Draft and Fade In keep](#what-final-draft-and-fade-in-keep) · [If you also use Better Fountain](#if-you-also-use-better-fountain) · [Report a problem](#report-a-problem)

## Start

### Your first script

Click the **Script** icon at the left edge of the window: a pen nib under a clapperboard. When no script is open, you have four ways to begin.

<p><img src="images/start.png" width="473" alt="The Script panel when no script is open, with four buttons: New Script, Open the Example, Import from Final Draft or Fade In, Syntax Reminder"></p>

- **New Script** gives you a title page to fill in and a first scene. `Tab` takes you from one field to the next. It is also in **File > New File…**, under the name **Fountain Script**.
- **Open the Example** opens a short script that uses every part of Fountain. It is a copy, so change it as you like.
- **Import from Final Draft or Fade In…** opens [a script you already have](#import-a-script).
- **Syntax Reminder** shows how to type each thing.

<p><img src="images/new-script.png" width="644" alt="A new script: a title page to fill in, then INT. PLACE - DAY and What we see first"></p>

Save your script with `Cmd+S`. VS Code proposes its first line as the name of the file: type a better one, and keep `.fountain` at the end.

Would you rather be shown around? Click **first steps** in the same panel: open a script, see its pages, choose your paper, export it, and learn where everything is. Later, you find them again in **Actions**.

### Fountain in two minutes

Fountain is a simple way to write a screenplay as plain text. You type on the left, and it becomes the page on the right.

<p><img src="images/fountain.png" width="844" alt="On the left, a scene typed as plain text. On the right, the same scene laid out as a screenplay page"></p>

| For… | Type… |
|---|---|
| A scene heading | `INT. STATION CAFÉ - NIGHT` |
| Action | `Élodie sits, dripping, across from him.` |
| A speech | The name in capitals, `MARC`, and the words on the next line |
| A parenthetical | `(sliding a cup over)`, on its own line in the speech |
| Two people speaking at once | `^` after the second name: `MARC ^` |
| A transition | `CUT TO:` |
| A centred line | `> THE END <` |
| A line of a song | `~The moon has lost her ticket,` |
| Italics, bold, underline | `*softly*`, `**now**`, `_never_` |
| A note to yourself | `[[Check the distance.]]` |
| An act, a sequence | `# ACT ONE`, `## The station` |
| What a scene is about | `= Élodie misses the last train.` |
| Text to keep out of the script for now | `/* a scene I may bring back */` |
| A new page | `===` |

Notes, acts and sequences (Fountain calls them *sections*), scene summaries (*synopses*) and hidden text are for you alone: they do not print.

**One rule to remember: a blank line between things, and none inside a speech.** The name, the parenthetical and the words go one under the other, with nothing between them.

**When a line is not read as you meant**, tell Fountain what it is with a mark in front: `.` for a scene heading (`.THE ROOF`), `@` for a name (`@McCoy`), `!` for action (`!BANG!`), `>` for a transition (`> FADE OUT.`). The mark does not print.

No need to learn all this. The **Syntax Reminder**, the last list of the Script panel, keeps it beside your script. If it has little room, close the lists above it with a click on their names. It also shows what only this extension reads: translations, and a title in a font of its own.

<p><img src="images/syntax-reminder.png" width="389" alt="The Syntax Reminder, open at Song, centred text, transition: each thing with an example to copy"></p>

The whole format is described at [fountain.io/syntax](https://fountain.io/syntax).

### Where everything is

<p><img src="images/overview.png" width="860" alt="The whole window, with seven numbers: the Script icon, the Actions list, the lists of scenes and characters, the script, its buttons, the preview, and the page number at the bottom right"></p>

1. **The Script icon** opens the Script panel.
2. **Actions**: everything you can do with the script, one click each.
3. **Lists** of your scenes, characters and places, then of the scene headings to review. Click the name of a list to open or close it, and drag its edge to give it more room. VS Code remembers how you leave them.
4. **Your script.** This is where you write.
5. **The buttons above the script**: see below.
6. **The preview**: your pages, as they will print.
7. **Where you are**: the page, the scene, the length of the script. Click it for the statistics.

<p><img src="images/buttons.png" width="250" alt="The buttons above the script, numbered 1 to 4"></p>

Above the script, button **1** opens the preview, **2** exports, and **3** chooses the version of a bilingual script (it is there only when the script has translations). The dots, **4**, hold the statistics, the two ways to tidy a script, and the settings.

**Every command, by its name.** Press `Cmd+Shift+P`, type `fountain`, and choose. VS Code calls this list the *Command Palette*. When this guide says **Fountain: Choose Paper…**, this is where you find it.

<p><img src="images/palette.png" width="560" alt="The Command Palette with the word fountain typed, and the commands of the extension under it"></p>

Every command works from the preview and from the statistics too, not only from the script.

## Write

### See your pages as you type

Click the first button above the script, or press `Cmd+K`, then `V`. Your pages open beside the script and change as you type.

<p><img src="images/notes-in-preview.png" width="509" alt="A page of the preview: the scene as it will print, with a sequence, a synopsis and a note in colour between the lines"></p>

- **These are the real pages**: Courier 12 point, the margins of a screenplay, page numbers, the title page. The PDF prints the same ones, line for line.
- **The script and the pages move together.** Scroll one and the other follows. The line you are on is highlighted on the page.
- **Click a word on the page** to put your cursor on it in the script.
- **Your notes, sections and synopses show in colour** between the lines, as above. They never print and never move the end of a page. The settings can hide each of them.
- `Cmd+Shift+V` opens the pages in the place of the script instead of beside it.

**When a speech does not fit on its page**, it is cut after a sentence, with `(MORE)` and `(CONT'D)`, as in Final Draft. The settings let you change these words, for example to `(À SUIVRE)` and `(SUITE)`.

<p><img src="images/split-speech.png" width="509" alt="The end of a page with (MORE) under a speech, and the next page, where the speech goes on under MARC (CONT'D)"></p>

**A4 or US Letter?** The extension starts with the paper of your region: US Letter if your computer is set for the United States or Canada, A4 elsewhere. To change it, choose **Fountain: Choose Paper…**.

<p><img src="images/paper.png" width="560" alt="The question Which paper do you print on?, with A4, US Letter and Automatic"></p>

**Writing at night?** The setting **Preview: Theme** has dark pages, and pages that follow the colours of VS Code.

<p><img src="images/dark.png" width="844" alt="The script and its page in dark colours"></p>

Pages end where screenplay rules say they should, but not always on the same line as in Final Draft: each program has its own rules.

### Know where your pages end

Even without the preview, the script shows where each page begins: a dashed line, and the number of the page.

<p><img src="images/page-line.png" width="600" alt="In the script, a dashed line with the words page 2 between a speech and the action that follows"></p>

When a page begins in the middle of a speech or of a long paragraph, its number sits just before the first word. You see at once what `(MORE)` cuts, and what one line less would save.

<p><img src="images/page-in-speech.png" width="640" alt="A long speech in the script, with a small label, page 6, in the middle of a line"></p>

At the bottom right of the window, you can read where you are: the page, the scene, and how long the script runs.

<p><img src="images/status-bar.png" width="317" alt="Page 6 of 8, Scene 10, about 7 min"></p>

All this is only on your screen. Nothing is written in your file, and the marks are those of the preview and the PDF. To hide them, turn off the setting **Editor: Page Breaks**.

### Type less

**Names and places come to you.** Start a paragraph in capitals, and the names you have used appear, the most frequent first. After `INT.`, you get your places. After the dash, the times of day.

<p><img src="images/suggest-name.png" width="480" alt="IN typed on an empty line, and a list that offers INSPECTOR, INT. and INT./EXT."> <img src="images/suggest-place.png" width="494" alt="INT. typed on an empty line, and the list of the places already used"></p>

Press `Tab` to take a suggestion. `Enter` always starts a new line, so a list never gets in your way, and none appears while you write action or dialogue.

- You also get transitions at the start of a paragraph, and `V.O.` or `O.S.` after the `(` that follows a name.
- Suggestions are in the language of VS Code (in French: `JOUR`, `NUIT`, `FONDU AU NOIR.`), but what your script already uses always comes first.
- A transition that does not end in `TO:` is written with `>` in front, so that Fountain reads it as one.

**Ready-made blocks.** On an empty line, press `Ctrl+Space`, the same keys on every computer. On a Mac, `Option+Escape` works too.

<p><img src="images/blocks.png" width="480" alt="The list of blocks: scene heading, character and dialogue, dual dialogue, transition, and so on"></p>

`Tab` goes from one field of the block to the next. In an empty file, the title page is in the list too.

**`Enter` knows what comes next.** After a scene heading or a transition, it leaves the blank line Fountain needs. After a name or a parenthetical, it goes straight to the words, even when the cursor is still before the closing bracket of `(beat)`. To have a plain `Enter`, turn off the setting **Editor: Smart Enter**.

And a few small things:

- **Brackets close themselves**: type `(`, `[[` or `/*`, and the other half is there. Select some words and type `*` or `_` to put them in italics or underline them.
- **Colours tell you how the script is read.** Names, scene headings, dialogue and the rest each have their own, taken from your VS Code theme. If a name is not in the colour of the others, Fountain does not read it as a name: look at the blank lines around it.
- **To leave an empty line inside a speech**, type exactly two spaces on it. The extension makes sure VS Code does not remove them when you save.
- **Long lines wrap**, so you never scroll sideways.
- **French typography is at home**: VS Code no longer draws a box around the no-break spaces before `!` and `:`.

### Bold, italics, notes and hidden text

Select some words, right-click, and open **Bold, Italics, Notes**.

<p><img src="images/right-click.png" width="774" alt="The right-click menu in the script, open at Bold, Italics, Notes: Bold, Italic, Underline, Insert or Remove a Note, Hide Text or Show It Again"></p>

| Command | Shortcut | What it does |
|---|---|---|
| Bold, Italic, Underline | `Cmd+B`, `Cmd+I`, `Cmd+U` | For the words selected, or the word under the cursor. Do it again to take it out. |
| Insert or Remove a Note | | Makes a note `[[…]]` of the selection, or starts an empty one. Inside a note, takes its brackets away. |
| Hide Text or Show It Again | | Puts the selection, or the line you are on, between `/*` and `*/`: it stays in the file and out of the script. Inside hidden text, shows it again. |

- `Cmd+/` hides whole lines.
- Each of these is undone with one `Cmd+Z`.
- In Fountain, bold, italics and underline never cross the end of a line, so a selection of several lines is done line by line.
- In your scripts, the three shortcuts replace those of VS Code: `Cmd+B` shows or hides the side bar, `Cmd+I` opens a chat, `Cmd+U` undoes the last move of the cursor. You can change them in **Keyboard Shortcuts**.

### Find your way

The Script panel lists what is in your script. Click a line to go there.

<p><img src="images/scenes.png" width="399" alt="The Scenes list: two sequences of act one, each scene with its number, page and length, and scene 2 open on the characters who speak in it"> <img src="images/characters.png" width="399" alt="The Characters list, with the number of speeches and scenes of each, and JULES open on his scenes"></p>

- **Scenes**, in order, with their number, page and length in eighths of a page, grouped under your acts and sequences. Open a scene to see who is in it. The list follows you: the scene you are writing is highlighted.
- **Characters**, with their speeches and their scenes. An eye marks a scene where the character is only named in the action.
- **Places**, with the scenes that happen there.

<p><img src="images/places.png" width="399" alt="The Places list, with the number of scenes and the length of each place"></p>

The `…` at the top of a list sorts it another way, or shows the scenes without your acts. Right-click a scene to change its number, or a character to rename them or read their speeches.

**Looking for one scene?** Press `Cmd+Shift+O` and type a few letters of its heading.

<p><img src="images/go-to-scene.png" width="560" alt="car typed in the box at the top of the window, and the six scenes in a car or a carriage under it"></p>

**Want to see the shape of the script?** Click the arrow in the margin beside a scene, a sequence or an act to fold it. Here, every scene of the first act is folded.

<p><img src="images/fold.png" width="560" alt="The script with only its acts, sequences, synopses and scene headings"></p>

The views of VS Code work too: **Outline**, in the Explorer, lists your sections and scenes, and the line above the script tells which ones you are in.

### Your characters

**Rename a character everywhere.** Put the cursor on the name and press `F2`, or right-click and choose **Rename a Character…**. Type the new name, then `Enter`.

<p><img src="images/rename.png" width="420" alt="The cursor on MARC, and a small box where MARCEL is typed"></p>

All the speeches change. If the name is also written elsewhere, in the action, a heading or a note, VS Code shows you each place first. They are not ticked, since it may be another word: tick the ones to change, and click **Apply**.

<p><img src="images/rename-elsewhere.png" width="764" alt="The list of the changes: MARC becomes MARCEL above the speeches, ticked, and Marc becomes Marcel in the action, not ticked"></p>

- The new name takes the capitals of the old one: `MARCEL` above a speech, `Marcel` in the action. `MARC (CONT'D)` keeps its `(CONT'D)`.
- One `Cmd+Z` takes it all back.

**Read all the speeches of a character.** Right-click their name and choose **Show a Character's Speeches**. Right-click anywhere else, and you choose the name from a list.

<p><img src="images/speeches.png" width="560" alt="The twenty speeches of MARC, each with its scene"></p>

As you move through the list, the script shows each speech. `Enter` stays there, `Escape` takes you back to where you were. Type a word to search the speeches.

The button at the top right opens them as a script of their own, each one after the line that cues it, as actors like them. You can read it, preview it or export it, and it follows your script as you write.

<p><img src="images/speeches-together.png" width="764" alt="The script on the left and, on the right, the speeches of MARC alone, each after its cue"></p>

To print the whole scenes of a character, see [sides](#pdf-with-options-and-sides). To jump from one of their speeches to the next, press `Shift+F12` on the name.

### Number your scenes

Scene numbers are written at the end of the heading: `INT. CAFÉ - DAY #12#`. You do not have to type them: choose **Scene Numbers…** in the Script panel, or click the `#` at the top of the **Scenes** list.

<p><img src="images/scene-numbers.png" width="560" alt="The Scene Numbers list: 15 scenes, 2 without a number. Complete and fix the numbers would number 2 scenes, 4A and 8A"></p>

The list tells where your numbers stand, and what each choice would change.

- **Number all scenes**, when none has a number yet.
- **Complete and fix the numbers** keeps those already given and numbers the others as Final Draft does: a new scene between 12 and 13 becomes 12A, then 12B. Between 12A and 12B comes 12AA, and before scene 1, A1. A number used twice is corrected the same way. A scene you move keeps its number.
- **Renumber all scenes** starts again from 1. If that changes numbers already given, you are asked first: once a film is in production, schedules and call sheets use them.
- **Remove all scene numbers** takes them out.
- **Change its number…** and **Remove its number** are for the scene you are in.

One `Cmd+Z` takes a change back. When some scenes have a number and others do not, the ones without are pointed out as you write.

### Check your formatting

One slip can change what prints: type `ITN.` for `INT.`, and your scene heading becomes action. The extension underlines these places while you type. Hold the pointer over one to read what is wrong.

<p><img src="images/check-hover.png" width="780" alt="ITN. STATION CAFÉ underlined, and the message: ITN is probably INT, as written, Fountain does not read this line as a scene heading"></p>

Most slips have a fix. Click **Quick Fix…**, or press `Cmd+.`, and choose.

<p><img src="images/quick-fix.png" width="650" alt="The fixes offered: write INT. STATION CAFÉ - NIGHT, keep it as written, ignore this check here, turn off this check everywhere"></p>

**Nothing is ever corrected without you**, neither while you type nor when you save.

**To see them all**, open the **Problems** list with `Cmd+Shift+M`.

<p><img src="images/problems.png" width="824" alt="The Problems list, with eight slips and the line of each"></p>

**To fix the obvious ones in one go**, choose **Tidy…** in the Script panel, then **Fix Obvious Problems**. It only corrects what cannot be anything but a slip: `…` typed as one character, invisible characters pasted from another program, spaces that do nothing, `CUT TO :`. What needs your choice is left to you, and one `Cmd+Z` takes it all back.

Is a check not for you? The same menu can ignore it at one place, or turn it off everywhere. They are all listed [further down](#every-check). The explanations are in French when VS Code is.

### Review your scene headings

Before you send a script, its scene headings deserve a look of their own: a place written two ways, a missing time of day, a forgotten number. Choose **Review Scene Headings…** in the Script panel. It takes you from one problem to the next, and shows each heading as it would become. It looks at everything below, even what you turned off in the settings.

<p><img src="images/review-headings.png" width="560" alt="The review at the first of four headings: write INT. STATION CAFÉ - NIGHT, keep it as written, edit the line, next heading, previous heading"></p>

| It looks at… | It offers… |
|---|---|
| **INT. and EXT.** | The right letters for a typo (`ITN.`, `EXT:`, `EXT/INT`), or the way most of your headings write them. |
| **Blank lines** | The missing line, when a heading is read as action or as a name. |
| **Capitals** | Capitals, when most of your headings have them. |
| **Between place and time** | Your usual dash, in place of a comma, a period or a dash without spaces. |
| **The time of day** | That of the scene before, that of the scene after, those you use most, or another. |
| **The place** | The form used elsewhere, when the same place is written two ways. |
| **The scene number** | The number Final Draft would give, when one is missing or used twice. |

- **Fix everything certain** makes all the fixes of a heading at once, except a typo, the time of day and the place, which are yours to choose.
- The button beside a fix makes it in every heading that needs it, after asking you.
- The arrows at the top go to the next or the previous heading. The third button goes through every heading, and not only those with a problem.
- You can type in the script while the list is open. `Escape` closes it.

Would you rather see everything at once? The **Scene Headings** list of the Script panel has the same problems and the same fixes. Click a fix to make it. The `…` at the top of the list shows every heading.

<p><img src="images/headings-list.png" width="429" alt="The Scene Headings list: four headings with a problem, each with its fixes"></p>

### Tidy the script

**Format Script** tidies the way the script is typed: one blank line where there were three, scene headings in capitals, no stray spaces. It never changes your words. Choose **Tidy…** in the Script panel, then **Format Script**. You see every change before it is made.

<p><img src="images/tidy.png" width="844" alt="The changes shown in the script, the old lines in red and the new ones in green, and a message with Apply and Cancel"></p>

Click **Apply**, or **Cancel** to leave the script as it is. Once applied, one `Cmd+Z` takes everything back.

- **Every change is checked first.** One that would alter the script, or move the end of a page on A4 or US Letter, is left out, and the message tells you. **Show Left Out** lists them.
- **It only runs when you ask.** "Format Document" and "format on save", in VS Code, leave your scripts alone.
- You can turn off [each thing it tidies](#what-format-script-tidies).

### Statistics

Click the page number at the bottom right of the window, or **Statistics** in the Script panel. The figures open beside the script and follow it as you write.

<p><img src="images/statistics.png" width="746" alt="Eight pages, about 7 minutes, 15 scenes, 7 speaking characters, 11 places, 58 speeches, 1,036 words"></p>

**Who is in which scene:** one row for each character, one column for each scene. The darker the square, the more the character speaks; the palest ones are for a character who is only named in the action. Hold the pointer over a square to read the details, and click it to open the scene. The bars underneath are the length of the scenes: the rhythm of your script, at a glance. The buttons at the top sort the characters, and make the columns as wide as the scenes are long.

<p><img src="images/who-is-where.png" width="734" alt="The map of the characters and the scenes, with the details of JULES in scene 12"></p>

**Your characters in numbers:** click the title of a column to sort.

<p><img src="images/characters-in-numbers.png" width="804" alt="A table of the characters: speeches, words, speaking time, share of dialogue, scenes"></p>

Further down come interiors and exteriors, times of day, places, the length of your acts and sequences, and the longest scenes and speeches.

The length counts one minute for one A4 page, the French convention, whatever your paper. Speaking time counts 150 words a minute.

### Check your spelling

VS Code has no spell-checker, and neither has this extension. Two free extensions work well on your scripts:

- **Code Spell Checker** checks English as soon as it is installed. For French, install **French - Code Spell Checker** too, and write `en,fr` in the setting `cSpell.language`. It has add-ons for many other languages.
- **Spell Right** uses the dictionaries of your computer, on macOS and Windows. Tell it once that Fountain is text: open a script, click the eye at the bottom right of the window, tick your languages, and choose **Plain Text**. If every word is then underlined, click the eye again and tick your languages once more.

## The look of the page

### The title page

Choose **Title Page…** in the Script panel. Fill in the form on the left, and the page on the right shows how it will print.

<p><img src="images/title-page.png" width="844" alt="The form of the title page, with the title, its font, the credit, the author, the draft date and the contact, and the page beside it"></p>

- **Nothing is written in the script before you click Apply**, or press `Cmd+Enter`. One undo takes it all back, and **Cancel** leaves the script as it was.
- **Only what you changed is written.** Lines of your own that the form does not know stay as they are. A field you empty is taken out. A script without a title page gets one.
- **Further down the form** are the copyright, the revision and the notes, then the [header, the footer and the watermark](#header-footer-and-watermark).

You can also type these lines yourself, at the very top of the script:

```fountain
Title: THE LAST TRAIN
Credit: Written by
Author: Marie Martin
Draft date: January 1, 2027
```

### A title in a font of your own

A script is in Courier, but its title can stand out. In the form of the title page, click **Font of the title**: here are the fonts of your computer, each name in its own letters. Type a few letters to find one, then choose a size, bold or italic.

<p><img src="images/title-font.png" width="431" alt="The font list with ch typed: Apple Chancery, Chalkboard, Chalkduster, Charter, Cochin, each in its own letters"></p>

**Print the title again over the first scene**, as films do. Type it between `>` and `<`, with the mark `[[font: title]]`:

```fountain
> THE LAST TRAIN [[font: title]] <
```

<p><img src="images/title-in-font.png" width="509" alt="On the page, between the first scene and the second, THE LAST TRAIN in large Futura letters"></p>

- **By hand**, the font is a line of the title page: `Title Font: Futura 48 bold`, with a size from 6 to 200 points, and `bold` or `italic` if you like. Put quotes around a name that ends with a number, or has "bold" or "italic" in it: `"Bodoni 72" 28`. In French, `Police du titre:`, `gras`, `italique` and `[[police: titre]]` work too.
- **Another font for one centred line**: `[[font: Times New Roman 24]]`. In any other kind of line the mark does nothing, and the checks tell you.
- **The names in grey cannot be chosen**: the PDF cannot hold these fonts yet, most of them OpenType (`.otf`).
- **The PDF carries the font with it.** If the font is not on your computer, the title prints in Courier and the export tells you. The pages end in the same places either way, and a title too wide for the page is made smaller.
- **A web page cannot carry it**, since most font licences forbid it. The title shows in the font if the reader has it, in Courier otherwise.
- Final Draft and Fade In files keep the font, in both directions. Other Fountain programs ignore these marks.

### Header, footer and watermark

Each script has its own. Fill them in with **Title Page…**, or type them yourself on the title page:

```fountain
Header: {title} · {draft date}
Footer: Confidential
Watermark: DRAFT
```

<p><img src="images/header-footer-watermark.png" width="494" alt="A page with THE LAST TRAIN and the date at the top, Confidential at the bottom, and DRAFT in large pale letters across it"></p>

- **The header** is at the top of each page, beside the page number, from the second page on. **The footer** is at the bottom of each page of the script. **The watermark** goes across every page, title page included, under the text.
- **Words in braces are filled in for you**: `{title}`, `{author}`, `{draft date}`, `{revision}`, or any other line of your title page. `{date}` is the date of the day, and `{file}` the name of the file.
- You see all three in the preview. They do not move a single line of the script.
- **The same header for all your scripts** is the setting **Pdf And Html: Header**. A script with a `Header:` line uses its own. With nothing after `Header:`, it has none.
- Each is one line, cut short with `…` when it is too long.
- PDF files and web pages have all three. Final Draft and Fade In files have the header and the footer.

### Songs

Type `~` in front of each line of a song. It prints in italics, after a musical note.

```fountain
RADIO (V.O.)
~The moon has lost her ticket,
~she sleeps at the end of the line.
```

<p><img src="images/song.png" width="509" alt="On the page, the two lines of the song in italics, each after a musical note"></p>

The page adds the note: you do not type it. The setting **Page: Lyrics Symbol** has `♪` in place of `♫`, or nothing at all. If you type a note of your own at the start of a line, that one prints, and no other.

### Bilingual scripts

When some of the dialogue is in another language, your script can carry its translation. Type it under the line, between `[[tr:` and `]]`:

<p><img src="images/bilingual-script.png" width="600" alt="HANS speaks a line in German, with its English translation in a mark under it"></p>

It prints beside the speech, in italics:

<p><img src="images/bilingual-side.png" width="662" alt="The preview with On the side chosen: the German speech on the left, its translation in italics on the right"></p>

**One script, three versions.** Click **Without** or **Only** above the pages to see the script as it is spoken, or with the translation in place of the lines it translates. The globe above the script lets you choose too.

<p><img src="images/bilingual-none.png" width="662" alt="The preview with Without chosen: the speech in German alone"></p>

<p><img src="images/bilingual-only.png" width="662" alt="The preview with Only chosen: the translation in italics, in place of the speech"></p>

**When you export**, you are asked which version to write. The answer is for that file only, and its name says so: `The Night Train - bilingual.pdf`.

<p><img src="images/export-version.png" width="560" alt="The question Bilingual script: which version?, with Translations on the side, Without translations and Translation only"></p>

**How to type a translation**

- **Right-click and choose Add Translation.** It types the mark in the right place and puts the cursor inside. The translation is yours to write.
- **A mark translates the lines just above it**, up to the mark before, the parenthetical or the name. You can translate a long speech piece by piece.
- **No blank line** between the lines and the mark: a blank line ends the speech.
- **Lines you do not translate** need nothing. They print as they are, in every version.
- The mark may go on the next line or at the end of the last one, and may run over several lines. Each of its lines is a line of the translation.
- Do not put a translation between asterisks: it is in italics already, and they would make it upright. Use `*…*` inside it to stress one word.
- `[[translation: …]]` and `[[traduction: …]]` work too.

**Outside a speech**, in a quote, a title on the screen or a song, the same mark works. Put `[[tr]]` where the words to translate begin: these words are replaced in the version **Only**, and the action around them stays. In the script, a light grey shows what each mark translates:

<p><img src="images/bilingual-action.png" width="700" alt="In the script, two quotes in German in the action, each followed by its translation in a mark"></p>

On the page, the translation comes under the words:

<p><img src="images/bilingual-action-page.png" width="509" alt="On the page, each quote in German, with its translation under it in italics"></p>

- **Add Translation does it for you**: select the quote first.
- Without `[[tr]]`, the mark translates everything before it in the paragraph. That is enough when the whole line is the quote.
- **A line in capitals needs `!` in front**, as above. Without it, Fountain takes it for the name of a character.
- In a centred line, the mark goes before the closing `<`, or on the next line.

**Good to know**

- **Other Fountain programs** take the mark for a note and hide it. They show the script as it is spoken.
- **Statistics** never count the translations.
- **A translated speech takes more room**, since it is in two columns: the version with translations on the side has more pages. When a speech goes on to the next page, both columns are cut at the same height.
- **When two people speak at once**, there is no room for four columns: each translation goes under its lines.
- **Under a song, the translation is upright**, to stand apart from the words. It has the musical note too.
- **The check `translation-mark`** tells you when a mark does nothing, for example in a scene heading, or after a blank line.
- The bilingual example shows all of this in one short scene: open it from the **Syntax Reminder**, under **Translation**.

## Send and receive

### Export

Click **Export** above the pages, or the arrow above the script.

<p><img src="images/export-menu.png" width="642" alt="The Export menu above the pages: PDF, PDF with options, HTML, Final Draft, Fade In"></p>

| Choose… | To… |
|---|---|
| **PDF** | Send a script to read or to print. |
| **PDF with options…** | Print your notes, put a name across the pages, or make the sides of an actor. |
| **HTML** | Have it read on a phone, a tablet or any computer. |
| **Final Draft**, **Fade In** | Go on working in one of these programs. |

Pick where to save the file, and a message offers to open it or to show it in its folder. The exports are also under **Export…** in the Script panel, and in the right-click menu of a script in your list of files.

### PDF

- **The pages are those of the preview**, line for line, and they print at their real size.
- **It looks the same on every computer**: the font is inside the file. The text can be searched and copied.
- **Bookmarks** take the reader to your sections and scenes.
- **Only the script prints.** Your notes, sections, synopses and hidden text stay out. To print the notes in grey in a draft, turn on the setting **Pdf And Html: Notes**: they take room, so the pages end in other places.
- **Scene numbers**, if you gave any, are in both margins. A setting turns them off.
- A character that Courier Prime does not have, such as an emoji, prints as an empty box, and the export tells you which.

### PDF with options, and sides

**PDF with options…** shows what the PDF will hold. Click a line to change it, then **Export…**.

<p><img src="images/pdf-options.png" width="560" alt="The list of options: header, footer, scene numbers, notes, watermark, scenes"></p>

- **Header** and **Footer**: choose a ready-made one, or type your own. They are written on the title page of the script, so the next PDF has them too.
- **Scene numbers** and **Notes** are settings: once changed here, they stay changed.
- **Watermark** is for this PDF only, in place of the one in the script: the name of the person you send it to, for example.
- **Scenes** is where you make the sides of an actor.
- **Translations** chooses the version of a bilingual script.

**Sides** are only the scenes an actor needs. Tick one or several characters under **Scenes**: the PDF has the scenes where they speak or are named, with their speeches highlighted. Here are the sides of JULES:

<p><img src="images/sides.png" width="526" alt="The first page of the sides of JULES: a scene with his speeches in yellow"></p>

Sides have no title page. Their pages are numbered from 1, and each has the names of the characters at the top.

### A web page

**HTML** makes one file that opens in any browser. On a phone, the pages are made smaller to fit the screen.

<p><img src="images/phone.png" width="260" alt="The title page of the script on the screen of a phone"></p>

- **There is nothing else to send.** The font is inside the file, and the page loads nothing from the internet.
- **It has the same pages as the PDF**, and the same settings: scene numbers, notes, header, footer and watermark.
- **It prints like the PDF.** If the browser adds margins or headers of its own, set its margins to none when you print.

### Final Draft and Fade In

Both exports keep your scene headings and their numbers, action, dialogue, dual dialogue, transitions, bold, italics, underline, the title page, the header and the footer.

These programs have no place for some of what Fountain has: sections, synopses, songs, translations. The extension puts each one where it is most useful, and the settings let you choose another place. The details are [further down](#what-final-draft-and-fade-in-keep).

The pages may not end on the same lines there: each program has its own rules.

### Import a script

Choose **Import…** in the Script panel, or right-click the file in your list of files. It reads Final Draft (`.fdx`) and Fade In (`.fadein`) files.

<p><img src="images/import.png" width="429" alt="The right-click menu of a Final Draft file in the list of files, at Import from Final Draft"></p>

The script opens as a new document. Save it to keep it: the file you started from does not change.

Have a look at the title page. In Final Draft it is free text, so the extension guesses which line is the title, the author or the contact.

## Reference

### Every setting

Choose **Settings** in the Script panel. They are in seven groups, listed on the left when the page has room.

<p><img src="images/settings.png" width="768" alt="The settings of the extension in VS Code, with the seven groups on the left"></p>

VS Code writes the names of the settings in English in every language. The explanations are in yours. The **Final Draft** settings are for Fade In too.

| Setting | At first | What it does |
|---|---|---|
| Page: Size | Automatic | The paper: A4 (58 lines a page), US Letter (54 lines), or automatic: US Letter if the computer is set for the United States or Canada the first time the extension runs, A4 elsewhere. |
| Page: More Label | `(MORE)` | Printed under a speech that goes on to the next page. |
| Page: Continued Label | `(CONT'D)` | Added to the name when a speech comes from the page before. |
| Page: Bold Scene Headings | on | Scene headings and their numbers in bold, in the script, the preview and every export. |
| Page: Lyrics Symbol | `♫` | The note in front of each line of a song: `♫`, `♪`, or none. |
| Page: Translations | On the side | The version of a bilingual script that the preview shows, and the first one an export offers. |
| Preview: Theme | Paper | White pages, dark pages, or the colours of VS Code. |
| Preview: Show Notes | on | Your notes `[[…]]`, between the lines of the preview. |
| Preview: Show Synopses | on | The same, for synopses (`= …`). |
| Preview: Show Sections | on | The same, for sections (`# …`). |
| Preview: Show Scene Numbers | on | Scene numbers (`#12#`) in the margins of the preview. |
| Preview: Scroll Sync | on | The preview and the script move together. |
| Checks: Enabled | on | Checks the formatting while you type. |
| Checks: Rules | (empty) | How each [check](#every-check) is reported: `off`, `info`, `warning` or `error`. |
| Checks: Times Of Day | DAY, NIGHT, JOUR, NUIT… | The times of day offered as suggestions and by the review of scene headings. |
| Checks: Character Extensions | V.O., O.S., OFF, AU TÉLÉPHONE, EN VISIO… | What may follow the name of a character in brackets. |
| Checks: Transitions | FADE OUT, FONDU AU NOIR… | Lines that are probably transitions. |
| Pdf And Html: Scene Numbers | on | Scene numbers in both margins of PDF files and web pages. |
| Pdf And Html: Notes | off | Your notes, in grey italics, in PDF files and web pages. The pages then end in other places. |
| Pdf And Html: Header | (empty) | The header of the scripts that have no `Header:` line, such as `{title} · {draft date}`. |
| Final Draft: Sections | Note | Sections as script notes, in the scene summary, or left out. |
| Final Draft: Synopses | Summary | Synopses as scene summaries, as script notes, or left out. |
| Final Draft: Notes | Note | Notes as script notes, or left out. |
| Final Draft: Hidden Text | Omit | Hidden text left out, or kept as script notes. |
| Final Draft: Lyrics | Dialogue | Songs as dialogue or as action, in italics. |
| Final Draft: Translations | Dual dialogue | Translations on the side as a dual dialogue with the same name on both sides, or under their lines. |
| Editor: Smart Enter | on | `Enter` leaves the blank line after a scene heading or a transition, and goes straight to the words after a name. |
| Editor: Completion | on | Suggestions for names, places, times of day, extensions and transitions. |
| Editor: Page Breaks | on | Shows in the script where each page begins. |
| Format Script: Rules | all on | What Format Script tidies, one thing at a time. |

**Colours** are in the setting of VS Code `workbench.colorCustomizations`: `fountainScreenplayStudio.pageBreak` for the page marks, `fountainScreenplayStudio.translation` for translations, `fountainScreenplayStudio.translatedWords` for the words they translate.

The extension also changes a few settings of VS Code, for your scripts only. Yours win if you set them yourself.

| Setting of VS Code | In your scripts | Why |
|---|---|---|
| `editor.wordWrap` | `on` | Long lines wrap. |
| `editor.semanticHighlighting.enabled` | `true` | Needed to colour scene headings and names. |
| `files.trimTrailingWhitespace` | `false` | Keeps the lines of two spaces inside a speech. |
| `editor.acceptSuggestionOnEnter` | `off` | `Enter` always starts a new line; `Tab` takes a suggestion. |
| `editor.wordBasedSuggestions` | `off` | No suggestions made of random words of the script. |
| `editor.lightbulb.enabled` | `on` | The light bulb of the fixes also shows on empty lines. |
| `editor.inlayHints.enabled` | `on` | Shows the number of a page that begins inside a speech or a paragraph. |
| `editor.unicodeHighlight.allowedCharacters` | no-break and thin spaces, `‘`, `‑`, `×`, `−` | No boxes around ordinary typography. |

### Every check

Each check can be `off`, `info`, `warning` or `error`, in the setting **Checks: Rules**. For example, `{ "leading-whitespace": "off" }` turns one off. In the last column of the tables, **Yes (obvious)** marks what **Fix Obvious Problems** corrects.

To ignore a check at one place only, choose **Ignore this check here** among the fixes. It writes a comment in hidden text, which never prints. You can type these yourself:

```fountain
BOB (WHISPERING)/* lint-ignore character-extension-unknown */

/* lint-ignore leading-whitespace */
    An indented line, on purpose.

/* lint-disable consecutive-blank-lines */
…a part of the script where several blank lines are wanted…
/* lint-enable consecutive-blank-lines */
```

- `lint-ignore` is for the line it ends, or for what follows when it is alone on its line, with a blank line above.
- `lint-disable` and `lint-enable` are for everything between them.
- Put commas between several checks. With no name, all checks are meant.
- **Fix Obvious Problems** leaves alone what you ignore or turn off.

<!-- lint-rules:start (generated by npm run sync:manifest) -->

#### Scene headings and scene numbers

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `scene-heading-spacing` | Warning | A line that looks like a scene heading but is not read as one, because a blank line is missing before or after it. | Yes |
| `scene-heading-typo` | Warning | A line meant as a scene heading that is not read as one because of a typo in INT/EXT: "ITN.", "EXR.", "INT," or "EXT:" instead of a period or a space, "EXT/INT" without a period. | Yes |
| `scene-heading-prefix` | Info | Scene headings that write INT/EXT differently from most others (with or without a period). | Yes |
| `scene-heading-separator` | Info | Scene headings that separate place and time differently from most others (" - ", " – "…), or with a mark that does not separate them (a comma, a dash without spaces). | Yes |
| `scene-heading-case` | Info | A scene heading in lowercase when most are in capitals. | Yes |
| `scene-heading-time` | Off | A scene heading without a time of day (DAY, NIGHT…). Off by default: the command "Review Scene Headings" finds them all the same and offers a time. | Yes |
| `scene-heading-place-variant` | Info | The same place written two ways in scene headings ("CUISINE" and "LA CUISINE", "CAFÉ" and "CAFE", or a probable typo): the statistics and the Places view would count two places. | Yes |
| `empty-scene` | Warning | A scene heading followed directly by another scene heading or section, with nothing in between. | — |
| `scene-number-duplicate` | Warning | The same scene number used twice. | Yes |
| `scene-number-order` | Info | Scene numbers that go backwards. | — |
| `scene-number-partial` | Info | Some scenes are numbered and others are not. | Yes |

#### Transitions and centered text

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `transition-spacing` | Warning | A capitalised line ending in "TO:" that is not read as a transition, because it is not alone between blank lines. | Yes |
| `transition-trailing-space` | Warning | Spaces after the colon of "TO:": some software then no longer sees a transition. | Yes (obvious) |
| `transition-space-before-colon` | Warning | A space before the colon in "TO :" (French typography): Fountain then does not see a transition. | Yes (obvious) |
| `likely-transition` | Warning | A line that is probably meant as a transition (FADE OUT., FONDU AU NOIR.…) but that Fountain reads as action. List in the setting "Transitions". | Yes |
| `centered-unbalanced` | Warning | A line ending with "<" without ">" at the start: it is not centered. | Yes |

#### Characters, parentheticals and dual dialogue

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `character-name-typo` | Warning | A character name used rarely that is very close to a more frequent one (probable typo). | Yes |
| `character-introduction` | Info | A speaking character whose first appearance in the action is not written in capitals (the usual convention). Only mentions starting with a capital letter are considered, so that a name which is also a common word is not mistaken for the character. | Yes |
| `character-extension-unknown` | Warning | A character extension in capitals that is not in the accepted list (setting "Character Extensions"). Lowercase extensions are not checked. | Yes |
| `unintended-character` | Warning | A capitalised line used only once as a character name and ending like a sentence ("BOOM!"): probably action read as a character. | Yes |
| `character-blank-after` | Warning | A known character name followed by a blank line: it is read as action, and its speech as action too. | Yes |
| `parenthetical-unclosed` | Warning | A line of dialogue that opens a parenthesis without closing it: it is printed as dialogue, not as a parenthetical. | Yes |
| `parenthetical-outside-dialogue` | Warning | A parenthetical that is not inside a speech (often separated from it by a blank line): it is printed as action. | Yes |
| `dual-dialogue-caret` | Warning | A dual dialogue mark "^" with no speech right before it. | Yes |

#### Notes, hidden text, bold, italics and other marks

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `note-blank-line` | Error | A note "[[…]]" cut in two by an empty line. | Yes |
| `unclosed-note` | Error | A note opened with "[[" and never closed, or "]]" without "[[". | Yes |
| `unclosed-boneyard` | Error | Hidden text opened with "/\*" and never closed, or "\*/" without "/\*". | — |
| `unclosed-emphasis` | Warning | A bold, italics or underline mark (\*, \*\*, \*\*\*, \_) that is not closed on its line: it is printed as is. | Yes |
| `emphasis-space-before-close` | Info | Bold, italics or underline closed after a space ("\*Wait. \*"): read as such here, but other Fountain apps print the marks as they are. | Yes (obvious) |
| `odd-emphasis-markers` | Warning | A line with an odd number of "\*" or "\_" (escaped ones not counted): a bold, italics or underline mark is probably incomplete. | — |
| `unnecessary-force` | Off | A mark that says what the line is (".", "@", "!", ">"), on a line that would be read the same way without it. Off by default: such marks help other Fountain apps. | Yes |
| `font-marker` | Warning | A font marker ([[font: …]] or Title Font) that is not used: outside a centred line, unreadable, or naming the title font when there is none. | — |
| `translation-mark` | Warning | A translation mark ([[tr: …]]) or an opening mark ([[tr]]) that does nothing: where marks mean nothing, with nothing to translate, or empty. | — |

#### Title page

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `title-page-empty-key` | Warning | A title page field with no value. | Yes |
| `title-page-missing-blank-line` | Warning | A line inside the title page that is neither "Key: value" nor an indented value, usually because the blank line after the title page is missing. | Yes |
| `title-page-misplaced` | Warning | Lines that look like a title page but are not at the very start of the file. | — |
| `title-page-unknown-key` | Info | A title page field that Fountain does not print. | — |
| `title-page-french-key` | Info | A French title page field name (Titre, Auteur…): Fountain Screenplay Studio understands it, other Fountain software expects the English name. | Yes |

#### Spaces, tabs and blank lines

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `trailing-whitespace` | Off | Spaces at the end of a line that has text. Off by default. | Yes (obvious) |
| `leading-whitespace` | Warning | Spaces or tabs at the start of a line (indented title page values excepted). | Yes |
| `whitespace-only-line` | Warning | A line containing only spaces (except a line of exactly two spaces that keeps a speech or a note together). | Yes (obvious) |
| `consecutive-blank-lines` | Warning | Two or more blank lines in a row. | Yes |
| `tab-character` | Info | A tab inside a line (tabs at the start are reported as indentation). | Yes |
| `mixed-line-endings` | Info | Different kinds of line endings in the same file (VS Code itself unifies them when it opens a file, so this mostly concerns other tools). | — |

#### Invisible and special characters

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `line-separator` | Warning | An invisible line or paragraph separator character (U+2028, U+2029), often pasted from another program: it can cause errors in conversions. | Yes (obvious) |
| `narrow-no-break-space` | Warning | A narrow no-break space (U+202F, French typography before ; ! ? :): invisible, it can cause problems in other software. | Yes (obvious) |
| `no-break-space-emphasis` | Warning | A no-break space (U+00A0) right before or after "\*" or "\_": some software then misreads the bold, italics or underline. | Yes (obvious) |
| `ellipsis-character` | Warning | The single-character ellipsis "…" instead of three separate periods "...". | Yes (obvious) |

#### Local switches

| Check | Default | What it detects | Quick fix |
|---|---|---|---|
| `lint-directive` | Warning | An unknown rule name in a /\* lint-ignore … \*/, /\* lint-disable … \*/ or /\* lint-enable … \*/ comment. | — |

<!-- lint-rules:end -->

### What Format Script tidies

Each of these can be turned off in the setting **Format Script: Rules**, for example `{ "ellipsis": false }`.

<!-- formatter-rules:start (generated by npm run sync:manifest) -->

| Rule | Default | What it tidies |
|---|---|---|
| `line-endings` | On | One kind of line ending in the whole file. |
| `trailing-spaces` | On | No spaces at the end of lines, nor lines of spaces alone (a line of exactly two spaces, which keeps a speech together, stays). |
| `blank-lines` | On | A single blank line between elements, where more do not print (several blank lines inside action leave room on the page and stay). |
| `file-edges` | On | No blank lines at the start of the file, and a single line break at its end. |
| `scene-heading-case` | On | Scene headings in capitals (they print in capitals anyway). |
| `scene-heading-spaces` | On | One space between the words of a scene heading, and around the dash before its time of day ("INT.  HOUSE -DAY" becomes "INT. HOUSE - DAY"). Changes the printed heading slightly. |
| `ellipsis` | On | Three periods "..." instead of the single character "…". |
| `no-break-space` | On | A normal no-break space instead of a narrow one (French typography before ; ! ? :). |

<!-- formatter-rules:end -->

Two of these change what prints by a hair: the spaces of a scene heading, and the three periods. They are still checked against your script, but not against the end of its pages.

### What Final Draft and Fade In keep

**In both directions**: scene headings and their numbers, action, characters, parentheticals, dialogue, dual dialogue, transitions, centred text, page breaks, bold, italics, underline, the title page, the header and the footer.

**What these programs have no place for** goes where you choose, in the **Final Draft** settings, which are for both:

| In your script | In the file | You can also choose |
|---|---|---|
| Sections (`#`) | Script notes | The scene summary, or nothing |
| Synopses (`=`) | Scene summaries | Script notes, or nothing |
| Notes (`[[…]]`) | Script notes | Nothing |
| Hidden text (`/* … */`) | Nothing | Script notes |
| Songs (`~`) | Dialogue in italics, each line after its musical note | Action in italics |
| Translations, when they are on the side | A dual dialogue, with the same name on both sides | Under the lines |

**When you export**

- The header and the footer are plain words in the file: `{title}` becomes the title itself. The watermark is not in the file.
- A translation outside a speech is written under the words it translates.
- A `(CONT'D)` you typed is kept, and Final Draft is told not to add its own. The words for a speech cut by a page are those of your settings.
- Final Draft can show scene summaries inside the script, in another font and colour. They do not print.
- In Fade In, a note is the note of its paragraph, a synopsis is that of its scene, and scene numbers are locked, so that they print as you wrote them. The header and the page number are one text there, with spaces between them: if you change the header in Fade In, add or remove spaces to match. If Fade In shows something you did not expect, please [report it](#report-a-problem).

**When you import**

- Script notes become notes. Sections and synopses that came from your script become sections and synopses again.
- A line of dialogue in italics that starts with a musical note is read as a song. The note your pages print anyway is taken out.
- A dual dialogue with the same name on both sides is a speech and its translation: it comes back as one speech with its marks. If the two sides do not match, it is left as it is, and a message tells how many were.
- A translation outside a speech comes back as plain text in italics. So for a bilingual script, keep working in your Fountain file.
- The header and the footer become the lines `Header:` and `Footer:` of the title page, without the page number. What Fade In fills in itself, such as the date, the title or the name of the file, becomes `{date}`, `{title}` or `{file}`. What is hidden in Final Draft is left out.
- From Final Draft, a kind of paragraph that Fountain does not have becomes action, and a message lists them.
- From Fade In, struck-through text becomes hidden text, and your own styles are read as the style they are based on. A text set like dialogue with no name above it, such as a card, becomes action that prints in the same place. Revisions, colours, fonts, links and bookmarks are left out.

If you ask an AI assistant to work on a script, give it the file `AGENTS.md` of the source code: it tells how the extension reads a script, and how translations are typed.

### If you also use Better Fountain

Better Fountain works on the same files. With both on, the outline and some suggestions appear twice, and both offer an export, so it is better to keep only one. This extension tells you once, with a button that opens the page where you can turn Better Fountain off. It never does that for you, and your scripts are the same files for both.

### Report a problem

Choose **Report a Problem…** in the Script panel. It opens a form on GitHub, in your browser, with three things filled in: the version of the extension, that of VS Code, and your system (macOS, Windows or Linux). Nothing else is sent, and nothing is published until you send the form yourself. You need a GitHub account, which is free. You can write in English or in French.

**The form is public: do not attach your script.** Copy only the few lines that show the problem, and change the words: the problem nearly always stays.
