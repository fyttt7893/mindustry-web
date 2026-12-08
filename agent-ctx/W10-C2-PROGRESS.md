# W10-C2 PROGRESS — Weather runtime + Fires/Puddles + Erekir bullet rebalance

Task: G11 (weather runtime), G12 (fires/puddles), Erekir 0.75× bullet rebalance (from W10-R2).

Ownership:
- NEW `src/game/mindustry/type/weather.ts` (weather runtime)
- NEW `src/game/mindustry/entities/fires.ts`
- NEW `src/game/mindustry/entities/puddles.ts`
- `src/game/mindustry/entities/bullets.ts` (fire/puddle hooks + Erekir 0.75× rebalance ONLY)
- Weather rows in `content/blocks.ts` if needed (none expected)

Do NOT touch: unit.ts, damage.ts (W10-F4 owns), logic.ts (A4a-R2 owns logic/** — careful: `logic.ts` at mindustry/ root? check).

## Milestones

- [boot] Read shared brief + created this progress file.
- [research] Read Java: Weather.java (+WeatherStateComp/WeatherEntry), weather/{ParticleWeather,RainWeather}.java, content/Weathers.java, entities/{Fires,Puddles}.java, comp/{FireComp,PuddleComp}.java, bullet/BulletType.java (hit → createPuddles L562/createIncend L563 order, makeFire L458, splash makeFire L607-609), comp/BulletComp.java, LiquidBulletType.java (hit → Puddles.deposit + Fires.extinguish), FireBulletType.java (update → chanceDelta fireTrailChance Fires.create), Logic.java L91-97 (PlayEvent weather cooldown reset), L376-390 (updateWeather), L595-598 (envAttrs from weather), World.java L299-304 (setSectorRules → PlanetGenerator.addWeather), PlanetGenerator.java L102-160 (addWeather terrain scan), ErekirTechTree.java L17-51 (rebalance ×0.75, once per bullet id, at tree load).
- [research] Key TS facts: Weather/ParticleWeather/RainWeather classes exist in type/types.ts (data only, no runtime); content/weathers.ts loads all 6 defs; core/state.ts WeatherEntry (weather NAME string) + GameRules.weather[] parse from msav rules; game/logic.ts (unowned) fires Trigger.afterGameUpdate; renderer.drawOverlays public hook (runs post-flying-unit at Layer.overlayUI); renderer.drawWeather exists (settings 'showweather'); layer.ts drawZ/flushZ flush after Effect.render pre-drawFlying; entities/effects.ts exports ArcRand (bit-exact arc Rand); DamageHooks.createFire/spawnFireball in damage.ts are no-op hooks awaiting MY system; bullets.ts hitBullet L765 lacks createPuddles/createIncend/makeFire; LiquidBulletType lacks hit/update overrides; content/units.ts ErekirUnitType exported; blocks-def.ts ItemTurretBlock.ammoTypes Map, PowerTurretBlock/ContinuousTurretBlock.shootType, ContinuousLiquidTurretBlock.ammoTypes; turrets.ts bulletFromAmmoData lazy materialization; breach carbide damage is '325/0.75' (pre-compensated for the rebalance in Java Blocks.java L4395) → currently 433 instead of 325 = the bug to fix.
- [research] Import-order gotcha: launcher imports bullets.ts (L41) BEFORE renderer.ts (L52) → new entity modules must not touch renderer at module top level; wire renderer hooks in a ClientLoadEvent listener (fires after all content+boot; renderer module long evaluated). Events/state/world/content all evaluate before bullets.ts (via state.ts chain) — safe for top-level Events.on.

## Wiring plan (final)
- type/weather.ts: WeatherState entity list + update/draw port; prototype-patches Weather.isActive/instance (makes A4a env-binding createWeather work — it calls weather.instance().setLife); updateWeather (Logic L376) + envAttrs recompute (L595) via Trigger.afterGameUpdate; PlayEvent listener = campaign addWeather (PlanetGenerator L102 port) + cooldown reset (Logic L91); ResetEvent clears; drawNoise/drawParticles/drawRain/drawSplashes statics (exact Rand stream); sound loops via getSound().loop + stop/recreate on ≥0.1 vol delta (deviation: arc Sound has no set(id,vol) — documented); weather-over drawn directly in drawOverlays callback (z=130 correct), under/puddles/fire queued via drawZ (flushed pre-flying-unit).
- entities/fires.ts: Fires.create/get/has/extinguish/remove + Fire entity (FireComp update incl. spread/fireball/damage/puddleFlammability + draw with 40-frame anim + Fx.fireRemove).
- entities/puddles.ts: Puddles.deposit/get/hasLiquid + Puddle entity (decay/spread/status/fires/react) + reactPuddle + canStayOn.
- bullets.ts edits: hitBullet += createPuddles+createIncend (Java order after frags, before splash); hitTile += makeFire; createSplashDamage += makeFire over buildings; LiquidBulletType update/hit overrides (boil/extinguish/deposit); FireBulletType updateBullet fireTrailChance; applyErekirRebalance() on ClientLoadEvent (×0.75 once per bullet type via Set guard; erekir unit weapons + non-serpulo-item turret ammo via bulletFromAmmoData materialization).
