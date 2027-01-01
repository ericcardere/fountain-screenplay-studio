# Courier Prime

Courier Prime by Quote-Unquote Apps, from the Google Fonts repository
(`ofl/courierprime`). Licensed under the SIL Open Font License 1.1: see `OFL.txt`.
Used, unmodified, by the screenplay preview. The PDF export embeds subsets of these files
(only the characters a script uses), as the licence allows.

# Fountain Notes

`FountainNotes.ttf` holds the four musical notes Courier Prime lacks (`♩ ♪ ♫ ♬`), one column
wide, for the preview; the HTML export carries the same bytes. It is not a font from anywhere
else: the extension makes it from the shapes its PDF export draws
(`src/core/export/notesFont.ts`, run by `npm run notes-font`), and it is part of the
extension, under the extension's licence.
