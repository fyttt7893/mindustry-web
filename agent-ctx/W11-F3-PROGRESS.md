# W11-F3 PROGRESS — IO + destroy-effect fixes (batch 3)

## Task summary
Apply routed IO + destroy patches:
- R4-D2: production.ts DrillBuild `version(): 1` (Drill.java:380-382)
- R4-D3: storage.ts CoreBuild write/read/version (CoreBlock.java:866-880)
- R4-D5: saveio.ts `entityio.beginRead()` at top of 3 readWorldEntities overrides (SaveVersion.java:484-520)
- R4-D8: saveio.ts readMap fires `context.onReadBuilding?.()` (SaveVersion.java:376)
- F2-routed: storage.ts CoreBuild.onDestroyed shockwaveDust + coreExplosion (CoreBlock.java L628-657)
- F1-routed: blocks-def.ts VariableReactorBlock `explosionPuddleLiquid = Liquids.slag` (VariableReactor.java L49)
- F1-routed: puddles.ts CellLiquid.drawPuddle rand order swap (CellLiquid.java L122-124)
- storage.ts: increment `state.stats.coreItemCount` on core item receive (Java BuildingComp/Logic) + hand-trace one deposit

## Ownership (batch 3)
production.ts (drill IO), storage.ts (CoreBuild IO + core-destroy FX + coreItemCount),
content/blocks-def.ts, entities/puddles.ts (CellLiquid), io/saveio.ts (beginRead/onReadBuilding lines only).

## Milestones
- [x] Read brief + R4/F1/F2 reports — DONE (context loaded)
- [x] R4-D2 production.ts DrillBuild `version(): 1` added before write() (Java Drill.java L380-382).
  Verified: no other class extends DrillBuild; BeamDrillBuild is separate (own v1). Java BurstDrillBuild
  inherits DrillBuild v1 (no override) → port-wide drill family r1 = 1:1.
- [x] R4-D5 saveio.ts `worldEntityIO?.beginRead()` added as first line of all 3 readWorldEntities
  (base L801, ShortChunk L990, LegacySaveVersion2 L1041).
- [x] R4-D8 saveio.ts `context.onReadBuilding?.()` fired inside isCenter after read/skip chunk in BOTH
  readMaps (SaveVersion.readMap → Java SaveVersion.java L376; ShortChunkSaveVersion.readMap → Java L134).
- [x] R4-D3 storage.ts CoreBuild: `commandPos` field + version()=1 + write (NaN-pair = TypeIO.writeVecNullable)
  + read (rev>=1, readVecNullable semantics incl. null on NaN) (Java CoreBlock.java L866-882).
- [x] F2-routed storage.ts CoreBuild.onDestroyed: coreCapture branch (dynamicExplosion 0/0/0 r=tilesize*size/2,
  Fx.commandSend 140, playDestroySound) else super; then Effect.shockwaveDust(40+size*tilesize, 0.5) +
  Fx.coreExplosion(team.color) (Java CoreBlock.java L628-657). NOT added: campaign spawn overlay (needs
  spawner/sector), CoreChangeEvent fire (port's world.removeBuild already fires it on the same path —
  double-fire avoided).
- [x] storage.ts coreItemCount increment in CoreBuild.handleItem (Java CoreBlock.java L840-842), before the
  capacity/incinerate check (counts incinerated items too, like Java). Keyed by item NAME (port GameStats
  convention; mapobjectives.ts reads coreItemCount[item.name]).
- [x] F1-routed blocks-def.ts VariableReactorBlock.explosionPuddleLiquid = Liquids.slag (Java
  VariableReactor.java L49 ctor). Load-order safe: instances only built in Blocks.load(), which launcher.ts
  runs AFTER Liquids.load() (L251→L254). Base PowerGeneratorBlock default stays null (PowerGenerator.java L37).
- [x] F1-routed puddles.ts CellLiquid.drawPuddle: rand order fixed — random(0.35,1) now consumed BEFORE
  random(1,2) (Java CellLiquid.java L122-125 left-to-right evaluation).
- [x] tsc: 0 errors in my 5 files (all 32 src errors are mapobjectives.ts — A7c in-progress, pre-existing).
  eslint on my 5 files: exit 0. `bun run lint` (1 of 2): clean. dev.log: compiles clean, GET / 200.
- [x] R4-D9 investigated (optional, adjacent): FALSE POSITIVE — Java Unloader.java L280 AND SwitchBlock.java L87
  both use strict `revision == 1` in v159.7; port already 1:1. No edit made (recommend closing D9).
- [x] Backward-compat check: readChunk is a bounded copy (no full-consumption validation), so pre-fix port
  saves (drill rev-0 chunks with trailing floats, core rev-0 chunks) still load; rev gates skip cleanly.
- [x] final report W11-F3.md written.
