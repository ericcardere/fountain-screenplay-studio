/**
 * Builds the linter and formatter parts of package.json and of its translations from the rules
 * themselves, so settings and rules can never disagree. Run `npm run sync:manifest`
 * after adding or changing a rule; a unit test checks that the files are in sync.
 */
import { DEFAULT_CHARACTER_EXTENSIONS, DEFAULT_TIMES_OF_DAY, DEFAULT_TRANSITIONS, FORMAT_RULES, RULE_GROUPS, RULES } from '../src/core';

type Json = Record<string, unknown>;

/**
 * Replaces the entries whose key matches `generated` with `entries`, placed where
 * the first old one was (at the end if there was none), so the files keep their order.
 */
function replaceInPlace(obj: Json, generated: (key: string) => boolean, entries: Json): Json {
  const out: Json = {};
  let placed = false;
  for (const [k, v] of Object.entries(obj)) {
    if (!generated(k)) out[k] = v;
    else if (!placed) {
      Object.assign(out, entries);
      placed = true;
    }
  }
  if (!placed) Object.assign(out, entries);
  return out;
}

const SETTINGS_TEXT = {
  'config.checks.enabled': {
    en: 'Check the script for formatting problems and list them in the Problems panel.',
    fr: 'Vérifier la mise en forme du scénario et lister les problèmes dans le panneau Problèmes.',
  },
  'config.checks.rules': {
    en: 'How each check is reported: `off`, `info`, `warning` or `error`. Example: `{ "leading-whitespace": "off" }`. The list of checks is on the page of the extension.',
    fr: "Comment chaque vérification est signalée : `off` (désactivée), `info`, `warning` ou `error`. Exemple : `{ \"leading-whitespace\": \"off\" }`. La liste des vérifications est sur la page de l'extension.",
  },
  'config.checks.timesOfDay': {
    en: 'Times of day of scene headings: offered as suggestions, and copied by the fix of the check `scene-heading-time` (the time of an earlier scene). Accents and letter case do not matter. Suggestions offer those of the interface language until you change this list; then they offer your list.',
    fr: "Moments de la journée des en-têtes de scène : proposés en suggestion, et recopiés par la correction de la vérification `scene-heading-time` (le moment d'une scène précédente). Les accents et la casse n'ont pas d'importance. Les suggestions proposent ceux de la langue de l'interface tant que vous ne modifiez pas cette liste, puis votre liste.",
  },
  'config.checks.characterExtensions': {
    en: 'Character extensions accepted after a name, without parentheses (check `character-extension-unknown`). Extensions in lowercase are never checked. Suggestions offer those of the interface language until you change this list; then they offer your list.',
    fr: "Extensions acceptées après un nom de personnage, sans parenthèses (vérification `character-extension-unknown`). Les extensions en minuscules ne sont jamais vérifiées. Les suggestions proposent celles de la langue de l'interface tant que vous ne modifiez pas cette liste, puis votre liste.",
  },
  'config.checks.transitions': {
    en: 'Lines probably meant as transitions although Fountain reads them as action (check `likely-transition`).',
    fr: "Lignes sans doute voulues comme transitions bien que Fountain les lise comme de l'action (vérification `likely-transition`).",
  },
  'config.formatScript.rules': {
    en: 'What the command **Format Script** tidies: each rule `true` or `false`. Example: `{ "ellipsis": false }`. Whatever the rules, it never changes the words, their order, notes or hidden text, and it leaves out any change that would alter the pages (except the rules that say they change the print slightly).',
    fr: 'Ce que range la commande **Mettre en forme le scénario** : chaque règle `true` ou `false`. Exemple : `{ "ellipsis": false }`. Quelles que soient les règles, elle ne change jamais les mots, leur ordre, les notes ni le texte masqué, et elle laisse de côté tout changement qui modifierait les pages (sauf les règles qui disent changer un peu l’impression).',
  },
} as const;

export function syncManifest(pkg: Json, nlsEn: Json, nlsFr: Json): { pkg: Json; nlsEn: Json; nlsFr: Json } {
  const out = structuredClone(pkg) as Json;
  const contributes = out['contributes'] as Json;
  const sections = contributes['configuration'] as Json[];
  /** Puts generated settings in their section of the settings page. */
  const setProperties = (id: string, entries: Json): void => {
    const section = sections.find((s) => s['id'] === id);
    if (!section) throw new Error(`package.json has no section of settings ${id}`);
    section['properties'] = replaceInPlace(section['properties'] as Json, (k) => k.startsWith(`${id}.`), entries);
  };
  const props: Json = {};
  props['fountainScreenplayStudio.checks.enabled'] = { type: 'boolean', default: true, markdownDescription: '%config.checks.enabled%', order: 20 };
  props['fountainScreenplayStudio.checks.rules'] = {
    type: 'object',
    default: {},
    markdownDescription: '%config.checks.rules%',
    additionalProperties: false,
    properties: Object.fromEntries(
      RULES.map((r) => [
        r.id,
        { type: 'string', enum: ['off', 'info', 'warning', 'error'], default: r.defaultSeverity, markdownDescription: `%lint.rule.${r.id}%` },
      ]),
    ),
    order: 21,
  };
  const list = (key: string, values: readonly string[], order: number): Json => ({
    type: 'array',
    items: { type: 'string' },
    default: [...values],
    markdownDescription: `%config.checks.${key}%`,
    order,
  });
  props['fountainScreenplayStudio.checks.timesOfDay'] = list('timesOfDay', DEFAULT_TIMES_OF_DAY, 22);
  props['fountainScreenplayStudio.checks.characterExtensions'] = list('characterExtensions', DEFAULT_CHARACTER_EXTENSIONS, 23);
  props['fountainScreenplayStudio.checks.transitions'] = list('transitions', DEFAULT_TRANSITIONS, 24);
  setProperties('fountainScreenplayStudio.checks', props);
  const formatter: Json = {
    'fountainScreenplayStudio.formatScript.rules': {
      type: 'object',
      default: {},
      markdownDescription: '%config.formatScript.rules%',
      additionalProperties: false,
      properties: Object.fromEntries(FORMAT_RULES.map((r) => [r.id, { type: 'boolean', default: r.defaultOn, markdownDescription: `%formatter.rule.${r.id}%` }])),
      order: 28,
    },
  };
  setProperties('fountainScreenplayStudio.formatScript', formatter);

  const translate = (nls: Json, lang: 'en' | 'fr'): Json => {
    const entries: Json = {};
    for (const [k, v] of Object.entries(SETTINGS_TEXT)) entries[k] = v[lang];
    for (const r of RULES) entries[`lint.rule.${r.id}`] = plain(r.description[lang]);
    for (const r of FORMAT_RULES) entries[`formatter.rule.${r.id}`] = plain(r.description[lang]);
    return replaceInPlace(nls, (k) => k.startsWith('config.checks.') || k.startsWith('lint.rule.') || k.startsWith('config.formatScript.') || k.startsWith('formatter.rule.'), entries);
  };
  return { pkg: out, nlsEn: translate(nlsEn, 'en'), nlsFr: translate(nlsFr, 'fr') };
}

/** Puts `lines` between the markers `<!-- name:start (generated…) -->` and `<!-- name:end -->`. */
function replaceBlock(page: string, name: string, lines: readonly string[]): string {
  const start = `<!-- ${name}:start (generated by npm run sync:manifest) -->`;
  const end = `<!-- ${name}:end -->`;
  const a = page.indexOf(start);
  const b = page.indexOf(end);
  if (a < 0 || b < 0) return page;
  return page.slice(0, a) + [start, ...lines, end].join('\n') + page.slice(b + end.length);
}

/** The description of a rule, in Markdown: the marks of Fountain (`/*`, `_`) are shown as they are. */
const plain = (text: string): string => text.replace(/[*_]/g, '\\$&');
const cell = (text: string): string => plain(text).replace(/\|/g, '\\|');

/** Replaces the generated lists of checks and of the formatter's rules in the guide. */
export function syncGuide(guide: string): string {
  const severity: Record<string, string> = { error: 'Error', warning: 'Warning', info: 'Info', off: 'Off' };
  const checks: string[] = [];
  for (const group of RULE_GROUPS) {
    checks.push('', `#### ${group.title}`, '', '| Check | Default | What it detects | Quick fix |', '|---|---|---|---|');
    for (const r of group.rules) {
      checks.push(`| \`${r.id}\` | ${severity[r.defaultSeverity] ?? r.defaultSeverity} | ${cell(r.description.en)} | ${r.fixable === false ? '—' : r.obviousFix ? 'Yes (obvious)' : 'Yes'} |`);
    }
  }
  checks.push('');
  const tidies = ['', '| Rule | Default | What it tidies |', '|---|---|---|'];
  for (const r of FORMAT_RULES) tidies.push(`| \`${r.id}\` | ${r.defaultOn ? 'On' : 'Off'} | ${cell(r.description.en)} |`);
  tidies.push('');
  return replaceBlock(replaceBlock(guide, 'lint-rules', checks), 'formatter-rules', tidies);
}
