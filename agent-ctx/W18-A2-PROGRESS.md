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
