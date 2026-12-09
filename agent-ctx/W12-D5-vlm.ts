/* W12-D5: VLM comparison harness. Compares our screenshots vs vanilla Mindustry refs.
 * Usage: bun agent-ctx/W12-D5-vlm.ts <jobName> [moreJobs...] | all | list
 * Results saved to agent-ctx/W12-D5-vlm/<job>.md and echoed to stdout. */
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

const CTX = '/home/z/my-project/agent-ctx';
const OUT = `${CTX}/W12-D5-vlm`;

const COMPARE_PROMPT = `You are comparing two screenshots of the SAME screen surface of the game Mindustry.
IMAGE 1 = the ORIGINAL/VANILLA game (ground truth). IMAGE 2 = our re-implementation port.
List EVERY visual difference you can find, precisely and concisely. For each difference give:
- WHERE (element name + approximate location)
- WHAT (exact visual difference: text weight/thickness/outline, font size, text color, icon presence/position/size, line shapes (straight vs elbow vs curve), colors (give approximate hex), element sizes, spacing/margins, alignment, background tints, shadows)
Order by importance (layout-breaking first, then text, then icons, then colors, then minor).
Also state what is IDENTICAL/very close (briefly). If the two images show different UI states or different content (not comparable), say so FIRST.
Do NOT invent differences you cannot actually see. Number every difference.`;

const DESCRIBE_PROMPT = `Describe this Mindustry screenshot precisely for cataloging purposes:
1) Which screen/surface is it (main menu, settings dialog, tech tree, planet/campaign select, in-game on a map, etc.)?
2) Resolution/letterboxing, general layout blocks and their positions.
3) All visible text strings (exact wording) and their colors.
4) Key UI elements: buttons, icons, sliders, checkboxes, panels, lines/connectors, minimap, HUD widgets.
5) For in-game: terrain colors/materials, unit types, buildings.`;

interface Job { label: string; images: string[]; prompt: string }

const P = (f: string) => `${CTX}/${f}`;

const SPEC_VERIFY_PRE = `You are auditing a screenshot of OUR Mindustry re-implementation against the ORIGINAL vanilla Mindustry v159.7 spec facts below (derived from the Java source code — these are ground truth). The image(s) show OUR port.
For EACH spec fact: check it against the image and verdict MATCH / MISMATCH / NOT-VISIBLE, quoting what you actually see (approximate measurements in px are welcome; the canvas is 1280 wide). Be strict but only report what you can actually see. End with a numbered list of all MISMATCH facts (the defects).`;

const JOBS: Record<string, Job> = {
  // ---- Phase 1: identify vanilla refs ----
  'ref-menu': { label: 'VANILLA REF evidence-orig-menu.png', images: [P('evidence-orig-menu.png')], prompt: DESCRIBE_PROMPT },
  'ref-ingame': { label: 'VANILLA REF evidence-orig-ingame.png', images: [P('evidence-orig-ingame.png')], prompt: DESCRIBE_PROMPT },
  'ref-orig2': { label: 'VANILLA REF orig-ref-2.jpg', images: [P('orig-ref-2.jpg')], prompt: DESCRIBE_PROMPT },
  'ref-orig4': { label: 'VANILLA REF orig-ref-4.jpg', images: [P('orig-ref-4.jpg')], prompt: DESCRIBE_PROMPT },
  'ref-a7r1': { label: 'VANILLA REF W12-A7-ref1.jpg', images: [P('W12-A7-ref1.jpg')], prompt: DESCRIBE_PROMPT },
  'ref-a7r2': { label: 'VANILLA REF W12-A7-ref2.jpg', images: [P('W12-A7-ref2.jpg')], prompt: DESCRIBE_PROMPT },
  'ref-a7r3': { label: 'VANILLA REF W12-A7-ref3.jpg', images: [P('W12-A7-ref3.jpg')], prompt: DESCRIBE_PROMPT },
  'ref-71a': { label: 'UNKNOWN REF ref-71a.png', images: [P('ref-71a.png')], prompt: DESCRIBE_PROMPT },
  'ref-b88': { label: 'UNKNOWN REF ref-b88.png', images: [P('ref-b88.png')], prompt: DESCRIBE_PROMPT },
  'ref-full': { label: 'UNKNOWN REF ref-full.png', images: [P('ref-full.png')], prompt: DESCRIBE_PROMPT },

  // ---- Phase 2a: pairwise diffs (vanilla ref vs ours) ----
  'cmp-menu': { label: 'MENU diff: vanilla vs orch-verify-menu2', images: [P('evidence-orig-menu.png'), P('W12-orch-verify-menu2.png')], prompt: COMPARE_PROMPT },
  'cmp-menu-d1c': { label: 'MENU diff: vanilla vs D1c-01', images: [P('evidence-orig-menu.png'), P('W12-D1c-01-menu.png')], prompt: COMPARE_PROMPT },
  'cmp-ingame-hud': { label: 'IN-GAME HUD diff: vanilla (sandy map) vs ours GZ initial', images: [P('evidence-orig-ingame.png'), P('W12-D1c-14-gz-ingame-a.png')], prompt: COMPARE_PROMPT + '\nNOTE: the two images are DIFFERENT MAPS (vanilla: sandy/water map; ours: snow map "Ground Zero" at round start). Compare ONLY the HUD/UI chrome (wave pane, resource bar, minimap, build menu, buttons, fonts), NOT the terrain content.' },
  'cmp-gz-hud': { label: 'GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial', images: [P('W12-A7-ref1.jpg'), P('W12-D1c-14-gz-ingame-a.png')], prompt: COMPARE_PROMPT + '\nNOTE: vanilla image is mid-game (wave 10, base built); ours is round-start (objectives text, no base). Compare ONLY HUD/UI chrome (wave pane layout+fonts, objective text block, minimap frame, build menu, cursor), NOT base/terrain content.' },
  'cmp-gz-terrain': { label: 'GZ TERRAIN diff: vanilla snow map vs ours GZ zoomout', images: [P('W12-A7-ref1.jpg'), P('W12-D1b-10-gz-zoomout.png')], prompt: COMPARE_PROMPT + '\nNOTE: vanilla is mid-game wave 10 with a base; ours is empty round-start. Compare TERRAIN rendering: snow/ice tile colors+textures, wall rendering (stone walls, trees), black void/unexplored border, fog edges, water — not the buildings.' },
  'cmp-hud-zoom': { label: 'GZ HUD closeup: vanilla vs ours 3x crop', images: [P('W12-A7-ref1.jpg'), P('W12-D1b-19-gz-hud-topleft-crop.png')], prompt: COMPARE_PROMPT + '\nNOTE: IMAGE 2 is a ~3x ZOOMED CROP of only the top-left HUD area of our port. Compare the wave-status pane in detail: hex icon shape+color, side bars, text strings, font weight/outline/shadow, sizes, spacing, the play/skip button.' },

  // ---- Phase 2b: spec-verify (no vanilla screenshot ref exists) ----
  'verify-settings': {
    label: 'SETTINGS spec-verify (D1c-02 + D1-02a)',
    images: [P('W12-D1c-02-settings.png'), P('W12-D1-02a-settings-categories.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (SettingsMenuDialog.java v159.7):
1. Settings main menu rows: each button 300x60, icon size 32, one per row, left-aligned list inside a bordered pane; rows: Game, Graphics, Sound, Language, Controls, Game Data (order + icons).
2. Dialog title "Settings" centered, with a horizontal ACCENT-COLORED (#ffd37f) divider bar ~3px high directly under the title, full dialog width.
3. Back button bottom-left ~210x64 with a left-arrow icon.
4. Check rows: dark panel bg (#1a1a1a tint), checkbox image 32x32 at left, title in PLAIN font (no outline/border), white, NO bold; row height ~45px.
5. Slider rows: slider track full width with a band behind, title left + value right in OUTLINED font; slider thumb visible.
6. Scrollbar on the right side of the settings pane.
7. Overall text: NOT overly bold, subtle dark drop-shadow only (no heavy black outline on body text).
Also list any OTHER visual defect you notice (misalignment, clipping, wrong colors, spacing).`,
  },
  'verify-techtree': {
    label: 'TECHTREE spec-verify (D1-05b zoomed + D1-06a wide)',
    images: [P('W12-D1-05b-techtree-serpulo-zoomed.png'), P('W12-D1-06a-techtree-wide.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (ResearchDialog.java v159.7):
1. Connection lines between nodes are ELBOW-SHAPED: one HORIZONTAL segment then one VERTICAL segment (never a long diagonal, never S-curves).
2. Line stroke ~4px thick; UNLOCKED lines colored #ffd37f (orange-yellow), LOCKED lines #454545 (dark gray), locked lines drawn UNDER unlocked lines.
3. Nodes are square buttons ~60px, block icon ~32px inside; locked nodes show a lock icon and gray out; unlocked node button has a lighter "over" frame.
4. Top bar: planet root icon (32) + planet name in accent color.
5. Bottom-right: "Database" button ~210x64.
6. Hovering a node shows an info panel: bg pane, item requirement rows (item icon 24 + name + "x / y" amounts).
7. Zoom/pan view fills the dialog; scroll bars NONE (pan by drag).
NOTE: image 1 is zoomed-in Serpulo tech tree; image 2 is zoomed-out wide view. These screenshots were taken BEFORE a known line-shape fix — expect diagonals in the lines; describe their exact shape and report it as MISMATCH for fact 1, plus any OTHER defects (node sizes, icon scaling, colors, text).`,
  },
  'verify-planets': {
    label: 'PLANET VIEW spec-verify (D1c-07 serpulo + D1c-11 erekir)',
    images: [P('W12-D1c-07-planet-serpulo-initial.png'), P('W12-D1c-11-planet-erekir-initial.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (PlanetDialog/PlanetRenderer/Planets.java v159.7):
1. The planet renders as a real 3D sphere with lighting (day/night terminator), Serpulo has a purple-blue atmosphere rim (#3c1b8f), Erekir an orange rim (#f07218).
2. Hex-grid sector outlines over the planet surface: thin lines, ACCENT color #ffd37f, subtle; selected sector highlighted with a brighter ring.
3. Sector icons/blips on the surface (small icons, ~16 world units); unlocked playable sectors should show their content icon; locked show a lock.
4. UI: top-center label "Select a sector" (or similar) in outlined accent font; top-left planet-switch buttons (~200x40); bottom bar: Back button, selected-sector info panel (name in accent, threat, resources, Launch button) and Tech Tree button.
5. Background = dark space (skybox), no visible artifacts.
6. Planet should be centered and reasonably sized (not tiny, not filling entire screen at default zoom 1).
7. Serpulo has faint cloud layer; Erekir has no clouds.
Report every visual defect: wrong colors, flat/2D-looking sphere, missing atmosphere, wrong grid, missing buttons/labels, layout issues.`,
  },

  // ---- Phase 3: crop reads (zoomed crops for precise identification) ----
  'read-version-ours': { label: 'OUR menu version text 3x', images: [P('W12-D5-vlm/crops/menu-version-3x.png')], prompt: 'This is a 3x zoomed crop from a Mindustry main menu, area just below the logo. Read the EXACT text visible, its color (approx hex), and describe outline/shadow/weight. If there is no text, describe what IS visible.' },
  'read-version-vanilla': { label: 'VANILLA menu version text 3x', images: [P('W12-D5-vlm/crops/vanilla-version-3x.png')], prompt: 'This is a 3x zoomed crop from the VANILLA Mindustry main menu, area just below the logo. Read the EXACT text visible, its color (approx hex), and describe outline/shadow/weight. If there is no text, describe what IS visible.' },
  'read-buildbar': { label: 'OUR GZ build bar bottom row 3x', images: [P('W12-D5-vlm/crops/gz-buildbar-bottom-3x.png')], prompt: 'This is a 3x zoomed crop of the bottom of our Mindustry build bar (in-game, Ground Zero campaign, round start, NO research unlocked). List EVERY button/icon visible: position, what icon glyph it is (menu hamburger, up/down chevron, clipboard/paste, pause bars, play triangle, tree/tech-tree, book, map, etc). Count them. Note the panel background color and borders.' },
  'read-topleft-hud': { label: 'OUR GZ top-left HUD 2x', images: [P('W12-D5-vlm/crops/gz-topleft-2x.png')], prompt: 'This is a 2x zoomed crop of the top-left HUD of our Mindustry port (Ground Zero, round start). Describe precisely: 1) the pane shape (corners: rounded? square? chamfered/cut?), background color, border. 2) the hexagonal icon: its color, and what sprite is inside it. 3) ALL text lines with exact strings and colors. 4) any bars/chevrons to the sides of the hexagon, their colors. 5) any play/skip button.' },
  'read-planet-toplabel': { label: 'OUR planet view top strip 3x', images: [P('W12-D5-vlm/crops/planet-toplabel-3x.png')], prompt: 'This is a 3x zoomed crop of the top-center strip of our Mindustry planet-select screen. Is there ANY text/label visible (e.g. "Select a sector to launch to")? If yes read it exactly + color. If no, say clearly NO LABEL.' },
  'read-planet-sphere': { label: 'OUR planet sphere 2x', images: [P('W12-D5-vlm/crops/planet-sphere-2x.png')], prompt: 'This is a 2x zoomed crop of the planet on our Mindustry planet-select screen (Serpulo). Describe: 1) any hexagonal sector GRID LINES over the surface (thin orange/yellow lines)? 2) any sector ICONS/blips on the surface (content icons, lock icons, warning icons)? How many and where? 3) the selected sector marker (ring/outline shape and color). 4) atmosphere rim color at the edge. 5) any visual artifacts.' },
  'read-settings-full': { label: 'OUR settings dialog 2x', images: [P('W12-D5-vlm/crops/settings-full-2x.png')], prompt: 'This is a 2x zoomed crop of our Mindustry settings dialog (main settings menu list). List: 1) EVERY row with its label text and icon glyph, in order. 2) the title text + any colored divider bar under it (color, width, where). 3) the Back button position (bottom-left / bottom-center) and its icon. 4) pane background color, border. 5) any layout defects (gaps, misalignment, clipping, extra/missing elements).' },
  'read-techtree-lines': { label: 'OUR techtree lines 2x (pre-fix shot)', images: [P('W12-D5-vlm/crops/techtree-lines-2x.png')], prompt: 'This is a 2x zoomed crop of our Mindustry tech tree (Serpulo, zoomed). Describe the CONNECTION LINES between nodes precisely: exact shape of each line (straight diagonal / horizontal-then-vertical elbow / vertical-then-horizontal / curve), their colors (approx hex) per line, and thickness. Also note node button frame colors (which nodes have reddish frames vs gray vs yellow) and what the red frames correspond to (locked? unaffordable?).' },
  'read-techtree06a-top': { label: 'OUR 06a screenshot top strip 2x (what screen?)', images: [P('W12-D5-vlm/crops/techtree06a-top-2x.png')], prompt: 'This is a 2x zoomed crop of the TOP portion of a screenshot from our Mindustry port (labeled "techtree wide" but possibly another screen). What screen is this? Read ALL text visible exactly. Note any duplicated/ghosted/garbled text rendering.' },
  'read-gz-minimap': { label: 'OUR GZ minimap 2x', images: [P('W12-D5-vlm/crops/gz-minimap-2x.png')], prompt: 'This is a 2x zoomed crop of the top-right minimap of our Mindustry port (Ground Zero map, 256x256 snow map, round start, no fog of war). Describe: 1) the minimap frame/border (color, thickness, shape). 2) what is rendered INSIDE: how much is black/empty vs terrain? 3) any markers (dots, icons). Vanilla Mindustry with no fog renders the WHOLE map terrain in the minimap (a large white/snow landmass on dark background).' },
  'read-minimap-d1c': { label: 'OUR GZ minimap D1c-14 corner 2x', images: [P('W12-D5-vlm/crops/gz-minimap14-2x.png')], prompt: 'This is a 2x zoomed crop of the top-right corner (minimap area) of our Mindustry port, Ground Zero map (256x256, mostly snow floors + dark stone walls, NO fog of war). Describe exactly what the minimap shows: frame/border, how much of the interior is pure black vs terrain-colored, any content blobs/markers.' },
  'read-minimap-d1b': { label: 'OUR GZ minimap D1b-20 crop', images: [P('W12-D1b-20-gz-minimap-crop.png')], prompt: 'This is a zoomed crop of the minimap area of our Mindustry port, Ground Zero (256x256 snow map with dark stone walls, no fog). Describe exactly what is shown: is this the small corner minimap or an enlarged view? How much is black vs terrain? Any markers?' },
  'read-firstrun-cards': { label: 'OUR first-run campaign cards 2x (D1c-03)', images: [P('W12-D5-vlm/crops/firstrun-cards-2x.png')], prompt: 'This is a 2x zoomed crop of our Mindustry "Select Starting Campaign" first-run dialog (two planet cards). Read ALL text exactly (header, card titles, any buttons). Check specifically: do the large card title texts ("Serpulo", "Erekir") render CLEANLY, or do they show ghosting/double-strike/smeared glyphs? Describe text quality in detail.' },
  'read-planet-toplabel2': { label: 'OUR planet top strip v2 3x', images: [P('W12-D5-vlm/crops/planet-toplabel2-3x.png')], prompt: 'This is a 3x zoomed crop of the very top-center strip (y 0-110) of our Mindustry planet-select screen. Is there ANY text/label visible? If yes read it exactly + color. If no, say clearly NO LABEL. Also note any UI elements (buttons, borders).' },
};

function mime(f: string) {
  return f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
}

async function runJob(zai: Awaited<ReturnType<typeof ZAI.create>>, name: string) {
  const job = JOBS[name];
  if (!job) { console.log(`!! unknown job ${name}`); return; }
  const outFile = `${OUT}/${name}.md`;
  if (existsSync(outFile)) { console.log(`== ${name} (cached) ==\n` + readFileSync(outFile, 'utf8')); return; }
  const content: VisionMessage['content'] = [{ type: 'text', text: job.prompt }];
  for (const img of job.images) {
    const b64 = readFileSync(img).toString('base64');
    content.push({ type: 'image_url', image_url: { url: `data:${mime(img)};base64,${b64}` } });
  }
  const response = await zai.chat.completions.createVision({
    model: 'glm-4.6v',
    messages: [{ role: 'user', content }],
    thinking: { type: 'disabled' },
  });
  const text = response.choices?.[0]?.message?.content ?? JSON.stringify(response).slice(0, 500);
  const md = `# ${name} — ${job.label}\nImages: ${job.images.map(i => i.replace(CTX + '/', '')).join(' + ')}\n\n${text}\n`;
  writeFileSync(outFile, md);
  console.log(`== ${name} ==\n${text}\n`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const names = args.length === 0 || args[0] === 'all' ? Object.keys(JOBS) : args;
  if (args[0] === 'list') { console.log(Object.keys(JOBS).join('\n')); return; }
  const zai = await ZAI.create();
  for (const n of names) {
    try { await runJob(zai, n); }
    catch (e) { console.log(`!! job ${n} FAILED: ${e}`); }
  }
}

main();
