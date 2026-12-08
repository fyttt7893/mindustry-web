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
