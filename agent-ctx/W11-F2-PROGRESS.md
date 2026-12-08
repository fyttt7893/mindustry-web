# W11-F2 — FX call-site patches (batch 2)

## Task
Wire missing effect call-sites (round-5 complaint #3). Effects are defined (W11-A3); make gameplay code TRIGGER them 1:1 with Java.

## Ownership (edit rights)
- world/blocks/turrets.ts (bullet() muzzle FX + TurretBuild.sense())
- graphics/renderer.ts (decals pass + cameraPosition hook)
- entities/unit.ts (destroy scorch/wreck, updateStatuses particles, enemyUnitsDestroyed++)
- world/blocks/production.ts (drillEffect rows only + core-land rows)

## Work items
1. [x] turrets.ts bullet(): shootEffect/smokeEffect/ammoUseEffect/shake (Turret.java L794-806)
2. [x] turrets.ts TurretBuild.sense() override (Turret.java L405-417; W11-R3 D2)
3. [x] production.ts drillEffect + drillEffectRnd (Drill.java L322-323, init L96)
4. [x] renderer.ts: renderDecals pass + decalPassHooked + cameraPosition hook (W11-A3 patches)
5. [x] unit.ts: destroy scorch+wreck decals; updateStatuses particles; enemyUnitsDestroyed++
6. [x] Core-land/core-destroy FX: CoreBuild is in storage.ts (NOT owned) → routed patch in W11-F2.md

## Milestones
- (t0) Read W11-SHARED-BRIEF, W11-D1, W11-A3, W11-R3. Starting source reading.
- (t1) Read Java Turret.java (L116-134 fields, L405-417 sense, L778-818 bullet), Drill.java L52-63/96/322-323, UnitComp.java L863-929, StatusEffect.java L144-168, Effect.java L100-228, CoreBlock.java L592-657, Logic.java L218-226; TS: turrets.ts, renderer.ts draw pass, unit.ts, production.ts, effects.ts statics, behavior-bridge, building.ts sense, statuses.ts, blocks-def.ts rows. Data verified present in rows (ammoUseEffect/casing1-3, drillEffect mineBig/mineHuge/mineImpact, shake, ammoEjectBack).
- (t2) EDITED turrets.ts: TurretStats += shootEffect/smokeEffect/ammoUseEffect/ammoEjectBack/shake; bullet() now fires muzzle FX (Turret.java L794-795), casing eject (L798-802), per-shot shake (L804-806); added TurretBuild.sense() override (Turret.java L405-417, W11-R3 D2).
- (t3) EDITED production.ts: DrillStats += drillEffect/drillEffectRnd; L256 row uses stats.drillEffect ?? 'mine' + drillEffectRnd (Drill.java L322-323 + init L96).
- (t4) EDITED renderer.ts: Effect.cameraPosition hook (initGL, after shakeHandler) + Effect.renderDecals()/decalPassHooked after blocks.draw() (W11-A3 patches).
- (t5) EDITED unit.ts: updateStatuses() status particles (StatusEffect.java L164-167); destroy() scorch decal (UnitComp.java L879-881) + wreck decals (L912-920) + enemyUnitsDestroyed++ (Logic.java L218-221).
- (t6) Core-land/core-destroy FX: CoreBuild lives in storage.ts (NOT owned) → routing patch in report (CoreBlock.java L628-657: shockwaveDust + coreExplosion in onDestroyed; updateLaunch coreLandDust is a renderer-landtime feature — also routed).
- (t7) Next: tsc + lint, self-check traces, final report.
- (t8) FINAL: tsc 0 errors on my 4 files (other agents' in-flight files excluded); eslint clean on all 4; dev.log compiles OK; hand-traces done (duo muzzle+casing, breachAmmo sense, laser-drill mineBig, flare scorch/wreck+shake falloff, burning stell particles). Report: agent-ctx/W11-F2.md
