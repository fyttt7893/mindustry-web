# W11 Wave Shared Brief (round-5 user feedback)

## Project state
- Mindustry v159.7 1:1 browser port. Next.js 16 + React 19, ALL game code is client-side TS under `src/game/**` (arc/ = engine, mindustry/ = game). Only user-visible route: `/` (src/app/page.tsx mounts the game).
- W8-W10 completed: fonts, bundle keys, minimap, tech tree UI, placement, mining input, tech-lock gating, world processor block + LExecutor instruction set + logic editor, heat, defense, payloads, weather, physics, AI batch 1+2, DrawParts, drawers. Read `agent-ctx/W10-SUMMARY.md` (5 min) for the full picture. Master gap table: `agent-ctx/W9-D2.md`.

## Round-5 user complaints (this wave's priority)
1. Tech-tree connection lines STILL wrong (2nd fix attempt failed visually — root cause likely node layout DATA or layout algorithm, not the line painter which was proven 1:1 in W10-A2).
2. Erekir ducts/conduits (管道) do not render.
3. Many effects missing (e.g. plasma bore mining beams/impact FX, block construction FX).
4. Blocks must take TIME to build + construction animation — currently placement is instant. Whole BuildBlock system missing.
5. Menu page / planet-select page rendering still wrong (3D planet rendering is a known unported gap — see dialogs-campaign.ts header comment L58).
6. Mouse planet rotation logic wrong (PlanetDialog orbit input).
7. World processor + map rules still wrong: The Onset (first Erekir sector) has NO tutorial (vanilla drives it via 5 pre-placed world processors whose code already loads — runtime/message-UI/rules gap).

## Java reference
- Mindustry v159.7: `/home/z/mindustry-ref/mindustry/core/src/mindustry/**`
- Arc engine: `/home/z/mindustry-ref/arc/arc-core/src/arc/**`
- Vanilla msav maps: `/home/z/mindustry-ref/mindustry/core/assets/maps/{default,erekir,serpulo}/*.msav`
- Extracted assets (sprites/shaders/maps/bundles): `/home/z/my-project/public/assets/**`
- Reference screenshots (real game): `agent-ctx/evidence-orig-menu.png`, `agent-ctx/evidence-orig-ingame.png`, `agent-ctx/orig-ref-2.jpg`, `agent-ctx/orig-ref-4.jpg`

## Ground rules (MANDATORY)
- Dev server is ALREADY RUNNING on :3000. NEVER restart it, never `next build`, never `bun run dev`. You may READ `tail -50 /home/z/my-project/dev.log`.
- Game code is 100% client-side; never import server-only modules into src/game.
- TypeScript strict. Run `bunx tsc --noEmit` (fast-ish) for your files; run `bun run lint` AT MOST twice (once mid, once final) — 16 parallel agents share this 4GB box.
- NO test files. NO new npm packages.
- Keep edits inside your ownership matrix. Cross-file one-liners outside ownership: write the exact patch in your report — do NOT edit.
- 1:1 standard: cite Java source as `// Java: <File>.java L<line>` comments. Visual output must match the Java original at the same game state.
- Do not reformat or reorder unrelated code/rows in shared files (`content/blocks.ts` row discipline: edit only rows/functions you own; add fields in-place).

## Progress-record protocol (user-mandated; prevents lost work on session limits)
1. FIRST ACTION: create `/home/z/my-project/agent-ctx/W11-<ID>-PROGRESS.md` with task summary + ownership. Append a dated milestone after EVERY coherent unit of work (files read, findings, edits, verification).
2. If the task is too large: finish the current coherent sub-slice, typecheck it, write a `## Remaining work` section precise enough for a successor to resume WITHOUT re-reading everything. Follow-up agents WILL be dispatched.
3. Final deliverable: `/home/z/my-project/agent-ctx/W11-<ID>.md` report, max ~60 lines: `## What changed` (files + LOC), `## Java citations`, `## Self-check` (tsc/lint result + reasoning), `## Remaining` (+ any cross-file patches for the orchestrator).

## Browser policy (4GB box — hard limit ~2 concurrent browsers)
- ONLY agents marked "BROWSER ALLOWED" below may use agent-browser. Keep sessions SHORT; quit the browser when done. Never leave one open.
- Everyone else: static verification only (code reading + reasoning + tsc). A verification pass runs after fixes land.

## File ownership matrix (batch 1)
| Agent | Track | Browser | Owns (edit rights) |
|---|---|---|---|
| W11-A1 build time | fix | no | NEW `world/blocks/buildblock.ts`, `world/building.ts`, `world/block.ts` (build fields), `world/tile.ts`, `world/world.ts`, `input/inputhandler.ts` (placement→site), `io/saveio.ts` (persist progress), `ui/blockconfig.ts` (requirements display), build1-4 rows + in-place build-field additions in `content/blocks.ts` |
| W11-A2 ducts | fix | no | `world/blocks/transport2.ts`, `world/blocks/distribution.ts` (duct/conduit sections only), duct/conduit rows in `content/blocks.ts` |
| W11-A3 FX catalog | fix | no | `entities/effects.ts` (main body) |
| W11-A4 plasma bore | fix | no | `world/blocks/apply.ts`, beam-drill rows in `content/blocks.ts`, effects.ts tail section after marker `// --- W11-A4 appended FX ---` (append-only) |
| W11-A5 menu | fix | no | `ui/mainmenu.ts`, `ui/menubg.ts` |
| W11-A6 3D planet | fix | YES (end only, short) | NEW `arc/graphics/camera3d.ts`, NEW `mindustry/graphics/planet3d.ts`, `ui/dialogs-campaign.ts` |
| W11-A7 worldproc runtime | fix | no | `mindustry/logic/**` (env-binding/logic/lexecutor/lparser), `world/blocks/logicblocks.ts`, `game/logic.ts`, NEW `ui/dialogs-messages.ts` (or overlay), message hooks in `core/state.ts` if needed |
| W11-A8 tech tree data | fix | YES (end only, short) | `content/techtree.ts`, `ui/dialogs-techtree.ts` |
| W11-R1/R2/R3 | review | no | REPORT ONLY (no edits) |
| W11-D1/D2/D3/D4 | investigate | no | REPORT ONLY (no edits) |
| W11-D5 evidence | investigate | YES | browser screenshots only; no source edits |

`content/blocks.ts` shared-row discipline: A1 (build1-4 rows + in-place build fields on any row), A2 (duct/conduit rows), A4 (beam-drill rows). Add fields in-place; never reformat or reorder others' rows. `lexecutor.ts` is LIVE (processors run in campaign maps) — A7 must not break the 152/152-chunk save round-trip.

## Known pitfalls from previous waves
- Fast Refresh mid-game can black-screen (dev-only; reload page to recover).
- Do not regress: font glyph integer rounding (arc/graphics/font.ts), pointer-0 mouse pinning (arc/input), BranchTreeLayout port in dialogs-techtree.ts (live), ai/index.ts registry (waves spawn through it), env-binding lazy getters (no eager top-level reads of cyclic imports — TDZ boot crash).
- arc Mathf is now typed and arc-exact — use it; do not re-implement math locally unless Java itself has a helper our port lacks (then keep it file-local).
- W10-A2 proved the tech-tree LINE PAINTER 1:1 (dstm/z-order/stroke). If lines still look wrong, suspect: node positions (layout data/algorithm), tree edges, node button size/pan math — NOT the painter (unless you find a real defect).
- The Onset's 5 pre-placed world processors load with vanilla code (save-tail byte-exact) and the LExecutor has message/cutscene/setrule/spawn registered — yet no tutorial shows. Find the runtime gap (tick loop? message UI fragment? privileged gating? rules?).

## Useful commands
- Typecheck: `cd /home/z/my-project && bunx tsc --noEmit 2>&1 | head -40`
- Lint (max 2×): `cd /home/z/my-project && bun run lint`
- Find Java: `rg -n "pattern" /home/z/mindustry-ref/mindustry/core/src/mindustry`
- Game entry: src/app/page.tsx → src/game/boot/launcher.ts → src/game/mindustry/**; global `__game` on window.
- Parse an msav: see `agent-ctx/W10-A4a-parse-onset.ts` (existing Onset parser) and `agent-ctx/W8-D2-parse-msav.ts`.

---

## BATCH 2 addendum (status + ownership)

### Batch-1 outcome
- LANDED: A3 (FX catalog: 5 stubs fixed, Trail class, Decal system, Effect statics; all 266 Fx names exist — real gaps were call-sites, see D1), A4 (BeamDrill/plasma bore 1:1 incl. beams+sparks, apply.ts), R1/R3/D1/D2/D4 reports (exact patches inside, READ THEM).
- PARTIAL, resumed now: A1 (buildblock.ts 833L written + wired in blocks.ts; placement integration NOT done), A2 (ducts ~700 LOC done in distribution.ts/transport2.ts, tsc clean; overflow-duct wiring + report missing), A5 (menu audit: structure Java-exact; menubg.ts full audit left), A6 (planet3d.ts 1291L: noise+shaders done; camera3d + PlanetDialog integration left; y-flip root causes documented), A7 (investigation done: tutorial = MapObjectives engine + 5 processors as side-effects; mapobjectives.ts 725L partial w/ type errors), A8 (ROOT CAUSE FOUND + FIXED: tree was vertical mirror of Java (y un-negated in y-down scene) + panY sign; 5 edits in dialogs-techtree.ts; data verified 1:1 375/375 nodes; browser verify left), D3 (tables+diff done: 0 mismatches), D5 (evidence 60% captured: vertical planet drag sign-inverted CONFIRMED, tech-tree wheel zoom missing, rotation/zoom-clamps/hover OK).
- FAILED TO START: R2 (re-dispatched as R2b).
- Java reference NOW FULLY RESTORED at /home/z/mindustry-ref (mindustry core/src v159.7 + assets/maps + assets/shaders; arc arc-core src). Orchestrator fixed planet3d.ts syntax (template literal) + restarted dev server (GET / 200).
- KEY FINDINGS for everyone:
  - W11-D2.md: tutorial = in-map OBJECTIVES array (20 entries) rendered as HUD mission label + world markers; processors only do side-effects (spawn stells, mapArea, breachAmmo flag, unitBuildSpeed). Erekir launch uses WRONG ruleSetter (Serpulo's) at dialogs-campaign.ts L2017-2027 — patch specified in D2 report.
  - W11-R3.md: D1 setrule mapArea no-op patch (env-binding.ts:490); D2 TurretBuild sense() patch (turrets.ts:424); D3 MapObjectives is the driver; D4-D7 LOW patches (privileged checks, ban/unban rebuild, message-block text).
  - W11-D1.md: P0 = turret muzzle FX never fire (turrets.ts L870-899), production.ts L256 hardcodes 'mine' ignoring drillEffect, status particles TODO, unit.ts destroy scorch, core-land FX.
  - W11-A3.md: orchestrator patches listed (renderer.ts decals pass + cameraPosition hook, unit.ts scorch, building.ts rubble + moveLiquidForward puddle, CoreCore land shockwaveDust).
  - W11-R1.md: payloads.ts recDir inversion HIGH + ICON_SMALL 4→24; defense.ts shield extent + sense overrides + MendProjector heal FX.
  - W11-D4.md + W11-A6-PROGRESS.md t1: full 3D planet spec (camera, drag math, mesh, shaders, atmosphere, clouds, sector grid, blips). Assets cubemaps/bloomshaders available at /tmp/java-ref/Mindustry-159/core/assets/.
  - A8: data 1:1; layout algorithm 1:1; the bug was the y-flip. Tech-tree wheel zoom still missing (Java ResearchDialog L157-170 setScale 0.25..1).

### Batch-2 ownership matrix
| Agent | Owns |
|---|---|
| W11-A1b construction | `world/blocks/buildblock.ts`, `input/inputhandler.ts`, `world/tile.ts`, `world/world.ts`, `world/building.ts`, `io/saveio.ts`, `ui/blockconfig.ts`, build rows in `content/blocks.ts` |
| W11-A6b 3D planet | `graphics/planet3d.ts`, NEW `arc/graphics/camera3d.ts`, `ui/dialogs-campaign.ts`, public/assets/{cubemaps,bloomshaders} additions |
| W11-A7b tutorial runtime | `logic/mapobjectives.ts`, `logic/env-binding.ts`, `logic/logic.ts`, `logic/lexecutor.ts` (R3 D4-D7 only), `game/logic.ts`, NEW `ui/dialogs-messages.ts`, `ui/hud.ts` (mission label + ban/unban only), `core/state.ts`, `storage.ts` |
| W11-A8b tech tree | `content/techtree.ts`, `ui/dialogs-techtree.ts` |
| W11-A2b ducts | `world/blocks/transport2.ts`, `world/blocks/distribution.ts` leftovers, `world/blocks/apply.ts` (overflow-duct wiring line only) |
| W11-A5b menu | `ui/mainmenu.ts`, `ui/menubg.ts` |
| W11-F1 payloads/defense | `world/blocks/payloads.ts`, `world/blocks/defense.ts`, `world/blocks/heat.ts` |
| W11-F2 FX call-sites | `world/blocks/turrets.ts`, `graphics/renderer.ts`, `entities/unit.ts`, `world/blocks/production.ts` (drillEffect + core-land rows only) |
| W11-R2b, W11-R4 | REPORT ONLY |
| W11-D5b | browser evidence only |
building.ts items (rubble decals, blockExplosionSmoke, moveLiquidForward puddle leak) belong to W11-A1b this batch. unit.ts enemyUnitsDestroyed increment belongs to W11-F2. Cross-file needs outside your ownership: exact patch in your report — do NOT edit.

---

## BATCH 3 addendum

### Batch-2 outcome
- LANDED: A2b (ducts COMPLETE: 8 draw classes + 6 more bugs incl. relativeToEdge 1x1 breakage, itemSize 5, DuctRouter rewrite, bridge-conduit wiring), A5b (menu: flyer weapons, fade easing; menu bg ~98% Java-exact), F2 (turret muzzle FX P0 + TurretBuild.sense + drillEffect + renderer decals pass + unit status particles/scorch/enemyUnitsDestroyed), F1 (16 payloads/defense/heat patches, report has hand-traces), R2b (tech-tree fix VERIFIED correct; B1-B4 input patches listed; build-bar 1:1), R4 (IO review: D1 HIGH buildblock 255 sentinel — APPLIED by orchestrator; D2 DrillBuild version, D3 CoreBuild IO, D4 LegacySaves, D5 beginRead, D8 onReadBuilding pending).
- PARTIAL: A1b (buildblock.ts 973L: Java save format rewrite landed; drift list (b)-(l) + lazy-site integration NOT verified done — read W11-A1b-PROGRESS.md t2/t3), A6b (planet3d.ts ~2840L + camera3d.ts 451L + dialogs-campaign 3D rewiring + Erekir ruleSetter + assets ALL DONE, tsc clean — only M4 browser verification left), A8b (tech tree: fix verified intact, wheel-zoom exists & 1:1 (D5's "no zoom" likely false negative), node buttons 1:1 — only browser verify + report left), D5b (died after burst 1).
- NEVER STARTED: A7b (mapobjectives.ts still A7's original partial with ~20 type errors, NOT imported anywhere).
- ORCHESTRATOR FIXES THIS BATCH (do not undo!):
  1. fires.ts: DamageHooks wiring moved into ClientLoadEvent (lazy) — TDZ fix.
  2. NEW world/building-hooks.ts LEAF (rubble + liquidLeak placeholders); building.ts's Effect/Puddles imports REPLACED by hooks; effects.ts + puddles.ts wire them at module eval. Root cause: building→effects→behavior-bridge→building cycle. NEVER re-add static building.ts → entities/effects.ts|puddles.ts|blocks/behavior-bridge.ts imports. BehaviorBuild stays in behavior-bridge.ts.
  3. buildblock.ts read(): 255 sentinel fix (R4 D1).
  4. Dev server restarted 3× (OOM from parallel browsers) — keep browser sessions SHORT, stagger them, quit between bursts.
- BOOT VERIFIED WORKING by orchestrator (browser: __game true, scene yes, 0 console errors) after the cycle fixes.

### Batch-3 ownership matrix
| Agent | Owns |
|---|---|
| W11-A1c construction finish | `world/blocks/buildblock.ts`, `input/inputhandler.ts`, `world/tile.ts`, `world/world.ts`, `world/building.ts` (non-hooks sections), `io/saveio.ts` (construct sections), `ui/blockconfig.ts`, build rows in `content/blocks.ts` |
| W11-A6c 3D planet verify+fix | `graphics/planet3d.ts`, `arc/graphics/camera3d.ts`, `ui/dialogs-campaign.ts`, public/assets cubemaps/bloomshaders |
| W11-A7c tutorial runtime | `logic/mapobjectives.ts`, `logic/env-binding.ts`, `logic/logic.ts`, `game/logic.ts`, NEW `ui/dialogs-messages.ts`, `ui/hud.ts` (mission label + ban/unban only), `core/state.ts` |
| W11-A8c tech tree verify | `ui/dialogs-techtree.ts`, `content/techtree.ts` |
| W11-F3 IO/destroy fixes | `world/blocks/production.ts` (drill IO), `storage.ts` (CoreBuild IO + core-destroy FX + coreItemCount), `content/blocks-def.ts`, `entities/puddles.ts` (CellLiquid order), `io/saveio.ts` (beginRead/onReadBuilding lines only — A1c owns the rest) |
| W11-R5, W11-R6 | REPORT ONLY |
| W11-D5c | browser evidence only |

---

## BATCH 4 addendum (final push)

### Batch-3 outcome
- LANDED: F3 (all 8 IO/destroy fixes + coreItemCount; R4-D9 confirmed false-positive), R5 review (buildblock 7 defects B1-B7; ducts D1 HIGH ConduitBuild.acceptLiquid MISSING entirely, D2, D3 MED-HIGH null-items crash, D4 findLink heuristic; BeamDrill 1:1 clean), R6 review (D1 HIGH Simplex int32 — APPLIED by orchestrator; D2 MED canSelect hasBase clause; D3 MED campaignRuleDefaults stomps Erekir fog OFF; D4 asteroid RNG order + perf cluster; rotation math + generators + shaders verified exact).
- PARTIAL: A1c died mid-edit ("[t3] EDITING: buildblock.ts 7 polish fixes + inputhandler B1-B4" — tsc compiles, unknown completeness), A6c fixed 2 browser-found defects (SunMesh preRender black screen, shader preprocessor) died pre-M4, A7c fixed mapobjectives.ts (0 errors now) + created ui/dialogs-messages.ts (4 type errors left, L67 Core.graphics + L233 cast), A8c planned browser verify never ran, D5c wedged on browser/CDP issues (2 wedges + server OOM).
- Orchestrator applied: R6-D1 Simplex int32 fix (planet terrain now vanilla-correct).
- tsc: only ui/dialogs-messages.ts errors remain. Server UP.

### Batch-4 ownership matrix
| Agent | Owns |
|---|---|
| W11-A7d messages+tutorial finish | `ui/dialogs-messages.ts`, `logic/mapobjectives.ts`, `logic/env-binding.ts`, `logic/logic.ts`, `game/logic.ts`, `ui/hud.ts` (mission label), `core/state.ts` |
| W11-A6d planet finish | `graphics/planet3d.ts`, `arc/graphics/camera3d.ts`, `ui/dialogs-campaign.ts` |
| W11-A1d construction finish | `world/blocks/buildblock.ts`, `input/inputhandler.ts`, `world/tile.ts`, `world/world.ts`, `world/building.ts` (non-hooks), `io/saveio.ts`, `ui/blockconfig.ts` |
| W11-F4 duct patches | `world/blocks/distribution.ts` |
| W11-A8d tech tree verify | `ui/dialogs-techtree.ts`, `content/techtree.ts` |
| W11-V1 final verification | browser only |
| W11-R7 | REPORT ONLY |
| W11-D6 | REPORT ONLY |
