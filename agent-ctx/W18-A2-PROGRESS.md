# W18-A2 PROGRESS (distribution rendering)

## Task list (items 11, 12, 14, 22, 23, 29, 31)
- [ ] Item 11: Erekir duct parallel-adjacent to item-output building — first duct tile texture wrong vs Java Duct autotiling
- [ ] Item 12: dragging duct into another duct — vanilla special handling (Duct.java blends/writeTo/readBlend)
- [ ] Item 14: duct router build preview wrong
- [ ] Item 22: Serpulo conveyor ITEM texture tearing
- [ ] Item 23: floor tile texture tearing
- [ ] Item 29: ItemSource rendering wrong (distribution.ts L2900)
- [ ] Item 31: duct placement preview doesn't handle duct connections/blend preview
- [ ] Verify W17 claims live: autotiler plan-region ghosts (duct/conveyor/conduit/router), item-source rate limit
- [ ] bun run lint on owned files; final report → agent-ctx/W18-A2.md

## Log
- (start) Reading brief, creating this file. Next: read Java references + current TS code.
- Read Java: Duct.java, DuctRouter.java, Autotiler.java (world/blocks/), ItemSource.java
  (blocks/sandbox/), Placement.java calculateBridges, Blocks.java (itemSource default
  itemsPerSecond=100, no override). TS: distribution.ts autotiler core + DuctBuild +
  DuctRouterBuild + ItemSourceBuild; inputhandler.ts drawPlan ghost path (L4827-4895),
  allGhostPlans (L4809), calculateBridges* (L2661-2877).
- FINDING (item 29, pre-live): ItemSourceBuild.updateTile hardcodes limit=60/20
  (distribution.ts L3124) but Java default itemsPerSecond=100 (Blocks.java L6715 no
  override; ItemSource.java L18) → port rate is 5x too slow. Also missing produced()
  (stats) — minor. Fix planned: read st().itemsPerSecond ?? 100.
- Ghost path for autotiler families EXISTS (inputhandler.ts L4857-4873, W17) — needs
  live verification for items 14/31.
- DuctRouter.drawPlanRegion TS (distribution.ts L1418-1423) matches Java L60-63
  (base unrotated + top at rot*90) — verify live (item 14).
- Next: live reproduction in browser (boot :3000), Erekir map for items 11/12/14/31,
  Serpulo for 22/23/29.

## R4 (re-dispatch) log
- 3rd agent died pre-fix: git tree clean (only bce5da4 in-flight commit from others:
  batch/region/shaders UV highp + quarter-texel 1x1 inset — B1's work). NO distribution.ts
  changes landed. 3rd agent's r3-* screenshots = menu navigation only (last = blank white
  r3-state.png 20:40).
- C1 comparator read (W18-C1-PROGRESS.md tail): Autotiler+blendFinder+getTiling EXACT;
  ItemSource limit 60/20 wrong (Java 100 → 5x slow), produced() missing, drawPlanConfig
  missing; Conveyor per-item deterministic Draw.z L174-175 missing (item 22 candidate);
  floor blend logic OK (item 23 = UV/atlas); building.ts relativeToEdge computes THIS
  block's edge (port compensates via relativeToEdgeOf in distribution.ts — OK for ducts).
- StaticMeshRenderer (floor cache) reuses the shared sprite-batch shader program →
  B1's highp fix automatically covers cached floor meshes too.
- Code verified present & 1:1 already: DuctBuild draw/accept/handle (L1593-1761),
  DuctRouterBuild (L2583-2706), drawDuctPlanRegion + getPlanTiling ghost path
  (distribution.ts L1362-1436; inputhandler.ts L4857-4873 dispatch), handlePlacementLine
  duct → calculateBridgesDirection(ductBridge, hasJunction=false, avoid=Duct|Stack|Conv)
  (inputhandler.ts L2860-2864) = Java Duct.java L123-128.
- Confirmed missing (to fix): ConveyorBuild.draw per-item z (distribution.ts L457-472);
  ItemSourceBuild.updateTile limit hardcoded 60/20 (L3124) + produced() + drawPlanConfig.
- Booting live session now (Erekir: 11/12/14/31 + 29; Serpulo: 22/23).
- hmr-block-test 00:02:25
