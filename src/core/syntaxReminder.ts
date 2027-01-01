/**
 * The Syntax Reminder: how to write each thing in Fountain, sorted by what the writer wants
 * to write. Content only; the side panel shows it (src/webview/syntax.ts).
 *
 * The examples are real Fountain: a unit test reads each one with the parser and checks that
 * it is what its line says, and their colours come from the parser too.
 */

import type { Element, Inline, Range } from './ast';
import { parse } from './parser/parse';
import { highlights, type HighlightKind } from './query/highlights';
import { isOpeningMark, isTranslationMark } from './translation';

export interface Bilingual {
  readonly en: string;
  readonly fr: string;
}

export interface ReminderEntry {
  readonly what: Bilingual;
  readonly example: Bilingual;
}

export interface ReminderGroup {
  readonly id: 'scene' | 'speech' | 'other' | 'emphasis' | 'hidden' | 'translation' | 'titlePage' | 'titleFont';
  readonly title: Bilingual;
  /** Said above the entries: what only this extension reads, and what becomes of it elsewhere. */
  readonly note?: Bilingual;
  readonly entries: readonly ReminderEntry[];
}

/** An entry; the French example is the English one when it holds no words to translate. */
const entry = (en: string, fr: string, example: string, exampleFr = example): ReminderEntry => ({ what: { en, fr }, example: { en: example, fr: exampleFr } });

export const SYNTAX_REMINDER: readonly ReminderGroup[] = [
  {
    id: 'scene',
    title: { en: 'Scene and action', fr: 'Scène et action' },
    entries: [
      entry(
        'A scene heading, after a blank line. Also EXT., EST., INT./EXT. and I/E.',
        'Un en-tête de scène, après une ligne vide. Aussi EXT., EST., INT./EXT. et I/E.',
        'INT. KITCHEN - DAY',
        'INT. CUISINE - JOUR',
      ),
      entry('With a scene number', 'Avec un numéro de scène', 'INT. KITCHEN - DAY #12#', 'INT. CUISINE - JOUR #12#'),
      entry('Any other line as a scene heading: a dot first', "N'importe quelle autre ligne en en-tête de scène : un point devant", '.THE ROOF', '.LE TOIT'),
      entry('Action: everything else', "L'action : tout le reste", 'Marie closes the door.', 'Marie ferme la porte.'),
      entry(
        "Action in capitals that must not become a character's name: an exclamation mark first",
        "De l'action en capitales qui ne doit pas devenir un nom de personnage : un point d'exclamation devant",
        '!SILENCE.\nNobody moves.',
        '!SILENCE.\nPersonne ne bouge.',
      ),
    ],
  },
  {
    id: 'speech',
    title: { en: 'Speech', fr: 'Réplique' },
    entries: [
      entry(
        'The name in capitals, after a blank line, and the speech right under it',
        'Le nom en capitales, après une ligne vide, et la réplique juste en dessous',
        'MARIE\nI am here.',
        'MARIE\nJe suis là.',
      ),
      entry('How it is said', "La façon de le dire", 'MARIE\n(quietly)\nI am here.', 'MARIE\n(tout bas)\nJe suis là.'),
      entry('A voice from elsewhere', "Une voix venue d'ailleurs", 'MARIE (V.O.)\nI was there.', "MARIE (V.O.)\nJ'étais là."),
      entry('A name that is not in capitals: @ first', "Un nom qui n'est pas en capitales : @ devant", '@McKenzie\nHello.', '@McKenzie\nBonjour.'),
      entry('Two characters at the same time: ^ after the second name', 'Deux personnages en même temps : ^ après le second nom', 'MARIE\nNo!\n\nHANS ^\nYes!', 'MARIE\nNon !\n\nHANS ^\nOui !'),
      entry('An empty line inside a speech: a line of exactly two spaces', 'Une ligne vide dans une réplique : une ligne de deux espaces exactement', 'MARIE\nI wait.\n  \nNothing.', "MARIE\nJ'attends.\n  \nRien."),
    ],
  },
  {
    id: 'other',
    title: { en: 'Song, centred text, transition', fr: 'Chanson, texte centré, transition' },
    entries: [
      entry('A line of a song', "Un vers d'une chanson", '~La la la'),
      entry('Centred text', 'Du texte centré', '> THE END <', '> FIN <'),
      entry('A transition: in capitals, ending in TO:, alone between blank lines', 'Une transition : en capitales, finissant par TO:, seule entre deux lignes vides', 'CUT TO:'),
      entry('Any other transition: > first', "N'importe quelle autre transition : > devant", '> FADE OUT.', '> FONDU AU NOIR.'),
      entry('A new page', 'Une nouvelle page', '==='),
    ],
  },
  {
    id: 'emphasis',
    title: { en: 'Bold, italics, underline', fr: 'Gras, italique, souligné' },
    entries: [
      entry('Italics', 'Italique', 'She *never* came.', "Elle n'est *jamais* venue."),
      entry('Bold', 'Gras', 'She **never** came.', "Elle n'est **jamais** venue."),
      entry('Bold and italics', 'Gras et italique', 'She ***never*** came.', "Elle n'est ***jamais*** venue."),
      entry('Underline', 'Souligné', 'She _never_ came.', "Elle n'est _jamais_ venue."),
      entry('An ordinary asterisk or underscore: \\ first', 'Un astérisque ou un tiret bas ordinaire : \\ devant', '3 \\* 4', '3 \\* 4'),
    ],
  },
  {
    id: 'hidden',
    title: { en: 'Notes, hidden text, sections', fr: 'Notes, texte masqué, sections' },
    entries: [
      entry('A note, never printed unless you ask for it', 'Une note, jamais imprimée sauf si vous le demandez', 'Marie smiles. [[Too early?]]', 'Marie sourit. [[Trop tôt ?]]'),
      entry('Hidden text: kept in the file, left out of the script (Fountain calls it "boneyard")', "Du texte masqué : gardé dans le fichier, absent du scénario (Fountain l'appelle « boneyard »)", '/* An old version. */', '/* Une ancienne version. */'),
      entry('A part of the script, for you only: # is an act, ## a sequence', 'Une partie du scénario, pour vous seulement : # pour un acte, ## pour une séquence', '# Act One\n\n## The station', '# Acte un\n\n## La gare'),
      entry('What happens in it, for you only', "Ce qui s'y passe, pour vous seulement", '= Marie misses her train.', '= Marie rate son train.'),
    ],
  },
  {
    id: 'translation',
    title: { en: 'Translation', fr: 'Traduction' },
    note: {
      en: 'Only this extension reads these marks. Other Fountain programs take them for notes, which are not printed.',
      fr: "Propre à cette extension. Les autres logiciels Fountain y voient des notes, qui ne s'impriment pas.",
    },
    entries: [
      entry(
        'In a speech: right under the lines it translates, with no blank line',
        "Dans une réplique : juste sous les lignes qu'elle traduit, sans ligne vide",
        'HANS\nWo ist er?\n[[tr: Where is he?]]',
        'HANS\nWo ist er?\n[[tr: Où est-il ?]]',
      ),
      entry(
        'A long speech, piece by piece: each mark translates the lines above it, back to the mark before',
        "Une longue réplique, morceau par morceau : chaque marque traduit les lignes au-dessus d'elle, jusqu'à la marque précédente",
        'HANS\nWo ist er?\n[[tr: Where is he?]]\nIch warte.\n[[tr: I am waiting.]]',
        "HANS\nWo ist er?\n[[tr: Où est-il ?]]\nIch warte.\n[[tr: J'attends.]]",
      ),
      entry(
        'In the action: a mark before the words, the translation after them',
        "Dans l'action : une marque avant les mots, la traduction après",
        'On the television: [[tr]]"Nein."[[tr: "No."]]',
        'À la télévision : [[tr]]« Nein. »[[tr: « Non. »]]',
      ),
      entry(
        'A whole line of action: the translation right under it. If the line is in capitals, an exclamation mark first',
        "Toute une ligne d'action : la traduction juste en dessous. Si la ligne est en capitales, un point d'exclamation devant",
        '!KEIN ZUGANG\n[[tr: NO ENTRY]]',
        '!KEIN ZUGANG\n[[tr: ACCÈS INTERDIT]]',
      ),
      entry('Centred text', 'Du texte centré', '> ENDE <\n[[tr: THE END]]', '> ENDE <\n[[tr: FIN]]'),
      entry('A song', 'Une chanson', '~Die Gedanken sind frei\n[[tr: Thoughts are free]]', '~Die Gedanken sind frei\n[[tr: Les pensées sont libres]]'),
    ],
  },
  {
    id: 'titlePage',
    title: { en: 'Title page', fr: 'Page de titre' },
    entries: [
      entry(
        'At the very top of the file, up to the first blank line',
        "Tout en haut du fichier, jusqu'à la première ligne vide",
        'Title: The Last Train\nCredit: Written by\nAuthor: Marie Martin\nDraft date: 7 November 2026\nContact: marie@example.com',
        'Title: Le Dernier Train\nCredit: Écrit par\nAuthor: Marie Martin\nDraft date: 7 novembre 2026\nContact: marie@example.com',
      ),
      entry(
        'Also there, what goes on every page: at the top, at the bottom, and large and pale across it. What is in braces is filled in for you',
        "Au même endroit, ce qui va sur toutes les pages : en haut, en bas, et en grand et pâle en travers. Ce qui est entre accolades est rempli pour vous",
        'Title: The Last Train\nHeader: {title} · {date}\nFooter: Confidential\nWatermark: DRAFT',
        'Title: Le Dernier Train\nHeader: {title} · {date}\nFooter: Confidentiel\nWatermark: BROUILLON',
      ),
    ],
  },
  {
    id: 'titleFont',
    title: { en: 'A title in a font of its own', fr: 'Un titre dans sa propre police' },
    note: {
      en: 'Only this extension reads this. Other Fountain programs ignore it. The font must be installed on your computer.',
      fr: "Propre à cette extension. Les autres logiciels Fountain n'en tiennent pas compte. La police doit être installée sur votre ordinateur.",
    },
    entries: [
      entry(
        'On the title page: the font, its size in points, then bold or italic if you like',
        'Sur la page de titre : la police, sa taille en points, puis gras ou italique si vous voulez',
        'Title: The Last Train\nTitle Font: Arial 72 bold',
        'Title: Le Dernier Train\nTitle Font: Arial 72 gras',
      ),
      entry(
        'The title again in the script, in the same font: a centred line',
        'Le titre repris dans le scénario, dans la même police : une ligne centrée',
        '> THE LAST TRAIN [[font: title]] <',
        '> LE DERNIER TRAIN [[police: titre]] <',
      ),
      entry(
        'Any other centred line, in the font you want',
        "N'importe quelle autre ligne centrée, dans la police que vous voulez",
        '> Ten years later [[font: Times New Roman 24 italic]] <',
        '> Dix ans plus tard [[police: Times New Roman 24 italique]] <',
      ),
    ],
  },
];

export type ExampleColour = HighlightKind | 'note' | 'translationMark' | 'hidden' | 'section' | 'synopsis' | 'lyrics';

/** A piece of an example: its text, its colour, and whether it is in bold, in italics or underlined. */
export interface ExampleRun {
  readonly text: string;
  readonly colour?: ExampleColour;
  readonly styles: readonly ('bold' | 'italic' | 'underline')[];
}

/** An example cut into pieces of one look, as the parser reads it. The pieces put together are the example. */
export function exampleRuns(example: string): ExampleRun[] {
  const script = parse(example);
  const colours: (ExampleColour | undefined)[] = new Array<ExampleColour | undefined>(example.length).fill(undefined);
  const styles: Set<'bold' | 'italic' | 'underline'>[] = Array.from({ length: example.length }, () => new Set());
  const paint = (range: Range, colour: ExampleColour): void => void colours.fill(colour, range.start.offset, range.end.offset);

  const inline = (nodes: readonly Inline[]): void => {
    for (const n of nodes) {
      if (n.kind === 'note') paint(n.range, isTranslationMark(n) || isOpeningMark(n) ? 'translationMark' : 'note');
      if (n.kind !== 'emphasis') continue;
      for (let i = n.range.start.offset; i < n.range.end.offset; i++) styles[i]?.add(n.style);
      inline(n.children);
    }
  };
  const element = (el: Element): void => {
    if (el.kind === 'dualDialogue') {
      element(el.left);
      element(el.right);
    } else if (el.kind === 'dialogueBlock') {
      for (const child of el.children) {
        if (child.kind === 'lyrics') paint(child.range, 'lyrics');
        inline(child.content);
      }
    } else if (el.kind === 'section' || el.kind === 'synopsis' || el.kind === 'lyrics') {
      paint(el.range, el.kind);
    } else if (el.kind === 'noteBlock') {
      inline(el.notes);
    } else if (el.kind === 'action' || el.kind === 'centered') {
      inline(el.content);
    }
  };
  for (const h of highlights(script)) paint(h.range, h.kind);
  for (const el of script.elements) element(el);
  for (const b of script.boneyards) paint(b.range, 'hidden');

  const runs: ExampleRun[] = [];
  const look = (i: number): string => `${colours[i] ?? ''}|${[...(styles[i] ?? [])].sort().join()}`;
  for (let start = 0; start < example.length; ) {
    let end = start + 1;
    while (end < example.length && look(end) === look(start)) end++;
    const colour = colours[start];
    runs.push({ text: example.slice(start, end), ...(colour ? { colour } : {}), styles: [...(styles[start] ?? [])].sort() });
    start = end;
  }
  return runs;
}
