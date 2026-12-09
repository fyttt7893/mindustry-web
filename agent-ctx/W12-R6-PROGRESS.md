# W12-R6 Progress — REVIEW: power-line rendering + drill placement rendering (complaints #4 + #8)

Task: Deep review of drawf.ts / powerblocks.ts / production.ts vs Java
(Drawf.java, PowerNode.java, BeamNode, LongPowerNode, BeamDrill.java, Drill.java,
Block.drawPlaceText, Pump/SolidPump/WallCrafter/AttributeCrafter). REPORT ONLY — no edits.

Ownership: READ-ONLY. Deliverable: agent-ctx/W12-R6.md (defects w/ severity+file:line+Java citation+patch,
VERIFIED-CORRECT list, canonicalization decision for drawfDashLine).

## Milestones

### 2025-06-14 — Start
- Read W12-SHARED-BRIEF.md (incl. batch-3 addendum), W12-A3-PROGRESS.md, W12-A4.md, W12-A3c-PROGRESS.md
  (A3c stub only — no edits landed by A3c yet at review time; reviewed tree = A3's drawf.ts/powerblocks.ts + A4's production.ts).

### 2025-06-14 — Java ground truth read (all citations verified first-hand)
- Drawf.java: additive L160-192, dashLineDst L219-221, dashLine L223-234, light L320-323, circles L405-416,
  select L418-424, square L426-440 + default chain L472-482, laser chain L501-541, spinSprite L606-613, dashCircle L398-403, liquid L391-396.
- Lod.java whole file (1.4/0.8/0.2, scale = graphics.width / camera.width).
- PowerNode.java: drawPlace L158-176, setupColor L183-185, drawLaser L187-196, static getPotentialLinks(tile,block,team,cons) L276-318
  (has maxNodes-room check + consumesPower-pair exclusion + maxRange static), instance getPotentialLinks(tile,team,cons) L221-274 (NO cap),
  created() L393-397 (maxRange bookkeeping), placed() L406-414 (NO maxNodes cap), onConfigureBuildTapped L416-437,
  drawPlanConfigTop L335-351, linkValid L362-372, drawSelect L444-455, drawConfigure L457-488, draw L494-513.
- LongPowerNode.java (whole): load() L25-26 sprite overrides, glow L39-46 (mula ×2 — RGBA multiply), drawRange=false ctor.
- BeamNode.java (whole): drawPlace L71-105, getNodeLinks L113-136, drawLaser L138-153, couldConnect L161-183, draw L206-233.
- Block.java: drawPlace L491-494 (drawPotentialLinks + drawOverlay), drawPotentialLinks L501-530, drawPlaceText L531-565,
  drawPlan L829-835, drawDefaultPlanRegion L856-867 (ends with drawPlanConfig).
- Drill.java: drawPlanConfig L100-111, drawPlace L140-168, getDrillTime L170-172, countOre L198-229, canMine L231-236,
  draw L347-378 (crack sandwich + drawRim + spinSprite [drawSpinSprite default TRUE L69] + rotateSpeed no ×100).
- BeamDrill.java L28-61 (sprites/fields), L138-195 drawPlace, L216-218, build L220-360 (draw L275-359).
- Pump.java L24 (drawer = DrawMulti(DrawDefault, DrawPumpLiquid)), drawPlace L40-71, PumpBuild.draw L120-122 (drawer.draw).
- SolidPump.java drawPlace L39-47, SolidPumpBuild.draw L105-113 (liquid + spinSprite + top).
- WallCrafter.java drawPlace L131-136, getEfficiency L139-181, WallCrafterBuild.draw L229-246 (top rotated + per-column rotators).
- AttributeCrafter.java L24-33. BurstDrill.java draw L133-167 (arrows, no rotator spin).
- OverlayRenderer.java L154-157 (drawConfigure while config shown) + L216-221 (hovered drawSelect/drawDisabled).
- DesktopInput.java L203-223 (drawPlace + saveConfig ghost + drawOverlapCheck call), InputHandler.java L1499-1513 (drawOverlapCheck).
- arc: Lines.java dashLine L271-278 / square L468-470 / poly L359-377 / circle L280-282 / circlePrecision 0.4 L17;
  Draw.java color/alpha/mixcol/scl; Color.java mul(float)=RGB-only L403-408 vs mula=RGBA L415-421, darkGray=0x3f3f3f L15;
  Blending.java L8 additive=(srcAlpha,one,ONE,oneMinusSrcAlpha); Mathf.absin L74-80; TextureRegion.scl L311-312.
- Atlas (sprites.aatls): laser/laser-end/power-beam/power-beam-end/beam-link-glow/beam-node/beam-tower found;
  NO per-node "-laser" sprites; pumps have ONLY -liquid sprites (no -rotator/-top!); water/oil-extractor have -liquid/-rotator/-top;
  cliff-crusher{,-rotator,-rotator-bottom,-top} + large-cliff-crusher-rotator{,-bottom}; drill-item-2/3/4; drill-laser* set.
- blocks.ts defs verified vs Blocks.java: power-node 10/6, node-large 15/15, surge-tower 2/40, beam-node range 10,
  beam-tower 23, beam-link (maxNodes 1, laserRange 500, autolink false, sameBlockConnection true, laserColor2 ffd9c2,
  laserScale 0.8, useLod false) ✓; plasma bores (160/t3/r5, 100/t5/r6) ✓; water-extractor rotateSpeed 1.4 ✓; blast-drill drawRim+rotateSpeed 6 ✓.
- Port primitives verified 1:1: Lines.dashLine/circle/poly/dashCircle/squareRot, Draw.color/colorLerp/alpha/reset/mixcol,
  Mathf.absin/angleDeg, Color.setc/lerp/aof/mulFloat(=mula), Draw.scl=0.25 (initGL scale_marker), Pal values, Camera.width,
  batch blendFuncSeparate + flush-on-change, GL context alpha:false (⇒ alpha-channel blend factor nits invisible).

### 2025-06-14 — Review complete; report written
- 16 defects (2 HIGH: unwired PowerNode/BeamNode drawPlace; autolink maxNodes cap), VERIFIED-CORRECT lists,
  canonicalization decision (drawf.ts), exact patches → agent-ctx/W12-R6.md.
- tsc snapshot: src/ clean (only pre-existing agent-ctx/*.ts errors).
