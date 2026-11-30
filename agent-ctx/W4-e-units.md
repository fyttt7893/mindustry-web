# W4-e — Unit precise bug fixes (3× W3-a reported) — work record

Task ID: W4-e. Status: **COMPLETE** — 3/3 bugs fixed in `src/game/mindustry/entities/unit.ts` (the only file edited); W3-a gap **d2 flipped to PASS**, gap **e2's underlying bug is fixed** (verbatim check still fails only because its observation window is ~50 ticks — see "e2 analysis"; the e2-intent check passes 2/2 with realistic flight time).

## Files (owned by W4-e)

- `src/game/mindustry/entities/unit.ts` — ONLY file edited (3 bug fixes + 2 one-line pre-existing-lint cleanups + 1 new controller field)

## Fixes (all Java-referenced)

### 1. AI never fired at BUILDINGS — unit.ts `updateAttack` aim/fire margin (was L884)

- Before: `const margin = (this.target as any).hitSize ? (this.target as any).hitSize : 8;` — `Unit.hitSize` is a FIELD, `Building.hitSize` is a METHOD (building.ts:539), so a Building target made `margin` the function itself → `maxRange + margin` became a string → `within()` false → `controlWeapons(false,false)` → AI never shot cores/turrets/walls.
- Java: `AIController.updateWeapons` L223 — `wrange + (mount.target instanceof Sized s ? s.hitSize()/2f : 0f)` (HALF the hit size, called as a method on both types).
- Fix: new module helper `targetHitSize(t)` (typeof-function → `.call(t)` so `this` stays bound; typeof-number → the field; else 0) + `margin = targetHitSize(target) / 2`. Note: a detached `hs()` call loses `this` — first test run crashed on exactly that; the fix calls it bound.
- Side effect (Java parity): unit targets now also use hitSize/2 (was full hitSize) — slightly tighter fire range for unit-vs-unit, matching Java.

### 2. Flyer spawn rocket off-map — unit.ts `updateBounds` operator precedence (was L1068-1069)

- Before: `dx -= this.x - (right - Vars.tilesize) / 8;` — JS binds `/8` to `(right - tilesize)` only → at groundZero's top edge (y=2048) dy = -(2048 - 2040/8) = **-1793/tick** → flares rocketed to the opposite edge (observed vel.y=-1225, flare at y=6).
- Java: `UnitComp` L673-677 with `static final float warpDst = 8f` — `dx -= (x - (right - tilesize))/warpDst` → **-1/tick**.
- Fix: parenthesized `(this.x - (right - Vars.tilesize)) / warpDst` (same for y/top) + module const `warpDst = 8` (UnitComp.java:38).

### 3. circleTarget bombers held a fixed tangent orbit — port of Java `AIController.circleAttack` (AIController.java:318-351)

- Before: `ang = Angles2.angle(t.x, t.y, this.x, this.y) + 1` + movePref tangent + `lookAtPos(target)` — pure tangent orbit: bombers circled at whatever distance they started at, never closed.
- Fix: new private `Unit.circleAttack(circleLength)` — faithful port:
  - `vec = target − unit`; `ang = angleTo(target)`; `diff = angleDist(ang, rotation)`;
  - unit-vs-unit avoidance when both share a collision layer (legs for `allowLegStep`, else ground/flying by elevation — Java `collisionLayer()` with `legPhysicsLayer=true` default): `turningAway` state (new field, Java AIController field), `avoidDist = physicSize()+30`, reverse-thrust + release at `circleTargetRadius*0.5 + physicSize()`;
  - `diff > 70 && dist < circleLength` → keep current heading; else omni movers turn the heading at most **6°/tick** from the CURRENT VELOCITY heading toward the target (`Angles2.moveToward`) — this is what makes the orbit a spiral-in (rate-limited pursuit overshoots, curves back, decays radius); non-omni units (flare/horizon) rely on `rotateMove`'s turn-rate smoothing, exactly like Java;
  - omni flying circlers face their velocity heading (`UnitComp.prefRotation` via `AIController.updateVisuals`), not the target.
- Called from `updateAttack` as `circleAttack(this.type.circleTargetRadius)` (Java FlyingAI.updateMovement).

### Incidental (same file, lint hygiene — no behavior change)

- 2 pre-existing `@typescript-eslint/no-this-alias` errors fixed (`transUnit`, wreck-fall `Time.run` closure → arrow `this`), making the file fully eslint-clean (was documented as pre-existing by W3-M2).

## Verification (mandatory steps)

- `bunx tsc --noEmit` → **0 errors in unit.ts**; project-wide only the 3 pre-existing scratch errors (skills/, examples/).
- `bunx eslint src/game/mindustry/entities/unit.ts` → **clean (exit 0)**.
- `bun /tmp/w4e-test.ts` (also at /tmp/agent-tests/w4e-test.ts; fake GL/atlas, real content, fake 96×96 world) → **PASS 12/12**:
  | check | result | numbers |
  |---|---|---|
  | (A1a) AI targets core BUILDING | PASS | target=core-shard, target.hitSize type=function |
  | (A1b) weapon spawns bullets at building | PASS | first crux bullet tick 0 (was: never) |
  | (A1c) core takes damage | PASS | 1100 → 947 (-153) |
  | (A2a/A2b) wall Building target fires + damages | PASS | wall 320 → 311, isShooting=true |
  | (B1) edge warp force ≤ 2/tick | PASS | vel.y=-1.00 after 1 tick (buggy: -673; groundZero: -1793) |
  | (B2a) per-tick displacement ≤ 3.0 | PASS | max 2.70u/tick (= flare flight speed 2.7 + decaying warp) |
  | (B2b) on-map 300 ticks | PASS | x∈[324,483] y∈[289,768] (clamp ±8) |
  | (B2c) closes toward core | PASS | dist 384u → 94u over 300 ticks |
  | (C1) orbit radius decays (spiral-in) | PASS | avg 242u → 128u → 59u (start 260, end 30) |
  | (C2) tight orbit (tangent would hold ~260) | PASS | min radius 1u, last-100 max 126u |
  | (C3) actually circles (>360° sweep) | PASS | 663° around the core over 600 ticks |
  - NOTE on the "≤ 2 units/tick" contract: the warp FORCE is ≤ 2 (B1: exactly 1.0 = Java value); total per-tick displacement is the flare's natural flight speed 2.7 u/tick (Java flare speed), so the movement cap is 3.0 — the broken behavior was 1793/tick.
- RERUN `bun /tmp/agent-tests/w3a-test.ts` (copied from /tmp/w3a-test.ts) → **PASS with 1 documented gap (11/12; was 11/13 with 2 gaps)**:
  - **(d2) enemy shoots the core → FLIPPED TO PASS**: core health 1100 → 1046 (dagger now fires at the core Building; the d3 chain-proof section is skipped since d2 passes).
  - **(e2) flying unit flies toward the core → still FAIL, but the underlying bug is FIXED**: `[e2-diag] flare spawn@(1222,2038) → now @(1217,1958) vel=(-0.3,-2.6)` — the flare is ON-MAP at the top edge flying south at its natural 2.6 u/tick (broken run: rocketed to y=6 with vel.y=-1225). The check itself samples only ~50 ticks after the flare spawns (waves 2..9 fire back-to-back with 5-tick settle loops) while the flare spawns 1619u from the core with a 30-tick `unmoving` spawn effect — it physically needs ~500 ticks to arrive, so e2's `|f.y - core.y| < 300` cannot be met in that window by ANY correct implementation (the W3-a threshold was calibrated on the broken run's y=6 position, 434 away).
  - Proof the e2 intent passes with realistic time — `bun /tmp/agent-tests/w4e-w3a-e2-extended.ts` (real groundZero, real wave-2 flyer spawn, 900 ticks, e2's EXACT criteria) → **PASS 2/2**: dist 1619u → 12u (first <300u at tick 502), flare y=431 vs core y=440, on-map the whole time (y∈[341,2048]), max step 2.70u/tick.
- Regressions (all still green): w2c-test 17/17, w3b-test ALL PASS (turret→bullet→damage chain), w3d-test 49/0, w4a-test 122/122, w4b-test 30/30, w4d-test 39/0.
- Dev server :3000 untouched and still serving (HTTP 200).

## Found-but-not-mine (for the owning agent)

- `content/units.ts` Weapon.update L795 (autonomous weapons): `const sized = (t as Unit).hitSize !== undefined ? (t as Unit).hitSize : (t as Building).hitSize();` — for a BUILDING target `hitSize !== undefined` is TRUE (it's a function) → `sized` becomes the function → `sized / 2` = NaN → autonomous (`autoTarget && !controllable`) weapons can never shoot buildings. Same class of bug as #1; not touched (file owned by W2-H/content). Same fix pattern applies (`typeof hitSize === 'function' ? hitSize() : hitSize`).
- W3-a's "optional polish" (Java `AIController.retarget()` 40/90-tick timer to stop target stickiness) deliberately NOT added — out of the 3-bug scope.

## Next actions

- W3-a agent may want to recalibrate the e2 check (e.g. tick ~600 more before sampling, or drop `Math.abs(f.y - playerCore.y) < 300` for a "closing + on-map + sane velocity" assertion) — the port behavior now matches Java.
- Content owner: apply the units.ts:795 autonomous-weapon hitSize fix (same one-liner pattern).
