# W12-F1 PROGRESS — drill/draw defects (R6 remaining: D4/D5/D6/D9/D12/D16 + E1/E2-report)

Ownership: `src/game/mindustry/world/blocks/production.ts`, `src/game/mindustry/graphics/drawf.ts`.
D1/D2/D3 already applied by orchestrator — NOT redone.
D6/D9/D12 partially in powerblocks.ts/blocks-def.ts (A3c landed) → report patches only.
E2 (apply.ts) → report patch only.

## Milestone 1 — research complete (all Java read first-hand)
- Drill.java L345-377 draw (s=0.3 ts=0.6, z-sandwich cracks, drawRim additive, spinSprite rotator NO ×100, top, item); drawCracks() EMPTY override L339.
- SolidPump.java L96-114 (empty drawCracks override L97; draw: region → z(blockCracks) super.drawCracks() → z(blockAfterCracks) → Drawf.liquid(liquidRegion, result) → spinSprite(rotator, pumpTime*rotateSpeed) → top).
- Pump.java L24 DrawMulti(DrawDefault, DrawPumpLiquid); DrawPumpLiquid.java L14-23: `<name>-liquid` region, alpha liquids[liquidDrop]/capacity, liquidDrop.color. Pumps have NO -rotator sprite (atlas-verified: mechanical/rotary/impulse/reinforced-pump-liquid ✓).
- WallCrafter.java L141-181 getEfficiency(tx,ty,rot,ctile,cpos) — cpos called per column i BEFORE solid check; draw L230-246: region, top rotdeg(), ds=0.6 offset toward wall, bs=(rot0|3?1:-1), per-column rotatorBottom spinning totalTime*rotateSpeed*sign*bs at Layer.blockOver + static rotator; sign = idx++ >= size/2 && size%2==0 ? -1 : 1.
- BurstDrill.java L17-181: arrows default 3 (port blocks-def has 1 — BUG, report), arrowColor feb380, baseArrowColor 6e7080, invertedTime 200, speedCurve pow2In; draw L133-179 = cracks inline (no z-wrap), top, topInvert (pow3Out(invertTime)), item tint, 4 dirs × arrows charge arrows (baseArrowColor→arrowColor lerp by a, blur additive pow(a,10) at blockAdditive), glow additive pow(fract,3)*glowColor.a. updateTile L76-120 (smoothProgress lerpDelta(progress/(drillTime-20)), timeDrilled += speedCurve(progress/drillTime)*speed, progress += delta*speed, offload dominantItems, invertTime=1, shake+sound+effect wasVisible).
- Drawf.java: liquid L384-396, dashCircle L398-403, selected L330-348 (d8edge block-select corners), spinSprite L605-613.
- BaseTurret.java L82-90 drawPlace (dashCircle range Pal.placing + fog variant when fogRadiusMultiplier<0.99 && rules.fog — only scathe sets 0.4); Turret.java L249-255 drawMinRange (default false, no vanilla turret sets → skip).
- ThermalGenerator.java L60-66 drawPlace (displayEfficiency → text sumAttribute*100*displayEfficiencyScale; NOT /size²; turbine-condenser displayEfficiency=false).
- BuildingComp.drawCracks L1237-1245 (block.drawCracks||damaged||size>7 guard; id=pos(); (id%4)*90; colorl(0.2, 0.1+(1-healthf)*0.6)); BlockRenderer.java L748-752 calls VIRTUAL build.drawCracks() — port blockrenderer calls its own private instead (D16 institutional patch).
- E1 (canonical Drawf.dashLine) ALREADY landed by orchestrator (A3c P6): production.ts L31 imports Drawf, L569 uses Drawf.dashLine; no local copy remains. Nothing to do.
- D12 ALREADY landed (blocks-def L1772 powerLayer = Layer.legUnit + 2 = 77). Nothing to do.
- D6/D9: powerblocks.ts (A3c, landed) — report patches. Layer.ts drawZ flushes AFTER overlayUI (renderer L561) → WRONG spot for z=70 lasers; blockrenderer's queueZDraw+flushStaticZ(Layer.darkness) at renderer L543 is the correct queue (z<80, over ground units, under darkness) — but queueZDraw is NOT exported. Report patch = export + wrap.
- D7: inputhandler drawPlan L3427-3436 lacks drillDrawPlanConfig → report patch. D13: needs Drawf.selected (adding to drawf.ts) + inputhandler wiring (report).
- E2: apply.ts drawfLaser L933-956, call sites L1145/L1151 → report patch.
- Import-cycle checks: blockrenderer does NOT import production (safe for cracks import); drawf can't import world/tile cheaply (world→gen chain) → inline d8edge (blockrenderer precedent L164-170).
- Sprite atlas verification: blast-drill-rim/-rotator/-top ✓; impact-drill arrow/arrow-blur/item/top/top-invert (NO glow) ✓; eruption-drill arrow/arrow-blur/glow/item/top (NO top-invert) ✓; cliff-crusher-rotator/-rotator-bottom/-top ✓ (large same) ✓; water/oil-extractor -liquid/-rotator/-top ✓.

## Plan of units
U1 drawf.ts: spinSprite + liquid + dashCircle + selected → tsc.
U2 production.ts: DrillStats extension + DrillBuild.draw (D4a+D16 rim/cracks) + cracks helpers → tsc.
U3 PumpBuild/SolidPumpBuild draws (D4b/c + SolidPump cracks) → tsc.
U4 WallCrafter getEfficiency cpos + draw (D4d) → tsc.
U5 BurstDrillBuild class (D4e) → tsc.
U6 drawBlockPlace turret/thermal branches (D5) → tsc.
U7 report W12-F1.md (applied vs report-patches: D6/D9/D13/E2/D7-wiring/D4e-wiring/arrows-default/D16-institutional).

## Milestone 2 — ALL units applied, tsc clean, lint clean (1/2 used)
- U1 drawf.ts: +spinSprite (Drawf.java L605-613), +liquid (L384-396), +dashCircle (L398-403), +selected (L338-348, d8edge inlined), +Block type import. 343 lines total.
- U2 production.ts: DrillStats + drawRim/drawSpinSprite/heatColor; BurstDrillStats interface; drawDefaultCracks + suppressOuterCracks helpers (blockrenderer import — no cycle); DrillBuild.draw 1:1 rewrite (D4a: ×100 removed, spinSprite; D16: rim additive + crack sandwich).
- U3: PumpBuild.draw → region + Drawf.liquid(liquidDrop) (D4c, dead rotator ×24 removed); SolidPumpBuild.draw → cracks sandwich + Drawf.liquid(result) + spinSprite pumpTime*rotateSpeed (D4b, ×100 removed).
- U4: wallCrafterGetEfficiency + cpos callback param (Java L167-169); WallCrafterBuild.draw 1:1 (D4d: rotated top, per-column rotator-bottom spin sign*bs + static rotator at (cx−0.6·d4x)·ts, Layer.blockOver).
- U5: BurstDrillBuild extends DrillBuild — updateTile/draw/shouldConsume/ambientVolume Java-verbatim (D4e). NOTE: needs apply.ts wiring (report patch) + blocks-def arrows default fix (report patch).
- U6: drawBlockPlace + BaseTurretBlock branch (dashCircle range + fog variant, D5) + ThermalGeneratorBlock branch (efficiency text sumAttribute*100*scale, D5).
- tsc after every unit: src/game clean (only pre-existing agent-ctx/skills harness errors remain). bun run lint: clean.
- Dev server log: compiles fine (GET / 200).

## Remaining (report patches, NOT applied — files not owned)
1. apply.ts L397-399: BurstDrillBuild wiring for impact/eruption drills (+import).
2. blocks-def.ts L1020: BurstDrillBlock.arrows 1 → 3 (Java BurstDrill.java L28).
3. powerblocks.ts + blockrenderer.ts: D6 (queueZDraw export + z-queue laser loops at powerLayer/Layer.power).
4. powerblocks.ts L723: D9 (guard-wrap lasers, no early return → glow always runs).
5. inputhandler.ts drawPlan: D7 (drillDrawPlanConfig call).
6. inputhandler.ts: D13 drawOverlapCheck (Drawf.selected now exists in drawf.ts; needs Build.getEnemyOverlap/indexer.findEnemyTile port).
7. apply.ts L933-956/L1145/L1151: E2 (delete local drawfLaser → Drawf.laser).
8. Institutional D16: blockrenderer.drawBlocks should call build.drawCracks() virtually (Java BlockRenderer.java L748-752) + Building.drawCracks default impl — supersedes the suppressOuterCracks flag lever.

## FINAL — task complete
- All owned units applied and verified (tsc clean per unit, lint clean 1/2, dev compiles).
- Final deliverable: agent-ctx/W12-F1.md (applied D4a-e/D5/D16/E1-verified/D12-verified + exact report patches R1-R8 for D4e-wiring/D6/D7/D9/D13/E2/arrows-default/D16-institutional + 3 flags for other owners).
