# W13-D2 PROGRESS — GZ tutorial LIVE-behavior audit vs D2 decoded intent

## Task
Static audit (no browser) of the 5 GZ world-processor programs' live execution vs
W12-D2.md decoded intent:
1. Tick-by-tick LExecutor trace (first ~60s) → expected TIMELINE (t=0 load → waves enabled).
2. MapObjectives 17-objective timeline: completion conditions + label transitions + research-unlock
   gates on a FRESH save (drill researchable with in-zone items).
3. mapArea expansion chain: P4 setrule mapArea → checkMapArea → updateDarkness → fog rebuild →
   minimap update (F4-D6 incremental updateDarkness semantics).
4. Cutscene end-to-end with R10-D1/D2/D3 landed: logicCutsceneState → renderer → inputhandler
   locked(); no follow-cam fight, zoom 1.5, input released, state cleared on quit.
5. Divergence list vs vanilla first-run (severity + owner + exact patch). NO source edits.

## Ownership / constraints
- REPORT ONLY. No source edits. Static analysis + (only if safe) targeted evals.
- Java ref: /home/z/mindustry-ref (v159.7 @208a754044). Port: /home/z/my-project/src/game/**.

## Milestones
- [t0] Read W12-SHARED-BRIEF (W13 section + ground rules), W12-D2.md, W12-R10.md. Task accepted.
- [t1] Processor ground truth re-loaded (W12-D2-groundZero-full.txt L119-169: P1-P5 mlog) +
  17 objectives raw JSON (W12-D2-rules-raw.txt). Parent graph: 0→1→2→3→9→6→15→7→4→5→8→10→11→16→12→13→14.
- [t2] LExecutor trace: instruction classes (jump/wait/stop/cutscene/fetch/setrule/getflag/setflag/
  spawnwave/sensor/op) all re-read vs Java 1:1; world-processor tick loop (logicblocks.ts L446-548 =
  LogicBlock.java L483-575, ipt=8 Blocks.java L6954, accumulator cap 5×ipt, edelta). Token→field mapping
  VERIFIED BY EXECUTION: agent-ctx/W13-D2-asm-check.ts (bun) — **`setrule mapArea 10 0 0 256 256` parses
  value=10 (INERT), p1..p4=(0,0,256,256) = FULL MAP → checkMapArea case B → limitMapArea=FALSE.**
  W12-D2.md's "expanded to (10,0)-(265,255)" decode is WRONG (first number is `value`, not x). Port
  executes it correctly.
- [t3] Objectives engine verified: mapobjectives.ts (13 types, runtime sync/update/done/writeback) =
  MapObjectives.java; same-tick cascade (objectives before buildings in both: logic.ts L119/L122 vs
  Logic.java L582/L600); stats counters wired (storage.ts L163-165, buildblock.ts L820-824, unit.ts
  L1102-1104, default-team only); Timer countup in f32; label = HudFragment verbatim (hud.ts L1390-1507);
  all 22 gz.*/objective.* bundle keys present (bundle.properties L851-856, L2302-2321).
- [t4] Research flow on FRESH save: copper alwaysUnlocked both sides; drill node selectable
  (Research(copper) complete); costs 1:1 (drill 10 Cu explicit researchCost Blocks.java L2873 = blocks.ts
  L3288; conveyor 5 Cu L2073=L2527; duo 50 Cu via 0.05 mult L3327=L3654; copper-wall 20 Cu 0.1 mult
  L1709=L2158; scatter 100 Cu + 70 Pb 0.05 mult L3413=L3686; formula = Block.java L1271-1282 =
  block.ts L1553-1570 with truncating roundStep + UI.roundAmount exact). spendNode deducts from the
  live core pool; UnlockEvent → build-bar rebuild (hud.ts L1672). Scatter node needs the LEAD ITEM
  unlocked (nodeProduce chain — lead enters core → unlock) — tutorial order guarantees it (obj 9 before
  obj 11). NOTE: research.ts was edited CONCURRENTLY by W13-A1 at 19:37 (C7 cross-sector banks) —
  re-verified the spend path still reads/writes the live core (campaignItemPool L878+, dialogs-techtree
  L1308).
- [t5] mapArea chain: SetRuleI case mapArea (lexecutor.ts L1717-1729) → checkMapArea L1803-1846 (=
  LExecutor.java L1835-1883 incl. full-disable case B) → env-binding setMapArea hook L596-617 →
  applyMapArea → world.checkMapArea(prev) (world.ts L501-513 = World.java L464-476) →
  renderer.blocks.updateDarkness() (blockrenderer.ts L2061-2064 = BlockRenderer.java L309-342,
  F4-D6 dark-texture-only) + minimap.updateAll() (= Renderer.updateAllDarkness L251-254). Trigger
  conditions identical to Java's two internal call sites; case-B order swap (darkness ↔ building
  re-enable) unobservable. Unit bounds (unit.ts L2048-2084 = UnitComp L652-684) + allowUpdate /
  disableOutsideArea=true default (building.ts L695-716 = BuildingComp L628-636, Rules.java L229) all 1:1.
- [t6] Cutscene end-to-end: R10-D1 landed (inputhandler.ts L3238-3247 inputLocks+locked, camera gates
  L674-714, block=null L679-683, shouldShoot L1417-1423, minimap-pan gates L3334/L4221); R10-D2 landed
  (renderer.ts L251-266 minScale/maxScale cutscene bounds + L419-430 maintainCamera baseTarget lerp;
  zoom -1 → clamp 1.5 exactly Java Renderer L156-164/L521-527); R10-D3 landed (dialogs-messages.ts
  L239-250 ResetEvent clears active+zoom); driver L216-230 = InputHandler.update L943-947 incl. the
  else-branch zoom reset; pan lerp alpha=1-(1-0.03)^delta ✓; targetscale preserved after stop.
- [t7] Divergence hunt: **NEW FIND — port pause menu has NO Research/Planet Map buttons in campaign**
  (dialogs.ts L2012-2028 vs PausedDialog.java L135-143) — the gz.research step's "Open the tech tree"
  has no visible button (J + N→planet→techtree still work). Icon.tree/Icon.map + bundle keys exist.
  Also: logic.ts L115-117 comment wrong (flags ARE same-tick visible); objectives-update vs
  wavetime-countdown order swapped vs Java (1-tick delay, INFO).
- [t8] Report written: agent-ctx/W13-D2.md. No source edits (asm-check script only, agent-ctx/).
