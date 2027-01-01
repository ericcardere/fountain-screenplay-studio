import type { Element, Inline, Note } from '../../ast';
import { fontMarkerValue, parseFontSpec, titleFont } from '../../fonts';
import type { LintRule } from '../types';

const TITLE_REFERENCE = /^(?:title|titre)$/i;

function notesIn(nodes: readonly Inline[], out: Note[]): Note[] {
  for (const n of nodes) {
    if (n.kind === 'note') out.push(n);
    else if (n.kind === 'emphasis') notesIn(n.children, out);
  }
  return out;
}

/** The notes of an element, with whether a font marker there is used (a centred line). */
function elementNotes(el: Element): { notes: Note[]; centered: boolean }[] {
  switch (el.kind) {
    case 'noteBlock':
      return [{ notes: [...el.notes], centered: false }];
    case 'dialogueBlock':
      return [{ notes: el.children.flatMap((c) => notesIn(c.content, [])), centered: false }];
    case 'dualDialogue':
      return [el.left, el.right].map((b) => ({ notes: b.children.flatMap((c) => notesIn(c.content, [])), centered: false }));
    case 'section':
    case 'pageBreak':
      return [];
    default:
      return 'content' in el ? [{ notes: notesIn(el.content, []), centered: el.kind === 'centered' }] : [];
  }
}

export const fontMarker: LintRule = {
  id: 'font-marker',
  defaultSeverity: 'warning',
  fixable: false,
  description: {
    en: 'A font marker ([[font: …]] or Title Font) that is not used: outside a centred line, unreadable, or naming the title font when there is none.',
    fr: "Marqueur de police ([[police: …]] ou Police du titre) qui ne sert pas : hors d'une ligne centrée, illisible, ou renvoyant à la police du titre alors qu'il n'y en a pas.",
  },
  texts: {
    notCentered: {
      en: 'A font marker applies only to a centred line (> … <): it is ignored here.',
      fr: "Un marqueur de police ne s'applique qu'à une ligne centrée (> … <) : il est ignoré ici.",
    },
    unreadable: {
      en: 'Cannot read the font "{value}": write the family, then a size from 6 to 200 points, then bold or italic if needed ("Arial 72 bold").',
      fr: 'Police « {value} » illisible : écrivez la famille, puis une taille de 6 à 200 points, puis bold ou italic au besoin (« Arial 72 bold »).',
    },
    noTitleFont: {
      en: '"{value}" means the font of the title page, and it has none: add a "Title Font: …" field to the title page.',
      fr: "« {value} » désigne la police de la page de titre, qui n'en a pas : ajoutez un champ « Title Font: … » à la page de titre.",
    },
  },
  check(ctx, report) {
    const entry = ctx.script.titlePage?.entries.find((e) => e.knownKey === 'titleFont');
    const titleValue = entry?.values.map((v) => v.map((n) => (n.kind === 'text' ? n.value : '')).join('')).join(' ').trim() ?? '';
    // An empty field is title-page-empty-key's.
    if (entry && titleValue && !titleFont(ctx.script)) report({ range: entry.range, message: 'unreadable', data: { value: titleValue } });
    const groups = [...(ctx.script.titlePage?.entries.map((e) => ({ notes: e.values.flatMap((v) => notesIn(v, [])), centered: false })) ?? []), ...ctx.script.elements.flatMap(elementNotes)];
    for (const { notes, centered } of groups) {
      for (const note of notes) {
        const value = fontMarkerValue(note.text);
        if (value === null) continue;
        if (!centered) report({ range: note.range, message: 'notCentered' });
        else if (TITLE_REFERENCE.test(value.trim())) {
          if (!entry) report({ range: note.range, message: 'noTitleFont', data: { value: value.trim() } });
        } else if (!parseFontSpec(value)) report({ range: note.range, message: 'unreadable', data: { value } });
      }
    }
  },
};
