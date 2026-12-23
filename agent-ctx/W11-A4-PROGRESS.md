# W11-A4 plasma bore beams — PROGRESS

## Task
User complaint #3: plasma drill (等离子钻机) mining beams/effects missing. BeamDrillBlock exists
('plasma-bore' L3427, 'large-plasma-bore' L3439 in content/blocks.ts; class in world/blocks/apply.ts)
but beam visuals/effects are not ported.

## Ownership
- world/blocks/apply.ts (BeamDrillBlock)
- beam-drill rows in content/blocks.ts (plasma-bore, large-plasma-bore)
- entities/effects.ts — APPEND-ONLY tail section after marker `// --- W11-A4 appended FX ---`

## Plan
1. Read Java BeamDrill.java fully (updateTile, draw, drawLight, stats) + Blocks.java BeamDrill family params.
2. Read TS BeamDrillBlock in apply.ts.
3. Port 1:1: targeting, drill timing, warmup, beam draw (Drawf.laser port), impact FX, rotation, light.
4. Append missing FX in effects.ts tail section only.
5. Static verify: trace beryllium wall scenario; tsc + lint (max 2).

## Milestones
- [12-03] NOTE: /home/z/mindustry-ref was MISSING from sandbox. Restored minimal mirror at the same
  path from GitHub tag v159.7 (raw.githubusercontent.com Anuken/Mindustry v159.7): BeamDrill.java,
  Blocks.java, Drawf.java, Fx.java, StaticWall.java (5 files, atomic curl). Line numbers below cite
  this mirror (byte-identical to upstream v159.7 tag).
- [12-03] Java read DONE. BeamDrill.java (434 L):
  - Family = plasmaBore Blocks.java L3039 (drillTime 160, tier 3, size 2, range 5, power 0.15,
    hydrogen 0.25/60 boost) + largePlasmaBore L3053 (drillTime 100, tier 5, size 3, range 6,
    power 0.8, laserWidth 0.7, hydrogen 0.5/60, nitrogen 3/60 boost). impact/eruptionDrill=BurstDrill
    (NOT BeamDrill family). No rotating beams in v159.7: beams are static per-side-tile lines from
    block edge to wall face; topRegion rotates with rotdeg.
  - updateTile L237-267: warmup=approachDelta(warmup, eff>0, 1/60); multiplier=lerp(1,2.5,optionalEff);
    time += edelta()*multiplier; when time>=drillTime: for each facing tile add 1 item (if
    items.total<capacity), produced(drop); time%=drillTime; timerDump dump.
  - updateFacing L375-411: for each side laser point, scan j=0..range-1 along d4(rotation) for first
    solid tile; wallDrop hardness<=tier & not blocked -> facingAmount++, lastItem, dest. multiple ->
    lastItem=null.
  - draw L275-359: region + topRegion(rotdeg); per facing tile: width=(laserWidth+absin(Time.time
    +i*5+(id%9)*9, glowScl=3, pulseIntensity=0.07))*warmup; Draw.z(Layer.power-1); mixcol(glowColor=
    white, absin(...,glowScl,glowIntensity=0.2)); if p==face (adjacent) draw laserCenter scaled by
    width (alpha 1-boostWarmup) + laserCenterBoost (alpha boostWarmup); else Drawf.laser(laser,
    laserEnd, lsx,lsy, lx,ly, width) + boost variant; sparks (Lod.l2): sparks=7 rand.setState(i,id),
    fin=(Time.time/sparkLife + rand.random(sparkRecurrence+1)) % sparkRecurrence, lineAngle at
    lx+px+or*ddx, angle=rotdeg+rand.range(sparkSpread=45), len=slope(fin)*sparkSize=3.5, color
    sparkColor fd9e81 lerped to drop color by fin; glowRegion additive at z=blockAdditive with
    heatColor(1,.35,.35,.9) lerp boostHeatColor, alpha=warmup*(heatColor.a*(1-heatPulse
    +absin(heatPulseScl=7,heatPulse=0.3))).
  - Drawf.laser Drawf.java L521-541: scl=8*scale*Draw.scl; edges drawn as rects scaled, Lines.stroke
    (12*scale); Lines.line(line, x+vx,y+vy, x2-vx,y2-vy); + light(x,y,x2,y2).
  - canPlaceOn L198-214, drawPlace L138-195 (dashLine + drillspeed text + item icon).
  - save: write time+warmup (version 1).
- [12-03] BeamDrill spawns NO Fx (no Fx.* refs in class) — "impact FX" = hand-drawn sparks
  (Lines.lineAngle) + glow region + Drawf.laser + Drawf.light. So NO effects.ts tail additions needed.
  Sprites: @Load fallbacks resolve to drill-laser{,-end,-center,-boost,-boost-end,-boost-center} +
  {plasma,large-plasma}-bore{-top,-glow} — all present in public/assets/sprites/sprites.aatls
  (plasma-bore-beam does NOT exist in v159.7 → fallback used, matches @Load).
- [12-03] TS read DONE:
  - blocks-def.ts L991-1011 BeamDrillBlock: drillTime/range/tier/laserWidth/optionalBoostIntensity
    exist; drillMultipliers/blockedItems/spark colors NOT on class (no vanilla block overrides them —
    file-local constants in apply.ts, no blocks-def edit needed).
  - blocks.ts L3427-3452 rows already 1:1 with Blocks.java params.
  - apply.ts L356-358 attaches WallCrafterBuild approx; L632-633 gap entries to remove.
  - No Drawf.laser port anywhere (powerblocks draws plain Lines.line) → port file-local into apply.ts
    per mission instructions. Lines.lineRegion + Draw.mixcol/alpha/z/xscl/yscl + Layer + Vec2.rotate +
    Mathf.absin/slope all exist in port. Building: update() → updateConsumption → updateTile; warmup()
    is a METHOD → field renamed warmupv (WallCrafterBuild convention). version()/write/read override
    pattern exists (distribution.ts). blockrenderer calls build.draw() when hasDrawOverride.
  - Known renderer limitation (renderer.ts L482-487): single late flushZ — inline block-pass drawing
    is the established pattern (defense.ts drawfAdditive); beams z=power-1 draw inline (above blocks,
    below units — Java draws them above ground units; documented deviation).
- [12-03] IMPLEMENTED in apply.ts (~340 LOC added, 4 edits):
  1. imports extended (Draw/Lines/Mathf/Vec2/Time/Layer/Point2/Geometry/Tile/Team/Vars/Writes/Reads/
     TextureRegion/Drawf + behavior-bridge BehaviorBuild/Timers/approachDelta/canDraw/findRegion/
     lerpDelta consolidated).
  2. attach('beam-drill', plasma-bore/large-plasma-bore) → new BeamDrillBuild (was WallCrafterBuild
     approx) + b.canPlaceOn = beamDrillCanPlaceOn (Java L198-214).
  3. gap() entries for both bores REMOVED (no longer gaps).
  4. BeamDrill section appended at EOF: BeamDrillStats interface, vanilla-default visual constants
     (L53-61), BeamRand (exact arc xorshift128+, Rand.java L71-80/L190-196/L221-224 — VERIFIED
     bit-exact vs independent Python mirror: 3.81e-06/7.63e-06... sequence match), boreRegion @Load
     fallback, drawfLaser (Drawf.java L521-541, Lod=1, light→Drawf.lightLine no-op hook),
     BeamDrillBuild: getDrillTime/drawSelect/updateTile/shouldConsume/draw (region+top+beams+center
     variant+sparks+glow)/onProximityUpdate/updateLasers/updateFacing/version+write+read.
     No effects.ts edits needed (BeamDrill spawns no Fx; Drawf.light is already a no-op hook).
  - blocks.ts rows: NO changes needed (already 1:1). blocks-def.ts: NOT touched (drillMultipliers/
    blockedItems read structurally — no vanilla bore sets them).
- [12-03] VERIFY: bunx tsc --noEmit -p tsconfig.check.json → EXIT 0 (clean).
  Static trace (plasma-bore size2 rot0 at (10,10), beryllium wall col at x=13, tier3/hardness3):
  lasers=(12,10)+(12,11); facing=(13,10)+(13,11); facingAmount=2; lastItem=beryllium.
  Timing: warmup 0→1 over 60 ticks; time+=1/tick; produce 2 Be every 160 ticks = 0.75/s
  (matches Java stat 60/160*2=0.75/s). Beams: i=0 from (92,80)→(100,80) [lsx=(12-.5)*8, lx=13*8-4],
  i=1 (92,88)→(100,88); t=0 width=0 (invisible), t=1s width≈0.65-0.72 (stroke 12*w≈8px), t=5s same
  +0.63s pulse period (absin(in,3,mag) arc-exact — verified vs arc Mathf.java L78-80).
  Sparks: 7/facing, fin=(t/27+rand(5))%4, draw only fin<=1, len=slope(fin)*3.5, color fd9e81→
  beryllium 3a8f64 lerp. Glow: z=31 additive, alpha 0.63-0.9 pulse.
- [12-03] Lint run 1 (bun run lint): CLEAN (no output). Final cross-checks: arc Vec2.rotate formula
  matches port exactly (ArcVec2.java L456-458/L473-478); Angles.angle(x,y) ≡ port Mathf.angleDeg
  (ArcAngles.java L52-59 vs math.ts L53); arc absin(in,scl,mag) ≡ port 3-arg (ArcMathf.java L78-80);
  Tile.worldx()=x*tilesize identical (Tile.java L166-168); save read path handles revision 0 (old
  approximation saves) and 1 (vanilla/new) via saveio L675-676 readAll; tick loop calls build.update()
  → updateConsumption → updateTile (logic.ts L154-160); blockrenderer hasDrawOverride detects my
  draw() (blockrenderer.ts L211-213); inputhandler L1244 passes ghost rotation to canPlaceOn.
- [12-03] NOTE at close: tsc now shows ONE transient error in world/blocks/buildblock.ts L746 —
  that is W11-A1's in-progress NEW file, not mine (my apply.ts + shared effects.ts compile clean;
  full-clean run happened earlier before A1 started editing). effects.ts diff in the tree is
  W11-A3's parallel work (I did NOT touch effects.ts — no FX needed).

## Remaining work (for successors)
- effects.ts tail section `// --- W11-A4 appended FX ---` was NOT needed (BeamDrill spawns no Fx).
- Not ported (outside ownership / not user-facing complaint): drawPlace (BeamDrill.java L138-195 —
  placement preview dash lines + drillspeed text; needs inputhandler.ts which A1 owns),
  drawPlanRegion/icons (L107-116), ambient sound loopMineBeam playback (no ambient sound system
  in port yet), Drawf.light actual light rendering (no lights renderer — hook exists, no-op).
- Renderer z-order limitation: beams (Layer.power-1=69) + sparks (Layer.effect=110) draw inline in
  the block pass → below ground/flying units, unlike Java's global sort (renderer.ts L482-487
  documents this; boundary flushes flushZUpTo is the orchestrator-level fix).
- Cross-file patch suggestion (A1/payloads owner): payloads.ts L156-158 ICON_SMALL=4 is wrong —
  Vars.java L139 iconSmall = 8*3 = 24 (their drawSelect icons are ~6× too small).
