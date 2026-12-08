# W12-R11 PROGRESS — turrets/effects/weather draw-layer review (REPORT ONLY)

## Status: COMPLETE — report written to agent-ctx/W12-R11.md

## Late findings (folded into report)
- blocks-def TurretBlock L2238-2316 carries correct Java defaults (warmupMaintainTime=0, recoilPow=1.8, cooldownTime=20, shootWarmupSpeed=0.1, heatColor=ab3400, targetUnderBlocks=true) — turrets.ts fallback defaults are dead code EXCEPT warmupMaintainTime which turrets.ts hardcodes as local const 60 (ignores the stat; blocks.ts sets 120 for titan L4314/smite L4487/malign L4515).
- RETRACTED A2 (buildable walls no cracks): port WallBlock/DoorBlock keep cacheLayer=normal (blocks-def L1951/1975, no cacheLayer set) → drawn via drawDefaultBuild with variants+cracks+border ✓. Only INFO (Java caches them in walls layer with 0.04 grow → possible hairline seams in port at some zooms).
- PointDefenseTurretBuild/BuildTurretBuild/Radar (defense.ts L1526/1893/1407) DO draw name-base ?? block-<size> correctly — only TurretBuild.draw (turrets.ts) doesn't.
- segment (serpulo PointDefenseTurret) NOT wired while diff IS (blocks.ts L3932) — apply gap list entry stale + real gap.
- FlameFront (Java Drawf L103-124) missing; Fill.poly(points-array) form missing (fan-tri needed).
- Damage.dynamicExplosion fully visual (damage.ts L428-468) but Building.applyExplosion no-op → generic destroys FX-less (only cores/conveyors call it).
- Weather content + WeatherState/ParticleWeather/RainWeather 1:1; drawParticles/Rain/Splashes 1:1 except sin 2π (W1) + cull circle-vs-square (W2, perf-only).
- Fx catalog sampled 14 entries: all 1:1 (hitBulletColor/hitLancer/hitMeltdown/absorb/forceShrink/shootSmall/Big/Big2/Color/SmallSmoke/hitSquaresColor/hitFuse/hitBulletBig/unitLand). Effect core + randLenVectors + Drawf.tri + colorLerp/3 arc-exact.


## F1 flags inherited (verify in turrets.ts)
- turrets.ts L1035-1041 drawSelect draws SOLID circle; Java BaseTurretBuild.drawSelect L134-136 = `Drawf.dashCircle(x, y, range(), team.color)` — wrong color (Pal.accent vs team.color?) + solid vs dashed.

## Review checklist
1. turrets.ts vs mindustry/world/blocks/defense/turrets/*.java (BaseTurret/Turret/ChargeTurret/LaserTurret/PowerTurret/TractorBeamTurret/ContinuousTurret + itemCrafter-turret?) — draw/drawSelect/drawPlace/heat/recoil/ammo/charge.
2. apply.ts vs apply.java — ForceProjector/OverdriveProjector/MendProjector shields+auras; scrap walls destruct effects (WallCrafter = F1's, skip).
3. effects.ts vs DrawFxPart/DrawPart.java + Effect.java render math.
4. weather.ts vs Weather.java + SnowWeather/RainWeather/SandWeather (GZ snowfall live).
5. Turret firing FX call-sites (W11-F2 muzzle FX) vs Turret.java shoot().

## Findings log (running)
- turrets.ts drawSelect L1035-1041 CONFIRMED (F1 flag): solid Lines.circle '#ffd37f' vs Java BaseTurretBuild.drawSelect L134-136 Drawf.dashCircle(x,y,range(),team.color). Port's Drawf.dashCircle exists (drawf.ts L233-239, verified 1:1).
- turrets.ts draw L1012-1033: base = find_region(block.name) = TURRET sprite UNROTATED (Java DrawTurret draws name+"-base" fallback block-<size>/reinforced-block-<size>); no Drawf.shadow; recoilPow 1 vs Java 1.8 (Turret.java L146); heat: fixed '#ff9c5a' full-alpha plain rect vs Java Drawf.additive(heat, heatColor ab3400 .a(heat), Layer.turretHeat) (Turret.java L114 Pal.turretHeat, DrawTurret.java L137-141); no -liquid/-top regions; no DrawParts (atlas has all part sprites; static -preview used instead — animation-only gap).
- targetUnderBlocks default: Turret.java L101 true; port stat doc says false + findEnemyBuilding treats undefined as false → conveyors never targeted (need blocks-def check).
- warmupMaintainTime: Java default 0 (Turret.java L84); port hardcodes 60 (turrets.ts L1068) → warmup glow lingers 1s.
- shootWarmupSpeed default: Java 0.1 (L136); port 0.08 (L560).
- cooldownTime default: Java 20 (L148); port fallback reload (L566).
- LaserTurretBuild ✓ 1:1 (bullets bookkeeping, shouldConsume, turnToTarget fract, reloadCounter down-count, progress 1-clamp) except coolEffect no-op + chanceDelta double-delta (negligible at 60fps).
- ContinuousLaserBulletType (meltdown beam) has NO renderer — bullets.ts L1324-1359 fields only; unitrenderer.ts L545 comment claims "draw through their effects" (WRONG — Java ContinuousLaserBulletType.draw L44-72 is the bullet draw; beam INVISIBLE). Drawf.flameFront not ported.
- apply.ts L658-666 gap() list STALE: force-projector/shield-projector/segment/build-tower/radar/shockwave-tower actually wired in content/blocks.ts L2426-2516, L3932 (W10-C1).
- MendProjectorBuild.draw ✓ 1:1 (f/colorLerp/alpha/stroke/square) but NO drawSelect (Java L132-138: eachBlock selected pulses + dashCircle realRange baseColor) — MED.
- OverdriveProjectorBuild.draw L395-407: approximation — fixed '#ffb98c' (Java baseColor feb380 lerp phaseColor ffd59e by phaseHeat), no absin alpha pulse, missing entire corner-bracket Lines animation (Java L150-156), no drawSelect (Java L128-134). 
- ForceProjectorBuild draw/drawShield ✓ 1:1 (L1023-1075 vs ForceProjector.java L291-330). BaseShieldBuild ✓ 1:1 (shieldColor null default — ErekBlocks doesn't override; sides 24 ✓).
- Block destroy FX never fire: block.ts L927 destroyEffect defined, never read; Building.onDestroyed → applyExplosion no-op (building.ts L1105) → no Fx.dynamicExplosion + no destroySound (Java BuildingComp L1519-1543: dynamicExplosion + destroySound defaults Block.init L1347-1353). Applies to scrap walls (GZ derelicts!).
- Buildable walls (cacheLayer=walls) get NO cracks + NO foreign-team block-border: blockrenderer drawBlocks L2383 `continue` skips them; Java BlockRenderer L748-757 draws drawCracks + drawTeam for ALL buildings incl. walls.
- Scrap wall variant sprites ✓ handled (wallBlockDrawBase generic branch randomSeedIndex — matches Java Building.draw variantRegions randomSeed(pos)).
- drawLaserBullet (unitrenderer L576-601) ✓ 1:1 vs LaserBulletType.draw (colors/falloff/compound/side tris/fill circle) minus light.

## Outcome
Final report → agent-ctx/W12-R11.md
