# W3-M2 — UnitTypes content registry (ALL unit types) — work record

Task ID: W3-M2. Status: **COMPLETE**.

## Verification results

- `bun /home/z/tmp-tests/w3m2-test.ts` → **220 passed, 0 failed, PASS** (counts, exact order, spot checks, UnitType.create runtime)
- `bun /home/z/tmp-tests/w3m2-smoke.ts` → **SMOKE PASS** (dagger actually shoots through Weapon.update: bullet damage 9 / speed 2.5; crawler shootOnDeath suicide explosion fires on kill; anthicus weapon → frag → spawnUnit → live missile unit)
- `bunx tsc --noEmit | grep "content/units"` → **0 errors**
- `bunx eslint src/game/mindustry/content/units.ts` → **clean (exit 0)**; `bun run lint` fails only in pre-existing files (arc/graphics/region.ts warning, entities/unit.ts no-this-alias, logic/logic.ts, world/blocks/apply.ts — all other agents', unchanged by me)
- Cross-check script (python over UnitTypes.java vs TS dump): **586 explicit stat assignments verified, 0 real mismatches** (3 parser false positives were bullet-level `drag`/`rotateSpeed` fields lexically shadowing unit field names — verified correct in port). Per-unit original-weapon construction counts: **87/87 exact** (loop-generated included: aegires 2, navanax 5, vanquish 3, conquer 1+12 spawn bullets).

## File created (owned by W3-M2)

`src/game/mindustry/content/units.ts` (~6200 lines):
- Content classes: `UnitType` (all UnitTypes.java-touched fields + init() with weapon mirroring/reload-doubling/otherSide wiring, range/maxRange/itemCapacity/aimDst/stepShake/engines defaults, naval+legstep presets from `entityComponents`), `ErekirUnitType`, `TankUnitType`, `MissileUnitType` (isMissile=true), `NeoplasmUnitType`
- `Weapon` (full field set + faithful `update()` port incl. auto-target, rotate/rotationLimit, continuous bullets, alternating sides, warmup, shoot cone; `shootWeapon()` = Java `shoot()` renamed (field/method clash), `spawnBullet()` = Java `bullet()`), `RepairBeamWeapon` (functional ally-unit/building healing), `PointDefenseWeapon` (functional — targets and damages enemy Bullets), `BuildWeapon` (aims forward, never fires)
- `WeaponMount`, `HealBeamMount`, `ShootPattern`/`ShootSpread`/`ShootAlternate`/`ShootHelix`, `UnitEngine` + `setEnginesMirror`
- Ability data classes: ShieldRegenField/RepairField/ForceField/StatusField/EnergyField/SuppressionField/MoveEffect/SpawnDeath/ShieldArc/Regen/LiquidExplode/LiquidRegen (exact Java fields; update() no-op for the AI wave)
- Hooks for other waves: `onWeaponEffect`, `onWeaponSound`, `onWeaponShake` (name-string events, same convention as bullets.ts)
- `UnitTypes` registry: **61 fields**, `load()` registers **64 unit entries** in EXACT Java order (incl. inline `anthicus-missile` id 46, `quell-missile` id 53, `disrupt-missile` id 55), then runs the content-init phase (bullet init → unit init) so weapon ranges/mirrors are immediately correct. Idempotent.

## Key counts (all verified vs Java source)

| list | Java | port |
|---|---|---|
| unit content entries | 64 (39 `new UnitType` + 15 Erekir + 5 Tank + 2 Neoplasm + 3 Missile) | 64, exact name order |
| inline weapon bullets | 89 textual ctor sites + 17 loop/derived (aegires +1, navanax +3, vanquish +1, conquer +11, incite BuildWeapon +1) = 106 | 106 (+6 from Bullets.load() = 112 total) |
| original weapon constructions | 87 (incl. loops) | 87 |
| registered units list order | dagger, mace, fortress, scepter, reign, nova, pulsar, quasar, vela, corvus, crawler, atrax, spiroct, arkyid, toxopid, flare, horizon, zenith, antumbra, eclipse, mono, poly, mega, quad, oct, risso, minke, bryde, sei, omura, retusa, oxynoe, cyerce, aegires, navanax, alpha, beta, gamma, stell, locus, precept, vanquish, conquer, merui, cleroi, anthicus, **anthicus-missile**, tecta, collaris, elude, avert, obviate, quell, **quell-missile**, disrupt, **disrupt-missile**, renale, latum, evoke, incite, emanate, block, manifold, assembly-drone | identical |

## Java lexical-scoping cases handled explicitly (assignments inside BULLET initializers that target the enclosing WEAPON/UNIT because BulletType lacks the field)

- quad: weapon `shootCone=180`, `ejectEffect='none'`, `ignoreRotation=true`
- retusa mine weapon: `ignoreRotation=true`, `ejectEffect='none'`
- oxynoe: weapon `ejectEffect` overridden to 'none' by bullet init (Java ordering: casing1 → none)
- crawler: UNIT `targetUnderBlocks=false`
- navanax: UNIT `immunities += burning` (from plasma weapon init)
- evoke/incite/emanate: UNIT `aimDst=0`
- arkyid/cleroi/disrupt/anthicus/quell: weapon `shake` (5 / 1 / 1 / 2 / 1 — BulletType has no shake)
- anthicus: UNIT `alwaysShootWhenMoving=true` (already set)

## DEVIATIONS (also in file header)

1. Anonymous `new X(){{...}}` emulated via `cfg(obj, init)` — identical construction/registration order.
2. Effects/sounds are name strings; anonymous inline Effects (MultiEffect/ExplosionEffect/WaveEffect/WrapEffect/custom lambdas) mapped to closest named Fx — e.g. cyerce/tecta/obviate/conquer/disrupt hitEffects → 'explosion', merui/cleroi hit → 'hitSquaresColor'/'hitBulletColor', anthicus missile → 'dynamicSpikes', quell missile → 'shootQuellPulse'. All noted per-site. NO weapon's bullet stats were approximated — only visual effect names.
3. DrawPart arrays (RegionPart/FlarePart/HoverPart/ShapePart on units+weapons) not ported (renderer wave).
4. Abilities are data classes; per-frame update() is a no-op (AI/entities wave).
5. `Weapon.findTarget` (base) returns enemy units only — building spatial index pending (world wave); RepairBeam + PointDefense overrides fully functional (buildings via world.builds() scan on retarget, bullets via Groups.bullet).
6. `controller`/`aiController`/`defaultCommand` stored as name strings (`aiControllerName`: ground/flying/suicide/defender/flyingFollow/hug/cargo/assembler/missile).
7. Movers omitted (ShootHelix sine motion, `BulletType.shootPattern` on obviate's bullet — turret-only in Java).
8. `Weapon.shoot()` method renamed `shootWeapon()` (TS field/method clash); `Weapon.bullet()` → `spawnBullet()`.
9. `PlainBulletType` concrete subclass stands in for Java's anonymous `new BulletType(){}` instances.
10. `UnitType.create()` returns a `RuntimeUnit extends Unit` that adds `set(x,y)` (Java gen entities have it; entities wave should absorb — note bullets.ts:810 calls `spawned.set(...)` and still type-errors against the current Unit class, pre-existing).
11. **Erekir 0.75x rebalance NOT applied** (Java does it in ErekirTechTree.load() — boot must apply `ErekirRebalanceFactor` from techtree.ts to ErekirUnitType weapon bullets after content load; avert's bullet is already authored as `22/0.75` pre-rebalance like Java).
12. `bulletType` `layer` field (retusa mine) not ported — bullets.ts BulletType lacks it (visual-only). Same for navanax emp `clipSize`.
13. UnitType.init() hardening: `initialized` guard; commands/stances default assignment NOT ported (UnitCommand enum pending — RTS AI wave).

## Integration notes for other agents

- **Boot/content-loader agent**: call order is `Items → StatusEffects → Liquids → Bullets → UnitTypes → Blocks → ...`; UnitTypes.load() itself runs the bullet+unit init phase (idempotent) so nothing else is required for units; after ALL content loads (Blocks adds more bullets) you may run `content.each(c => c.init())` again safely.
- **Entities/AI wave**: abilities are data (see classes above); `aiControllerName` selects the controller; `UnitType.create/spawn` work; weapon firing is fully live (see smoke test) — `mount.weapon.update(unit, mount)` per frame via `Unit.updateWeapons()`. Subscribe to `onWeaponEffect/onWeaponSound/onWeaponShake`.
- **Renderer wave**: unit sprite region = plain `name` (verified in sprites.aatls), db icon = `unit-<name>-full`, weapon regions = weapon `name`; engines via `UnitType.engines` (UnitEngine x/y/radius/rotation, mirrored already).
- **blocks.ts agent**: unit factory/reconstructor blocks reference UnitTypes by name — all 61 registry fields are non-null after load; hidden missile units via `content.getByName(ContentType.unit, '<name>-missile')`.
- **Lead**: entities/unit.ts should absorb `RuntimeUnit.set()` (or add `set` to Unit) to clear the pre-existing bullets.ts:810 error; groups.ts has a pre-existing duplicate `count()` implementation (TS2393) that makes `Groups.unit.count()` crash at runtime — my tests use `Groups.unit.all.length`.

## Test artifacts (not committed)

`/home/z/tmp-tests/w3m2-test.ts` (220 asserts), `w3m2-smoke.ts` (weapon firing runtime), `w3m2-dump.ts` + `w3m2-dump.json` + python cross-check (586 assignments), `w3m2-weapons.ts` (weapon counts).
