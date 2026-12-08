# W10-C1 Progress — Shields/Defense blocks (gap G4-defense)

## Task
Port runtime for: ForceProjector, ShieldProjector (erekir), ShockwaveTower, Segment,
BuildTower, Radar. Currently defs exist in `content/blocks.ts` with no runtime.

## Ownership
- NEW: `src/game/mindustry/world/blocks/defense.ts`
- EDIT (defense rows only): `src/game/mindustry/content/blocks.ts`
- If bullet path must change in `entities/bullets.ts` (unowned): note minimal patch in report, do NOT edit.

## Milestones

### M1 — Java refs read + port architecture mapped (done)
- Read Java: ForceProjector.java (full), BaseShield.java (erekir shield-projector/large-shield-projector — task's "ShieldProjector"), ShockwaveTower.java, Radar.java, BuildTurret.java, PointDefenseTurret.java (segment is a PDD TURRET in v159.7, NOT a wall — Blocks.java L3836), BaseShield bullet/unit consumers, ConstructBlock.java construct/checkRequired (L278-437), BuilderComp.drawBuilding (L317-379), Logic.java (L42-66 ghost-block plan queue + checkOverlappingPlans L255-266), Intersector.isInRegularPolygon (L111-119, L180-193), Drawf (buildBeam L131-157, dashCircle L398, additive L183, shadow L366), Pal.java (turretHeat L52 ab3400, shadow L63).
- Port state verified: Fx absorb/shieldBreak/forceShrink/pointShockwave/hitSquaresColor/pointBeam/pointHit/sparkShoot/circleColorSpark/reactorsmoke ALL exist in entities/effects.ts; sounds shieldHit/shieldBreak/shockwaveTower/shootSegment/loopShield in manifest; atlas regions for all 6 blocks incl -top/-base/-glow/-heat; Bullet has absorbable/hittable/absorb()/damage/shieldDamageMultiplier; Groups.bullet.all iterable; block.buildType is public (wire from content/blocks.ts defense rows since apply.ts unowned); TeamData.plans (BlockPlan) exists but NOTHING populates it → registering Java Logic L43-53 listener (BlockDestroyEvent → addPlan) from defense.ts module scope.
- KEY FINDING: Java shield absorption happens in the PROJECTOR's update (Groups.bullet.intersect scan), NOT in the bullet path → NO entities/bullets.ts patch needed at all.
- Wiring plan: buildType + timers=7 + updateClipRadius + ConsumeCoolantDef set in the 6 defense rows of content/blocks.ts (blocks-def.ts classes already carry all stats).
