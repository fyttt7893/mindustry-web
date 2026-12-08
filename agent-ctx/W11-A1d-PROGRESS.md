# W11-A1d Progress — construction finish (final slice)

## Task summary
Predecessors: A1 (833L), A1b (973L + input wiring), A1c (died mid-edit during
"[t3] buildblock 7 polish fixes + inputhandler B1-B4 + shouldSkip + decon-resume").
tsc currently compiles. My job: diff A1c's plan vs code (complete missing items),
apply R5 buildblock B1/B2 + LOWs B4-B7, verify/implement R5-noted integration
gaps (quickRotate/instantBuild/placeBegan/derelict), save round-trip hand-trace,
tsc+lint. NO browser.

## Ownership
world/blocks/buildblock.ts, input/inputhandler.ts, world/tile.ts, world/world.ts,
world/building.ts (non-hooks), io/saveio.ts, ui/blockconfig.ts.

## Milestones
- [t0] Brief (batch-4 addendum), A1/A1b/A1c progress, R5, R2b Part B read.
- [t1] DIFF A1c t3 plan vs code — MOSTLY LANDED already:
  buildblock: constructColor init in setConstruct/setDeconstruct (=R5 B2) ✓ L134/L168;
  deconstructAmount stale re-init guard ✓ L357; previous-underlay without
  visualRotationOffset (=R5 B3) ✓ L546-552; BlockBuildBeginEvent AFTER site ✓ L855/L897;
  dead=true ✓ L886. inputhandler: shouldSkip ✓ L2001; fallback-to-closest ✓ L2226;
  plan.stuck ✓ L2237; decon-resume flipSiteToConstruct ✓ L2111; R2b B1 ✓ L1399+boundsGrowContains;
  B2 ✓ L1512 lineReplacement; B3 ✓ lastSchematic=null ×6; B4 ✓ L1940 plan.bounds overlap.
  STILL MISSING (my edits): R5 B1 (Layer.blockBuilding reveal), B4 (tapped decon),
  B5 (checkRequired !infinite), B6 (isOverPlacementLimit), B7 (comment),
  checkSolid (Java L193), placeBegan hooks (Java L140/L159/L118 + beginPlace
  L131), derelict-repair branch (Build.java L95-118), quickRotate exact (drop
  rotate conjunct + BuildRotateEvent), sandbox-instant Java-exact (instant =
  instantBuild && infiniteResources → all-plans loop, BuilderComp L101-104),
  hasAll isRotation/derelict clauses (L169-172), shouldSkip exclusions (L246),
  site-match derelict-team exception (L196), previous-after-prop-break order
  (Java L120-136), prop-break FX mapColor (Java L123).
- [t2] Java re-read: ConstructBlock.java FULL, Build.java FULL, BuilderComp.java
  L76-235, BuildPlan.java L69-81, Block.java canReplace/placeBegan stubs,
  Turret.placeEnded L270, CoreBlock.placeBegan/beforePlaceBegan L204-236,
  Rules.derelictRepair=true default, Tile.remove=setBlock(air), state.isEditor
  == rules.editor (buildings don't update there → editor instant shortcut must stay).
  Port facts: drawZ/flushZ pattern established (heat/defense/transport2);
  Layer.blockBuilding=40; placeBegan/placeEnded/beforePlaceBegan stubs exist in
  block.ts L1242-46; isOverPlacementLimit ✓ block.ts L1212; TurretBuild.placed()
  does NOT snap turRotation (cross-file patch for report); PowerModule.links ✓;
  Fx.rotateBlock ✓; sound blockRepair ✓ registered; editor uses setBlock directly
  (placeAt never called in editor UI); Floor branch of constructFinish dead path
  (Block.isFloor stub false; floors unreachable via placeAt).
- [t3] EDITS LANDED (tsc 0 src errors, lint run-1 CLEAN, dev.log GET / 200):
  buildblock.ts (1076L): R5-B1 drawZ(Layer.blockBuilding) reveal (prev underlay
  stays immediate, Java L255-257 outside Draw.draw); R5-B4 tapped() decon guard
  dropped; R5-B5 checkRequired `remove && !infinite` (team.rules().infiniteResources
  || state, Java L403); R5-B6 canFinish=isOverPlacementLimit; R5-B7 spark comment
  honest; checkSolid override (Java L193-195); placeBlockSite: derelict-repair
  branch (Build.java L95-118 exact: changeTeam/enabled/power-links/checkAllowUpdate/
  updateProximity/onRepaired/tileChanges/FX/blockRepair sound/BlockBuildEndEvent),
  `previous` read AFTER prop-break (Java L120→L136), prop-break FX +mapColor (L123),
  beforePlaceBegan/placeBegan hook calls (L140/L159); constructFinish: placeEnded
  call + FX→placeEnded→event order (Java L113-120).
  inputhandler.ts (3322L): BuildPlan.isRotation/isDerelictRepair (BuildPlan.java
  L71-81); placeAt quickRotate exact (dropped `rotate` conjunct, BuildRotateEvent,
  Java L82-92) + instantBuild-blocks path Java L129-134 (begin event + placeBegan +
  constructFinish); breakAt instant only state.isEditor (port-only: editor skips
  building updates); sandbox instant re-routed through the plan queue —
  updateBuildPlans all-plans loop when rules.instantBuild && rules.infiniteResources
  (BuilderComp L101-104; sites finish same-frame in their updateTile: launcher
  order control.update→logic.update verified); hasAll isRotation+derelict clauses
  (L169-172); shouldSkip isRotation/isDerelictRepair exclusions (L246-251);
  site-match derelict-team exception (L196); chainNext DuctBuild→ConduitBuild
  (R2b B5, ChainedBuilding.java — conduit next derived from faced tile, no cached
  next in port).
- [t4] SAVE ROUND-TRIP: (a) byte-trace probe (/tmp/w11a1d-trace.ts, real arc/io):
  mid-construction duo site (progress .5, acc 17.5/17.5, itemsLeft 18, prev=air,
  cur=duo) → 21 bytes [3F000000|0000|000C|01|418C0000×2|00000012], read-back
  exact, 0 remaining, sentinel 0xFF confirmed — PASS. (b) write/read bodies NOT
  touched by my edits; Onset (v11, 743 chunks, 0 build1-4 — R4) unaffected;
  parse probe re-run: 5 world processors decode (152/156/156/166/137B chunks).
  Remaining src tsc errors: 0 (dialogs-campaign getLockedText from A6d resolved
  by them mid-run). Lint: 0 problems (run 1; run 2 unused).
- [t5] Cross-file patches NOT applied (outside ownership): TurretBuild.placed()
  + turRotation snap (Java Turret.placeEnded L270-275); CoreBlock core-upgrade
  beforePlaceBegan/placeBegan/nextItems (CoreBlock.java L204-236, no port
  nextItems plumbing at all); block.ts Block.bounds setCenter-vs-setPosition
  (A1c's local helper already works around it).
