# W11-A1c Progress — finish + verify BuildBlock construction system (2nd resume)

## Task summary
Predecessors: A1 (buildblock.ts 833L), A1b (973L: Java save format rewrite + inputhandler site wiring,
drift list (b)-(l) + t3 lazy-site restructure left UNVERIFIED). R4 D1 255-sentinel fix applied by
orchestrator. My job: verify + fix remaining drift items, lazy site creation, R2b B1-B4 input patches,
blockconfig construct-requirements display, save round-trace, tsc+lint.

## Ownership
world/blocks/buildblock.ts, input/inputhandler.ts, world/tile.ts, world/world.ts,
world/building.ts (non-hooks), io/saveio.ts (construct sections), ui/blockconfig.ts,
build rows in content/blocks.ts.

## Milestones
- [t0] Brief (incl. batch-3 addendum), A1/A1b progress, R2b Part B, R4 read. Reading current code.
- [t1] Java re-read: ConstructBlock.java (full), Build.java (full), BuilderComp.java (full),
  InputHandler.java removeSelection/updateLine, DesktopInput lastSchematic, Block.java
  canReplace/bounds/getReplacement, Conveyor/Duct/Conduit getReplacement, Placement.calculateBridges,
  BuildPlan.bounds/isRotation, arc Rect (setCenter/grow/strict contains).
- [t2] VERIFICATION RESULTS vs drift list (b)-(l): ALL landed in buildblock.ts 975L —
  (b) deconstructThreshold reads TARGET block (L377) + buildN rows don't set it ✓;
  (c) health model: buildN health=10 (blocks-def L818), constructFinish carries healthf (L757/765),
      decon site 10*prevPercent (L878), no health=block.health*progress anywhere ✓;
  (d) previous full-alpha + same-size-only keep ✓ (residual: previous drawn WITH visualRotationOffset,
      Java L256 has none — fixing); (e) no progress bar ✓; (f) construct guards L295-300 ✓;
  (g) buildCost ✓; (h) onDestroyed L418-428 ✓; (i) tapped→re-queue (addFirst = Java addBuild(plan,false)) ✓;
  (j) deconstructSite prevPercent/instantDeconstruct/onDeconstructed ✓ (event order drift: Java fires
      BlockBuildBeginEvent AFTER site creation — fixing; + dead=true L53);
  (k) constructFinish healthf+configured+playerPlaced ✓; (l) tsc pending.
  t3: LAZY site creation ✓, ONE plan/frame ✓, offset range check (B7) ✓.
  MISSING (to fix): shouldSkip (Java L126/L246-251) for in-range plans + fallback-to-closest +
  plan.stuck update (L220); place-over-own-decon-site should RESUME construction (Java L196 +
  construct() wasConstructing) — port drops the plan; constructColor init in setConstruct/setDeconstruct
  (Java L447/L466); deconstructAmount stale-array re-init guard (Java L352-355).
  blockconfig.ts construct panel: ALREADY DONE by A1b (buildConstructConfig L358-381) ✓.
  B1-B4: B1 missing (L1316 no construct clause/bounds/derelict-same-type), B2 missing,
  B3 missing (2 null-sites), B4 missing (±1 window instead of bounds rect).
  NOTE: port Block.bounds (block.ts L1190) uses setPosition = TOP-LEFT at center — Java setCenter
  (Block.java L1010) — defect outside my ownership; using local helper + report patch.
- [t3] EDITING: buildblock.ts (7 polish fixes), inputhandler.ts (B1-B4 + shouldSkip + decon-resume).
