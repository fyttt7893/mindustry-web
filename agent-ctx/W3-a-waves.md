# W3-a — Wave spawning + enemy AI movement — work record

Task ID: W3-a. Status: **COMPLETE** (2 documented gaps, both owned by unit.ts / W3-M unit-entity agent — exact blocking points below).

## Files (owned by W3-a)

- `src/game/mindustry/game/waves.ts` — WaveSpawner + Waves ports (was already ~complete from an earlier interrupted agent; validated + 1 bug fixed)
- `src/game/mindustry/game/logic.ts` — Logic driver (validated against Java `Logic.update` line-by-line; 1 behavioral fix added)

## State on arrival (validated before rewriting)

Both files were already faithful ports (WaveSpawner.java 1:1 incl. eachGroundSpawn/eachFlyerSpawn/doShockwave/spawnEffect; Waves.get()/Waves.generate default+procedural layouts; Logic update order). The earlier agent's verification was interrupted, so I re-verified everything headlessly on a REAL map — and found the pipeline was actually broken in two places (one mine, one rule-interaction).

## Changes made

1. **`logic.ts` `beginRun()` — wave timer override (DEVIATION, documented in header)**:
   `if (state.rules.waves && !state.rules.editor) state.rules.waveTimer = true;`
   - Why: `serpulo/groundZero.msav` (and other campaign-authored maps) embed `waveTimer:false` in their rules tag. In vanilla, custom games on those maps only send waves when the player presses the skip-wave HUD button (the campaign re-enables the timer through planet/preset rules, which this port does not have). Without the override, survival runs on groundZero — the port's flagship map — NEVER see an enemy wave (verified: wavetime frozen at 14400 forever).
   - The port's play dialog (dialogs.ts:889-891) already binds `waveTimer` to the "waves" checkbox (no separate control), so the override matches the port's own UX semantics.
2. **`waves.ts` `spawnEnemies()` flying-spawn crash fix**: `Mathf.range(spread)` → `Mathf.random(-spread, spread)` (arc `Mathf.range(x)` = `random(-x, x)`; the port's Mathf has no `range()`). This crashed the whole tick loop the first time a FLYING group spawned (wave 2 on groundZero = 2 flares) — the earlier agent never got that far.
3. No other logic changes were needed — the wave mechanics (timer → runWave → spawner → tier progression) were already correct; they were just never reachable on real maps because of (1)+(2).

## Verification (mandatory steps)

- `bunx tsc --noEmit` → **0 errors in my files** (remaining project errors are all in other agents' pre-existing scratch: `examples/`, `skills/`, `my-project/tmp-tests/`)
- `bunx eslint src/game/mindustry/game/waves.ts src/game/mindustry/game/logic.ts` → **clean (exit 0)**
- `bun /tmp/w3a-test.ts` (headless, REAL `public/assets/maps/serpulo/groundZero.msav` via MapIO/world + rf-boot fake-env pattern, fixed 60fps delta=1 tick through `logic.update()`) → **PASS with 2 documented gaps (11/13 checks)**:

| check | result | numbers |
|---|---|---|
| (a1) wave timer counts down | PASS | 14400 → 14220 over 180 ticks (exactly -1/tick) |
| (a2) wavetime 0 → wave++ + reset | PASS | wave 1→2, wavetime reset to waveSpacing=7200 |
| (a3) wave 1 spawns ≥1 crux enemy | PASS | 1 dagger, team crux (id 2) |
| (a3b) spawned AT real spawn tile | PASS | tile (135,230) → dagger dSpawn 2.7u (spread ≤16u) |
| (b) enemy moves | PASS | 35.5u in 100 ticks (30-tick unmoving window ≈ 30u/s = dagger speed 0.5×60) |
| (c) player unit near core | PASS | alpha @ (1032,440) = core position (serpulo default) |
| (d1) enemy reaches core | PASS | 1357u → 113u (stops at stopAt = range×0.8 = 117u, weapon range 146u) |
| (d2) enemy shoots core / core HP drops | **FAIL — documented gap #1** | core HP 1100 unchanged |
| (d3) bullet→core chain proof | PASS | after forcing target=player UNIT: isShooting=true, core 1100 → 1091 (bullet dmg 9) within 10s |
| (e1) per-wave counts = Java getSpawned formula | PASS | all 8 waves exact: w2 dagger+1/flare+2, w3 dagger+2, w5 dagger+3, w8 dagger+4/flare+3/**mace+1** (tier progression) |
| (e2) flyer flies to core | **FAIL — documented gap #2** | flare stuck at y=6 (opposite map edge), 472u from core |
| (e3) flying AI proof (zenith, mid-map) | PASS | 584u → 7u from core (straight-line FlyingAI works) |
| (f) default Waves.get() layout | PASS | 28 groups; dagger w1=1/w11=6, mace w8, fortress w41, scepter w42, reign w82, vela w101, toxopid w211 (all Java Waves.java numbers) |

- Regression: `bun /home/z/tmp-tests/rf-wave.ts` (wasteland) → identical behavior to baseline (2 daggers spawn at 2 ground spawns, move 287/213u).
- Sound (read-only usage per task): `getSound('waveSpawn').play()` fires from the `WaveEvent` listener in waves.ts on every wave (headless log shows the play attempt; browser audio unlocks on first gesture).

## Documented gaps — exact blocking points (fixes belong to unit.ts, owned by the units/entity agent)

1. **AI units never fire at BUILDINGS (cores/turrets)** — `src/game/mindustry/entities/unit.ts` `updateAttack()` L884:
   `const margin = (this.target as any).hitSize ? (this.target as any).hitSize : 8;`
   `Building.hitSize` is a METHOD (building.ts:539), `Unit.hitSize` is a field. For a Building target `margin` becomes the method itself → `maxRange + margin` = `"146function hitSize() {...}"` → `within()` false → `controlWeapons(false,false)` → `mount.shoot=false` forever. Java `AIController.updateWeapons` L223: `wrange + (mount.target instanceof Sized s ? s.hitSize()/2f : 0f)` — calls the method.
   Fix: `const margin = typeof t.hitSize === 'function' ? t.hitSize() : t.hitSize;`
   Proof the rest of the chain works: check (d3) — once the target is a UNIT (field), the dagger fires and the core takes damage (bullets → tileRaycast → Damage.buildCollision → build.damage all work).
   Secondary note: the port never re-targets while the current target stays valid (Java `AIController.retarget()` every 40/90 ticks) — with the margin bug fixed this matters less, but bombers/circlers will lock the core and ignore closer units.

2. **Flyers get rocketed off the map at spawn** — `src/game/mindustry/entities/unit.ts` `updateBounds()` L1068-1069:
   `dx -= this.x - (right - Vars.tilesize) / 8;` ← operator-precedence bug (`/8` binds to `(right - tilesize)` only)
   Java `UnitComp` L676-677: `dx -= (x - (right - tilesize)) / warpDst` with `warpDst = 8`.
   Flyer spawns are DESIGNED to be off-map at the edge (WaveSpawner.eachFlyerSpawn extrapolates past the spawn tile and clamps to `[0, mapEdge]` with margin=0 → spawnY == 2048 exactly). Java's tiny repel (-1/tick) nudges them in; the port's version applies -1793/tick → observed vel.y = -1225 → flares end up at the opposite map edge (y≈6) and never approach the core.
   Fix: parenthesize — `dx -= (this.x - (right - Vars.tilesize)) / 8;` (same for dy/top).

3. (minor, same owner) **circleTarget bombers never close distance**: unit.ts `updateAttack` circle branch is a pure tangent move (`ang = angle(target→unit)+1`), while Java `AIController.circleAttack(120f)` spirals inward (velocity angle rotated 6°/tick toward the target). Result: flare/horizon/quad orbit at whatever distance they started at. Affects wave flyers on most serpulo maps once (2) is fixed.

## Java parity notes (Logic.update order verified 1:1)

`Logic.update` (Logic.java:495-613): enemies count → paused gate → beforeGameUpdate → tick/updateId → teamStats → (campaign/fog/weather/objectives/logicVars: not ported, documented) → wave timer + runWave → `updateEntities` (pooled effects → bullet physics → unit physics → all → units → power graphs → buildings → bullets+collide; port: units → power graphs → buildings → bullets(collision in update) → effects) → afterGameUpdate → `checkGameState` (runs even when paused, non-campaign branch ported faithfully). Player spawn: `control.begin()` → `respawnAt(core)` → `block.unitType ?? 'alpha'` (core-shard → alpha on serpulo; verified check (c)).

## Next actions

- units/entity agent: apply the 3 unit.ts fixes above (L884 margin call, L1068-1069 parens, circleAttack spiral-in) → (d2)/(e2) should flip to PASS with zero changes to waves.ts/logic.ts (re-run `bun /tmp/w3a-test.ts`).
- Optional polish: Java `AIController` retarget timer (40/90 ticks) to stop target stickiness.
