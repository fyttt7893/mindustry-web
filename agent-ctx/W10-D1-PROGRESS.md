# W10-D1 PROGRESS — Baseline screenshot sweep (BEFORE-state evidence)

Task: capture BEFORE-state evidence for round-4 user complaints (mining, tech-tree
lines, tech-lock in build menu, world processor) + general baseline of all screens.
Track: INVESTIGATION, REPORT ONLY — no source edits. Browser allowed (session `w10d1`),
short session, quit when done.

Ownership: no files owned (report only). Outputs:
- `/home/z/my-project/agent-ctx/W10-D1-NN-*.png` captures
- `/home/z/my-project/agent-ctx/W10-D1.md` final report

Context read:
- W10-SHARED-BRIEF.md (rules), W8-SHARED-BRIEF.md (scene probe snippet), W9-SUMMARY.md,
  W9-T2.md (tech-tree dialog flow: campaign dialog → Tech Tree button), W10-TASK-INDEX.md.
- `__game` global (launcher.ts L485): { Core, UI, renderer, state, scene, logic, control,
  batch, maps, world, content, loader, research }.
- World API: `__game.world.tiles.get(x,y)` → Tile { block, floor, overlay, build };
  `world.builds()`; renderer.camera.project (screen px, bottom-left origin).

Capture plan (→ files):
01 menu · 02a/02b campaign planet Serpulo/Erekir · 03a/03b tech tree full+zoomed crop
(+03c post-research if pool allows) · 04 The Onset default view · 05a/05b build menu
category row + expanded · 06a/06b click-to-mine repro before/after · 07 world processor
probe/capture · 08a/08b custom game (Frozen Forest) in-game + build menu · 09 console dump.

## Milestones

- [2026-12-02 T0] Briefs read; progress file created; probe scripts prepared in
  agent-ctx/tmp/w10d1-probe.js (scene walk) + w10d1-world.js (world/tiles/camera).
  dev.log healthy (GET / 200). Browser not yet opened.

- [T+15m] Captures done: 01 menu, 01b play submenu, 02a campaign Serpulo (Ground Zero
  selected), 02b campaign Erekir (The Onset selected via c.selectSector — sector id 10,
  tile(-1,1,0), unlocked=true; probe coords in tmp/w10d1-probe-out1.txt), 03a Erekir tree
  (1080p), 03a-full (540p first open), 03a2 Serpulo tree (1080p), 03b zoomed crop
  (250,80)-(1360,700), 03c locked-node detail ("???" + prerequisites panel),
  04a Onset loading, 04 Onset default view (8s in).
- Tech-tree VLM findings (tmp/w10d1-vlm-tree.json): straight lines, yellow researched +
  gray locked; BROKEN gray lines running OFF-SCREEN (left edge y~445, right edge y~425,
  one through-core diagonal) — matches user complaint "connection lines look wrong".
  Root node Ground Zero + Water show "Researched"; locked nodes show red border + padlock.
- WORLD PROBE (tmp/w10d1-world-out1.txt): The Onset = 512x512 map; TWO core-bastion
  builds: player (275-278,106-109) + enemy (286-289,196-198); WORLD-PROCESSOR block
  pre-placed at ~(299,127) with build=true (3 tiles seen before scan cap) — block EXISTS
  pre-placed; behavior TBD. 58 ore tiles (ore-tungsten, ore-wall-beryllium overlays).
  Camera centered on player core (2212,860 world px).
- [T+18m] INCIDENT: page went about:blank mid-probe (HMR reload from parallel fix agents
  editing code, or tab crash; "Resource temporarily unavailable" then __game undefined).
  Captures 01-04 are safe on disk. Re-opening page to redo in-game captures (05-08).

- [T+35m] SESSION 4 (after 2nd crash): re-launched The Onset; world-processor tiles
  CONFIRMED again at (299,300,301)@y127 (bounds scan, n=3, 1-tile tall). Camera panned
  (input.panning=true + camera.position.set — camera follow otherwise snaps back).
  Tap at processor screen center (480,270): NO dialog/config UI opened. CAVEAT: HMR
  Fast Refresh hit seconds later (console: "[Fast Refresh] rebuilding... done in 7707ms");
  screenshots 07a/07b/07c turned out to show the BOOT SPLASH (VLM-verified) — the tap
  evidence is therefore NOT conclusive. Valid #4 evidence = tile scans (sessions 1+4):
  world-processor BLOCK pre-placed with builds; no valid visual/tap capture possible.
- [T+40m] BOOT BROKEN since ~16:00: console error `[boot] failed: ReferenceError:
  Cannot access 'world' before initialization` (reproduced 4x on fresh loads 16:04-16:08).
  Static trace: NEW cycle — world/blocks/logicblocks.ts (A4a file, mtime 15:58:40)
  imports `tickLogicEnv` from logic/env-binding.ts (mtime 15:55:19) which imports
  `{ world } from world/world.ts` (env-binding.ts L43); logicblocks.ts L68 also imports
  `world` from '../world'. Module-init TDZ → boot fails. BLOCKS capture 08 (custom game).
- [T+45m] VLM verification round (tmp/w10d1-vlm-*.json):
  * 04 Onset default: CLEAN in-game (core bastion center, wave HUD, minimap, FULL
    build menu with many categories + block grid bottom-right) — session-2 pre-A3 state.
  * 06a/06b mining: CLEAN in-game. NO mining beam, NO particles, ores untouched, no
    resources in core → complaint #1 CONFIRMED (before A1 fix; inputhandler.ts changed
    15:56:23, repro ran ~15:45).
  * 05a: shows MAIN MENU over world → HMR had exited game right before this shot; the
    10-category/core-shard blockTable probes straddle the HMR boundary (caveated).
  * 05b (current file): session-3 post-A3-fix state (only 'effect' category =
    core-bastion, the only researched block). 04's VLM shows the pre-fix full menu —
    good before/after contrast pair.
  * 03a2/03b tech tree: VALID. Lines STRAIGHT; defects: lines passing THROUGH nodes
    continuing off-screen, parallel gray lines crossing lower-left, short stub above a
    node, two yellow lines off right edge — matches complaint #2. Locked = red+padlock,
    unlocked = yellow. No white-researched node visible in crop (root shows "Researched"
    text per probe).
  * 03a: actually the Erekir PLANET view (mislabeled; selector click navigated back) —
    still valid planet-dialog evidence.
  * 03c: INVALID (boot splash — HMR hit before capture). Locked-node detail evidence
    retained as PROBE TEXT: panel shows "[accent]???" + "Complete: > Capture Ground
    Zero / > Research ??? / > Research ???".
  * 02b: VALID Erekir campaign view (planet render, The Onset selected, Threat: Low,
    Enemy Base label, Launch button, Serpulo/Erekir selector).
