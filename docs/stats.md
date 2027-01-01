# Statistics

`src/core/query/stats.ts` computes the figures (pure, tested); `src/webview/stats/` draws
the panel (`render.ts` is pure HTML, tested; `main.ts` handles the pointer, the keyboard and
sorting); `src/extension/stats/` holds the panel, which follows the active script and
updates while typing, and the status bar item (the page and the scene of the cursor, the
number of pages, the estimated length).

## How the figures are computed

| Figure | How |
|---|---|
| Pages | Body pages of the layout on the paper of the settings, the same as the preview and the PDF. The title page is not counted. |
| Estimated length | One A4 page per minute, the French convention (decided with the writer). The script is laid out on A4 for this, so the length does not depend on the paper setting. (The US rule is one Letter page per minute; a Letter page holds about 7% fewer rows, so it gives a length about 7% longer.) |
| Scene length | In eighths of a page, from the layout: rows from the heading to the next heading, as in the Final Draft export (`layout/positions.ts`, shared). |
| Words | Counted in action and dialogue (lyrics included), not in headings, character names, parentheticals or transitions. `l'eau` and `après-midi` are one word. |
| Speeches | One per character cue (each side of dual dialogue counts). |
| Speaking time | Words spoken at 150 words per minute. An estimate: actors' pace varies. |
| Characters | One per name, extensions left out (`MARC (V.O.)` is Marc) and emphasis marks too (`*ANNA (V.O.)*` is Anna). A cue such as `JOSÉ/MÉROZE` stays its own character, as written. |
| Named in the action | A speaking character's name (3 letters or more, as a whole word, any case) written in the action of a scene where they do not speak. It can be a mere mention ("she thinks of Marc"): the panel says so and lets the writer hide these. |
| Place | The first part of the heading after `INT.`/`EXT.` (`MAISON - CUISINE - JOUR` → `MAISON`). Forced headings without a prefix have none. |
| Time of day | The last part of the heading, when it is in the list of the setting **Checks: Times Of Day** (accents and case ignored); otherwise "not stated". |
| Interior / exterior | From the prefix: `INT.`, `EXT.` (and `EST.`), `INT./EXT.` (and `I/E`); none for forced headings. |
| Structure | Sections of the first two levels (`#`, `##`), each up to the next one of the same or a higher level. |

## How the panel shows them

Charts follow the data visualization method of the project's skill (form first, colour by
job, validated palettes, table twins):

- **Headline numbers** are tiles, not charts.
- **Who is in which scene**: one row per character, one column per scene (or a width
  proportional to the scene's length). The reference image the writer gave colours each
  character differently; past eight characters colours cannot be told apart (the writer's
  script has 53), and the row already says who it is. So one hue only, its shade saying how
  much the character speaks in the scene: an ordered ramp of four steps (named in the action,
  1–2 speeches, 3–5, 6 or more), with a legend. Below, the scene lengths on the same axis.
  Hovering shows the scene and the character's figures; a click opens the scene; the arrow
  keys move through the map and Enter opens the scene. Its table twin is "All scenes".
- **Characters, places, structure**: tables with a thin bar in one hue, sortable characters.
- **Interior / exterior**: a thin segmented bar beside its figures; four fixed colours, one
  per category, always the same.
- **Time of day**: ranked bars in one hue, "not stated" in grey.

Colours were checked with the skill's validator (`validate_palette.js`), against VS Code's
default backgrounds (`#ffffff` light, `#1f1f1f` dark):

- presence ramp, light `#86b6ef #3987e5 #1c5cab #0d366b`, dark `#184f95 #2a78d6 #6da7ec #b7d3f6`:
  all checks pass (`--ordinal`);
- interior/exterior, light `#2a78d6 #eb6834 #1baf7a #eda100`, dark `#3987e5 #d95926 #199e70 #c98500`:
  all checks pass; two light colours are below 3:1 contrast, so each part is listed with its
  name and figures beside the bar.

Text always uses the theme's colours. The page has a strict Content Security Policy (no
inline styles: sizes are SVG attributes, colours CSS classes) and no network access.
