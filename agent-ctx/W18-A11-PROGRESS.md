# W18-A11 PROGRESS — Unit Factory (Items 15, 30)

## Task list
1. [ ] Read W17-mid claims (`git show w17-mid`) for payloads.ts/units.ts/draw.ts
2. [ ] Read Java ground truth: UnitFactory.java, GroundFactory.java, Reconstructor.java, Draw.java construct helpers
3. [ ] Verify live: Serpulo sandbox, ground/tank factory production cycle screenshot
4. [ ] Item 15: in-progress tank sprite TOO BIG → compare scale math vs Java `Draw.construct`
5. [ ] Item 30: produced tanks STUCK at exit → find Java exit mechanism (payload dump / unit AI)
6. [ ] Fix 1:1, verify live (mid-cycle screenshot + completion sequence)
7. [ ] Erekir check (ReinforcedUnitFactory / tank module) if time
8. [ ] bun run lint own files; final report → W18-A11.md

## Findings
(append as discovered)

## Fixes
(append with file:line + Java citation)

## Findings (re-dispatch, session 2)
- Java paths: `world/blocks/units/{UnitFactory,UnitBlock,Reconstructor,UnitAssembler}.java`,
  `world/blocks/payloads/{PayloadBlock,UnitPayload}.java` (NOT payloads/UnitFactory — that
  path in the task brief is wrong). GroundFactory.java does not exist in v159.7.
- "坦克制造厂" = `tank-fabricator` (bundle_zh_CN L2227: block.tank-fabricator.name = 坦克制造厂)
  = Erekir UnitFactory 3×3, plan = stell (Blocks.java L6415-6424, regionSuffix "-dark",
  configurable=false → updateTile forces currentPlan=0). NOT the Serpulo ground-factory
  (陆军工厂, L2048) nor tank-assembler (坦克组装厂).
- ITEM 15 Java ground truth: UnitFactory.draw L372-389 →
  `Drawf.construct(this, plan.unit, rotdeg()-90f, progress/plan.time, speedScl, time)` →
  Drawf.java L556-603: `Draw.rect(region, t.x, t.y, rotation)` at NATIVE world size =
  `region.width * region.scl()` where region.scl() = scale*Draw.scl (arc TextureRegion L311,
  Draw.java L417-418), Draw.scl = 1/atlas.find("scale_marker").width = 1/4 (Control.java L330;
  atlas packed 4×). NO fit-to-block scaling exists in Java. `unit-stell-full` = 60×60 px =
  15×15 world units inside 24×24 (3×3) block. unitbuild.frag: c.a*=progress; stripes
  |sin(coords.x*2+u_time)|≤0.9 mix toward u_color by alpha; scan line Pal.accent.
- ITEM 30 Java ground truth: UnitFactory.updateTile → progress≥time → payload=new UnitPayload
  (payVector ZERO=center); every frame moveOutPayload (PayloadBlock L199-228): payVector
  approaches dest=trns(rotdeg, size*tilesize/2) (FRONT EDGE), payRotation→rotdeg; front():
  canDump = front==null || !front.tile.solid(); canMove = front.outputsPayload||acceptsPayload;
  pushOutput when canDump&&!canMove; on arrival → movePayload (transfer) or dumpPayload.
  UnitBuild.dumpPayload (UnitBlock L34-39): payload.dump() → Call.unitBlockSpawn → spawned()
  → progress=0, payload=null. UnitPayload.dump (L104-141): canCreate check; solid-tile check
  1 unit ahead (solidity()); overlap check `Units.count(x,y,physicSize*1.05, grounded &&
  same allowLegStep)>0` blocks dump; then vel.add(range(0.5)) + unit.add() — unit is FREE,
  pushed away by EntityPhysics + next pushOutput. So in real game tanks do NOT jam: physics
  pushes + pushOutput vel clear the pad.
- Port state (units.ts L262-313, payloads.ts L457-495, L1003-1039): logic chain looks 1:1
  incl. overlap check size hitSize*0.7*1.05 ✓, approachVec ✓, dest at front edge ✓.
  Suspects for live bugs: construct draw region size (Draw.scl), unit AI/physics after dump,
  canDump front() logic. NEXT: reproduce live.

## Findings (re-dispatch, session 3 — R7)
- Port 3005 alive (curl 200). Port 3000 still held by next-server pid 31051 (D-state per brief).
- File map (brief paths are wrong): owned files are
  src/game/mindustry/world/blocks/{payloads.ts,units.ts} + construct region of
  src/game/mindustry/graphics/drawf.ts (L493-696). world/draw.ts does not exist.
- ATLAS PROBE (tmp-a11/aatls-probe*.ts, parseAatls of public sprites.aatls):
  scale_marker 4×4 → Draw.scl=0.25 ✓ (renderer.ts L224-228 sets it live).
  unit-stell-full 60×60 (=15 world units in 24-unit 3×3 block — Java native size ✓),
  plain 'stell' 60×60, 'nova' 46×40, unit-*-full names are what UnitType.icon()
  returns (units.ts content L1581 `unit-${name}-full` ✓).
  tank-fabricator sprite 96×96 ✓ (4× atlas = 24 world units).
- blocks.ts L4729-4738: tank-fabricator = UnitFactoryBlock, size 3, configurable=false,
  plan stell 60*35 ticks, regionSuffix '-dark' — matches Java Blocks.java L6415+.
- Java UnitFactory.draw L372-389 → Drawf.construct(this, plan.unit, rotdeg()-90,
  progress/plan.time, speedScl, time) → Draw.rect(region, x, y, rotation) → quad =
  region.width*region.scl() (arc Draw.java L417-418) — NATIVE size, NO block-fit scaling.
- Exit mechanism (item 30) — ALL pieces present in port:
  moveOutPayload payloads.ts L1003-1039 ✓ (incl. pushOutput while sliding out),
  pushOutput L845-871 ✓ (vel push of overlapping units), UnitPayload.dump L457-495 ✓
  (canCreate + solid-ahead + Units.count overlap guard + vel.add(range .5) + unit.add()),
  PhysicsProcess port entities/physics.ts (unit-unit push-apart, mass-ratio, /1.25)
  wired in boot/launcher.ts L489 updatePhysics() after logic.update ✓.
- NEXT: live repro on :3005 (Erekir custom game — tank-fabricator is Erekir content;
  brief's "Serpulo sandbox" can't build it in vanilla filter).
