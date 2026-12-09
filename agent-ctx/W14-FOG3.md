# W14-FOG3 — G4 gameplay integration + E2E fog verification (FINAL)

## Implemented vs D4 plan (G1-G6)
| Unit | D4 spec | State | Owner/notes |
|---|---|---|---|
| G1 data layer | fogcontrol.ts | ✅ FOG1 | verified vs FogControl.java; sync threads, 25 FPS, RLE |
| G2 block fog data | radius init/forceUpdate | ✅ F6+FOG1 | verified in tree (blocks-def L2291/L3021, turrets L864, defense L1464) |
| G3 render pass | fogrenderer.ts @ z=155 | ✅ FOG2 | verified: flushZUpTo(155)+drawFog+flushZ+renderRange in renderer.ts L751-770 |
| G5 minimap | realBlock/unit skip/overlay | ✅ FOG2 | activated by FOG3's correct wasVisible maintenance |
| G6 save chunk | static-fog-data RLE | ✅ FOG2 | read/write order = Java SaveVersion (verified) |
| **G4 block draw gate** | BlockRenderer L723-745 | ✅ **FOG3** | visible=`build==null\|\|!inFogTo`; draw iff `visible\|\|wasVisible`; flags set only when visible; first-visible → markShadowAround+minimap.update |
| **G4 unit draw skip** | UnitType.draw L1469-71 | ✅ **FOG3** | drawUnit + drawUnder (shadow pass — shadows live inside Java's gated draw) |
| **G4 targeting fog** | Units.java L304 | ✅ **FOG3** | groups.ts closestEnemy `e.inFogTo(team)` (all turret/AI/bullet targeting funnels here) |
| **G4 validPlace fog** | Build.java L252 | ✅ **FOG3** | inputhandler validPlaceIgnoreUnits per-tile static-fog isDiscovered term |
| **G4 ConstructBlock** | L61-68/L108-111/L147 | ✅ **FOG3** | constructFinish (builder-team quirk), deconstructFinish (player team), derelict-repair (all 3 FX+sound) |
| **G4 updateShadow wiring** | BuildingComp L2283-87 | ✅ **FOG3** | public blockrenderer.updateShadow(Building) + FogRenderHooks.buildingRevealed → updateShadow+minimap.update |

## What changed (FOG3, ~120 LOC across 7 files)
- `graphics/blockrenderer.ts`: drawBlocks fog gate + gated wasVisible/visibleFlags set + first-visible hooks; NEW public updateShadow(Building) (Java L873-882).
- `graphics/unitrenderer.ts`: drawUnit + drawUnder inFogTo skips.
- `entities/groups.ts`: closestEnemy fog term (+comment; runtime-import-free preserved).
- `input/inputhandler.ts`: validPlace static-fog term + fogControl import.
- `world/blocks/buildblock.ts`: 3 isVisibleTile FX/sound gates + fogControl import.
- `graphics/renderer.ts`: buildingRevealed now also calls blockrenderer.updateShadow; stale comments fixed.
- `game/fogcontrol.ts`: FogRenderHooks wiring-attribution comments corrected (no code change).

## Java citations
BlockRenderer.java L723-745 (draw gate) / L873-882 (updateShadow); UnitType.java L1469-1471 + L1493-1495 (draw gate incl. shadow); Units.java L304 (closestEnemy inFogTo); Build.java L252 (validPlace) + L110-114 (derelict-repair gate); ConstructBlock.java L61-68 (player-team deconstruct), L108-111 (builder-team construct quirk), L147-149 (playRepairSound); BuildingComp.java L2227-2245/L2283-2287 (inFogTo/updateFogVisibility, FOG1-verified); MinimapRenderer.java L380-383 (realBlock).

## Self-check
- tsc: 0 src errors after EVERY unit (pre-existing agent-ctx/sdk noise ignored). lint: clean (run once).
- E2E static trace (full chain verified, see PROGRESS): Erekir launch (rules.fog before world load — game.ts L198) → ResetEvent/WorldLoadEvent → pushStaticBlocks+updateStatic → logic tick fogControl.update (25 FPS dynamic, 1/5 sweep) → FogRenderHooks.handleEvent → renderer z=155 composite → minimap realBlock/overlay. Save round-trip order matches Java. Ground Zero (fog=false): every gate short-circuits identically to pre-fog behavior; D4-B1 wasVisible FX fix preserved (now correctly gated). AI teams (malis) see through fog per Team.isAI short-circuit — Java-exact.
- KEY FIX beyond adding gates: wasVisible was previously set UNCONDITIONALLY in drawBlocks (landed as the D4-B1 FX fix) — under rules.fog that revealed every on-screen-but-fogged building (minimap realBlock gate defeated). Now gated on `visible`, Java-exact.

## Remaining (cross-file / future)
- Browser live-verify (orchestrator): Onset fog composite, minimap overlay, hidden enemy bases, build-in-undiscovered rejection, radar reveal, save/load.
- Pre-existing gaps noted (NOT regressions): groups.ts missing `e.team == Team.derelict` filter + derelict early-out (needs lazy Team handle in the import-free module); OverlayRenderer unit indicators + PlayerComp.drawName unported entirely; Schematics wasVisible preview gates skipped (documented dialogs-schematics L613); env renderers (erekir space @ fogOfWar+1) unported; optional FX gates (StatusEffect/Tank/Legs/Mech) — cosmetic only.
- Report patch for F-series (outside ownership, groups.ts adjacent): add `e.team.id === 0` derelict filter or a lazy `TeamHandle` registrant to make closestEnemy fully Java-exact.
