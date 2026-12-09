# W12-F5 PROGRESS — patch-apply (fix track, batch 5)

Task: apply accumulated report patches from F1 (R1/R2/R5/R6/R7), F4 (D8), R9 (loadout skip
guard), F2 (D8 splan drag-move + click-delete). Files owned: world/blocks/apply.ts,
content/blocks-def.ts (TallBlock + blast-drill rows ONLY), input/inputhandler.ts (drawPlan tint +
drawOverlapCheck + splan sections ONLY), game/logic.ts (loadout gate only).

Note: brief batch-5 matrix also lists "dialogs-campaign percentStat (R9)" under W12-F5, but the
F5 dispatch EXCLUDES it (A6e owns dialogs-campaign.ts this batch) — left for the owner of that
file; exact spec recorded in final report.

## Milestones

- [setup] Brief (batch-5 addendum) + W12-F1.md (R1/R2/R5/R6/R7) + W12-F4.md (D8) +
  W12-F2.md (D8 splan) + W12-R9-PROGRESS.md (loadout guard) read. Progress file created.
- [R1] apply.ts: split the drill attach loop — mechanical/pneumatic/laser/blast stay DrillBuild;
  impact-drill + eruption-drill now `new BurstDrillBuild()` (Java Blocks.java L2900 blastDrill=Drill,
  L3071/L3094 impact/eruption=BurstDrill; BurstDrill.java L70-181). Import added. Verified vs Java.
- [R2] blocks-def.ts L1020 `BurstDrillBlock.arrows = 1 → 3` (Java BurstDrill.java L28 `public int arrows = 3;`).
  NOTE: dispatch label said "blast-drill" but the real target is the BurstDrillBlock class DEFAULT
  (impact-drill uses it; eruption-drill overrides 2 ✓ at blocks.ts L3494; blast-drill is a plain
  GenericDrill with no arrows — Java blast-drill is a Drill, not BurstDrill).
- [R7] apply.ts: deleted the local drawfLaser copy (~24 LOC); both bore-laser call sites now use
  canonical `Drawf.laser(line, end, end, x, y, x2, y2, width)` from graphics/drawf.ts
  (Java BeamDrill L316/L321 → Drawf.java L509 edge+scale overload → L513→L517(light=true)→L521
  useLod=true — port dispatch verified identical incl. Lod cap fade). Drawf import moved from
  entities/effects (minimal copy, no laser) to graphics/drawf (canonical; no cycle — verified
  drawf.ts imports nothing from world/blocks). Kills D15 (Lod caps fade + spark gates).
- [F4-D8] blocks-def.ts TallBlockDef: added `init(): void { super.init(); this.hasShadow = true; }`
  (Java TallBlock.java L24-28; Block.init customShadow→hasShadow=false is Block.java L1369-1371 =
  port block.ts L1405-1407; init runs via apply.ts content-init loop `b.init()` — L699-701).
  Verified the consumer: blockrenderer buildShadowTexture reads `displayShadow()` → hasShadow.
  Java TreeBlock has customShadow=true but NO init override → TreeBlockDef correctly unchanged.
- [R9 loadout gate] game/logic.ts play(): loadout block now wrapped in Java's campaign skip gate
  (Logic.java L277 `!isCampaign() || !planet.allowLaunchLoadout || (preset!=null &&
  preset.addStartingItems)`). Port resolution: parseSectorKey(state.rules.sector) → planet via
  content.getByName(planet), preset via byType(sector).find(planet+sectorId) (established
  convention — dialogs-messages.ts L258, research.presetHasBase). Verified port data: serpulo
  .allowLaunchLoadout=true (planets.ts L120 = Planets.java L140), erekir default false, ONLY
  groundZero.addStartingItems=true (planets.ts L239 = SectorPresets.java L24 — single Java hit).
  Unparseable sector key / unknown planet → loadout runs (Java Planet default false fallback).
- [R5] inputhandler drawPlan: after the icon rect + before Draw.reset(), dispatch
  `if (block instanceof GenericDrill) drillDrawPlanConfig(block, x, y);` — Java
  Block.drawDefaultPlanRegion L867 drawPlanConfig dispatch; Drill.drawPlanConfig = Drill.java
  L100-111 (countOre → Draw.tint(returnItem.color) → itemRegion → color()). GATE ADDED (F1's
  patch text was ungated): only Drill/BurstDrill override drawPlanConfig in Java (verified:
  other override families = ItemSource/LiquidSource/Sorter/Unloader/DirectionalUnloader + nTop
  PowerNode/ItemBridge/DirectionBridge — F2's D10 remainder, not this patch); without the gate
  EVERY block ghost over ore would tint (countOre works on any block via DrillStats defaults).
  GenericDrill covers Drill+BurstDrill content classes (BeamDrill/WallCrafter extend Block).
- [R6] inputhandler: NEW drawOverlapCheck (Java InputHandler.java L1499-1513, 1:1: Tmp.v1
  negated-normalized cursor→blocker vector, dashLineDst edge-to-edge, Drawf.selected 4-arg tile
  form) + private getEnemyOverlap (Java Build.java L275-277: search center `x*ts + block.size`
  kept VERBATIM, range placeOverlapRange+4, pred = b.team.rules().checkPlacement; quadtree
  findEnemyTile approximated by the port's standard buildings scan per turrets.ts
  findEnemyBuilding: skip own/derelict, targetable, dst−hitSize/2 < range, priority-then-closest
  = BlockIndexer.java L456-524 + UnitSorts.buildingDefault L22). Wired in the ghost branch
  after the saveConfig pass (Java DesktopInput L222). Drawf imported from graphics/drawf
  (canonical; cycle-checked). Inert unless state.rules.placeRangeCheck (erekir).
- [F2-D8 splan] inputhandler (~110 LOC net) — drag-move + click-delete of break plans, ALL six
  Java sections ported:
  - fields splan/movedPlan/deleting/buildPlanMouseOffsetX/Y (DesktopInput.java L43/45/63, Java
    names kept) + clears in begin()/reset() (≙ Java's menu transition, updateState L958) and
    updateState-menu (L958 proper: splan = null).
  - L653-661 follow: splan tile = round((mouseWorld + grabOffset)/ts), tile change →
    movedPlan=true (JS Math.round ≡ Java floor(x+0.5) incl. negatives).
  - L682-693 move-to-front on select release (!overUI, !movedPlan): splice+unshift in plans
    (Seq.removeIndex+addFirst).
  - L711-717 tap-chain branches (before commandMode, after isPlacing): grab own UNSTARTED plan
    (!breaking && mode none && !initialized && progress<=0) → splan + grab offsets; tap a BREAK
    plan → deleting=true. tapPlan = getPlan(cursorX, cursorY) computed per Java L697. Also
    + movedPlan=true in the schematic-stamp branch (Java L703).
  - L749-756 delete hold: keyDown(select) && mode none && !isPlacing() && deleting → remove the
    break plan under the cursor (Seq.remove ≙ indexOf+splice); else deleting=false.
  - L796-810 finalizeSplan() on BOTH releases (Java's combined L773 block fires on
    select OR breakBlock release): dropped onto another plan (getPlanRect size/skip — L797
    4-arg getPlan) → the dragged plan is REMOVED (delete-on-collision, the red brackets in the
    draw preview); ctrl → planConfig.showConfig NOT PORTED (no PlanConfigDialog in the port —
    documented); splan=null either way.
  - L156-165 draw: splan ghost FIRST in drawOverlays (arrow + drawPlan + brackets
    accent/remove-red via getPlanRect overlap).
  - PREREQ: validPlace gained Java's L2351 `ignore` param (vpPredicate L2361 `plan != ignore`)
    — the dragged plan no longer invalidates its own ghost; the two flush callers updated from
    positional `true` to `(…, null, true)` (placeAt L1605, flushPlans L2322 — their comments
    already described the Java 6-arg form).
- tsc after every unit: ZERO src/ errors. `bun run lint` (1/2): exit 0 clean.
- [smoke] agent-ctx/W12-F5-smoke.ts (renderer-first import order, per F4's cycle note): all
  modules load (apply/inputhandler/logic/drawf — new import edges are TDZ-safe), Drawf
  laser/dashLineDst/selected functions present, BurstDrillBlock.arrows default 3,
  TallBlockDef.prototype.init exists, logic.play + control.input drawOverlapCheck/validPlace/
  drawPlan all functions. No src/ or new agent-ctx tsc errors.
- [verify] percentStat (R9 finding, batch-5 matrix listed it under F5 but NOT in my dispatch —
  dialogs-campaign.ts is A6e's file): ALREADY FIXED in the tree (dialogs-campaign.ts L670-684,
  split percentStat/percentStatNeg with a W12-R9 comment) — nothing to do, verified only.
- [verify] Save-resume path never calls logic.play() (game.ts: beginRun only from startGame) —
  the loadout gate only affects fresh launches, like Java.
- ALL 8 DISPATCH ITEMS APPLIED. Final tsc: ZERO src/ errors. No further lint runs needed (1/2
  used, clean).
