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

## R6 (6th re-dispatch) — verify + final report
- Read brief + own progress + C1 progress (C1 final W18-C1.md NOT written — only
  PROGRESS with session-3 deviation table; all its findings folded into my report).
- git log: b15f4d7 (R3-R4) + bce5da4 carry the plan-tiling ghost work
  (getPlanTiling/drawDuctPlanRegion/drawConveyorPlanRegion/drawConduitPlanRegion/
  drawDuctRouterPlanRegion + blendsPlanDir/buildBlendingCore — distribution.ts) and
  ItemSource draw/drawSelect (W17). Working tree was clean except dialogs-editor.ts (A9's).
- LANDED FIXES (this round):
  1. distribution.ts ConveyorBuild.draw: per-item deterministic Draw.z
     (Java Conveyor.java L172-175; layer=block-0.1, scaling=0.01, wwidth/wheight)
     — item 22 parity note (port batch pass-ordered → no-op, kept 1:1).
  2. distribution.ts ItemSourceBuild.updateTile: limit 60/20 → 60/itemsPerSecond
     (100, blocks-def.ts ItemSourceBlock L1909; Java ItemSource.java L18/L93-94) —
     5x rate fix, item 29. + produced() (Java L99).
  3. distribution.ts: drawPlanConfigCenter + itemSourceDrawPlanConfig +
     liquidSourceDrawPlanConfig (Java Block.java L889-902, ItemSource.java L57-59,
     LiquidSource.java L49-51) — ghost last-config tint (item 29 ghost half).
  4. apply.ts (unowned shared file, 1-line wiring each): attach drawPlanConfig to
     item-source + liquid-source blocks (inputhandler.ts L4705 duck-typed hook).
  5. distribution.ts LiquidSourceBuild.updateTile: liquids.clear() when unset +
     set() instead of add() (Java LiquidSource.java L61-69).
- INFRA: :3000 dev server wedged (D-state pid 31051 holds port ~2h, unkillable;
  load avg 24-28). Started dedicated instance on :3004 (agent-ctx/dev-3004.log).
  Live verification will run against :3004.
- Next: boot agent-browser --session W18-A2 → verify all 7 items → report.

## R7 (7th re-dispatch) — FINISH + REPORT
- Read brief (R7 infra update: :3000 dead, use :3005 = /home/z/proj-run hardlink farm;
  edits to my-project/src live there; cp -aln for NEW files). :3005 = HTTP 200 ✓.
- git log head = b15f4d7; R6 fixes confirmed in working tree via grep
  (itemsPerSecond ?? 100 at distribution.ts L3134).

## R8 (final round, W18-A2+A14) — 2025-07-19
- Plan: (1) LIVE-VERIFY on :3005 — Erekir items 11/12/14/31 + Serpulo 22/23/29
  (screenshots r8-*); (2) FIX C1 worklist top items in distribution.ts:
  P1#1 DirectionalUnloader stub (Java L93-167), P2#4 ItemBridge checkDump rel!=rel2 +
  drawSelect/drawInput/drawConfigure/onConfigureBuildTapped + Point2-relative config(),
  P2#5 ConveyorBuild.unitOn, P2#6 RouterBuild controlled-unit branch; (3) final report
  W18-A2.md. C1 table says items fixed by R6 are landed (conveyor z, ItemSource rate +
  drawPlanConfig, duct/conduit/router drawPlanRegion, bridges, autotiler).
- Infra: :3005 HTTP 200 ✓; :3000 curl 000 dead; memory 599MB free (single session).
