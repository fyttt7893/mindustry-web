# W11-A1 Progress — BuildBlock construction system (build time + animation)

## Task summary
Port Mindustry BuildBlock: placing a block creates a BUILD SITE consuming resources over time,
built by a unit (incl. player), full construction/deconstruction animation. Fix complaint #4
(instant placement).

## Ownership
NEW `world/blocks/buildblock.ts`, `world/building.ts`, `world/block.ts` (build fields),
`world/tile.ts`, `world/world.ts`, `input/inputhandler.ts` (placement→site),
`io/saveio.ts` (persist progress), `ui/blockconfig.ts` (requirements display),
build1-4 rows + in-place build-field additions in `content/blocks.ts`.

## Milestones
- [t0] Brief read; progress file created. Starting Java reference reading.
- [t1] Java refs at /home/z/mindustry-ref are NOT present in this sandbox (verified:
  no BuildBlock.java/BuilderComp.java anywhere on disk). Falling back to (a) the port's
  existing cited ConstructBlock ports in inputhandler.ts (construct/deconstruct accounting,
  cited v159.7-exact by a previous wave), (b) my knowledge of ConstructBlock.java/BuilderComp.java
  semantics, (c) public/assets/shaders/blockbuild.frag + buildbeam.frag (the actual shader
  sources) for the construction animation math. All citations will be marked accordingly.
- [t2] TS state mapped: inputhandler.ts already queues plans + progresses them via a
  "core builder" (NO world site, NO animation — block pops at completion; complaint #4).
  ConstructBlockDef (build1..16) already registered in content/blocks.ts L746-750 (save-critical
  order OK). Building.writeAll/readAll dispatch virtually → ConstructBuild write/read overrides
  persist automatically (saveio needs no format change). blockrenderer hasDrawOverride routes
  my draw() correctly. Player unit (evoke, Onset) buildSpeed=1.2 ✓. Fx.colorSpark/pal/…
  all exist; Layer.buildBeam=122 exists; Draw.mixcol = blockbuild blend() equivalent ✓.
  No world-space shader swap possible (batch caches attr/uniform locations from ctor shader)
  → construction reveal implemented on CPU with textured quads, exact blockbuild.frag math.
- [t3] Writing world/blocks/buildblock.ts (ConstructBlock class + ConstructBuild + site
  completion FX + beam) — in progress.
