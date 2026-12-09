/* W12-D5b: VLM diff catalog harness (successor of W12-D5-vlm.ts).
 * Newest inputs = W12-D1d-* (post-batch-4), orch-b5-boot; vanilla refs per D5 triage.
 * Results -> agent-ctx/W12-D5b-vlm/<job>.md (D5's cache in W12-D5-vlm/ left intact).
 * Usage: bun agent-ctx/W12-D5b-vlm.ts <job> [more...] | all | list */
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

const CTX = '/home/z/my-project/agent-ctx';
const OUT = `${CTX}/W12-D5b-vlm`;

const COMPARE_PROMPT = `You are comparing two screenshots of the SAME screen surface of the game Mindustry.
IMAGE 1 = the ORIGINAL/VANILLA game (ground truth). IMAGE 2 = our re-implementation port.
List EVERY visual difference you can find, precisely and concisely. For each difference give:
- WHERE (element name + approximate location)
- WHAT (exact visual difference: text weight/thickness/outline, font size, text color, icon presence/position/size, line shapes (straight vs elbow vs curve), colors (give approximate hex), element sizes, spacing/margins, alignment, background tints, shadows)
Order by importance (layout-breaking first, then text, then icons, then colors, then minor).
Also state what is IDENTICAL/very close (briefly). If the two images show different UI states or different content (not comparable), say so FIRST.
Do NOT invent differences you cannot actually see. Number every difference.`;

const SPEC_VERIFY_PRE = `You are auditing screenshots of OUR Mindustry re-implementation against the ORIGINAL vanilla Mindustry v159.7 spec facts below (derived from the Java source code — these are ground truth). The image(s) show OUR port.
For EACH spec fact: check it against the image and verdict MATCH / MISMATCH / NOT-VISIBLE, quoting what you actually see (approximate measurements in px are welcome; the canvas is 1280 wide). Be strict but only report what you can actually see. End with a numbered list of all MISMATCH facts (the defects).`;

const P = (f: string) => `${CTX}/${f}`;

const JOBS: Record<string, { label: string; images: string[]; prompt: string }> = {
  // ---- Phase 2a: pairwise diffs on NEWEST ours (D1d, post-batch-4) ----
  'cmp-menu-d1d': {
    label: 'MENU diff: vanilla vs D1d-01 (post-batch-4)',
    images: [P('evidence-orig-menu.png'), P('W12-D1d-01-menu.png')],
    prompt: COMPARE_PROMPT + `
KNOWN NON-ISSUES — do NOT report these as differences:
- IMAGE 1 is pillarboxed (4:3 viewport in a 1280x800 capture with black bars + uniform +50/+152px safe-inset offsets). IGNORE letterboxing, logo absolute size/position, menu block absolute position, icon absolute x positions — compare only RELATIVE geometry (icon-to-text gap, row heights vs row heights, panel width vs text width).
- Version line: vanilla ref is a CUSTOM source build ("custom build", orange #fc8140aa because build==-1). Our port is the official release ("release build 159.7 (c9686eb5)", white #ffffffba because build!=-1). Different string+color is CORRECT per Version.combined() — do not report the string itself, only its RENDERING (weight/outline/legibility/centering).
- Background map content differs (different map/planet) — ignore palette differences caused by that.
Compare: menu button rows (labels, icon glyphs, spacing), the dark panel behind the menu column (opacity/width relative to content), logo artwork, Discord banner, version line rendering, any stray UI elements present in one but not the other.`,
  },
  'cmp-gz-hud-d1d': {
    label: 'GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial (D1d-13, post-batch-4)',
    images: [P('W12-A7-ref1.jpg'), P('W12-D1d-13-gz-initial-cam.png')],
    prompt: COMPARE_PROMPT + `
NOTE: vanilla image is mid-game (wave 10, Frozen Forest, base built); ours is round-start Ground Zero (tutorial objectives text, no base, no wave timer yet). This state difference is EXPECTED — do NOT report: objective text instead of "Wave N", empty resource bar, empty/sparse build menu, missing base buildings. Compare ONLY the persistent HUD CHROME: wave-pane shape (corners, background, border), the hexagonal status icon (shape + color + what is drawn inside), side bars next to the hex, text font weight/outline/shadow/size, minimap frame size/position/border, build-bar container layout (category column position, block grid area), bottom icon row (clipboard/database/tree/map), pause/menu buttons, any stray elements. Also cursor shape if visible.`,
  },
  'cmp-gz-terrain-d1d': {
    label: 'GZ TERRAIN diff: vanilla snow map vs ours initial cam (D1d-13, post-batch-4 incl. water anim)',
    images: [P('W12-A7-ref1.jpg'), P('W12-D1d-13-gz-initial-cam.png')],
    prompt: COMPARE_PROMPT + `
NOTE: vanilla is mid-game wave 10 with a base; ours is round-start near the core. Compare TERRAIN RENDERING ONLY: snow/ice tile colors + per-tile texture (grid pattern vs flat), wall rendering (contiguous textured wall masses vs discrete boulders), trees (spruce/pine sprites), ore rendering (tile-aligned small blocks vs big organic clusters), edges/blending between floor types, any black void/fog border, shadows. Ignore buildings/HUD/unit counts.`,
  },
  'cmp-ingame-hud-d1d': {
    label: 'IN-GAME HUD diff: vanilla sandy map vs ours GZ initial (D1d-13)',
    images: [P('evidence-orig-ingame.png'), P('W12-D1d-13-gz-initial-cam.png')],
    prompt: COMPARE_PROMPT + `
NOTE: different maps (vanilla: sandy/water custom game mid-start; ours: snow campaign round-start). Round-start differences (no wave text yet, empty resource bar, sparse build menu) are EXPECTED. Compare ONLY persistent HUD CHROME: top-left wave pane shape/corners/hex icon/side bars, font rendering (weight, outline vs shadow), minimap frame/size/position, build menu container geometry (block grid area, category button column, bottom icon row), any extra/missing persistent buttons. KNOWN: our bottom icon row legitimately has 4 icons (clipboard, database, tree, map) in CAMPAIGN — vanilla image is a custom game so it shows only 2 (clipboard, database); that is correct per DesktopInput.buildPlacementUI — do not report the count itself, only the icon glyph style/size if it differs.`,
  },

  // ---- Phase 2b: spec-verify with CORRECTED facts (D5's settings facts had errors) ----
  'verify-settings-d1d': {
    label: 'SETTINGS spec-verify (D1d-02 + D1d-03b rows, post-A2c)',
    images: [P('W12-D1d-02-settings.png'), P('W12-D1d-03b-settings-rows-2x.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (SettingsMenuDialog.java + BaseDialog.java + arc Dialog.java v159.7 — corrected):
1. The settings dialog is a FULL-SCREEN table: transparent dialog background, ~90% black dim behind everything, title "Settings" in ACCENT color (#ffd37f) top-center of the SCREEN, and a 3px ACCENT divider bar spanning the FULL screen width directly under the title (this is vanilla, not a bug).
2. Directly under the title area (within ~60px of screen top), a bordered pane (Tex.button background) holds the category menu, inset ~14px. The menu rows in ORDER: Game, Graphics, Sound, Language, Controls, Game Data, Developer Options — SEVEN rows on desktop (Controls AND Developer Options are both vanilla). Each button 300x60, icon 32px, one per row, left-aligned.
3. Back button: ~210x64 with a left-arrow icon, horizontally CENTERED at the bottom of the screen (vanilla places it bottom-center, NOT bottom-left).
4. Category rows use plain white font (no outline) with a subtle shadow; NOT bold.
5. Check rows (in Game/Graphics tabs): dark panel background (#1a1a1a tint), checkbox image 32x32 at left (padLeft -4, padRight 8), plain-font white title, row height ~45px.
6. Slider rows: title left + value right in OUTLINED font over a full-width slider track; slider thumb visible.
7. The category menu pane should sit near the TOP under the title (not vertically centered mid-screen with a large empty gap above it).
8. Text should not be overly bold or double-struck; no ghosting/double-image on any label.
Report each fact MATCH/MISMATCH/NOT-VISIBLE with what you see, then a numbered defect list. Also note ANY other visual defect (clipping, misalignment, wrong colors, stray elements).`,
  },
  'verify-techtree-d1d': {
    label: 'TECHTREE spec-verify (D1d-10 wide + D1d-11 zoomed, POST-elbow-fix)',
    images: [P('W12-D1d-10-techtree-serpulo-wide.png'), P('W12-D1d-11-techtree-serpulo-zoomed.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (ResearchDialog.java v159.7):
1. Connection lines are ELBOW-shaped: HORIZONTAL segment first (from parent), then VERTICAL down/up to the child. A single straight DIAGONAL is only allowed when |dy| ~= |dx| (within 1px) AND Manhattan distance <= node width*3 — i.e. short 45-degree hops only. NO long diagonals, NO S-curves, NO rounded corners.
2. Line stroke ~4px; UNLOCKED-parent lines #ffd37f (accent); lines to LOCKED children #454545 (dark gray). Locked lines drawn UNDER unlocked lines.
3. Node buttons ~60px square; block icon ~32px inside. NOTE: locked-but-selectable nodes legitimately have a RED frame (Tex.buttonRed) in vanilla when the node is selectable but you cannot afford it — red FRAMES are not necessarily a bug; report frame colors you see and which look wrong vs this rule. Locked node icons: lock glyph, image tinted gray.
4. Top bar: planet root icon (32) + planet name in accent color.
5. Bottom row: "Back" button 210x64 and "Database" button 210x64.
6. Hovering a node shows an info panel: pane background, node name, item requirement rows (item icon ~24 + name + "x / y" amounts) for locked nodes; "Researched"/completed for unlocked.
7. No scroll bars in the tree view (drag pan + scroll zoom).
Check every fact; describe the connection-line SHAPES precisely (horizontal-then-vertical? vertical-then-horizontal? diagonal?). Numbered MISMATCH list at the end + any other defects (text rendering, ghosting, node spacing, zoom artifacts).`,
  },
  'verify-planets-d1d': {
    label: 'PLANET VIEW spec-verify (D1d-12 serpulo GZ-selected + D1c-11 erekir initial)',
    images: [P('W12-D1d-12-gz-selected.png'), P('W12-D1c-11-planet-erekir-initial.png')],
    prompt: SPEC_VERIFY_PRE + `
SPEC FACTS (PlanetDialog.java + PlanetRenderer.java + Planets.java v159.7):
1. Planet renders as a lit 3D sphere with a day/night terminator.
2. Serpulo atmosphere rim color deep blue-purple #3c1b8f (subtle); Erekir rim orange #f07218. The rim should hug the planet limb, not glow far into space.
3. A HEX-GRID of thin sector outlines covers the whole visible surface (accent #ffd37f lines, subtle) — NOT just the selected sector. Check carefully whether grid lines are visible beyond the selection ring.
4. Sector ICONS/blips project onto the surface (~16 world units): unlocked preset sectors show content icons; locked ones with tech-tree parents show lock icons; attacked sectors show warning icons. On first-run Serpulo most sectors are locked — lock icons should be scattered over the surface.
5. Top-center of the screen: a label "Select a sector" (outline font, accent color) — check if ANY text label exists there.
6. Top-left: planet switch buttons (~200x40 each) + a "Difficulty" button (208x40) — Difficulty IS vanilla.
7. Bottom bar: Back button bottom-left; Tech Tree button bottom-right; selected-sector panel (sector name accent, Threat, resources, Launch button).
8. Serpulo: faint purple-tinted cloud layer. Erekir: no clouds.
9. Background: dark space skybox, no stray lines/artifacts (report any full-screen diagonal line, smudge, or glow bleeding far off-planet).
Check each fact; numbered MISMATCH list + any other defects (sphere flat/2D-looking, wrong colors, missing buttons, layout issues).`,
  },

  // ---- Phase 3: zoomed reads / targeted checks ----
  'read-firstrun-d1d': {
    label: 'OUR first-run campaign cards (D1d-05) — A1d outline-fix ghosting check',
    images: [P('W12-D1d-05-campaign.png')],
    prompt: `This is the "Select Starting Campaign" first-run dialog of our Mindustry port (two planet cards, taken AFTER a font outline fix). 1) Read ALL text exactly (header, card titles "Serpulo"/"Erekir", buttons). 2) Check specifically whether the large card title texts render CLEANLY or show ghosting/double-strike/smeared/thickened glyphs (describe precisely per title). 3) Same check for the header text and the top-left planet list. 4) Note any other text-rendering defect (clipping, wrong colors, misalignment).`,
  },
  'read-d1d-topleft': {
    label: 'OUR GZ top-left HUD 3x (crop of D1d-13) — wave pane + hex icon',
    images: [P('W12-D5b-vlm/crops/d1d13-topleft-3x.png')],
    prompt: `This is a 3x zoomed crop of the top-left HUD of our Mindustry port (Ground Zero campaign, round start, tutorial objectives shown). Describe precisely: 1) the pane shape (corners: rounded/square/chamfered?), background color, any border. 2) the hexagonal status icon: EXACT color of the hexagon fill (approx hex — is it dark gray ~#333 or red?), whether it is a filled shape or an outline, and what sprite is drawn inside it. 3) any bars/chevrons to the LEFT and RIGHT of the hexagon and their colors. 4) ALL text lines with exact strings, colors, and whether text has a hard black outline or only a soft drop shadow. 5) any play/skip button. 6) any icon embedded inline in the text lines and whether it overlaps letters.`,
  },
  'read-d1d-minimap': {
    label: 'OUR GZ minimap 3x (crop of D1d-13) — full-map check',
    images: [P('W12-D5b-vlm/crops/d1d13-minimap-3x.png')],
    prompt: `This is a 3x zoomed crop (495x465) of the top-right corner minimap of our Mindustry port (Ground Zero: 256x256 snow map, floors ~57% snow / 25% basalt / 17% ice, dark stone walls, NO fog of war, round start). Describe exactly: 1) the minimap frame (border color/thickness, pane background, total size). 2) what fraction of the minimap interior is pure BLACK vs terrain-colored. 3) the shape and position of any terrain that IS rendered (circular blob? rectangle? where?). 4) any markers/dots/icons. VANILLA GROUND TRUTH: the vanilla corner minimap always renders the ENTIRE map texture (all 256x256 tiles, no fog culling) scaled into ~140px — a full square of snow-colored terrain with dark wall speckles filling the whole frame. State clearly whether ours matches that or not, and what looks wrong.`,
  },
  'read-d1d-version': {
    label: 'OUR menu version text 3x (crop of orch-verify-menu2)',
    images: [P('W12-D5b-vlm/crops/menu2-version-3x.png')],
    prompt: `This is a 3x zoomed crop from our Mindustry main menu (post-outline-font-fix build), the version line just below the logo. Read the EXACT text character by character (it should read "release build 159.7 (c9686eb5)"). Give its color (approx hex), and describe outline/shadow/weight: is it crisp, overly bold, double-struck, or ghosted? Is it horizontally centered?`,
  },
  'read-d1d-cards2': {
    label: 'OUR campaign cards SECOND capture (D1d-18) — clean vs garbled state check',
    images: [P('W12-D1d-18-gz-pausemenu.png')],
    prompt: `This screenshot was labeled "pause menu" but is suspected to be the "Select Starting Campaign" dialog of our Mindustry port, captured a second time in the same session. 1) Confirm what screen it is. 2) Read ALL text exactly. 3) Check text quality: do the card titles "Serpulo"/"Erekir" and all other labels render CLEANLY (crisp single-strike glyphs), or is there ghosting/double-strike/missing/garbled glyphs anywhere? Be precise about which strings are clean and which are not. 4) Note any other visual defects (buttons, layout, colors).`,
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
