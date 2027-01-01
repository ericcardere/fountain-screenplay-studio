# Fountain Screenplay Studio

Fountain Screenplay Studio is for writing screenplays in Visual Studio Code. You type plain text, and a **live preview** beside it shows the pages as they will print, updated as you write. **Export** your script to PDF, HTML, Final Draft or Fade In, and **import** the scripts you already have from Final Draft or Fade In. The extension also points out formatting slips, keeps track of your scenes and characters, and prints bilingual scripts with the translation beside the dialogue.

<p><img src="docs/images/page.png" width="944" alt="A script on the left, in plain text, and the same scene on the right as a printed screenplay page"></p>

You type on the left, and the page is on the right: Courier, the right margins, the name above the speech, the page number. This way of writing is called [Fountain](https://fountain.io). Your script is a small text file that many other programs can open.

## Your pages, while you write

The preview has the real pages, on A4 or US Letter, and follows you as you move through the script. Even without it, a dashed line shows where each page begins.

<p><img src="docs/images/page-line.png" width="600" alt="In the script, a dashed line with the words page 2 between a speech and the action that follows"></p>

## Send a script, or bring one in

Make a **PDF** to print, a **web page** to read on a phone, or a file for **Final Draft** or **Fade In**. To go on with a script you started in one of these two programs, import it.

<p><img src="docs/images/export-menu.png" width="642" alt="The Export menu above the pages: PDF, PDF with options, HTML, Final Draft, Fade In"></p>

You can also print the sides of an actor, with their speeches highlighted, or put a name across every page.

## Catch the slips

Type `ITN.` for `INT.`, and your scene heading prints as action. The extension underlines the slip and offers a fix. It never corrects anything on its own.

<p><img src="docs/images/quick-fix.png" width="650" alt="The heading ITN. STATION CAFÉ underlined, with a menu that offers to write INT. STATION CAFÉ"></p>

## Your scenes and characters, one click away

Every scene has its page and its length, every character their speeches and scenes. Click a line to go there. Rename a character everywhere, read all their speeches one after the other, number your scenes.

<img src="docs/images/scenes.png" width="399" alt="The Scenes list: two sequences of act one, each scene with its number, page and length"> <img src="docs/images/characters.png" width="399" alt="The Characters list, with the number of speeches and scenes of each">

## The rhythm of your script

See who is in which scene, who speaks the most, and how long it all runs.

<p><img src="docs/images/who-is-where.png" width="734" alt="A map of the script: one row for each character, one column for each scene, darker where the character speaks more"></p>

## Two languages, one script

Type the translation under the line, and it prints beside the speech.

<p><img src="docs/images/bilingual-script.png" width="600" alt="A character speaks a line in German, with its English translation typed in a mark under it"></p>

<p><img src="docs/images/bilingual-side.png" width="662" alt="On the page, the German speech on the left and its translation in italics on the right"></p>

One click shows the script without the translations, or with the translations only, and you choose again each time you export.

## A title page to fill in

Fill in a form, and watch the page change beside it. The title can have a font of its own, and the script a header, a footer and a watermark.

<p><img src="docs/images/title-page.png" width="844" alt="The form of the title page, with the page drawn beside it as it will print"></p>

## And also

- **Less to type**: the names and places of your script come up as you start to write them.
- **Scene numbers** that last: a new scene between 12 and 13 becomes 12A.
- **A review of your scene headings**, one by one, before you send the script.
- **Tidying**: blank lines, spaces and capitals put in order. You see each change before it is made.
- **Songs, notes, two people speaking at once**, and text you hide for now.
- **Dark pages**, for writing at night.
- **In English and in French**, like VS Code itself.

**To start**, click the **Script** icon at the left edge of the window, then **New Script** or **Open the Example**. The [guide](docs/guide.md) shows everything, with pictures. Inside VS Code, **Fountain: Guide** opens it.

## Your script stays yours

- **It stays on your computer.** The extension makes no network requests and collects no data.
- **Nothing is corrected behind your back**, neither while you type nor when you save. The extension shows what it would change, and you decide.
- **You are not locked in.** Without the extension, your script is still a text file you can read.

## If something goes wrong

This is an early version. It is tested on a Mac; Windows and Linux are next.

In VS Code, press `F1` and choose **Fountain: Report a Problem…**. It opens a [public form](https://github.com/ericcardere/fountain-screenplay-studio/issues/new?template=problem.yml) in your browser. Write in English or in French, and **do not attach your script**: a few lines, with the words changed, are enough.

## For developers

`npm install`, then `npm run check` runs the tests and `npm run package` makes the `.vsix` file. [docs/architecture.md](docs/architecture.md) tells how the code is organised. [AGENTS.md](AGENTS.md) is for AI agents, whether they work on the code or on a writer's script.

## Credits and licence

By Eric Cardere, under the [MIT licence](LICENSE).

The pages use the [Courier Prime](https://quoteunquoteapps.com/courierprime/) font by Quote-Unquote Apps, under the SIL Open Font License 1.1. The PDF and HTML files you export contain it.

This is an independent project. It is not affiliated with Final Draft, Fade In, Highland or Microsoft, nor endorsed by them: their names are used only to say which programs and files it works with, and belong to their owners.
