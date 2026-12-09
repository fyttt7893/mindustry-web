# W15-F5 unit-factory PROGRESS LOG

Task: Tank factory (Erekir tank refabricator + unit factories) renders wrong AND can't accept
items or produce units. `world/blocks/units.ts` (343 LOC) likely thin/wrong. Own:
`world/blocks/units.ts` + `world/blocks/payloads.ts` factory sections.

## Milestones

- [x] M0: Brief read, PROGRESS created. Java ref MISSING → restored: sparse-clone
  Mindustry v159.7 core/src → /home/z/mindustry-ref/mindustry + Arc @208a754044
  (unshallow + checkout) → /home/z/mindustry-ref/arc. Available for the wave.
- [x] M1: Read Java UnitFactory.java (500L), Reconstructor.java (430L), UnitBlock.java,
  PayloadBlock.java, Drawf.construct L556-603, Shaders.build=unitbuild.frag,
  BuildingComp update/consume/drawItemSelection/status, Blocks.java L6269-6520 defs.
  Port state: units.ts = 343L thin impl (no acceptItem, no payload system use, direct
  spawn at front, draw = region+out+6px unit icon — WRONG). payloads.ts (2127L, W10-B2)
  has FULL PayloadBlockBuild/UnitPayload/moveIn/moveOut — factories just don't use it!
  Content defs (blocks.ts L4588-4810) verified 1:1 vs Java Blocks.java (sizes/power/
  plans/upgrades/constructTime all match). Stats display (dialogs-info L2292/2393) 1:1.
  Infra verified present: team.activateUnitFactories(), state.rules.unitBuildSpeed(team)/
  unitCost(team), Effect.shake, Fx.producesmoke/spawn, Events/UnitCreateEvent,
  Trigger.cannotUpgrade, contentUnlockedNow (research.ts), Building.created/overwrote/
  drawSelect/relativeTo/status()/senseObject, drawZ+Layer.blockOver, Lines.lineAngleCenter,
  Mathf 3-arg sin, Draw.mixcol/z/alpha, unitbuild.frag in public/assets/shaders.
  Atlas: ground/air/naval-factory + factory-{in,out,top}-{3,5,7,9}[-dark] +
  tank/ship/mech-fabricator[-top] + reconstructor[-top] regions all present;
  unit fullIcons are 'unit-<name>-full' (port naming). icon-tree/cancel/warning
  regions ABSENT (font glyphs in vanilla — overlay draws no-op, pre-existing).
- [x] M2: units.ts REWRITTEN (343 → 852 LOC): UnitBuild base + payload-producing
  UnitFactoryBuild + payload ReconstructorBuild + drawConstructUnit (CPU port of
  unitbuild.frag) + drawItemSelection. payloads.ts: exported findFactoryRegion.
- [x] M3: tsc --noEmit — 0 errors in units.ts/payloads.ts (remaining src errors are
  parallel-agent in-flight files: ui/dialogs.ts F10, ui/blockinv.ts+ui/hud.ts F6).
  eslint on my 2 files: clean. Launcher module graph imports OK (no TDZ break;
  units.ts-standalone TDZ is an entry-order artifact, launcher path verified OK).
- [x] M3b: HEADLESS PRODUCTION TEST (bun, real content + applyBlockBehaviors):
  ground-factory: created→plan 0, acceptItem silicon true / copper false,
  getMaximumAccepted silicon 60 (= nova 30×2 — Java initCapacities semantics),
  itemCapacity warmed 60, produced dagger payload in EXACTLY 900 ticks (plan.time),
  items consumed to 0, shouldConsume false with payload. tank-refabricator:
  acceptUnitPayload(stell) true, acceptPayload(self) true, stell→locus in EXACTLY
  1800 ticks, constructingUnit false after (offload branch). tank-fabricator:
  !configurable → plan forced 0. ship-refabricator accepts elude. ALL OK.
- [x] M4: Final report written → agent-ctx/W15-F5.md (cross-file patches:
  blockconfig plan UI, blocks-def outputsItems, hud bars, display row, apply gap list).

## DONE — final report at agent-ctx/W15-F5.md
