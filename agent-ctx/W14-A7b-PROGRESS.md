# W14-A7b PROGRESS — BeamNode placement preview missing (round-7 item 9)

## Task
Laser/beam node (Erekir) shows NO placement preview while choosing a position.
Might be hidden under the cursor sprite. Diagnose + fix.

## Ownership
- `src/game/mindustry/world/blocks/powerblocks.ts` BeamNode sections
- `src/game/mindustry/graphics/drawf.ts` preview helpers
- inputhandler: report patches ONLY

## Plan
1. Read W12-A3c.md + W12-SHARED-BRIEF batch-4 addendum (landed preview pipeline).
2. Check W13-R3-D1 placement-dispatch guard FIRST (prime suspect): does it suppress
   BeamNode.drawPlace when beam node IS the selected block?
3. Static diff BeamNode.drawPlace/drawPlan/drawConfigure vs Java BeamNode.java
   (dashed laser to potential links, ghost sprite, tint, z-order vs cursor).
4. Fix; verify Serpulo power node preview unaffected.
5. Typecheck after each unit.
6. SHORT browser session at END (after V1b/D1b done).

## Milestones
- [start] Brief read; proceeding to context files.
- [diagnosis] PRIME SUSPECT CLEARED: the W13-R3-D1 guard (production.ts L1362) excludes
  only `BeamDrillBlock`/`WallCrafterBlock` instances; the beam node is `BeamNodeBlock`
  (blocks.ts L3111) — `drawPowerBlockPlace` → `isBeamNodeBlockName('beam-node')` →
  `drawBeamNodePlace` IS reached (static). drawBeamNodePlace diffed 1:1 vs Java
  BeamNode.drawPlace L71-105 (range=10 ✓, dash endpoints ✓, square rot 0 ✓,
  isPowerNodeBlock name-set ≡ instanceof PowerNode incl. beam-link ✓). powerblocks.ts
  BeamNode sections need NO changes.
- [diagnosis] ROOT CAUSE (matches "没有预览图" = no preview IMAGE): inputhandler.drawPlan
  L3834 `findRegion(block.icon())` — Block.icon() = `block-${name}-full` with NO
  fallback (block.ts L993), but the extracted sprites.aatls ships only 256
  `block-*-full` regions (multi-drawer blocks: conveyors/drills/turrets/crafters).
  Parsed the atlas with the port's own parseAatls logic: `block-beam-node-full` NO,
  `beam-node` YES. So the ghost sprite silently early-returns → NO ghost image for
  beam-node, beam-tower, beam-link, power-node(-large), surge-tower, copper/titanium/
  beryllium walls, junction, router, sort, combustion-generator… Java resolves
  fullIcon via the UnlockableContent.loadIcon 6-step find chain (L108-118) falling
  back to the base sprite.
- [diagnosis] "Hidden under cursor" theory RULED OUT: port cursor is CSS platform-level
  (arc/graphics/cursor.ts) like Java — cannot cover in-canvas geometry.
- [predecessor] W14-A7 actually landed ONE partial edit before dying (its PROGRESS
  shows full diagnosis + the 2-level planRegion helper, but no wiring/report):
  read W14-A7-PROGRESS.md — diagnosis independently reproduced and extended.
- [fix LANDED] drawf.ts `Drawf.planRegion` upgraded from 2-level to the EXACT Java
  chain (UnlockableContent.java L108-118; fullOverride step skipped — Java default ""
  never resolves, port Block has no such field): block-<name>-full → <name>-full →
  <name> → block-<name> → <name>1. tsc src/: 0 errors; scoped eslint drawf.ts clean.
  powerblocks.ts BeamNode sections: NO changes needed (verified 1:1 vs the RESTORED
  Java tree: drawPlace L71-105, getNodeLinks L115-139, couldConnect L162-187,
  drawLaser L141-153; beam-link instanceof PowerNode ≡ name-set incl. beam-link).
- [guard verdict for W14-R2] production.ts L1362 guard is Java-faithful (BeamDrill.java
  L138 + WallCrafter.java L131 override drawPlace WITHOUT super) and does NOT touch
  BeamNode dispatch. No action needed.
- [cursor verdict] CSS platform-level cursor, 64x64 sprites w/ center hotspot
  (arc Cursor w/2,h/2) — 1:1 vanilla; cannot be the cause; no z-fix needed.
