# W18-C1 PROGRESS (COMPARATOR — conveyors/ducts/distribution/floors)

Task: Java v159.7 vs TS 1:1 comparison for distribution blocks + floors + autotiler + placement previews.
NO EDITS. Output: master deviation table → agent-ctx/W18-C1.md (worklist for A2).

## Plan
1. [ ] Enumerate Java files: world/blocks/distribution/*.java, world/Autotiler.java, world/floor/Floor.java,
      graphics/BlockRenderer.java + FloorRenderer.java, storage/ItemSource.java + LiquidSource.java,
      input/BlockPlacement.java (placement ghost), InputHandler drawOverlapped.
2. [ ] For each: read fully, list public/protected methods + fields w/ line numbers.
3. [ ] Map each to our TS equivalents (world/blocks/distribution*.ts, transport*.ts, world/autotiler*.ts,
      world/floor.ts, graphics/renderers*.ts, storage region).
4. [ ] Build master deviation table (EXACT/APPROX/MISSING/WRONG + visual impact + suggested fix).
5. [ ] Live-view top 15 deviations in-game (desktop screenshots W18-C1-*.png).
6. [ ] Write final report agent-ctx/W18-C1.md.

## Findings log (append as discovered)
- (start)
- Re-dispatch (session 2). Predecessor only wrote plan; starting real comparison now.
- TS layout discovered: no autotiler*.ts / floor.ts / renderers*.ts — logic lives in
  world/blocks/distribution.ts (3281L), world/blocks/transport2.ts (1209L),
  graphics/renderer.ts (floor), graphics/blockrenderer.ts (2810L), storage.ts (539L).
- Java distribution dir: 20 files, 3965L total.
- DirectionalUnloaderBuild (distribution.ts L2809-2832) is config/write/read STUB —
  updateTile unload logic, draw (region+top+center/arrow), drawPlanRegion,
  drawSelect MISSING (Java DirectionalUnloader.java L93-136). duct-unloader inert.
- BufferedItemBridgeBuild hardcodes ItemBuffer(50) (distribution.ts L2528); Java
  bridge-conveyor sets bufferCapacity=14 (Blocks.java L2111) — behavior + save-size wrong.
- ItemSourceBuild.updateTile uses limit=60/20 (L3124) but Java ItemSource.itemsPerSecond=100
  (ItemSource.java L18, no Blocks.java override) → port emits 20/s vs Java 100/s (5x slow).
  Java also calls produced(outputItem) (stats) — missing.
- ItemBridge TS checkDump missing the valid-link branch `rel != rel2` (ItemBridge.java L488-491).
- ItemBridge/drawSelect + drawConfigure + drawPlanConfigTop (ghost bridge line) + onConfigureBuildTapped
  reverse-connection — not found in port (drawPlanConfigTop only power nodes).
- Sorter.drawPlanConfig (configured-item center tint in ghost) missing; DirectionalUnloader.drawPlanRegion/
  drawPlanConfig missing entirely.

## Session 3 (re-dispatch #2) — resume
- Read shared brief + prior progress (above). Prior artifacts: W18-C1-boot.png/boot2.png (boot screenshots, pre-game).
- A2 landed NOTHING in world/ yet (git diff: only storage.ts +8, which is A7's file). So ALL findings are REMAINING for A2. His plan covers items 11/12/14/22/23/29/31.
- Java inventory (v159.7): world/blocks/distribution/ 21 files 4051L (incl. ChainedBuilding, StackConveyor, StackRouter); Autotiler=world/blocks/Autotiler.java; Edges=world/Edges.java; Floor=world/blocks/environment/Floor.java; sources=world/blocks/sandbox/{ItemSource,LiquidSource}.java; renderers=graphics/{BlockRenderer,FloorRenderer}.java.
- TS inventory: world/blocks/distribution.ts (3281), world/blocks/transport2.ts (1209), graphics/renderer.ts (1036), graphics/blockrenderer.ts (2810), world/blocks/storage.ts (539). No separate autotiler/floor files.

## Session 3 findings (static compare, per file)
- ConveyorBuild: core draw/update/blend EXACT. MISSING: unitOn (Conveyor.java L227-251
  — units pushed), getStackOffset L328, overwrote L192 (replace keeps items),
  payloadDraw L181, drawCracks z-fix L186, sense progress L436/senseObject L445,
  setProp L451, ChainedBuilding.next() L486. Per-item deterministic Draw.z
  (L175: layer+(ix/ww+iy/wh)*0.01) missing — item 22 (tearing) candidate.
  read() ends with items-module rebuild vs Java updateTile() (APPROX ok).
- ArmoredConveyor: blendsArmored/acceptItem special-cases present (via name
  'armored-conveyor' + conveyorFamilyNames) — matches.
- DuctBuild: EXACT (draw under/top, item lerp, acceptItem, write/read). MISSING:
  sense(progress) L280, payloadDraw L180. DuctRouter acceptItem semantics ok.
- DuctRouterBuild: logic EXACT. MISSING: drawSelect (L95 drawItemSelection),
  minimapColor (L66), configured→recache+minimap.update (L129), buildConfiguration
  is in ui/blockconfig.ts generic dispatch (verify live). Draw.rect('center') uses
  string name — matches Java's Draw.rect("center").
- DirectionalUnloaderBuild (distribution.ts L2809-2832): STUB. Java L93-167
  updateTile unload loop (canUnload/allowCoreUnload/offset rotation), draw
  (region+top+center/arrow), drawSelect, drawPlanRegion(base+top+configCenter),
  buildConfiguration — ALL MISSING. duct-unloader def: speed=4, solid=false(Java
  solid=true!) — check blocks.ts (b.solid=false vs Java ctor solid=true) → visual
  layering/team-top wrong too.
- ItemBridgeBuild: EXCEPT checkDump missing valid-link branch (L488-491
  rel!=rel2); drawSelect+drawInput L223-266 MISSING; drawConfigure L269 MISSING;
  onConfigureBuildTapped L286 MISSING (MassDriver has its own in transport2);
  drawPlanConfigTop+drawBridge L82-115 MISSING (ghost bridge line);
  updateTransport missing items.undoFlow L364; config() Point2-relative MISSING
  (saves/MP/schematics serialize absolute link). drawPlace: production.ts
  itemBridgeDrawPlace (covers item-bridge family — verify phase-conveyor too).
  handlePlacementLine (consecutive plan links L182-190) + changePlacementPath:
  inputhandler.ts L2553-2596 (calculateNodes range predicate) — present.
- BufferedItemBridgeBuild: hardcodes ItemBuffer(50)+poll(40) (distribution.ts
  L2528/L2535) but blocks.ts def sets bufferCapacity=14/speed=74 (L2561-2569) —
  Build class IGNORES block stats. WRONG. (Fix: st().bufferCapacity/speed.)
- LiquidBridgeBuild (bridge-conduit/phase-conduit): updateTransport/doDump present.
- JunctionBuild: EXACT (buffer/accept/handle/write/read all match).
- RouterBuild: getTileTarget missing controlled-unit branch (L100-117 — logic
  control; low). acceptItem/handleItem/removeStack ok. draw: region only (Java
  no item drawn) ok.
- SorterBuild: isSame uses name.includes('sorter') — Java is block.instantTransfer
  (sorter+inv-sorter+overflow-gate+underflow-gate). getTileTarget side-branch:
  TS `!isSame(a) && instantTransferOf(a)(true)` ≈ Java `!(a.inst && src.inst)`;
  TS blocks flow INTO sorters (ac=false for sorter targets) — WRONG vs Java.
  instantTransferOf always true — should be other.block.instantTransfer.
  MISSING: drawPlanConfig (L42 drawPlanConfigCenter), minimapColor L52,
  configured recache+minimap L66.
- OverflowGateBuild: instantTransferOf always FALSE — Java fromInst =
  src.block.instantTransfer. Gates/sorters chained → forward-accept deviation.
  version/read/draw ok.
- OverflowDuctBuild: EXACT.
- DirectionBridgeBuild (duct-bridge): logic EXACT (occupied/acceptItem via
  relativeToEdgeOf helper). drawBridge arrows: TS i=6..len+size*ts-5 step5 — Java
  identical. MISSING: drawPlace (DirectionBridge.java L82-164: 3-dir incoming
  dashlines + link line/squares). ductBridge def: itemCapacity NOT set (Java
  DuctBridge ctor =4) — check DuctBridgeBlock class default; blocks.ts def lacks it.
- DirectionLiquidBridgeBuild: EXACT (acceptLiquid occupied check, liquid tint).
- ItemSourceBuild: limit hardcoded 60/20 (L3124) vs Java itemsPerSecond=100
  (ItemSource.java L18; no Blocks.java override) → 5x slow. produced() missing.
  drawSelect present. MISSING drawPlanConfig (L57 drawPlanConfigCenter ghost
  tint), configured recache. draw: fill+frame ok (W17).
- LiquidSourceBuild: updateTile missing `source==null → liquids.clear()` (L63);
  uses liquids.add vs Java set (mixing). draw/drawSelect ok.
- ItemVoidBuild: acceptItem true vs Java `enabled` (WRONG); handleItem no
  flowItems module (flow stats).
- StackConveyor/StackRouter/MassDriver/UnitCargo (transport2.ts): present;
  deep compare not completed — flag for A2/later (transport2.ts ownership
  unassigned in brief!).
- Floor (blockrenderer.ts floorDraw*): drawBase/drawMain/drawEdges/drawBlended
  ported incl. blender sort +99999 & drawNonLayer (W12-R8 D7) — matches Floor.java.
  Item 23 (floor tearing) likely UV/atlas sampling, NOT blend logic — flag w/
  hypotheses (half-pixel UV snap, texture filter, fractional camera).
- FloorRenderer: FloorRendererImpl ported (chunk 30, pre-cache, recacheTile,
  recacheWall). OK.
- Autotiler.java + blendFinder + getTiling: EXACT port (distribution.ts
  L1020-1580). Edges.getFacingEdge TS + Building.relativeToEdge note: port's
  Building.relativeToEdge computes THIS block's edge (building.ts) — local
  helper relativeToEdgeOf compensates in distribution.ts; CROSS-TASK: fix
  building.ts (affects OverflowGate/ducts/bridges acceptance).
- Config UI (buildConfiguration): ui/blockconfig.ts generic dispatch — verify
  duct-router/duct-unloader/item-source/liquid-source/sorter present live.

NEXT: live-view top deviations (session W18-C1), then report.
