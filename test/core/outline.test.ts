import { describe, expect, it } from 'vitest';
import { foldingRegions, outline, parse, type OutlineNode } from '../../src/core';

function tree(nodes: readonly OutlineNode[], indent = ''): string[] {
  return nodes.flatMap((n) => [
    `${indent}${n.kind === 'section' ? '#'.repeat(n.depth) + ' ' : ''}${n.title}` +
      ` [${n.range.start.line}-${n.range.end.line}]` +
      (n.sceneNumber ? ` #${n.sceneNumber}` : '') +
      (n.synopsis ? ` = ${n.synopsis}` : ''),
    ...tree(n.children, indent + '  '),
  ]);
}

const SRC = `Title: Test

INT. PROLOGUE - NIGHT

Before any section.

# Act One

= The setup.

## Morning

EXT. STREET - DAY #1#

= Bob arrives.

Bob walks.

INT. CAFÉ [[a note]] - DAY #2#

BOB
Coffee.

## Evening

INT. HOUSE - NIGHT

# Act Two

### Deep section

EXT. ROOF - NIGHT

The end.`;

describe('outline', () => {
  it('nests scenes in sections, sections by depth', () => {
    const o = outline(parse(SRC));
    expect(o.titlePage?.start.line).toBe(0);
    expect(tree(o.nodes)).toEqual([
      'INT. PROLOGUE - NIGHT [2-4]',
      '# Act One [6-25] = The setup.',
      '  ## Morning [10-21]',
      '    EXT. STREET - DAY [12-16] #1 = Bob arrives.',
      '    INT. CAFÉ - DAY [18-21] #2',
      '  ## Evening [23-25]',
      '    INT. HOUSE - NIGHT [25-25]',
      '# Act Two [27-33]',
      '  ### Deep section [29-33]',
      '    EXT. ROOF - NIGHT [31-33]',
    ]);
  });

  it('records the synopsis of a section', () => {
    const act = outline(parse(SRC)).nodes[1];
    expect(act?.synopsis).toBe('The setup.');
  });

  it('handles a script without sections or scenes', () => {
    expect(outline(parse('Just action.')).nodes).toEqual([]);
  });
});

describe('folding', () => {
  it('folds the title page, sections, scenes, boneyard and note blocks', () => {
    const src = `Title: A
Author: B

# Act

INT. A - DAY

x

/* hidden
lines */

[[a note
on two lines]]

INT. B - DAY`;
    expect(foldingRegions(parse(src)).map((r) => `${r.kind} ${r.startLine}-${r.endLine}`)).toEqual([
      'region 0-1',
      'region 3-15',
      'region 5-13',
      'comment 9-10',
      'comment 12-13',
    ]);
  });
});
