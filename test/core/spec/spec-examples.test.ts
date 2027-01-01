/**
 * Reference tests built from the examples of the Fountain 1.1 specification
 * (https://fountain.io/syntax). Example texts are quoted from the spec so the
 * parser can be checked against them; expected readings follow the spec's prose.
 */
import { describe, expect, it } from 'vitest';
import { parse } from '../../../src/core';
import { summarize } from '../helpers';

const read = (src: string): string[] => summarize(parse(src));
const issues = (src: string): string[] => parse(src).issues.map((i) => i.code);

describe('spec: scene headings', () => {
  it('forced heading after dialogue, with ellipsis and emphasis around', () => {
    const src = `Steel, in the middle of a heated phone call:

STEEL
They’re coming out of the woodwork!
(pause)
No, everybody we’ve put away!
(pause)
Point Blank Sniper?

.SNIPER SCOPE POV

From what seems like only INCHES AWAY.  _Steel’s face FILLS the *Leupold Mark 4* scope_.`;
    expect(read(src)).toEqual([
      'action: Steel, in the middle of a heated phone call:',
      'character: STEEL',
      '  dialogue: They’re coming out of the woodwork!',
      '  parenthetical: (pause)',
      '  dialogue: No, everybody we’ve put away!',
      '  parenthetical: (pause)',
      '  dialogue: Point Blank Sniper?',
      'sceneHeading: .SNIPER SCOPE POV',
      'action: From what seems like only INCHES AWAY.  <u>Steel’s face FILLS the <i>Leupold Mark 4</i> scope</u>.',
    ]);
  });

  it('a leading ellipsis does not force a heading', () => {
    expect(read(`EXT. OLYMPIA CIRCUS - NIGHT

...where the second-rate carnival is parked for the moment in an Alabama field.`)).toEqual([
      'sceneHeading: EXT. OLYMPIA CIRCUS - NIGHT',
      'action: ...where the second-rate carnival is parked for the moment in an Alabama field.',
    ]);
  });

  it('is case-insensitive', () => {
    expect(read('ext. brick’s pool - day')).toEqual(['sceneHeading: ext. brick’s pool - day']);
  });

  it.each(['INT', 'EXT', 'EST', 'INT./EXT', 'INT/EXT', 'I/E'])('accepts the prefix %s followed by a dot or a space', (prefix) => {
    expect(read(`${prefix} HOUSE - DAY`)).toEqual([`sceneHeading: ${prefix} HOUSE - DAY`]);
    expect(read(`${prefix}. HOUSE - DAY`)).toEqual([`sceneHeading: ${prefix}. HOUSE - DAY`]);
  });

  it.each([
    ['INT. HOUSE - DAY #1#', '1'],
    ['INT. HOUSE - DAY #1A#', '1A'],
    ['INT. HOUSE - DAY #1a#', '1a'],
    ['INT. HOUSE - DAY #A1#', 'A1'],
    ['INT. HOUSE - DAY #I-1-A#', 'I-1-A'],
    ['INT. HOUSE - DAY #1.#', '1.'],
    ['INT. HOUSE - DAY - FLASHBACK (1944) #110A#', '110A'],
  ])('reads the scene number in %s', (line, num) => {
    const el = parse(line).elements[0];
    expect(el?.kind).toBe('sceneHeading');
    if (el?.kind !== 'sceneHeading') return;
    expect(el.sceneNumber?.text).toBe(num);
    expect(read(line)[0]).toBe(`sceneHeading: ${line.replace(/ #.*#$/, '')} #${num}#`);
  });
});

describe('spec: action', () => {
  it('keeps every line break as intended', () => {
    expect(read(`They drink long and well from the beers.

And then there’s a long beat.
Longer than is funny.
Long enough to be depressing.

The men look at each other.`)).toEqual([
      'action: They drink long and well from the beers.',
      'action: And then there’s a long beat.⏎Longer than is funny.⏎Long enough to be depressing.',
      'action: The men look at each other.',
    ]);
  });

  it('keeps indentation in action', () => {
    expect(read(`He opens the card. A simple little number inside of which is hand written:

    Scott --
    Jacob Billups
    Palace Hotel, RM 412
    1:00 pm tomorrow

Scott exasperatedly throws down the card on the table and picks up the phone, hitting speed dial #1…`)).toEqual([
      'action: He opens the card. A simple little number inside of which is hand written:',
      'action:     Scott --⏎    Jacob Billups⏎    Palace Hotel, RM 412⏎    1:00 pm tomorrow',
      'action: Scott exasperatedly throws down the card on the table and picks up the phone, hitting speed dial #1…',
    ]);
  });
});

describe('spec: character and dialogue', () => {
  it('reads a simple cue', () => {
    expect(read('STEEL\nThe man’s a myth!')).toEqual(['character: STEEL', '  dialogue: The man’s a myth!']);
  });

  it('accepts extensions, including lowercase ones', () => {
    expect(read(`MOM (O. S.)
Luke! Come down for supper!

HANS (on the radio)
What was it you said?`)).toEqual([
      'character: MOM (O. S.)',
      '  dialogue: Luke! Come down for supper!',
      'character: HANS (on the radio)',
      '  dialogue: What was it you said?',
    ]);
  });

  it('forces a character with @', () => {
    expect(read('@McCLANE\nYippie ki-yay! I got my lower-case C back!')).toEqual([
      'character: @McCLANE',
      '  dialogue: Yippie ki-yay! I got my lower-case C back!',
    ]);
  });

  it('reads multi-line dialogue with emphasis', () => {
    expect(read('DAN\nThen let’s retire them.\n_Permanently_.')).toEqual([
      'character: DAN',
      '  dialogue: Then let’s retire them.⏎<u>Permanently</u>.',
    ]);
  });

  it('reads parentheticals', () => {
    expect(read('STEEL\n(starting the engine)\nSo much for retirement!')).toEqual([
      'character: STEEL',
      '  parenthetical: (starting the engine)',
      '  dialogue: So much for retirement!',
    ]);
  });

  it('reads dual dialogue', () => {
    expect(read('BRICK\nScrew retirement.\n\nSTEEL ^\nScrew retirement.')).toEqual([
      'dualDialogue:',
      '  character: BRICK',
      '    dialogue: Screw retirement.',
      '  character: STEEL ^',
      '    dialogue: Screw retirement.',
    ]);
  });
});

describe('spec: lyrics, transitions, centered text', () => {
  it('reads lyrics', () => {
    expect(read(`~Willy Wonka! Willy Wonka! The amazing chocolatier!
~Willy Wonka! Willy Wonka! Everybody give a cheer!`)).toEqual([
      'lyrics: Willy Wonka! Willy Wonka! The amazing chocolatier!⏎Willy Wonka! Willy Wonka! Everybody give a cheer!',
    ]);
  });

  it('reads a natural transition', () => {
    expect(read(`Jack begins to argue vociferously in Vietnamese (?), But mercifully we…

CUT TO:

EXT. BRICK’S POOL - DAY`)).toEqual([
      'action: Jack begins to argue vociferously in Vietnamese (?), But mercifully we…',
      'transition: CUT TO:',
      'sceneHeading: EXT. BRICK’S POOL - DAY',
    ]);
  });

  it('forces a transition with >', () => {
    expect(read('Brick and Steel regard one another. A job well done.\n\n>Burn to White.')).toEqual([
      'action: Brick and Steel regard one another. A job well done.',
      'transition: >Burn to White.',
    ]);
  });

  it.each(['>THE END< ', '> THE END <'])('reads centered text %j', (line) => {
    expect(read(line)).toEqual(['centered: THE END']);
  });
});

describe('spec: emphasis', () => {
  it('reads the four styles', () => {
    expect(read('*italics*\n**bold**\n***bold italics***\n_underline_')).toEqual([
      'action: <i>italics</i>⏎<b>bold</b>⏎<b><i>bold italics</i></b>⏎<u>underline</u>',
    ]);
  });

  it('nests styles', () => {
    expect(read('From what seems like only INCHES AWAY. _Steel’s face FILLS the *Leupold Mark 4* scope_.')).toEqual([
      'action: From what seems like only INCHES AWAY. <u>Steel’s face FILLS the <i>Leupold Mark 4</i> scope</u>.',
    ]);
  });

  it('honours backslash escapes', () => {
    expect(read('Steel enters the code on the keypad: **\\*9765\\***')).toEqual([
      'action: Steel enters the code on the keypad: <b>*9765*</b>',
    ]);
  });

  it('needs no space inside the markers', () => {
    expect(read('He dialed *69 and then *23, and then hung up.')).toEqual([
      'action: He dialed *69 and then *23, and then hung up.',
    ]);
    expect(read('He dialed *69 and then 23*, and then hung up.')).toEqual([
      'action: He dialed <i>69 and then 23</i>, and then hung up.',
    ]);
    expect(read('He dialed *69 and then 23\\*, and then hung up.')).toEqual([
      'action: He dialed *69 and then 23*, and then hung up.',
    ]);
  });

  it('is not carried across line breaks', () => {
    const src = 'As he rattles off the long list, Brick and Steel *share a look.\n\nThis is going to be BAD.*';
    expect(read(src)).toEqual([
      'action: As he rattles off the long list, Brick and Steel *share a look.',
      'action: This is going to be BAD.*',
    ]);
    expect(issues(src)).toEqual(['unclosed-emphasis', 'unopened-emphasis']);
  });
});

describe('spec: title page', () => {
  it('reads keys, inline values and indented values', () => {
    expect(read(`Title:
    _**BRICK & STEEL**_
    _**FULL RETIRED**_
Credit: Written by
Author: Stu Maschwitz
Source: Story by KTM
Draft date: 1/20/2012
Contact:
    Next Level Productions
    1588 Mission Dr.
    Solvang, CA 93463`)).toEqual([
      'title: Title = <u><b>BRICK & STEEL</b></u> | <u><b>FULL RETIRED</b></u>',
      'title: Credit = Written by',
      'title: Author = Stu Maschwitz',
      'title: Source = Story by KTM',
      'title: Draft date = 1/20/2012',
      'title: Contact = Next Level Productions | 1588 Mission Dr. | Solvang, CA 93463',
    ]);
  });

  it('accepts a single key', () => {
    expect(read('Draft date: 6/23/2012')).toEqual(['title: Draft date = 6/23/2012']);
  });
});

describe('spec: page breaks, line breaks, indenting', () => {
  it('reads a page break between centered lines', () => {
    expect(read(`The General Lee flies through the air. FREEZE FRAME.

NARRATOR
Shoot, to the Dukes that’s about like taking Grandma for a Sunday drive.

>**End of Act One**<

===

>**Act Two**<

The General Lee hangs in the air, right where we left it. The NARRATOR’S voice kicks in.`)).toEqual([
      'action: The General Lee flies through the air. FREEZE FRAME.',
      'character: NARRATOR',
      '  dialogue: Shoot, to the Dukes that’s about like taking Grandma for a Sunday drive.',
      'centered: <b>End of Act One</b>',
      'pageBreak',
      'centered: <b>Act Two</b>',
      'action: The General Lee hangs in the air, right where we left it. The NARRATOR’S voice kicks in.',
    ]);
  });

  it('reads an uppercase line followed by text as a character (the problem the spec shows)', () => {
    expect(read(`INT. CASINO - NIGHT

THE DEALER eyes the new player warily.

SCANNING THE AISLES…
Where is that pit boss?

No luck. He has no choice to deal the cards.`)).toEqual([
      'sceneHeading: INT. CASINO - NIGHT',
      'action: THE DEALER eyes the new player warily.',
      'character: SCANNING THE AISLES…',
      '  dialogue: Where is that pit boss?',
      'action: No luck. He has no choice to deal the cards.',
    ]);
  });

  it('fixes it with forced action', () => {
    expect(read(`INT. CASINO - NIGHT

THE DEALER eyes the new player warily.

!SCANNING THE AISLES…
Where is that pit boss?

No luck. He has no choice to deal the cards.`)).toEqual([
      'sceneHeading: INT. CASINO - NIGHT',
      'action: THE DEALER eyes the new player warily.',
      'action: !SCANNING THE AISLES…⏎Where is that pit boss?',
      'action: No luck. He has no choice to deal the cards.',
    ]);
  });

  it('ends dialogue at a blank line', () => {
    expect(read('DEALER\nTen.\nFour.\nDealer gets a seven.\n\nHit or stand sir?\n\nMONKEY\nDude, I’m a monkey.')).toEqual([
      'character: DEALER',
      '  dialogue: Ten.⏎Four.⏎Dealer gets a seven.',
      'action: Hit or stand sir?',
      'character: MONKEY',
      '  dialogue: Dude, I’m a monkey.',
    ]);
  });

  it('keeps dialogue going over a line of two spaces', () => {
    expect(read('DEALER\nTen.\nFour.\nDealer gets a seven.\n  \nHit or stand sir?\n\nMONKEY\nDude, I’m a monkey.')).toEqual([
      'character: DEALER',
      '  dialogue: Ten.⏎Four.⏎Dealer gets a seven.⏎⏎Hit or stand sir?',
      'character: MONKEY',
      '  dialogue: Dude, I’m a monkey.',
    ]);
  });

  it('ignores leading whitespace outside action', () => {
    expect(read(`            CUT TO:

INT. GARAGE - DAY

BRICK and STEEL get into Mom’s PORSCHE, Steel at the wheel.

        BRICK
This is everybody we’ve ever put away.

        STEEL
    (starting the engine)
So much for retirement!

They speed off. To destiny!`)).toEqual([
      'transition: CUT TO:',
      'sceneHeading: INT. GARAGE - DAY',
      'action: BRICK and STEEL get into Mom’s PORSCHE, Steel at the wheel.',
      'character: BRICK',
      '  dialogue: This is everybody we’ve ever put away.',
      'character: STEEL',
      '  parenthetical: (starting the engine)',
      '  dialogue: So much for retirement!',
      'action: They speed off. To destiny!',
    ]);
  });
});

describe('spec: notes and boneyard', () => {
  it('reads inline notes and a note on its own', () => {
    expect(read(`INT. TRAILER HOME - DAY

This is the home of THE BOY BAND, AKA DAN and JACK[[Or did we think of actual names for these guys?]]. They too are drinking beer.

[[It was supposed to be Vietnamese, right?]]

JACK
(in Vietnamese, subtitled)
*Did you know Brick and Steel are retired?*`)).toEqual([
      'sceneHeading: INT. TRAILER HOME - DAY',
      'action: This is the home of THE BOY BAND, AKA DAN and JACK[[Or did we think of actual names for these guys?]]. They too are drinking beer.',
      'noteBlock: [[It was supposed to be Vietnamese, right?]]',
      'character: JACK',
      '  parenthetical: (in Vietnamese, subtitled)',
      '  dialogue: <i>Did you know Brick and Steel are retired?</i>',
    ]);
  });

  it('reads a note spanning lines, with a two-space line inside', () => {
    const src =
      'His hand is an inch from the receiver.[[This section needs work.\nEither that, or I need coffee.\n  \nDefinitely coffee.]] He looks around. Phone ringing.';
    expect(read(src)).toEqual([
      'action: His hand is an inch from the receiver.[[This section needs work.\nEither that, or I need coffee.\n  \nDefinitely coffee.]] He looks around. Phone ringing.',
    ]);
    expect(issues(src)).toEqual([]);
  });

  it('ignores boneyard; a line left empty by it counts as a blank line', () => {
    const src = `COGNITO
Everyone’s coming after you mate!

As he rattles off the long list, Brick and Steel share a look.

CUT TO:
/*
INT. GARAGE - DAY

BRICK
This is everybody we’ve ever put away.

CUT TO:
*/
EXT. PALATIAL MANSION - DAY

An EXTREMELY HANDSOME MAN drinks a beer. Shirtless, unfortunately.`;
    expect(read(src)).toEqual([
      'character: COGNITO',
      '  dialogue: Everyone’s coming after you mate!',
      'action: As he rattles off the long list, Brick and Steel share a look.',
      'transition: CUT TO:',
      'sceneHeading: EXT. PALATIAL MANSION - DAY',
      'action: An EXTREMELY HANDSOME MAN drinks a beer. Shirtless, unfortunately.',
    ]);
    expect(parse(src).boneyards).toHaveLength(1);
  });
});

describe('spec: sections and synopses', () => {
  it('reads sections with depth', () => {
    expect(read('CUT TO:\n\n# This is a Section\n\nINT. PALACE HALLWAY - NIGHT')).toEqual([
      'transition: CUT TO:',
      'section(1): This is a Section',
      'sceneHeading: INT. PALACE HALLWAY - NIGHT',
    ]);
    expect(read('# Act\n\n## Sequence\n\n### Scene\n\n## Another Sequence\n\n# Another Act')).toEqual([
      'section(1): Act',
      'section(2): Sequence',
      'section(3): Scene',
      'section(2): Another Sequence',
      'section(1): Another Act',
    ]);
  });

  it('reads synopses', () => {
    expect(read(`# ACT I

= Set up the characters and the story.

EXT. BRICK’S PATIO - DAY

= This scene sets up Brick & Steel’s new life as retirees.

A gorgeous day.`)).toEqual([
      'section(1): ACT I',
      'synopsis: Set up the characters and the story.',
      'sceneHeading: EXT. BRICK’S PATIO - DAY',
      'synopsis: This scene sets up Brick & Steel’s new life as retirees.',
      'action: A gorgeous day.',
    ]);
  });
});
