# W18-A7 PROGRESS — Erekir core unit (item 6)

TASK: 挖东西的时候不能建东西吧？而且也没有飞船指向目标建筑的光
(while mining, building must be blocked; and no ship→target-building beam renders)

## Task list
- [ ] Read W17-mid claims (`git show w17-mid`) re: Drawf.buildBeam + BuilderComp
- [ ] Read Java ground truth: CoreBlock.CoreUnit, BuilderComp, MinerComp, Drawf, ErekirUnitTypes
- [ ] Locate TS implementation (unit.ts core-unit regions, drawf.ts, unitrenderer.ts)
- [ ] Verify live: boot Erekir sector, order build while mining, screenshot beams
- [ ] Fix exclusivity (mining blocks building) per Java
- [ ] Fix build beam render (Drawf.buildBeam params)
- [ ] Fix mine beam render
- [ ] Screenshot evidence + VLM
- [ ] lint owned files
- [ ] Final report → W18-A7.md

## Findings log
(appended as I go)

## Java ground truth read (v159.7)
- **NO CoreUnit class exists** in CoreBlock.java v159.7 (grep "class CoreUnit" = 0 hits) — task brief's ref is
  stale; the Erekir "core unit" is regular player UnitType "elude" (UnitTypes.java L3775, ErekirUnitType,
  hovering=true, hitSize=11). Build/mine live in BuilderComp/MinerComp + InputHandler.
- **Exclusivity** (MinerComp.java L35-37): `mining() = mineTile != null && !activelyBuilding()` → BUILDING WINS.
  Mine progress (L91 `else if(mining() && item != null)`), mine sound, mine beam (UnitType.draw L1478
  `if(unit.mining()) drawMining(unit)`) all pause while actively building; resume when queue drains.
  BuilderComp.updateBuildLogic (L76-223) does NOT check mineTile — plans are worked regardless.
  tryBeginMine (InputHandler L2045-2051) sets mineTile WITHOUT clearing plans.
- **Build beam** (BuilderComp.drawBuilding L317-347 → drawBuildingBeam L349-380):
  - gate: type.buildSpeed>0 (UnitType.draw L1473 `if(buildSpeed > 0f) unit.drawBuilding()`)
  - focusLen = buildBeamOffset(3.8 default) + absin(time,3f,0.6f); px,py = pos + trns(rotation,focusLen)
  - plan = active ? buildPlan() : lastActive; early-return if tile null / !within(plan, buildRange)
  - Lines.stroke(1f, breaking ? Pal.remove : Pal.accent); Draw.z(Layer.buildBeam=122); Draw.alpha(buildAlpha)
  - if(!active && !(tile.build instanceof ConstructBuild)) Fill.square(drawx,drawy,size*ts/2)
  - Drawf.buildBeam(px,py,tx,ty, tilesize*size/2)  ← Drawf.java L131-158: FOUR CORNER vecs of the target
    block sorted by angle-diff, then Fill.tri(x,y→far corner,close corner…) = light-triangle fan (animateShields)
  - Fill.square(px,py, 1.8f+absin(time,2.2f,1.1f), rotation+45) rotating focus square at beam origin
  - drawBuilding ALSO re-draws remote players' plan ghost (L333-338, MP only — skip)
- **Mine beam** (UnitType.drawMining L1596-1605 → drawMiningBeam L1607-1628):
  - gate drawMineBeam; focusLen = mineBeamOffset(hitSize/2 default) + absin(time,1.1f,0.5f)
  - ex,ey = mineTile.worldx/y + sin(time+48,12,ts/8) / sin(time+48,14,ts/8) swing
  - Draw.z(Layer.flyingUnit+0.1); color lightGray→white flash 0.3; alpha = Renderer.unitLaserOpacity (1.0 default,
    settings "unitlaseropacity"/100)
  - Drawf.laser(mineLaserRegion,minelaserEndRegion,px,py,ex,ey, 0.75) — laser tex + ends, stroke 12*0.75*scl
  - if isLocal: Lines.stroke(1f,Pal.accent); Lines.poly(wx,wy,4,ts/2*sqrt2, Time.time) rotating square on ore
- **elude** type: buildSpeed default 1 (UnitType L~), mineSpeed default 1, drawBuildBeam=true, drawMineBeam=true.

## W17 implementation located (all exists in tree)
- entities/unit.ts L887-988: buildAlpha/lastActiveBuild/lastBuildSize, activelyBuilding (probe→AI→stub),
  buildPlan(), updateBuildVisual(), hasConstructSite, buildPlanTileValid
- input/inputhandler.ts L5375: setPlayerBuilderProbe; L3673 playerActivelyBuilding; L3330 updateBuildPlans
  (real ConstructBuild sites); L4526-4537 mining beam draw (overlay pass); L5258 drawMiningBeam
- graphics/unitrenderer.ts L576 drawBuildBeams → drawBuilding → drawBuildingBeam (L635)
- graphics/drawf.ts L413 buildBeam
- renderer.ts L788: this.units.drawBuildBeams() wired
NEXT: live verification (boot Erekir sector, mine + build concurrently, screenshot beams).

## R4 (re-dispatch) — code-state re-audit before live run
- Previous rounds' beam code is COMMITTED in `bce5da4` (working tree clean for my files).
  - drawf.ts L418-469 buildBeam = Java Drawf.java L131-158 1:1 (corner sort desc angleDist,
    findClosest, animateShields tri fan, 2-line fallback). ✔
  - unitrenderer.ts L576-664 drawBuildBeams→drawBuilding→drawBuildingBeam = BuilderComp L317-380
    1:1 (buildSpeed>0 gate, lastActive fade, focusLen=buildBeamOffset+absin(3,0.6), stroke1
    Pal.remove|Pal.accent, alpha=buildAlpha, fade square, Fill.squareRot focus square rot+45). ✔
  - unit.ts L887-988 BuilderComp state (buildAlpha/lastActiveBuild/lastBuildSize,
    updateBuildVisual, playerBuilderProbe wiring) + L1419-1428 mining() = MinerComp L35-37. ✔
  - inputhandler.ts L3742-3760 tryBeginMine/tryStopMine = InputHandler L2044-2068 (mineTile set
    WITHOUT clearing plans); L3815 playerActivelyBuilding; L4668-4679 mining-beam pass gated
    `!u.mining()` → build wins; L5400-5419 drawMiningBeam = UnitType L1607-1628. ✔
  - Java re-read confirmed (R4): BuilderComp.updateBuildLogic NEVER checks mineTile (building
    proceeds while mineTile set); MinerComp.update L91 `else if(mining() && ...)` pauses
    mineTimer; UnitType.draw L1473/1478 order: drawBuilding (if buildSpeed>0) then drawMining
    (if unit.mining()). Exclusivity = BUILDING WINS, mining pauses (incl. beam + progress).
- W18-A7 png artifacts: only menu/campaign navigation shots exist (01-menu … 07-planet2) —
  NO in-sector screenshots yet. Live verification still TODO → running it now.

## R5 (5th dispatch) — infra-blocked live run + deeper Java re-read
- R4's live run failed for INFRA reasons (dev server was DOWN at Dec 9 00:10-00:32 —
  r4-0*.png are ERR_CONNECTION_REFUSED Chrome error pages, NOT game shots). Dev server
  is UP now (200 OK). BUT the sandbox is at its thread limit (threads-max=925, ~714-726
  tasks in use; python thread test failed at #14) — 9 parallel agent sessions hold 4
  Chrome instances; every agent-browser auto-launch dies with pthread_create EAGAIN.
  Background retry loop running (w18a7-retry2.log, 45s interval, 80 attempts).
- MAJOR Java ground-truth correction (R4's note was WRONG about the player unit):
  - Erekir player unit = **evoke** (core-bastion.unitType = UnitTypes.evoke, Blocks.java
    L3172; playerSpawn CoreBlock.java L94-113 creates unitType of the core). citadel→
    incite, acropolis→emanate. evoke: mineWalls=true, mineFloor=false, mineTier=3,
    mineSpeed=6, buildSpeed=1.2, flying=true, hitSize=9 (UnitTypes.java L4340-4360).
  - **elude has NO mineTier/mineWalls/buildSpeed overrides** (UnitTypes.java L3775-3837)
    → defaults mineTier=-1, buildSpeed=-1 (UnitType.java L121, L384) → elude CANNOT
    mine or build; it's only a unit-factory product (Blocks.java L6431) + assembler
    payload (L6542). The "ship" the user means = evoke.
  - TS parity confirmed: blocks.ts L3547 core-bastion unitType='evoke'; units.ts evoke
    block matches Java field-for-field; inputhandler.ts respawnAt uses block.unitType.
- Re-verified 1:1 (own eyes, R5): BuilderComp.java L76-223/L317-380, MinerComp.java
  L35-37/L72-125, Drawf.java buildBeam L131-158, UnitType.java draw L1465-1479 /
  drawMining L1596-1605 / drawMiningBeam L1607-1628, InputHandler.java tryBeginMine
  L2044-2051 (sets mineTile WITHOUT clearing plans — neither side clears the other).
  TS: drawf.ts L418-469, unitrenderer.ts L576-664, unit.ts L887-988 + L1419-1428 +
  L1437-1499 (updateMining `else if(this.mining()...)` = progress pause), units.ts
  UnitType defaults L1319-1401/L1715. All 1:1 pending LIVE verification.
