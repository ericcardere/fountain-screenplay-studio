/** The scripts of the pictures, all made up: a short film, its first draft with slips, and the bilingual example. */
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function makeScripts(root, folder) {
  const film = readFileSync(join(root, 'scripts/pictures/The Last Train.fountain'), 'utf8');
  writeFileSync(join(folder, 'The Last Train.fountain'), film);
  cpSync(join(root, 'examples/bilingual.fountain'), join(folder, 'The Night Train.fountain'));

  // The first act alone, to type at its end; the film with two new scenes; with something around its pages.
  writeFileSync(join(folder, 'The Last Train, act one.fountain'), `${film.slice(0, film.indexOf('# ACT TWO')).trimEnd()}\n\n`);
  writeFileSync(join(folder, 'The Last Train, new scenes.fountain'), film.replace(' #5#', '').replace(' #9#', ''));
  writeFileSync(join(folder, 'The Last Train, to send.fountain'), film.replace(/^(Header: .*)$/m, '$1\nFooter: Confidential\nWatermark: DRAFT'));

  // The title again over the first scene, in the font of the title page.
  const last = 'It leaves without her.\n\n';
  if (!film.includes(last)) throw new Error('The film has changed: where does its title go?');
  writeFileSync(join(folder, 'The Last Train, with its title.fountain'), film.replace(last, `${last}> THE LAST TRAIN [[font: title]] <\n\n`));

  let draft = film.replace(/ #\d+#$/gm, '');
  const slip = (right, wrong) => { if (!draft.includes(right)) throw new Error(`The film has no "${right}".`); draft = draft.replace(right, wrong); };
  slip('INT. STATION CAFÉ - NIGHT', 'ITN. STATION CAFÉ - NIGHT');
  slip('(with sympathy)', '(with sympathy');
  slip('CUT TO:', 'CUT TO :');
  slip('EXT. GARE DE LYON, CAR PARK - NIGHT', 'ext. gare de lyon, car park - night');
  slip('He turns the key. Nothing.', 'He turns the key… Nothing.');
  slip("INT. MARC'S CAR - NIGHT", "INT. MARC'S CAR, NIGHT");
  slip('MARC\nFour hundred and sixty-two.', 'MACR\nFour hundred and sixty-two.');
  slip('The inspector is back.\n', '\nThe inspector is back.\n');
  slip('EXT. LEVEL CROSSING - NIGHT', 'EXT. LEVEL CROSSING');
  writeFileSync(join(folder, 'The Last Train, first draft.fountain'), draft);
}
