/**
 * Writes the font of the musical notes used by the preview (media/fonts/FountainNotes.ttf)
 * from the shapes the PDF draws. Run it after changing those shapes (src/core/notes.ts) or
 * the font itself (src/core/export/notesFont.ts): a test fails while the file is behind.
 */

import { writeFileSync } from 'node:fs';
import { notesFont } from '../src/core/export/notesFont';

const file = 'media/fonts/FountainNotes.ttf';
const bytes = notesFont();
writeFileSync(file, bytes);
console.log(`${file}: ${bytes.length} bytes`);
