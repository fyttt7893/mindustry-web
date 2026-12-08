/* W12-D5c: VLM diff catalog harness (3rd successor of W12-D5-vlm.ts / D5b).
 * Newest inputs = W12-D1e-* (18:03-18:09, post batch-4+5 incl. A6e planets)
 * + W12-A6e-09 attack-sector + D5b-proven vanilla crops. Results ->
 * agent-ctx/W12-D5c-vlm/<job>.md. Cached files are NOT re-run.
 * Usage: bun agent-ctx/W12-D5c-vlm.ts <job> [more...] | all | list */
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

const CTX = '/home/z/my-project/agent-ctx';
const OUT = `${CTX}/W12-D5c-vlm`;

const COMPARE_PROMPT = `These are two screenshots of the same screen in Mindustry.
IMAGE 1 = the ORIGINAL/VANILLA game (ground truth). IMAGE 2 = our re-implementation port.
List every visual difference: text weight, outlines, icon positions, line shapes, colors, element sizes, spacing. Be specific and concise.
For each difference give: WHERE (element + approximate location), WHAT (exact visual difference: text weight/thickness/outline, font size, text color, icon presence/position/size, line shapes (straight vs elbow vs curve), approximate hex colors, element sizes, spacing/margins, alignment, background tints, shadows).
Order by importance (layout-breaking first, then text, then icons, then colors, then minor).
Also state briefly what is IDENTICAL/very close. If the two images show different UI states or different content (not comparable), say so FIRST.
Do NOT invent differences you cannot actually see. Number every difference.`;

const SPEC_VERIFY_PRE = `You are auditing screenshots of OUR Mindustry re-implementation against the ORIGINAL vanilla Mindustry v159.7 spec facts below (derived from the Java source code — these are ground truth). The image(s) show OUR port.
For EACH spec fact: check it against the image and verdict MATCH / MISMATCH / NOT-VISIBLE, quoting what you actually see (approximate measurements in px are welcome; canvas is 1280 wide unless stated). Be strict but only report what you can actually see. End with a numbered list of all MISMATCH facts (the defects).`;

const P = (f: string) => `${CTX}/${f}`;

const JOBS: Record<string, { label: string; images: string[]; prompt: string }> = {
  // ---- (a) menu vs vanilla (RELATIVE geometry only — A2c safe-inset warning) ----
  'cmp-menu-d1e': {
    label: 'MENU diff: vanilla vs D1e-01 (newest, post batch-4+5)',
    images: [P('evidence-orig-menu.png'), P('W12-D1e-01-menu.png')],
    prompt: COMPARE_PROMPT + `
KNOWN NON-ISSUES — do NOT report these as differences:
- IMAGE 1 is pillarboxed (4:3-ish viewport in a 1280x800 capture, black bars, uniform +50/+152px safe-inset offsets). IGNORE letterboxing and ALL absolute positions/sizes (logo position, menu block position, banner position) — compare only RELATIVE geometry (icon-to-text gap relative to row height, row height vs row width, panel width vs its content, button proportions).
- Version line: vanilla ref is a CUSTOM source build ("custom build", orange #fc8140aa, build==-1). Ours is the official release ("release build 159.7 (c9686eb5)", white #ffffffba). Different string+color is CORRECT — do not report the string itself, only RENDERING (weight/outline/legibility/centering).
- Background map content differs (different map/planet) — ignore palette differences caused by that.
Compare: menu button rows (labels, icon glyphs, icon-to-text spacing, row proportions), the dark panel behind the menu column (opacity, width RELATIVE to content), logo artwork proportions, Discord banner, version line rendering, any stray UI elements present in one but not the other.`,
  },

  // ---- (b) GZ in-game vs W12-A7-ref1 (best vanilla GZ-style ref) ----
  'cmp-gz-hud-d1e': {
    label: 'GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial (D1e-12, newest)',
    images: [P('W12-A7-ref1.jpg'), P('W12-D1e-12-gz-initial-cam.png')],
    prompt: COMPARE_PROMPT + `
NOTE: vanilla image is mid-game (wave 10, Frozen Forest, base built); ours is round-start Ground Zero (tutorial objectives text, no base, waveTimer=false so no countdown). This state difference is EXPECTED — do NOT report: objective text instead of "Wave N", empty resource bar, sparse build menu, missing base buildings. Compare ONLY the persistent HUD CHROME: wave-pane shape (corners, background, border), the hexagonal status icon (fill color, outline, sprite inside), side bars next to the hex (chevrons: which colors, which side), text font weight/outline/shadow/size, minimap frame size/position/border, build-bar container layout (block grid area, category column position/orientation), bottom icon row (clipboard/database/tree/map), pause/menu buttons, any stray elements (e.g. a compass "N" badge). Also cursor shape if visible.`,
  },
  'cmp-gz-terrain-d1e': {
    label: 'GZ TERRAIN diff: vanilla snow map vs ours initial cam (D1e-12, newest)',
    images: [P('W12-A7-ref1.jpg'), P('W12-D1e-12-gz-initial-cam.png')],
    prompt: COMPARE_PROMPT + `
NOTE: vanilla is mid-game wave 10 with a base; ours is round-start near the core. Compare TERRAIN RENDERING ONLY: snow/ice floor colors + per-tile texture (subtle dither/grid pattern vs flat), wall rendering (contiguous textured wall MASSES with blended edges vs discrete rounded boulders), tree sprites (snow-pines), ore rendering (tile-aligned ore markings vs organic clusters), edges/blending between floor types, black void/fog border behavior (hard edge vs wide gradient), shadows under props. Ignore buildings/HUD/units.`,
  },
  'cmp-buildbar-d1e': {
    label: 'BUILD BAR detail diff: vanilla crop vs our D1e-12 crop (2x)',
    images: [P('W12-D5b-vlm/crops/vanilla-buildbar-2x.png'), P('W12-D5c-vlm/crops/d1e12-buildbar-2x.png')],
    prompt: COMPARE_PROMPT + `
Both are 2x-scaled crops of the bottom-right build menu container. IMAGE 1 = vanilla (custom game, 2 bottom icons only — clipboard, database; campaign adds tree+map legitimately). IMAGE 2 = ours (campaign round-start, 4 icons legitimate; block grid mostly empty is EXPECTED). Compare: pane darkness/opacity (vanilla near-black vs ours?), thin border framing, category button column (how many buttons, layout, highlight border), block-grid slot rendering (any cell outlines?), the faint diagonal resize-handle line in the lower-right (present in vanilla — in ours?), icon glyph style/weight, spacing.`,
  },
  'cmp-topleft-d1e': {
    label: 'TOP-LEFT wave pane diff: vanilla ref1 crop (2x) vs our D1e-12 crop (3x)',
    images: [P('W12-D5b-vlm/crops/ref1-topleft-2x.png'), P('W12-D5c-vlm/crops/d1e12-topleft-3x.png')],
    prompt: COMPARE_PROMPT + `
Both are zoomed crops of the top-left wave/status pane. IMAGE 1 = vanilla mid-game (2x, "Wave 10" text, play/skip button at right). IMAGE 2 = ours round-start campaign (3x, tutorial objectives text instead of wave text — EXPECTED, do not report text CONTENT). Compare: pane background color/texture, corner shape (chamfered bottom-right), border, the hexagonal status icon (fill color approx hex, outline color, filled vs outline, sprite drawn inside), chevron/side-bar shapes adjacent to the hex (left/right, colors), text rendering (hard black outline vs soft shadow, weight, size), play/skip button presence, any red angular frame/border around the hex area.`,
  },
  'read-d1e-minimap': {
    label: 'OUR GZ minimap 3x (crop of D1e-12) — full-map check',
    images: [P('W12-D5c-vlm/crops/d1e12-minimap-3x.png')],
    prompt: `This is a 3x zoomed crop (480x480) of the top-right corner minimap of our Mindustry port (Ground Zero: 256x256 snow map, floors ~57% snow / 25% basalt / 17% ice, dark stone walls ~85% of tiles, NO fog of war, round start). Describe exactly: 1) the minimap frame (border color/thickness, pane background, total size at 1x). 2) what fraction of the minimap interior is pure BLACK vs terrain-colored. 3) the shape and position of any terrain that IS rendered (circular blob? rectangle? where?). 4) any markers/dots/icons. VANILLA GROUND TRUTH: the vanilla corner minimap renders the ENTIRE map texture (all 256x256 tiles, no fog culling) scaled into ~140px — a full square of snow-colored terrain with dark wall speckles filling the whole frame. State clearly whether ours matches that or not, and what looks wrong.`,
  },
  'read-d1e-version': {
    label: 'OUR menu version text 3x (crop of D1e-01)',
    images: [P('W12-D5c-vlm/crops/d1e01-version-3x.png')],
    prompt: `This is a 3x zoomed crop from our Mindustry main menu (post-outline-font-fix build), the region just below the centered logo where the version line renders. 1) Is any text visible? If yes read the EXACT text character by character (expected: "release build 159.7 (c9686eb5)"). 2) Give its color (approx hex). 3) Describe outline/shadow/weight: crisp, overly bold, double-struck, or ghosted? 4) Is it horizontally centered in the crop? If NO text is visible, say so plainly.`,
  },

  // ---- (c) techtree wide vs D3 S4 spec ----
  'verify-techtree-d1e': {
    label: 'TECHTREE spec-verify (D1e-08 wide + D1e-09 zoomed, post-F3/elbow)',
    images: [P('W12-D1e-08-techtree-serpulo-wide.png'), P('W12-D1e-09-techtree-serpulo-zoomed.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (ResearchDialog.java v159.7):
1. Connection lines are ELBOW-shaped: HORIZONTAL segment first (from parent at the PARENT's y), then VERTICAL down/up to the child. A single straight DIAGONAL is allowed only when |dy| ~= |dx| (within 1px) AND Manhattan distance <= node width*3 — short 45-degree hops only. NO long diagonals, NO S-curves. Look VERY carefully at the line leaving the ROOT node (topmost): does it leave horizontally at the root's own y, or does it drop vertically first?
2. Line stroke ~4px; lines from UNLOCKED parents #ffd37f (accent gold); lines into LOCKED children #454545 (dark gray). Locked lines drawn UNDER unlocked lines.
3. Node buttons ~60px square; block icon ~32px. Selectable-but-unaffordable nodes legitimately have a RED frame (Tex.buttonRed); unlocked nodes have a lighter frame. Locked node icons: lock glyph, image tinted gray.
4. Top bar: planet icon (32) + planet name in accent color.
5. Bottom row: "Back" button 210x64 and "Database" button 210x64 (vanilla bundle label is exactly "Database").
6. Hovering a node shows an info panel: pane background, node name, item requirement rows (item icon ~24 + name + "x / y" amounts) for locked nodes.
7. No scroll bars in the tree view (drag pan + scroll zoom).
8. The dialog background behind the tree should be a dark space/starfield backdrop, NOT a readable main-menu (the main menu is replaced, and the dialog is a fullDialog; only a dark dim is acceptable).
Check every fact; describe the connection-line SHAPES precisely for at least 3 different parent->child pairs (coordinates + which segment comes first). Numbered MISMATCH list at the end + any other defects (text rendering, ghosting, node spacing, zoom artifacts).`,
  },

  // ---- (d) planet view vs D3 S6 spec ----
  'verify-planets-serpulo-d1e': {
    label: 'PLANET SERPULO spec-verify (D1e-10, post-A6e attackSectors)',
    images: [P('W12-D1e-10-planet-serpulo.png'), P('W12-A6e-09-attack-sector-176.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (PlanetDialog.java + PlanetRenderer.java + Planets.java v159.7):
1. Planet renders as a lit 3D sphere with a day/night terminator (directional sun lighting; one limb brighter, the opposite darker).
2. Serpulo atmosphere rim color deep blue-purple #3c1b8f, SUBTLE, hugging the planet limb (atmosphereRadOut 0.3 = 30% of radius max) — not a huge glow far into space.
3. A HEX-GRID of thin sector outlines covers the whole visible surface (accent #ffd37f lines, subtle) — NOT just the selected sector. Check carefully whether faint grid lines are visible beyond the selection ring (IMAGE 2 is zoomed-in — use it for this check).
4. Sector blips/icons project onto the surface (~16 world units): locked sectors with tech-tree parents show LOCK icons; enemy-base sectors (45 of them on fresh Serpulo) render as RED/emissive crux terrain patches. IMAGE 2 is a close-up of one such enemy sector (176) — describe its color and whether it reads as hostile red vs normal terrain.
5. Top-center of the screen: a label "Select a sector" (outline font, accent color).
6. Top-left: planet switch buttons (~200x40 each) + a "Difficulty" button (208x40).
7. Bottom bar: Back bottom-left; Tech Tree bottom-right; selected-sector panel (sector name accent, Threat, Launch button).
8. Serpulo: faint purple-tinted cloud layer over the surface.
9. Background: dark space skybox, no stray lines/artifacts (report any full-screen diagonal line, smudge, or glow bleeding far off-planet).
Check each fact for IMAGE 1 (and 4 for IMAGE 2); numbered MISMATCH list + any other defects (sphere flat/2D-looking, wrong colors, missing buttons, layout issues).`,
  },
  'verify-planets-erekir-d1e': {
    label: 'PLANET EREKIR spec-verify (D1e-11 + 11b dragged, post-A6e)',
    images: [P('W12-D1e-11-planet-erekir.png'), P('W12-D1e-11b-planet-erekir-dragged.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (PlanetDialog.java + PlanetRenderer.java + Planets.java v159.7, EREKIR):
1. Planet renders as a lit 3D sphere with a day/night terminator. Erekir is tidally locked (one face lit).
2. Erekir atmosphere rim color ORANGE #f07218, subtle, hugging the limb.
3. A hex-grid of thin sector outlines (accent #ffd37f, subtle) covers the whole visible surface, not just selected sectors.
4. Erekir terrain: dark charcoal/red-orange craggy surface (erekir biome colors), NO clouds, NO purple.
5. On fresh save, the starting sector area (crux-siege-adjacent sectors) is visible; locked sectors show lock icons; enemy sectors red.
6. Top-left: planet switch buttons + Difficulty button. Top-center: "Select a sector" label (accent, outline font).
7. Bottom bar: Back bottom-left, Tech Tree bottom-right, selected-sector panel.
8. Dragging the planet (IMAGE 2 vs IMAGE 1) rotates it smoothly — check for artifacts after drag: torn mesh, z-fighting, doubled rim, misaligned grid, seams.
Check each fact; numbered MISMATCH list + any other defects.`,
  },

  // ---- (e) settings rows vs D3 S3 spec ----
  'verify-settings-d1e': {
    label: 'SETTINGS spec-verify (D1e-02 menu + D1e-03 game-rows-3x + D1e-05 graphics-rows-3x)',
    images: [P('W12-D1e-02-settings.png'), P('W12-D1e-03-settings-game-rows-3x.png'), P('W12-D1e-05-settings-graphics-rows-3x.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (SettingsMenuDialog.java + BaseDialog.java v159.7):
IMAGE 1 = settings main menu (1x). IMAGES 2+3 = 3x zoomed crops of Game/Graphics tab rows.
1. Full-screen table: ~90% black dim behind, title "Settings" in ACCENT #ffd37f top-center of the screen, 3px ACCENT divider bar spanning the FULL screen width directly under the title.
2. A bordered pane (Tex.button) near the top holds the category menu: rows IN ORDER Game, Graphics, Sound, Language, Controls, Game Data, Developer Options — SEVEN rows on desktop. Each button 300x60 (width:height ratio 5:1), icon 32px at left with cell marginLeft 8, ONE per row, text LEFT-ALIGNED immediately right of the icon (~8-16px gap), NOT centered in the row.
3. Back button ~210x64 with left-arrow icon, horizontally CENTERED at the bottom.
4. Category + check-row text: plain white font (NO outline, subtle shadow only), NOT bold.
5. Check rows (Game/Graphics tabs, IMAGES 2-3 at 3x): dark panel background (#1a1a1a tint), checkbox 32x32 at left (padLeft -4, padRight 8 — tight to text), plain-font white title, row height ~45px (at 3x = ~135px). Measure actual row height and checkbox-to-text gap.
6. The category menu pane sits near the TOP under the title (not vertically centered mid-screen).
7. No overly bold/double-struck/ghosted text anywhere; icons do not overlap text.
Report each fact MATCH/MISMATCH/NOT-VISIBLE with what you see + px measurements, then a numbered defect list. Also note ANY other visual defect.`,
  },

  // ---- (f-ish) GZ cutscene read (R10 spec) ----
  'read-gz-cutscene-d1e': {
    label: 'OUR GZ landing cutscene (D1e-13) — describe + artifact check',
    images: [P('W12-D1e-13-gz-cutscene.png')],
    prompt: `This is our Mindustry port's Ground Zero campaign launch, captured during the core-landing cutscene (camera zooms from very far to normal while the core lands). Describe: 1) overall state — how zoomed is the view, is there a letterbox/black band, does terrain fill the screen or is there a large black/void region (give its approximate extent in px). 2) HUD elements visible (wave pane text, minimap, build bar) and whether they look complete or mid-animation. 3) the core sprite: visible? landing beam/FX? 4) any visual artifacts: seams, doubled sprites, wrong colors, flicker remnants, UI overlapping wrongly. 5) any tutorial/objective text visible and its rendering quality (outline vs shadow, weight). Be precise with approximate coordinates.`,
  },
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
