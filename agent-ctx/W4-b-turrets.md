# W4-b — Turret → Bullet → Damage chain: VERIFY + COMPLETE

**Date:** 2025-11-28 · **Files (mine):** `src/game/mindustry/world/blocks/turrets.ts`, `src/game/mindustry/entities/bullets.ts`, `src/game/mindustry/entities/damage.ts` (reviewed, unchanged this wave)
**Java ref:** `/home/z/mindustry-ref/.../world/blocks/defense/turrets/{BaseTurret,Turret,ItemTurret,PowerTurret,LaserTurret}.java`, `entities/comp/{BulletComp,BuildingComp}.java`, `entities/bullet/BulletType.java`, `entities/{Units,Damage}.java`, `content/{Blocks,UnitTypes}.java` (v159.7 on disk)

## 1. What I found (prior agent's work, unverified → verified)

- Prior test at `/tmp/agent-tests/w3b-test.ts` (imports `@/...`, wouldn't resolve from `/tmp`).
  Fixed by creating **`/tmp/tsconfig.json`** mapping `"@/*" → /home/z/my-project/src/*`
  (same pattern as `/home/z/tmp-tests/tsconfig.json`). Canonical copies:
  **`/tmp/w4b-test.ts`** (task path), `/tmp/w4b/w4b-test.ts`, `/tmp/agent-tests/w4b-test.ts`.
- **Baseline: prior work already passed 23/23.** The chain (ItemTurret ammo → target
  acquisition units-first-then-buildings → rotate → fire in cone → Bullet update/collide →
  Damage → death events/effects → removal) was functionally complete.
- `git status`: prior changes were already committed at task start (tree was clean);
  other agents ARE concurrently editing `unit.ts`, `ui/dialogs.ts`, `ui/menubg.ts` right now.

## 2. 1:1 fixes made this wave (verified vs Java, line-referenced)

`turrets.ts` (TurretBuild vs `Turret.java`):
1. **validateTarget** (Java L627): now uses the **4-arg** `Units.invalidateTarget`
   (range = `Float.MAX_VALUE` → **no range check**; an out-of-range target stays valid
   until the target-timer re-find, exactly like Java) + `|| logicControlled`.
   Old code added a range check Java doesn't have (turrets dropped live targets early).
2. **isShooting** (Java L492): now `logicControlled ? logicShooting : target != null`.
3. **updateTile AI flow** (Java L584-596): `targetPosition()` runs **only in the default
   AI branch**; under logic control `canShoot = logicShooting` and the turret aims at the
   logic-assigned position (logic `control shoot` no longer aims at the auto-found target).
4. **bullet()** (Java L782-790): `velocityScl = (1 - velocityRnd) + range(velocityRnd)`
   (was fixed `1 - velocityRnd`); `lifeScl` for `scaleLife` bullets now clamped to
   `[0, range()/type.range]` (artillery; the old single-arg clamp was a no-op bug).
5. **LaserTurretBuild** (Java LaserTurret L53-106): `shouldConsume` includes
   `activationTimer <= 0` (Java `isActive()`); beam `bullet.time =
   type.lifetime * type.optimalLifeFract` set every frame (Java L82 — keeps the continuous
   beam's fin/fout draw fraction correct).

`bullets.ts` (BulletComp/BulletType parity — the biggest functional gap found):
6. **`Bullet.aimTile`** (Java BulletComp L48, set in BulletType.create L959): set in
   `createFull` when an aim exists (`target instanceof Building ? target.tile :
   world.tileWorld(aimX, aimY)`).
   - **`checkUnderBuild`** full Java condition (L212-224): bullets now **pass over
     `underBullets` blocks** (conveyors, conduits, routers…) unless directly aimed at them
     (`aimTile.build === build`), `hitUnder`, ally fire, or a piercing overshoot.
     Previously ANY aimed bullet got blocked by enemy conveyors — wrong vs Java.
   - **`updateHoming`** (BulletType L737-755): aimed building (`aimTile.build`) takes
     priority as homing target (Java exact); ally-heal branch (heals()) not ported
     (needs ally query — documented).
   - call sites now pass world coords like Java: `tileRaycast` (L251), `collideLine`
     (Damage.java L268/L277), `findPierceLength` (L193); `tileRaycast` also calls
     `build.collide(bullet)` (Java L253).

`damage.ts`: reviewed — no changes needed for this chain (its `Damage` covers
dynamicExplosion/lightning/status; bullet-side collision math lives in `bullets.ts`'s
`Damage.buildCollision` per the documented wave split; unit.ts uses both exports).

## 3. Numbers verified vs the Java reference on disk

| Value | Task text | Java ref (on disk) | Port | Test |
|---|---|---|---|---|
| duo copper damage | 9 | 9 (Blocks.java:3261) | 9 | A3: every hit exactly 9.0 |
| dagger health | **130** | **150** (UnitTypes.java:103) | 150 | A4: dies in ceil(150/9)=17±1 hits (17 actual) |
| duo reload/range/cone/ammoMult | — | 20 / 160 / 15 / 2 | same | A8: 30 copper → 60 ammo, 1/shot |
| MissileBulletType homingPower | — | 0.08 | 0.08 | F4 |

The task's "130 / 15±1 shots" comes from an older Mindustry version; the on-disk v159.7
reference and the port both use **150 → 17 shots**. Test asserts the Java value and
prints the discrepancy.

## 4. Test results — `/tmp/w4b-test.ts` (headless, real content, fake GL/atlas)

```
A) duo+30 copper vs dagger 60px:  A1-A8 PASS  (aims 90.0°, 19 shots, 17 hits × 9.0,
   deathFrame 387, UnitBulletDestroy+UnitDestroy+damage=17 events, deathFx EXACTLY 1,
   removed from Groups, ammo 60→41 == 60-shots)
B) duo vs enemy copper wall:      B1-B2 PASS  (building targeted, 5 hits × 9.0)
C) arc power gating:              C1-C4 PASS  (0 power → 0 shots; powered → 7 shots,
   lightning 150→10)
D) swarmer+scatter sanity:        D1-D6 PASS  (4-missile volley kills flare; flak kills)
E) meltdown laser:                E1-E3 PASS  (230 beam frames, kills dagger)
F) swarmer ONE homing volley:     F1-F4 PASS  (missile turns 29.6° toward teleported
   target; heading error 26.0° → 0.0° — hits dead-on)
G) underBullets parity (new):     G1-G3 PASS  (bullets pass OVER enemy conveyor to hit
   unit behind it, 0 conveyor damage; conveyor aimed directly → 5 hits × 9.0)

================ W4-b RESULT: 30/30 checks passed — ALL PASS
```

## 5. Verification gates

- `bunx tsc --noEmit`: **0 errors in my files** (remaining repo errors: `examples/`,
  `skills/`, and `tmp-tests/w4c-test.ts` — another agent's in-flight test).
- `bunx eslint <my 3 files>`: **clean (exit 0)**.
- Regression: `w2c-test` 17/17 PASS, `w3c-test` 34/34 PASS.
- `w3e-test` currently FAILS (`okBtn.fireClick` undefined) — **NOT mine**: verified by
  stashing only my 2 files (failure persists); caused by another agent's in-flight
  edits to `ui/dialogs.ts` / `ui/menubg.ts` / `entities/unit.ts` (shared tree).

## 6. Notes for the lead

- **apply.ts turret wiring is PRESENT and correct** (item-turret×17 incl. duo/swarmer/
  scatter, power-turret×4 incl. arc/afflict/malign, laser-turret meltdown, liquid wave/
  tsunami/sublimate, continuous lustre, tractor parallax + coolant optionalization) —
  nothing to wire.
- **Pre-existing duplication (design debt, needs lead decision):** two live `Damage`
  exports — `entities/damage.ts` (W3-P: dynamicExplosion, lightning, status, tileDamage)
  and `entities/bullets.ts` (turret wave: buildCollision, collideLine/collideLaser,
  findPierceLength). `unit.ts` imports both (`Damage`, `DamageEntities`). Consolidation
  would touch `unit.ts`/`waves.ts` — outside my file set.
- Documented deviations (kept, all in file headers): no `Predict.intercept` (aims at
  current target position), shoot-pattern barrel delays not time-delayed,
  `alwaysShooting` not ported (no vanilla content sets it), homing ally-heal branch not
  ported, building queries use `world.builds()` scan instead of team building trees,
  buildingFilter default-true (Java `targetUnderBlocks=true` default makes it a no-op).
- Dev server :3000 untouched; did not edit apply.ts/logic.ts/waves.ts/unit.ts.
