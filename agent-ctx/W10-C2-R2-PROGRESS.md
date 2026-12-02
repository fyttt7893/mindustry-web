# W10-C2-R2 PROGRESS — resume of C2 (weather/fires/puddles + bullets wiring)

Task COMPLETE. Final report: /home/z/my-project/agent-ctx/W10-C2-R2.md

Mission: fix 7 type errors, finish C2 wiring plan, verify import-cycle safety, static walkthrough, lint ≤2.
Ownership: type/weather.ts, entities/fires.ts, entities/puddles.ts, entities/bullets.ts.

## Milestones

- [boot] Read W10-SHARED-BRIEF (all addendums) + W10-C2-PROGRESS. Created this file.
- [tsc] Confirmed errors: bullets.ts 822 (arith), 1447 (Liquid.boilTime), 2224 (dup createIncend), 2773 (AmmoData|null); weather.ts 466; puddles.ts 264/310 (3-4 args got 1).
- [CRITICAL FINDING] C2's static imports in bullets.ts L81/L84 (`content/units`, `world/blocks/turrets`) create a FATAL boot TDZ crash: launcher imports bullets.ts (L41) BEFORE units/turrets evaluate; both modules read bullet classes at TOP LEVEL (units.ts: 74× `new XxxBulletType(...)` + `Bullets.placeholder` field default; turrets.ts L172 `class PlainBulletType extends BulletType {}`) → evaluated mid-bullets → ReferenceError. Fix: convert both to `import type` + lazy `import()` inside the ClientLoadEvent handler (precedent: core/game.ts `await import('.../logic')`).
- [verified safe] fires/puddles/weather modules + their static imports (damage.ts, renderer.ts, blockrenderer, unitrenderer, minimap, drawparts, ui/styles, content/weathers, blocks-def, items) all touch cycle partners only inside function bodies — no top-level reads. blocks-def/items have no bullets dep at all.
- [api check] renderer.drawOverlays/drawWeather/minScale/camera.bounds ✓; Events.run + Trigger.afterGameUpdate (logic.ts L106) ✓; Sound.loop(vol,pan,pitch,checkFrame)/stopVoice/getSound ✓; state.rules.weather WeatherEntry + state.envAttrs ✓.
- [java refs pulled] LiquidBulletType.java (hit d4-extinguish loop L101-108, despawned L71-79), BulletType.java create overloads (damage=-1 default 6th arg; puddles.ts spaceLiquid call args ARE correct), BlockIndexer.eachBlock L328-362 + allBuildings L435-450 (within(range+hitSize/2), skip privileged), ErekirTechTree.java rebalance (ItemTurret/ContinuousLiquidTurret ammoTypes, ContinuousTurret shootType ONLY), Puddles.java deposit.

## Edits (all verified: `bunx tsc --noEmit` src/ errors = 2, both inputhandler.ts G17's; my 4 files CLEAN; `bun run lint` run 1 = ZERO warnings project-wide)

- bullets.ts (~250 LOC vs HEAD, incl. C2's):
  - L80-90 imports: `ErekirUnitType`/`bulletFromAmmoData` → `import type` + lazy `import()` in ClientLoadEvent (TDZ cycle fix — see finding above). Items/blocks-def imports kept (no bullets dep, safe).
  - L144-147: moved `const D4` above the bullet classes (used by new LiquidBulletType.hitBullet d4 loop + collideLine).
  - createSplashDamage makeFire (L832-840): `other.hitSize()` direct call (was typeof-ternary → `number|fn`), `Angles2.within(x,y,radius+hitSize/2)` + `block.privileged` skip — Java BlockIndexer.allBuildings L435-450 semantics.
  - LiquidBulletType.updateBullet (L1456-1481): `liquid.boilTime` → `liquid.willBoil(state.envAttrs.get('heat'))` (boilTime is the BulletType field, L1463); `canExtinguish()` helper instead of inline.
  - LiquidBulletType.hitBullet (L1483-1497): + d4-neighbor extinguish loop (Java hit L99-108).
  - LiquidBulletType.despawnedBullet override (L1499-1506, NEW): hitEffect plays on despawn unless boiling (Java L71-79).
  - Removed stale dup `createIncend` stub (was L2224).
  - applyErekirRebalance(erekirClass, bulletFrom) (L2779+): params instead of static imports; `block.shootType != null` guard (was TS2345); ClientLoadEvent listener does the lazy `Promise.all([import('../content/units'), import('../world/blocks/turrets')])` then applies.
- weather.ts L466: `tmpColor.set(...)` → `.setc(...)` (Color.set is r,g,b,a; setc copies). L82-83: removed unused eslint-disable-next-line.
- puddles.ts L264 + L310: `.set(liquid.color/.colorFrom)` → `.setc(...)`.

## Static walkthroughs (mission item 4) — all verified against Java
- (a) rain: PlayEvent (logic.ts L218) → campaign addWeatherFromTerrain (PlanetGenerator L102 port) + shuffled cumulative cooldowns (Logic.java L91-97 — port matches verbatim) → afterGameUpdate → updateWeather (Logic L376-390 ✓) → WeatherState fade → updateEffect: wet status every statusDuration(120)-5 ticks (Weather.java L87-106 ✓) + 'rain' sound loop 0.25 → drawWeatherRender (drawOverlays hook): splashes under + rain lines over (bit-exact rand.setSeed(0) streams) → envAttrs water 0.2×opacity (Logic L595-598 ✓) → fires die 3× faster (FireComp L51 ✓).
- (b) incendiary: hitBullet → createIncend (chance gate) → Damage.createIncend → Fires.create (rules.fire + Env.oxygen gates; defaultEnv=233 has oxygen ✓; Erekir has none — 1:1) → Fire.update: getFlammability (Tile.java L142-160 ✓ port tile.ts L815) + puddleFlammability → spread d4 when >1, fireball at >0, 1.8 tile dmg + burning units.
- (c) water bullet: LiquidTurret water ammo → bulletFromAmmoData('LiquidBulletType', puddleLiquid ✓ turrets.ts L254-256) → updateBullet canExtinguish → extinguish(100)+remove+hit; hitBullet → Puddles.deposit(water, 6) + extinguish 400×6/6 center+d4 → fire.time += intensity×delta → steam + remove.
- (d) breach carbide: content/blocks.ts L4184 `damage: 325 / 0.75` (433.33, matches Java Blocks.java L4395) + beryllium requirement (non-serpulo) → rebalance ×0.75 → **325** ✓ (beryllium 85→63.75, tungsten 95→71.25 — Java-identical).

## Remaining work
- NONE in my 4 files' mission scope. Documented gaps (other owners):
  - BulletType.createUnits + suppressionRange/applySuppression missing from hitBullet (Java BulletType L564-572) — no vanilla-relevant content uses them in the port yet (no suppression turrets defined); needs damage.ts applySuppression port if ever added.
  - createSplashDamage heals() branch (Java L598-604 — heal ally buildings in splash) not ported (pre-C2 gap; hitTile heals IS ported).
  - LiquidBulletType.draw / FireBulletType.draw / SpaceLiquidBulletType.draw orbs — need graphics/unitrenderer.ts drawBullet dispatch cases (renderer owner; exact Java draw code quoted in W10-C2-R2.md report).
  - fires.ts per-fire sound loop (control.sound.loop loop_fire 0.07) still skipped — needs a positional SoundControl (audio wave).
  - weather under-pass ideal layering (drawUnder below blocks) — renderer.ts owner; current drawOverlays placement documented in weather.ts header deviation.
