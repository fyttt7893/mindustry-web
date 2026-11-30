# W3-L2 — content/blocks.ts remaining sections (work record)

Task ID: W3-L2. Status: COMPLETE.
Files owned/edited: `src/game/mindustry/content/blocks.ts`, `src/game/mindustry/content/blocks-def.ts`.

## Result

- **`bun /home/z/tmp-tests/w3l2-test.ts` → 65 passed, 0 failed, PASS.**
- Total registered blocks: **446** (matches the file header: 425 named + 16 ConstructBlocks + 5 anonymous legacy; `shieldBreaker` stays null exactly like Java).
- `bunx tsc --noEmit 2>&1 | grep -c "content/blocks\|blocks-def"` → **0 errors** (down from 709 when I started; repo-wide remaining errors are only in parallel agents' in-progress files: content/units.ts [parse error mid-write], entities/unit.ts, logic/logic.ts, world/blocks/*).
- `bunx eslint src/game/mindustry/content/blocks.ts src/game/mindustry/content/blocks-def.ts` → **exit 0 clean**. (`bun run lint` fails only in the other agents' files listed above.)

## Sections appended (exact Java load() region order, Blocks.java line refs)

Appended after `// endregion power` (Java 2863), replacing the W3L-SECTIONS-MARKER:

| Region | Java lines | Entries |
|---|---|---|
| production | 2864-3124 | 14 (mechanicalDrill..eruptionDrill) |
| storage | 3125-3125 | 10 (coreShard..reinforcedVault) |
| turrets | 3256-6266 | 28 (duo, scatter, scorch, hail, wave, lancer, arc, parallax, swarmer, salvo, segment, tsunami, fuse, ripple, cyclone, foreshadow, spectre, meltdown, breach, diffuse, sublimate, titan, disperse, afflict, lustre, scathe, smite, malign) |
| units | 6267-6412 | 9 (3 factories, 4 reconstructors, repairPoint, repairTurret) |
| units - erekir | 6413-6587 | 12 (3 fabricators, 4 refabricators, 3 assemblers, basicAssemblerModule, unitRepairTower) |
| payloads | 6588-6701 | 12 |
| sandbox | 6702-6771 | 10 (power/voids/sources, heatSource, illuminator) |
| legacy | 6772-6788 | 5 anonymous (legacy-mech-pad, legacy-unit-factory[-air/-ground], command-center) |
| campaign | 6789-6835 | 4 (launchPad, advancedLaunchPad, landingPad, interplanetaryAccelerator) |
| logic | 6836-6985 | 17 (message..worldSwitch; switchBlock registers as 'switch') |

121 new entries + 325 pre-existing = 446. `console.log` with total count kept at end of `load()`.

## ORDER VERIFICATION (save-critical)

I mechanically extracted the exact top-level registration order from Blocks.java
(`/tmp/java-block-order.txt`, mirrored at `/home/z/tmp-tests/java-block-order.txt`):
every 8-space-indent `field = new X("name")` / anonymous `new X("name")` in load() order,
expanding the ConstructBlock loop to build1..build16, and adding the 8 `new OreBlock(Items.x)`
entries (content names `ore-<item>`) at their exact positions. Extraction gotchas handled:
field names with digits (metalFloor2..5, darkPanel1-6, metalTiles1-13, metalWall1-3 — an
initial regex missed 26 entries), and multi-arg Floor ctor `new Floor("x", 0)`.

The test asserts the FULL 446-name list of `content.get(ContentType.block, i).name` equals
the Java order — **all 446 match**, plus 5 explicit order assertions:
1. neoplasia-reactor < mechanical-drill (power ends before production)
2. eruption-drill < core-shard < container (production < storage, cores before containers)
3. core-acropolis < duo < scatter < scorch (storage < turrets, Java turret order)
4. malign < ground-factory < additive-reconstructor; repair-turret < tank-fabricator (units region internal order + serpulo < erekir)
5. illuminator < legacy-mech-pad; command-center < launch-pad; interplanetary-accelerator < message; world-switch is last (sandbox < legacy < campaign < logic)
plus: cliff < build1..build16 < deep-water (construct-block loop position).

Note: the previous 325 entries (environment..power, written by the earlier agent) were
verified against the same extraction — all match.

## Fixes to pre-existing code

1. **H() typing** — was `(b: Block) => content.handle(b)` (erased subclass types → ~700 errors). Now `const H = <T extends Block>(b: T): T => content.handle(b)` (content.handle is already generic). This alone fixed the SpawnBlockDef/FloorBlock field errors.
2. Wrong class names in environment section: `CharacterOverlayDef`→`CharacterOverlayBlock`, `RuneOverlayDef`→`RuneOverlayBlock` (x2 each).
3. blocks-def.ts import: `ContentType` now from `../core/content` (world/block declares it locally without exporting).

## blocks-def.ts additions (all documented in-file)

- **New class `BuildTurretBlock`** (extends BaseTurretBlock): targetInterval 15, buildSpeed 1, buildBeamOffset 5, unitType (string|null), elevation -1, heatColor Pal.accent.a(0.9); ctor group=turrets, sync=false, rotateSpeed=10, suppressable=true. (buildTower field already existed in blocks.ts.)
- **TurretBlock**: added `shootEffect`/`smokeEffect` (`string|null=null`, Java Turret fields), `heatColor` (Pal.turretHeat ab3400), `unitSort = 'closest'` (Java UnitSorts name string).
- **AmmoData**: added `length`, `buildingDamageMultiplier`, `armorMultiplier`, `pierceBuilding` (needed by lancer/fuse/meltdown/sublimate/foreshadow/breach/titan/spectre etc.).
- `PayloadBlockDef.regionSuffix = ''` (Java PayloadBlock field; used by all '-dark' erekir payload blocks + payload mass drivers).
- `WallCrafterBlock.itemConsumer: Consume|null` (largeCliffCrusher graphite boost).
- `BurstDrillBlock.glowColor` (feb380; eruptionDrill sets .a=0.6).
- `PowerSourceBlock.powerProduction` field (was ctor-only, TS2339).
- `TractorBeamTurretBlock.shootSound/shootSoundVolume` fields (moved from ctor).
- `LiquidTurretBlock` ctor: Java LiquidTurret defaults loopSound='loopSpray', shootSound='none', smokeEffect='none', shootEffect='none'.
- `LandingPadBlock.consumeLiquid` **renamed `consumeLiquidType`** — TS cannot have field + method with the same name as Block.consumeLiquid(); the METHOD keeps the API name (W2-H precedent: ItemModule.set→setModule). Vanilla never assigns the field.
- `PowerGeneratorBlock`: explodeEffect/explodeSound/explosionPuddleLiquid (Java PowerGenerator fields).
- `ConsumeGeneratorBlock.outputLiquid`, `ThermalGeneratorBlock.outputLiquid` (Java fields).
- `BufferedItemBridgeBlock.speed = 40` (Java BufferedItemBridge).
- `ReconstructorBlock`/`UnitFactoryBlock`: `createSound='unitCreate'`/`createSoundVolume=1` (Java fields; exponential/tetrative set 'unitCreateBig').
- `ReconstructorBlock.researchCostMultipliers` + `HeatConductorBlock.researchCostMultipliers` (`Map<Item,number>`) — **LEAD ACTION**: Java declares this on `Block` (ObjectFloatMap); hoist to block.ts Block and delete the per-subclass copies (CoreBlockDef already had its own).

## Conventions used (for the behavior wave W3-N)

- **Turret ammo**: `AmmoData` literals keyed in `ammoTypes: Map<Item|Liquid, AmmoData>`; `type` = Java bullet class name; bullet COLORS/trails/sprites and nested intervalBullet chains (arc lightningType, smite/afflict intervalBullet) are not ported (visual/behavior wave). fragBullet damage captured as `fragDamage` (+`fragBullets`).
- **shoot patterns** → `shootPattern: ShootPatternData` (ShootAlternate/ShootSpread/ShootBarrel barrelX/Y/Rot triplets/ShootMulti children/ShootHelix/ShootSummon). `shoot.shots/shotDelay/firstShotDelay` mutations of the default pattern are expressed as `{type:'ShootPattern', ...}`.
- **limitRange()** → `limitRangeMargin` (no-arg form = 9, from ItemTurret.limitRange()).
- **coolant** → `b.coolant = b.consume(new ConsumeCoolantDef(x))` for consumeCoolant(x); erekir turrets use plain `b.consume(new ConsumeLiquid(water, x/60))` per Java.
- **Unit references are STRINGS** ('dagger', ['nova','pulsar'], payload stacks {unit:'stell',amount:4}/{block:'tungsten-wall-large',amount:10}) — decoupled from content/units.ts (parallel agent, file was absent when I started, mid-write at completion).

## Integration notes / lead actions

1. **Unit content ids + scathe missiles**: Java's `Content()` ctor self-registers, so the 3 inline `new MissileUnitType(...)` in Blocks.java scathe entry ('scathe-missile', 'scathe-missile-phase', 'scathe-missile-surge', in that order) register as UNIT content during Blocks.load() — AFTER everything UnitTypes.java registered. The units agent's registry (64 entries from UnitTypes.java incl. anthicus/quell/disrupt-missile) does NOT include them. For unit-content-id save compat, the units wave must append these 3 (names are referenced by my scathe `spawnUnit` AmmoData strings). Similarly BuildTurret.init() creates hidden unit 'turret-unit-build-tower' during the INIT phase (after all load-phase content) — buildTower.unitType is kept a string for that.
2. **Block.allDatabaseTabs** — heatSource sets it in Java; field not on Block (block.ts, W2-K1/lead-owned). TODO-commented at the site; add to Block or skip.
3. `researchCostMultipliers` hoist (see above).
4. Java-only TODOs faithfully kept as comments: largeCliffCrusher alt nitrogen boost (commented), constructor filter list TODO, mechAssembler "different reqs", basicAssemblerModule TODO.
5. Double-assignments preserved as final values (afflict buildCostMultiplier 1.5; titan shootWarmupSpeed 0.08) with comments.

## Verification evidence

`/home/z/tmp-tests/w3l2-test.ts` (run `cd /home/z/my-project && bun /home/z/tmp-tests/w3l2-test.ts`):
loads Items→StatusEffects→Liquids→Blocks without throwing; prints `[Blocks] registered 446 blocks`;
65 assertions: full 446-name order vs Java extraction; the 5 order assertions above; construct-block
position; tail-entry existence + instanceof (titan ItemTurretBlock, microProcessor LogicBlockDef,
coreShard CoreBlockDef, duo ItemTurretBlock, vault StorageBlock, repairPoint RepairTurretBlock);
stat spot-checks (titan ammo thorium 350 dmg / carbide 12 frags / oxide corroded status;
coreShard health 1100 unitType alpha; duo copper ammo 9 dmg + ShootAlternate; meltdown 78;
foreshadow range 500; scathe spawnUnit; malign reload 3.5; memoryBank 512; worldProcessor
maxInstructionsPerTick 1000; vault/container capacities; groundFactory dagger plan 900t;
tetrative 7 upgrades; tankAssembler payload block 'tungsten-wall-large'; primeRefabricator
thorium rcm 0.2; eruptionDrill tier 7; ventCondenser output 0.5/t; payloadMassDriver 700;
powerSource 1000000/60; heatSource 1000; illuminator 140; accelerator 1e6 buffer;
launchPad 1200; legacy lookups by name; largeCanvas 16-color palette; switchBlock 'switch');
and "only shieldBreaker stays null". dev.log: GET / 200, no new errors.
