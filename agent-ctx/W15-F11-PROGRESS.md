# W15-F11 progress — residual placement polish (4 defects from B2r2)

## Plan
1. Dashed link-preview during power-node DRAG placement (drawPotentialLinks).
2. Ctrl+diagonal line placement = 45° staircase (Java getLinePlacements ctrl branch).
3. Mouse→tile conversion floor semantics (Java tileX/tileY truncation).
4. Ghost red tint on refused placement (Pal.placeInvalid color/alpha).

## Log
- [t0] Read W15-SHARED-BRIEF.md + W15-B2r2.md. Started Java ground-truth reads.
- [t1] DEFECT 3 ground truth: Java World.toTile = `Math.round(coord/tilesize)` (World.java L174-176) — NOT
  floor/trunc. InputHandler.tileX/tileY L2105-2118 = mouseWorld − block.offset → toTile. Port world.ts L230-232
  + inputhandler.ts L3818-3827/3866-3875 IDENTICAL (JS Math.round == Java Math.round ties-to-+∞). flipPlans
  int-cast quirk (Java L1605 (int) cast) also faithfully Math.trunc'd (port L1723). → NO CHANGE (premise wrong).
- [t2] DEFECT 2 ground truth: iterateLine (InputHandler.java L2428-2505) + Placement.pathfindLine (L29-41) +
  Bresenham2.lineNoDiagonal (L140-159) + astar (L307-362: closed-at-push L334, turn cost 8 L286-289).
  Wrote exact-Java-semantics simulation (/tmp/astar3.py): conveyors (conveyorpathfinding default TRUE,
  SettingsMenuDialog checkPref) + ctrl on empty ground = **L-path in VANILLA** (turn cost 8 ⇒ 1-turn L beats
  staircase; END's parent set by first-expanded lowest-g neighbor — robust to d4 order/ties, tested 3 orders).
  Staircase = non-conveyor blocks (port lineNoDiagonal L2669-2690 ✓); PowerNode/LightBlock swapDiagonalPlacement
  (Java PowerNode L49, LightBlock L33; port blocks-def L1805/L1983 ✓) inverts it. Port iterateLine L2173-2263 +
  astar L2773-2861 line-by-line identical to Java (closed-at-push L2837-38, tileHeuristic L2748-63, validNode,
  d4 order). → NO CHANGE (B2 expectation wrong for conveyors).
- [t3] DEFECT 1 ground truth: DesktopInput.drawBottom L194-202 — during drag (mode==placing) ONLY
  drawPlan/drawOverPlan per linePlan; drawPlace (→ PowerNode.drawPlace L159-176 getPotentialLinks→drawLaser;
  Block.drawPotentialLinks L508-529) runs ONLY in the single-ghost else-branch L203-211. Vanilla desktop draws
  NO link previews mid-drag. Port L4079-4096 mirrors Java exactly (drawPlan + mixcol'd drawPlanConfigTop).
  → NO CHANGE (adding it would deviate from 1:1). Adjacent REAL gap found (mobile, out of ownership):
  MobileInput.java L428-447 draws drawPlace for the lastPlaced ghost — port mobileinput.ts drawMobileOverlays
  lacks it → noted for orchestrator/M1.
- [t4] DEFECT 4 ground truth: Block.drawPlan L830-839 + InputHandler.drawOverPlan L1838-44:
  `Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4f : 0.24f) + Mathf.absin(Time.globalTime, 6f, 0.28f))`;
  Pal.breakInvalid = #d44b3d (Pal.java L90). Port: identical formula at 6 sites (L4093/4111/4156/4289/4316/4346),
  Pal ✓ (effects.ts L315), shader mix math = arc default.frag ✓ (shaders.ts L288-291), batch mixcol plumbing ✓.
  PIXEL FORENSICS on B2's 10-drill-bare-ground.png: ghost footprint has 446 copper-ore-colored px, 4 adjacent
  control patches have 0 → screenshot was taken OVER copper ore → canPlaceOn=TRUE → ghost VALID → white-ish
  tint IS correct vanilla behavior (vanilla drill sprite palette from ref sprites confirms ghost grays unmixed
  = valid-white path). Refusal B2 saw was at a different spot. → NO CHANGE (false alarm).
- [t5] Checks: `bunx tsc --noEmit | grep -c ^src/` = 0; dev.log tail clean (no compile errors). No files
  touched → no eslint run needed. VLM runs: W15-F11-vlm07b.json, W15-F11-vlm10b.json.
- [t6] Wrote final report agent-ctx/W15-F11.md. DONE.
