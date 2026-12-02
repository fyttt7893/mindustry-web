# W10-V1 PROGRESS — Final E2E verification of W10 wave (batch 5, VERIFICATION track)

Task: verify all round-4 user complaints post-fix: (1) click-to-mine, (2) tech-tree
connection lines, (3) tech-lock gating, (4) world processor + logic editor,
(5) regression golden path, (6) new systems smoke (shields/heat/schematics/AI),
(7) console errors after each session.

Track: VERIFICATION, REPORT ONLY — no source edits. Browser allowed (session `w10v1`),
short sessions, quit when idle. Outputs:
- `/home/z/my-project/agent-ctx/W10-V1-NN-*.png` captures
- `/home/z/my-project/agent-ctx/W10-V1.md` final report

BEFORE-state reference: W10-D1 captures (06a/06b mining=no beam, 03a2/03b tree lines
through nodes, 05b build menu, 07* world processor inconclusive due to HMR).

## Milestones

- [T0] Briefs read (W10-SHARED-BRIEF + all addendums, W10-D1-PROGRESS). dev.log
  healthy (GET / 200, Next 16.1.3 Turbopack). Recent batch-4 reports scanned
  (M1 Mathf fix, G17-R2 schematic placement, F6-R2, C4b-R2 AI). This file created.
  Browser not yet opened.

- [S1 in progress] Menu captured (01). Play→Campaign: planet-selection dialog
  (02a, first-time flow: Serpulo/Erekir cards + OK). Erekir selected → campaign
  planet view OK (02b: The Onset, Threat: Low, Enemy Base, Launch; VLM-verified).
  Tech Tree from campaign dialog: 03a full (Erekir), 03b panned + tight crops —
  LINES VERIFIED: center-to-center (terminate at node borders under icons),
  short diagonals single-segment, long = Java 2-segment (diagonal + vertical
  tail at child.x) visible in crops, gray-under-accent layering OK; pixel-sampled
  line gray (69,69,69) vs accent (255,211,127) — lock-color logic correct.
  03c Serpulo tree also clean. NOTE: research state was already RESET (fresh:
  researchedContentNames()=[]), so tree is mostly locked — expected.
- [S1] Launch The Onset: first Launch click failed (planet switch cleared sector
  selection); fixed via PlanetDialog.selectSector(sector 10) then Launch.
  In-game OK (04b: wave counter "Wave 1 / Wave in 29:48", minimap, core, evoke
  player unit).
- [S1] TECH-LOCK (campaign, fresh research): build menu shows ONE category
  (probe: category-effect only) + ONE block tile (05a crop). placementUnlocked
  via eval = core-bastion + sandbox source/void blocks (sandbox blocks hidden
  by isVisible filter in menu — correct vanilla behavior).
- [S1] CLICK-TO-MINE: PASS. Walked evoke unit from core (276,107) to (291,108)
  via synthetic WASD key events (agent-browser keydown does NOT reach the game
  window listener — used window.dispatchEvent(KeyboardEvent) instead; IMPORTANT
  for future browser agents). Clicked beryllium ore wall (290,105) at its
  projected screen pos: mineTile set, mining beam VLM-verified (06b), core
  beryllium 0→9→51 (06c), top-center CoreItemsDisplay shows "51" (pixel-crop
  verified). "New content unlocked!" toast fired (beryllium).

- [S1] WORLD PROCESSOR (The Onset): all 5 pre-placed with builds+code confirmed
  via eval (299,300,301@127 + 280,281@208, team sharded). Camera panned there
  (control.input.panning=true + renderer.camera.position.set — NOTE: __game
  has no .camera; use __game.renderer.camera). Area renders BLACK — verified
  this IS vanilla: onset.msav parse (tmp/w10v1-parse-dark3.ts) shows vanilla
  stores NO tile data (all data=-1→0), but Java World.endMapLoad L232 calls
  addDarkness() on EVERY load (Java+port algorithms identical) → dense rhyolite
  wall field gets darkness 4-5 → opaque black (darkness.frag alpha=1-color.r).
  World processors: Java LogicBlock.checkForceDark = !accessible() → dark in
  campaign (07a shows black field). TAP at projected screen pos: NO editor
  opens — verified 1:1: accessible()=false (allowEditWorldProcessors=false,
  not editor) per Java Rules L107 default; shouldShowConfigure=accessible.
  Direct tileTapped() call selects the build but correctly shows no config.
  Logic editor UI itself to be verified in custom game (micro-processor).
- [S1] MINIMAP: HUD minimap click opens fullscreen map (08b, Java Minimap
  tap-square ClickListener); LEFT-drag pans the fullscreen view, RIGHT-click
  on it pans the world camera (2576,1112, panning=true) — Java
  MinimapFragment L88-103 behavior (08c). Left-click does NOT pan camera —
  correct vs Java (right-press only).
- [S1] CONSOLE: 183 lines, ZERO errors/warnings (only [Fast Refresh] logs
  from dev HMR). Page errors: none. Browser closed (session end).

## Session 2 plan (custom game Frozen Forest / Serpulo)
- build menu all-unlocked + planet filter (no erekir blocks)
- place drill+conveyor (build regression), force projector dome,
  micro-processor tap → logic editor, schematics dialog → ghost placement,
  waves spawn enemies + AI observation. Then Erekir custom game heat chain.
