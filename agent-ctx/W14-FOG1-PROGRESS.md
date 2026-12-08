# W14-FOG1 PROGRESS — fog data layer (G1+G2)

## Task
- G1: NEW src/game/mindustry/game/fogcontrol.ts — port FogControl.java verbatim minus
  threads (per-team Bits double-buffer, 25 FPS dynamic cadence, circle/hline raster,
  updateFog from unit/building sight, save chunk stubs, accessors for FOG2).
- G2: block fog data fixes — BaseTurret/CoreBlock fogRadius init formulas (D4 B2/B3),
  Turret/Radar fogRadius() overrides + forceUpdate, ForceProjector/BaseShield inFogTo→false.
- Wire logic tick → fogControl.update(). NOT the render pass (FOG2's job).

## Tree state at start (checked)
- agent-ctx/W14-F6-PROGRESS.md: DOES NOT EXIST → F6 has not landed B2/B3.
- blocks-def.ts: RadarBlock fogRadius=10 (L2217), BaseTurretBlock L2226 has fogRadiusMultiplier
  but NO init formula, CoreBlockDef fogRadius=0 (L2901). → F6 patches NOT in; I apply ALL of G2.
  (Orchestrator: if W14-F6 is dispatched, CANCEL its B2/B3 items — covered here.)
- agent-ctx/W14-FOG2-PROGRESS.md: does not exist yet either.

## Ownership
- NEW: src/game/mindustry/game/fogcontrol.ts
- EDIT: arc/util/struct.ts (Bits setRange/clear), entities/unit.ts (lastFogPos + inFogTo/isDiscovered),
  world/building.ts (updateFogVisibility/inFogTo/isDiscovered), core/vars.ts (fogControl export),
  game/logic.ts (tick wiring), content/blocks-def.ts + world/blocks/* (G2 fixes), world/blocks/defense.ts
  (Radar/ForceProjector/BaseShield/Turret fogRadius overrides).

## Milestones
- [x] Read brief + D4 + Java refs (FogControl.java 591 LOC, BaseTurret/CoreBlock/Turret/Radar/
  ForceProjector/BaseShield, arc Bits.java, BuildingComp L315-333/L580/L2227-2245/L2283-2287,
  UnitComp L61/L227-245, TeamComp L22-24, Logic.java L525-527).
- [x] **TREE-STATE RE-CHECK (mid-read)**: W14-F6 landed CONCURRENTLY — blocks-def.ts now has
  CoreBlockDef.init() fogRadius formula (L2920-2942) + BaseTurretBlock.init() formula (L2252-2262).
  → G2 B2/B3 DONE BY F6; I do NOT re-apply. My G2 = Turret fogRadius() override + forceUpdate,
  Radar forceUpdate, ForceProjector/BaseShield inFogTo→false only.
- [x] Verified: no vanilla mlog/LAccess fog ops exist (grep LAccess/LExecutor = 0 matches) —
  world-processor fog ops SKIPPED (nothing to port).
- [x] Module-graph analysis: vars.ts CANNOT statically import fogcontrol (vars→fogcontrol→world→vars
  partial-eval TDZ risk, world.ts L35 `const tilesize = Vars.tilesize`); fogControl singleton is
  exported from game/fogcontrol.ts directly (same pattern as renderer). Cycles
  building↔fogcontrol↔block are runtime-deferred-safe (same class as existing world↔tile↔block↔building).
- [x] **Unit 1 DONE** (arc/util/struct.ts): Bits extended verbatim from arc Bits.java —
  set(i)/set(i,v)/set(from,to) range [from,to) + clear(i)/clear() + checkCapacity
  (grow-to-len+1). 32-bit words (Java 64-bit; same mask math via &31 vs &63).
  Smoke-tested: range set/clear/multiword OK. tsc 0 src errors.
- [x] **Unit 2 DONE** (NEW game/fogcontrol.ts, ~700 LOC): FogControl.java verbatim minus
  threads (sync updateStatic/updateDynamic at Java's notify points; 25 FPS throttle,
  1/5 building sweep via world.builds(), unit lastFogPos events, justLoaded force-draw,
  radius+1 dynamic quirk, circle/hline verbatim midpoint raster, FogData double-buffer,
  queries isDiscovered/isVisible/isVisibleTile/getDiscovered/data/resetFog/reset/stop,
  forceUpdate, pushStaticBlocks/pushEvent, RLE write/read/shouldWrite save chunk).
  FogEvent packed number: x16@0|y16@16|team8@32|radius13@40 (53 bits, float64-exact for
  ALL 256 teams; Java is 16/16/16/8=56 bits on a long — documented deviation, values
  contract identical; round-trip smoke-tested 1280 cases OK).
  NOTE: vars.ts export DEVIATED (TDZ risk documented in file header) — singleton is
  `export const fogControl` from game/fogcontrol.ts (renderer pattern).
- [x] **Unit 3 DONE** (building.ts + unit.ts): Building.isDiscovered real body
  (BuildingComp L315-333), Building.inFogTo (L2227-2245), Building.updateFogVisibility
  (L2283-2287 → FogRenderHooks.buildingRevealed leaf hook; recache no-op documented);
  Unit.lastFogPos (UnitComp L61) + Unit.inFogTo (L227-245, d8 ring for hitSize>16).
  tsc 0 src errors.
- [x] **Unit 4 DONE** (game/logic.ts): `if (state.rules.fog) fogControl.update()` after
  updateTeamStats+updateTeamUnitStats (Logic.java L525-527; port splits Java's single
  updateTeamStats into two — fog runs after both so unit lists are fresh). tsc clean.
- [x] **Unit 5 DONE (G2 remaining; B2/B3 were F6's)**: turrets.ts TurretBuild
  +lastRangeChange (Turret.java L300), +fogRadius() override (L420-422 — block range
  field + ammo rangeChange, NOT the range() method), forceUpdate block after handleReload
  (L549-554); defense.ts RadarBuild forceUpdate wired (L63-66, verbatim order: forceUpdate
  THEN lastRadius), ForceProjectorBuild.inFogTo→false (L201-203), BaseShieldBuild.inFogTo→false
  (BaseShield.java L120-123). tsc 0 src errors.
