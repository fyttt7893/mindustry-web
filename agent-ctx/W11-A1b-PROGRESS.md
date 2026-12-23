# W11-A1b Progress — finish BuildBlock construction system (integration)

## Task summary
Predecessor W11-A1 wrote world/blocks/buildblock.ts (~833L, syntactically complete,
registered in content/blocks.ts). NOT done: placement still goes through inputhandler's
instant "core builder" path instead of world build sites. My job: verify buildblock.ts
against the REAL Java (now available), integrate placement → ConstructBuild site → unit
approach + build beam + requirements over time → completion; deconstruction; cancel/refund;
save round-trip; rubble/puddles per A3/R1; blockconfig requirements display.

## Ownership
world/blocks/buildblock.ts, input/inputhandler.ts, world/tile.ts, world/world.ts,
world/building.ts, io/saveio.ts, ui/blockconfig.ts, build rows in content/blocks.ts.

## Milestones
- [t0] Brief + predecessor progress read. Java ref NOW FULLY AVAILABLE. Reading Java sources.
- [t1] Read real Java: ConstructBlock.java (full), BuilderComp.java (full), Build.java (full),
  DesktopInput.java (plan interactions), Block.java (buildTime/deconstructThreshold=0 default,
  health), Tile.setBlock, OverlayRenderer L215-231 (drawSelect on hover). Read port state:
  buildblock.ts 834L, inputhandler.ts 2820L (integration MORE done than handoff said:
  placeAt→placeBlockSite + updateBuildPlans + beams + Q-clear all exist), blockrenderer
  hasDrawOverride routes ConstructBuild.draw, saveio writeAll/readAll dispatches virtually.
- [t2] DRIFT LIST vs real Java (to fix in buildblock.ts):
  (a) save format NOT Java's (Java: f progress, s prevId, s curId, b(-1|len), per-i acc.f
      totalAcc.f itemsLeft.i; version()=1) — rewrite.
  (b) deconstructThreshold: Java default 0 on Block; predecessor set 0.05 on buildN + checks
      buildN's — fix to target block's threshold.
  (c) health model: vanilla sites have buildN health=10 (ConstructBlockDef ✓), fraction carries
      to finished block (constructFinish healthf), decon site health = 10*prevPercent —
      predecessor's "health = block.health*progress" is drift; remove.
  (d) previous-block-under drawn at 0.5 alpha — Java full alpha; and previous kept only when
      same size (Build.beginPlace L153).
  (e) progress bar under site — NOT vanilla, remove.
  (f) construct() missing requirements-length re-init guard (Java L290-292).
  (g) buildCost field (Java setConstruct/setDeconstruct/read).
  (h) missing onDestroyed (blockExplosionSmoke + rubble w/ hasSurface, Java L231-237).
  (i) tapped() should re-queue plan (Java L203-211), not sandbox-instant-finish.
  (j) deconstructSite misses prevPercent health + instantDeconstruct + onDeconstructed
      (Build.beginBreak L30-60).
  (k) constructFinish misses healthf carry + config apply via configured() (Java L75-99).
  (l) 3 tsc errors (this.block null).
- [t3] INTEGRATION restructure (inputhandler.ts): site creation is EAGER (placeAt creates
  site immediately) — vanilla is LAZY (BuilderComp L163-195: site created when builder in
  range + core has ≥1 of each req). Also player registers as builder on ALL in-range sites
  → all build in parallel; vanilla = ONE plan (queue head) per builder per frame. Restructure
  updateBuildPlans to Java's model (validatePlans + first actionable in-range plan only,
  shouldSkip for stuck/no-resource plans).
