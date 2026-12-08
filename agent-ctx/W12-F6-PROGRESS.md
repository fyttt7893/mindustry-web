# W12-F6 — turret/effect draw fixes (fix track, NO browser)

Task: apply W12-R11's combat/turret/effect draw defects, priority order:
T7 (meltdown beam), T1 (turret base), A1 (destroy FX), T5 (drawSelect), W1 (snowfall sin),
T2/T3/T4 (turret draw bundle), T8/T9/T6/A3/A4/A6, T10/T11/T13/T14 as time allows. Skip T12.

## Ownership
- src/game/mindustry/world/blocks/turrets.ts
- src/game/mindustry/entities/bullets.ts (laser bullet draw only)
- src/game/mindustry/entities/unitrenderer.ts (draw call sites only)
- src/game/mindustry/graphics/drawf.ts (flameFront)
- src/game/mindustry/entities/weather.ts (R11 calls it type/weather.ts — verify path)
- src/game/mindustry/world/building-hooks.ts (destroy hook)
- src/game/mindustry/content/blocks-def.ts (basePrefix + turret stats only)
- src/game/mindustry/entities/effects.ts (FX used)
- (task item 7 explicitly assigns A3/A4 = defense.ts Overdrive/Mend draw, A6 = segment wiring in blocks.ts)

## Milestones
- [2025-01-30] Brief + R11 report read completely. Starting recon of target files.

- [milestone] T7 LANDED: Drawf.flameFront + Drawf.shadow(region,x,y,rot) ported into
  graphics/drawf.ts (Drawf.java L103-124 + L366-370; arc Fill.poly fan decomposition via
  Fill.tri; arc Mathf.round truncating semantics); drawContinuousLaserBullet added to
  graphics/unitrenderer.ts (ContinuousLaserBulletType.java L44-72 verbatim: 4 color layers,
  stroke (width+absin(oscScl,oscMag))·fout·lerp(strokeFrom,strokeTo,colorFin), lineAngle cap
  false, back+front flame fronts) + instanceof dispatch in drawBullet. tsc CLEAN (src only;
  agent-ctx pre-existing errors ignored).

- [milestone] T1/T2/T3/T4/T5/T13 + T6/T9/T10/T11/T14 LANDED in turrets.ts:
  draw() rewritten 1:1 vs DrawTurret.java L74-141 (base name-base → basePrefix+block-size
  fallback, recoilOffset = pow(curRecoil, recoilPow)·recoil, Drawf.shadow at −elevation
  (size/2 when <0), liquid fill + top regions, additive heat at Layer.turretHeat with
  heatColor ab3400); drawSelect = Drawf.dashCircle(x,y,range,team.color) (BaseTurret.java
  L134-136); warmupMaintainTime stat (T6, default 0, delta/0 → −Infinity); lifeScl with
  scaleLifetimeOffset + minRange clamps (T9, Turret.java L789); type-level shootSound
  dispatch + AmmoData.shootSound (T10, Turret.java L796); fuelburn coolEffect in both
  coolant paths (T11, ReloadTurret.java L35-37, LaserTurret.java L100-102); fallback
  corrections shootWarmupSpeed 0.1 / recoilTime+cooldownTime <0 → reload (T14).
  blocks-def.ts: TurretBlock.basePrefix = '' + AmmoData.shootSound + WallBlock.init
  blockExplodeWall (Wall.java L73-74). blocks.ts: b.basePrefix='reinforced-' on all 10
  erekir turrets + breach carbide shootBreachCarbide. turrets.ts tsc CLEAN.

- [milestone] W1 LANDED: type/weather.ts sinSclMag = sin(x/scl)·mag (arc Mathf.java L90-92;
  was sin(x/scl·2π)·mag — GZ snowfall swayed 6.28x too fast).

- [milestone] A1 LANDED (destroy FX + sounds, 3-way leaf split after a boot-order incident):
  * world/building-hooks.ts: DestroyedBlockInfo + exploded/destroySounds/playDestroySound
    hook slots (DestroyedBlockInfo = structural Block view, leaf stays import-free).
  * world/building.ts: onDestroyed now calls BuildingFxHooks.exploded + destroySounds
    (raw contents; scale applied inside like Java L1519); playDestroySound() routes to the
    leaf; dead applyExplosion removed. [cross-file edit explicitly assigned by task item 3]
  * entities/effects.ts: wires destroySounds (main sound w/ arc RandomSound Alt 50/50 +
    blockExplodeExplosive[Alt]/Flammable/Electric[Big] conditional content sounds, raw
    thresholds L1527-1538) + playDestroySound (Block.init size defaults via block fields).
  * entities/fires.ts: wires exploded = Damage.dynamicExplosion(flam·scale, expl·3.5·scale,
    power, ts·size/2, rules.damageExplosions, destroyEffect→Effect, baseShake) at
    ClientLoadEvent next to DamageHooks. [cross-file edit — see INCIDENT note]
  * content/blocks-def.ts WallBlock.init: size-2 → blockExplodeWall (Wall.java L73-74).
  * INCIDENT (resolved): R11's original patch wired everything in effects.ts with a static
    `import { Damage } from './damage'`. Bun canary (agent-ctx/tmp/f6-launcher-test.ts,
    importing boot/launcher — passes at HEAD) TDZ-crashed with that edge
    (content/units.ts:148 extends BulletType while bullets.ts mid-eval — bun/webpack
    reorder the effects↔damage cycle). Fix: zero-new-edge wiring (fires.ts already imports
    BOTH damage.ts and effects.ts; sound half stays in effects.ts which already imports
    playSound). Launcher canary now PASSES; tsc clean (2 transient errors in
    production.ts belong to a CONCURRENT agent editing that file at 18:34 — not mine).

- [milestone] A3/A4 LANDED in world/blocks/defense.ts:
  * OverdriveProjectorBuild.draw rewritten 1:1 (OverdriveProjector.java L137-159):
    colorLerp(feb380, ffd59e, phaseHeat), alpha(heat·absin(t, 50/π2, 1)·0.5), top region,
    stroke (2f+0.1)·heat, r/w bracket geometry, Lines.beginLine/linePoint/endLineWrap(true)
    with arc Geometry.d4 order; old fixed-#ffb98c approximation replaced.
  * OverdriveProjectorBuild.drawSelect (L128-134): eachBlockIn canOverdrive predicate +
    Drawf.selected(baseColor, absin(4,1) alpha) + Drawf.dashCircle(realRange, baseColor).
  * MendProjectorBuild.drawSelect (MendProjector.java L132-138): same shape, predicate
    always-true, baseColor 84f491.
  * OverdriveProjectorStats.baseColor/phaseColor typed number → Color; eachBlockIn
    extracted to OverdriveProjectorBuild too (shared BlockIndexer semantics).
  tsc CLEAN; launcher bun canary PASSES. [A6 segment: verified ALREADY wired in
  blocks.ts L3919-3933 (W10-C1, matches Java Blocks.java L3836-3848) — no edit needed;
  R11's report was written against an older tree state.]
