# W11-F1 PROGRESS — payloads/defense/heat defect fixes (from W11-R1 review)

## Task
Apply W11-R1's reviewed patches to my owned files: `world/blocks/payloads.ts`,
`world/blocks/defense.ts`, `world/blocks/heat.ts`. Cross-file items (building.ts → A1b,
turrets.ts → F2, puddles.ts → unowned) are reported, not edited.

## Ownership
- payloads.ts, defense.ts, heat.ts (batch-2 matrix row W11-F1).

## Work items (from W11-R1.md table)
- [ ] #1 HIGH payloads.ts:1554 recDir inversion → `source.relativeTo(this)`
- [ ] #2 payloads.ts:156 ICON_SMALL 4→24 (Vars.java L139, via W11-A4)
- [ ] #3 defense.ts sense overrides: ForceProjector sense(heat/shield)+setProp(shield); ShockwaveTower sense(progress/heat) (LExecutor calls sense() only; progress() overrides are dead code)
- [ ] #4 defense.ts:1073 BaseShield repel extent ×2 + circle filter (Units.nearbyEnemies semantics)
- [ ] #5 defense.ts:249-253 MendProjector per-block Fx.healBlockFull
- [ ] #6 payloads.ts:1932 PayloadDeconstructor liquid dump on deconstruct start (Puddles exists now)
- [ ] #9 heat.ts:642-643, 747-748 Flux/neoplasia explosion puddle deposits
- [ ] #10 payloads.ts:851 pushOutput zero-overlap guard
- [ ] #11 payloads.ts:466 dump() naval waterSolid
- [ ] #13 defense.ts:262-268 eachBlockIn self-skip (Java includes self)
- [ ] #14 defense.ts:271-283 mender draw top lerp/pulse
- [ ] #15 defense.ts:1657,1810-1815 constructPlan isOverPlacementLimit + BuildTurret write plans/sense
- Report-only: #7,#8 (building.ts A1b), #12 (puddles.ts unowned), #16 (turrets.ts F2)

## Milestones
- (log appended after each unit of work)

## Milestone 1 — payloads.ts fixes applied (tsc pending)
- #1 recDir inversion fixed at handlePayload (PayloadRouter.java L131): now `source.relativeTo(this)`.
- #2 ICON_SMALL 4→24 (Vars.java L139 iconSmall = 8*3f); drawSelect h = 24/4 = 6 = Java.
- #6 PayloadDeconstructor liquid dump ported (Java L146-153): perCell = currentAmount/(size²)*2, Puddles.deposit over getLinkedTiles. Import added; header deviation note updated.
- #10 pushOutput zero-overlap: `(len,0)` → `(0,0)` (arc Vec2.setLength no-op on zero vec, Vec2.java L304-306).
- #11 dump() naval solidity: waterSolid predicate (EntityCollisions.java L138-141) for naval, solid otherwise. FloorBlock type imported.

## Milestone 2 — defense.ts + heat.ts fixes applied; tsc + lint clean
- defense.ts MendProjector: per-block Fx.healBlockFull (Java L117); eachBlockIn →
  BlockIndexer semantics (self included, circle range+hitSize/2, privileged skip);
  draw top → Java L131-145 (colorLerp base→phase by phaseHeat, alpha heat·absin(t,50/2π,1)·0.5,
  pulsing Lines.square); NEW sense(progress) (Java L122-125).
- defense.ts OverdriveProjector: inline loop → same eachBlock semantics (self included;
  canOverdrive pred governs), Java L110.
- defense.ts ForceProjector: sense(heat→buildup, shield→max(health+boost·phaseHeat−buildup,0),
  broken→0) (L283-289) + setProp(shield) inversion (L168-175).
- defense.ts BaseShield: repel scan extent (rad+10)*2 + circle filter within(rad+10+hitSize/2)
  (Units.java L482-488; was halved x±(rad+10)/2).
- defense.ts ShockwaveTower: sense(progress→reloadCounter/reload, heat→heat) (L109-115);
  progress() override kept for UI parity (lexecutor only calls sense()).
- defense.ts BuildTurret: constructPlan canFinish = !isOverPlacementLimit(team) (ConstructBlock
  L308-309); write/read persist plan queue via file-local TypeIO.writePlans/readPlans port
  (Point2.pack from tile.ts, writeObject/readObject from io/typeio.ts) — byte-format 1:1,
  progress resets on load (ConstructBuild lives on-map in vanilla; buildblock.ts owns that);
  sense(buildX/buildY) + senseObject(building/breaking) (BuildTurret L281-294 → UnitComp L291-292/324-325).
- heat.ts: Flux (VariableReactor, slag default from Java ctor L47-50 — blocks-def leaves null,
  fallback added + cross-file one-liner reported) + neoplasia (row-wired neoplasm ×80) explosion
  puddle deposits (PowerGenerator.java L130-136). hstats getter extended with puddle fields.
- tsc: my 3 files CLEAN (only remaining src errors = mapobjectives.ts [A7b] + building.ts [A1b],
  both other agents' in-progress files). lint run 1/2: only planet3d.ts [A6b] errors; mine clean.
- Hand-traces for every fix recorded in W11-F1.md Self-check.

## Remaining work
- None in my files. Cross-file patches routed (see W11-F1.md).
