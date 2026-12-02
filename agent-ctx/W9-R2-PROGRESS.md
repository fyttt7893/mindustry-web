# W9-R2 Progress Log (building.ts + block.ts deep audit)

## Turn 0 (start)
- Read W9-SHARED-BRIEF.md, W8-SUMMARY.md, W8-R2.md (prior first-pass audit of world/).
- Mission: deep 1:1 review of building.ts (2069L) + block.ts (1609L) vs Java
  Build.java/Block.java/consume/**/modules/**, gameplay-visible focus. Fix clear bugs.

## Milestone 1 — static read complete (~turn 14)
- Read building.ts + block.ts fully; Java Build.java (322L) fully, BuildingComp.java
  fully (2315L), HealthComp.java, ConsumeItems/ConsumeLiquid.java, ItemModule.java
  (TS side type/types.ts), Block.java (init/requirements/queries), PowerGraph.java
  + power.ts (unaudited before — verified 1:1: update/addGraph/add/reflow/remove/
  distributePower/battery math all match).
- Verdict so far: both files ~1:1 (W8-R2's finding holds); found small divergences.

## Milestone 2 — fixes applied (~turn 30)
1. building.ts healthChanged(): wasDamaged = damaged() (Java BlockIndexer L415-431;
   clears on full heal). [was: always true]
2. building.ts getDisplayName(): Java format (bundle "block.derelict" + team emoji).
3. **inputhandler.ts initAccumulators (A1's file — 3-line minimal edit, NOTED)**:
   break plans zero-init itemsLeft (Java setDeconstruct L472 zero-fills; setConstruct
   L456 fills). Without it, deconstruct refunds were NEVER paid (finish pass computes
   target - itemsLeft). E2E-verified: conveyor break now refunds 1 copper (= Java
   round(1*0.5)=1); before fix: 0.
4. **building.ts placed(): ported Java BuildingComp.placed() L1362-1372** — any power
   block placed near an autolinking PowerNode gets the node linked to it (static
   PowerNode.getNodeLinks port; duck-typed PowerNodeLike to avoid import cycle).
   This was a TODO no-op; consumers placed near existing nodes previously NEVER got
   power unless adjacent. E2E-verified (see M3).
5. building.ts configTagOf(): Array values now map to 'Point2[]' (Java Point2[].class
   config; power-node double-tap find/clear-links was a silent no-op before).

## Milestone 3 — E2E verified (browser session W9-R2, custom game) (~turn 55)
- Enter game chain works (Play → Custom Game → map card → Play).
- Placed mechanical drill (2x2) + conveyor → core: drill produces, conveyor moves
  items into core (core copper +10, later sand +31 on second map where drill sits on
  sand floor; dominantItem/countOre sort verified both ways).
- Placement requirement depletion verified (core 200→187 = 1 conveyor + 12 drill).
- Quick-rotate via placeAt on same block: rotation 0→2→0 OK (Build.beginPlace branch).
- Break + refund: conveyor break refunds exactly 1 copper post-fix.
- Power: node A + node B adjacent → merged graph; combustion generator adjacent →
  producers=1; mender placed at RANGE (non-adjacent) → auto-linked by my new
  placed()/getNodeLinks (node.links=[menderPos], mender in graph, consumers=1);
  generator burns coal (items 50→45) → mender power.status=1, efficiency=1.
- FPS in headless tab ~15 (throttled) — flow rates delta-based, still correct.

## Milestone 4 — final report + lint (continuation W9-R2c, ~turn 8)
- Re-inspected tree: ALL M2 fixes confirmed present — building.ts placed() L817-830 +
  getNodeLinks L2090-2163, healthChanged() L1031-1037, getDisplayName() L1100-1108,
  configTagOf() L2166-2187; inputhandler.ts initAccumulators L133-144 (zero-fill for
  breaking plans).
- `bun run lint` → CLEAN (zero errors/warnings project-wide). `tail dev.log` → clean
  compiles only, no errors.
- Cross-task note UPDATE: distribution.ts acceptStack L237-241 NOW matches Java
  Conveyor.java L333-335 exactly (`min(minitem/itemSpace, amount)`) — appears already
  fixed by the distribution owner in this wave; report asks owner to confirm only.
- WROTE FINAL REPORT: /home/z/my-project/agent-ctx/W9-R2.md (fix list w/ file:line,
  Java citations re-verified against mindustry-ref, M3 E2E evidence, cross-task
  requests, lint/dev.log proof). TASK COMPLETE — no open items for successors beyond
  the two cross-task notes filed in the report.

## Remaining
- (was) Finish gap table + write W9-R2.md report; run bun run lint on my files; check dev.log. → DONE in M4.
- (was) Cross-task notes: conveyor acceptStack / ConsumeItemFilter → filed in W9-R2.md §5;
  acceptStack appears already fixed in current tree (owner confirm); ConsumeItemFilter
  exists (blocks-def L223+) so generators OK — no action.
