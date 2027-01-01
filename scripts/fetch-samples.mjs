// Downloads the sample scripts of fountain.io (each in Fountain, Final Draft and the PDF
// Final Draft printed) into test/fixtures/samples/, for test/core/fountain-io-samples.test.ts,
// and the sample document of the Open Screenplay Format, for the Fade In tests.
// They are not ours to publish: the folder is ignored by git. Run: npm run samples
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'test/fixtures/samples';
const NAMES = ['Brick-&-Steel', 'The-Last-Birthday-Card', 'Big-Fish'];
const FORMATS = ['fountain', 'fdx', 'pdf'];

/** The sample document of the Open Screenplay Format (the format of Fade In files), for the Fade In tests. */
const OTHERS = [['OSF-4.0.xml', 'https://raw.githubusercontent.com/OpenScreenplayFormat/osf-sdk/master/v4/OSF-4.0.xml']];

mkdirSync(DIR, { recursive: true });
let failed = 0;
const files = [
  ...NAMES.flatMap((name) => FORMATS.map((format) => [`${name}.${format}`, `https://fountain.io/_downloads/${encodeURIComponent(name)}.${format}`])),
  ...OTHERS,
];
for (const [file, url] of files) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    writeFileSync(join(DIR, file), bytes);
    console.log(`${file}  ${bytes.length} bytes`);
  } catch (e) {
    failed++;
    console.error(`${url}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
process.exitCode = failed ? 1 : 0;
