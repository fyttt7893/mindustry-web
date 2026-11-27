# W2-H — Content type classes + small content lists (work record)

Task ID: W2-H. Status: COMPLETE.
- `bun /home/z/tmp-tests/w2h-test.ts` -> **304 passed, 0 failed, PASS**
- `bunx tsc --noEmit`: **0 errors from my 7 files** (repo still has errors in other agents' in-progress files: logic/logic.ts, logic/lexecutor.ts, world/block.ts, world/tile.ts's missing './building', examples/, skills/, mini-services/proxy — all pre-existing, not mine)
- `bunx eslint <my 7 files>`: clean. `bun run lint` fails ONLY in arc/graphics/region.ts (warning, W1-B) and logic/logic.ts (2 errors, logic agent).

## Files created (owned by W2-H)

| File | Contents |
|---|---|
| `src/game/mindustry/type/types.ts` | Item, ItemStack (+statics with/mult/copy/list), ItemModule (save-format write/read, round-robin take, capacity-capped add), ItemSeq, Liquid (+CellLiquid, gas init), StatusEffect (data + affinities/opposites/transitions), Weather (+ParticleWeather, RainWeather), Planet (orbits/totalRadius math, asteroidGen data), SectorPreset, Vec3, randomSeed, CampaignRuleDefaults, AsteroidGenConfig, re-export of Env/Attributes from core/state |
| `src/game/mindustry/content/items.ts` | Items registry — 22 items in EXACT Java load order + serpuloItems(16)/erekirItems(12)/erekirOnlyItems(6) |
| `src/game/mindustry/content/statuses.ts` | StatusEffects registry — 23 statuses in EXACT order + affinity/opposite wiring (Java init blocks) |
| `src/game/mindustry/content/liquids.ts` | Liquids registry — 11 liquids in EXACT order (neoplasm is CellLiquid; gas init applied; arkycite registers on neoplasm.canStayOn) |
| `src/game/mindustry/content/weathers.ts` | Weathers registry — 6 weathers in EXACT order (snow='snowing' ParticleWeather, rain=RainWeather w/ liquid=water) |
| `src/game/mindustry/content/planets.ts` | Planets (7: sun, erekir, gier, notva, tantros, serpulo, verilus — exact order) + SectorPresets (46: 29 serpulo + 17 erekir — exact order) + makeAsteroid data + SunMeshColors export |
| `src/game/mindustry/content/techtree.ts` | SerpuloTechTree (223 nodes) + ErekirTechTree (152 nodes) as pure data (TechNode/TechObjective/TechRequirement interfaces), ErekirCostMultipliers, ErekirRebalanceFactor=0.75 |

## Entry counts per list (verified against Java + test-asserted)

| List | Count | Registration order |
|---|---|---|
| items | **22** | copper, lead, metaglass, graphite, sand, coal, titanium, thorium, scrap, silicon, plastanium, phase-fabric, surge-alloy, spore-pod, blast-compound, pyratite, beryllium, tungsten, oxide, carbide, fissile-matter, dormant-cyst |
| statuses | **23** | none, burning, freezing, unmoving, slow, fast, wet, muddy, melting, sapped, electrified, spore-slowed, tarred, overdrive, overclock, shielded, boss, shocked, blasted, corroded, disarmed, invincible, dynamic |
| liquids | **11** (task guessed ~7) | water, slag, oil, cryofluid, neoplasm, arkycite, gallium, ozone, hydrogen, nitrogen, cyanogen |
| weathers | **6** | snowing, rain, sandstorm, sporestorm, fog, suspend-particles |
| planets | **7** | sun, erekir, gier, notva, tantros, serpulo, verilus |
| sector presets | **46** | 29 serpulo (groundZero..planetaryTerminal) then 17 erekir (onset..origin; 'caldera' field = content name "caldera-erekir") |
| tech tree nodes | Serpulo **223** (nodeRoot 1 + node 202 + nodeProduce 20), Erekir **152** (nodeRoot 1 + node 133 + nodeProduce 18; 4 nodes are commented out in Java and correctly excluded) |

Node counts verified mechanically against grep of the Java sources. Item colors asserted exactly (copper #d99d73 — the task's '#f2a977' guess was wrong; Java Items.java says d99d73). Planet orbit math asserted: erekir orbitRadius 17 (4+12+1), gier 5.72 (3.6+2+0.12), erekir totalRadius 5.84 (1+2.6 then gier child extends), all matching Java constructor semantics.

## ATLAS FACTS verified against the real sprites.aatls (important for UI/render agents)

- Java `UnlockableContent.loadIcon()` chain resolves: **item -> `item-<name>`** (regions exist for all 22), **liquid -> `liquid-<name>`** (all 11), **status -> `status-<name>`** (20/23; status-none/invincible/dynamic have none), **sector preset -> `sector-<name>`** (all 46, incl. sector-caldera-erekir). My `icon()` methods return these RESOLVED names (deviation from the contract sketch's bare `this.name`, which would miss the atlas).
- Weathers have NO icon regions (hidden content). Planets have NO atlas regions — rendered via 3D meshes (HexMesh/SunMesh); the planet-selection dialog uses `Icon.icons.get(planet.icon + "Small")` with iconColor tint, i.e. the Planet **`iconName`** field ('planet' default, 'commandRally' for asteroids).
- `Planet.icon()` keeps the contract's `'planet-' + name` (a stable key, not an atlas region).

## Deviations from contract/Java (all documented in file headers)

1. **`alwaysUnlocked` re-declared per subclass** (Java: UnlockableContent field). LEAD ACTION: hoist `alwaysUnlocked = false` to `UnlockableContent` in core/content.ts; my declarations become redundant no-ops.
2. **`Liquid.barColor()` method renamed `barColorOr()`** — TS cannot have field+method with the same name; the FIELD keeps `barColor` (save/JSON data), Java's accessor is `barColorOr()`.
3. **`Planet.icon` field renamed `iconName`** — collides with the abstract `icon()` method from UnlockableContent.
4. **`ItemModule.set(other)` renamed `setModule(other)`** — TS cannot overload two same-named methods with bodies; `set(item, amount)` keeps the gameplay name.
5. **`ItemModule.remove` returns boolean** (contract): true if the FULL amount was available; removal itself clamps exactly like Java (`min(amount, have)`). `add` returns remainder NOT added, but ONLY when `capacity >= 0` (default -1 = Java behavior where buildings enforce caps).
6. **StatusEffect contract fields `armorMultiplier`/`applyChance` do not exist in v7 Java** — ported the real fields (there is no armorMultiplier; the chance field is `effectChance`). `immunities` also doesn't exist; ported the real `affinities`/`opposites` Sets + `transitions` map with working `affinity()`/`opposite()`/`trans()`/`applyTransition()` (default opposite handler halves time and flips, exactly like Java).
7. **Weather contract fields `itemAir/itemGround` don't exist** — ported real fields (`statusAir`/`statusGround`, sound as NAME string 'windHowl'/'rain'/'wind', particle fields on ParticleWeather).
8. **Env/Attribute/Attributes NOT redefined here** — core/state.ts (pre-existing, state agent) already exports `Env`, string-keyed JSON-serializable `Attributes`, and `AttributeNames`; types.ts re-exports `Env`/`Attributes` for one-stop imports. Weather.attrs and Planet.defaultAttributes use state's Attributes (`set('light', -0.15)` etc.) so they interop with GameRules.attributes.
9. **Liquid gas init() is called at the end of Liquids.load()** (Java calls it in the content-init phase). Idempotent; keeps ozone/hydrogen/nitrogen/cyanogen data immediately correct (boilPoint -1, color.a 0.6, gasColor).
10. **StatusEffect init blocks run at the end of StatusEffects.load()** (Java defers to init phase) — equivalent final state; Fx.* visual calls and Events.fire triggers are TODO-commented for the entities agent.
11. **Planet mesh/grid/sector construction skipped** (renderer/campaign tasks): `sectorSize` ctor arg stored, `generator` stored as id string ('serpulo'|'erekir'|'tantros'|'asteroid'), asteroid gen params in `asteroidGen`, SunMesh palette exported as `SunMeshColors` for the menu renderer.
12. **`Planet.ruleSetter` typed `(rules: GameRules) => void`** (state.ts's Rules class is named GameRules). ruleSetter bodies ported 1:1 (erekir: waveTeam=malis, fog, staticFog, no lighting, coreDestroyClear, onlyDepositCore...; serpulo: waveTeam=crux, hideSpawns, derelictRepair, coreDestroyClear). `campaignRuleDefaults` as `{fog?, hideSpawns?, rtsAI?}`.
13. `SectorPreset` stores the sector NUMBER (`sector`, `originalPosition`) instead of a resolved `Sector` object (campaign grid later). `shieldSectors: string[]` (empty for vanilla). `fileName` defaults to content name.

## CONCURRENT-EDIT incident (resolved)

While I was writing types.ts, the W2-K1 agent overwrote it with a stub (`stub: replaced by W2-H — DO NOT EXTEND`); I rewrote my full port afterward per that stub's own instruction. Compatibility with W2-K1's `world/tile.ts` preserved: it imports `type { Item, Liquid }` only, and both classes structurally satisfy every member tile.ts touches (color, flammability, lightColor, explosiveness, temperature, viscosity, incinerable, blockReactive, id, name, localizedName).

## Integration notes for OTHER agents

- **W2-K1 (world/block.ts)**: block.ts currently constructs `ItemStack` as `{item, amount}` literals — that fails against my Java-faithful class (TS2345/TS2739 at block.ts:1333, 1579). Use `new ItemStack(item, amount)` or `ItemStack.with(...)` (import from `mindustry/type/types`). Your own `Env`/`Attribute` classes in block.ts now duplicate state.ts's Env and could eventually defer to it (lead call).
- **State agent**: state.ts's string-based `ItemStack` (item names as strings, "until the content wave replaces the refs") should now be reconciled — the real `ItemStack` (Item refs) lives in `mindustry/type/types.ts`. Suggest state.ts re-exports/wraps it (JSON layer can serialize by `item.name`).
- **Boot/content-loader agent**: call order `Items.load() -> StatusEffects.load() -> Liquids.load() -> Weathers.load() -> Planets.load() -> SectorPresets.load()` (then Blocks/UnitTypes/Bullets/Loadouts slots when they exist, then `Planets.serpulo.techTree = SerpuloTechTree[0]; Planets.erekir.techTree = ErekirTechTree[0]`). Patch `Liquid.timeNow` to `Time.time` at boot.
- **Units/bullets agent (Erekir rebalance)**: `ErekirTechTree.load()` in Java first calls `rebalance()` — every ErekirUnitType weapon bullet and erekir turret ammo with non-serpulo item costs gets `damage *= 0.75` once per bullet id. Exported as `ErekirRebalanceFactor` in techtree.ts; apply after content load.
- **Loadouts agent** (data from content/Loadouts.java, verbatim base64 schematics):
  - basicShard = `bXNjaAF4nGNgZmBmZmDJS8xNZZDJKCkpKLbS16/MLy0p1UtK1XcNi/Q3cKwwyqkyYOBOSS1OLsosKMnMz2NgYGDLSUxKzSlmYIqOZWTgSs4vStUtzkgsSgFKMYIQkAAAhSEXTA==`
  - basicFoundation = `bXNjaAF4nGNgYWBhZmDJS8xNZWBNSk3MK2bgTkktTi7KLCjJzM9jYGBgy0lMSs0pZmCKjmVk4E/OL0rVTcsvzUtJhMozghCQAACx6RHB`
  - basicNucleus = `bXNjaAF4nA3CwQ2AIBAEwAXFjxRBA1ZkfCDcgwh3BiTG7iUzMDATZvaFYGOK7pPuLpYXa6QWarqfJAxVsGR/Um7Q+6Fgg1TauIdMvQFQgB7wAza8E4M=`
  - basicBastion = `bXNjaAF4nGNgYWBhZmDJS8xNZWBNzMsEUtwpqcXJRZkFJZn5eQyClfmlCin5Cnn5JQqpFZnFJVwMbDmJSak5xQxM0bGMDDzJ+UWpukmJxWDVDAyMIAQkACMdFqE=`
- **Tech tree consumers**: node `content` values are REGISTERED content names (e.g. 'bridge-conveyor' for Java itemBridge, 'switch' for switchBlock, 'solar-panel-large' for largeSolarPanel, 'caldera-erekir' for the caldera preset, kebab-case items 'phase-fabric'). `requirements` only present where Java passed an explicit ItemStack[] (crawler: silicon 400 + graphite 400); all other nodes derive cost from content build requirements (Java TechNode behavior). `objectives`: research/sectorComplete/onSector/onPlanet. `produce: true` marks nodeProduce entries. erekir root carries `researchCostMultipliers: {default: 0.9, oxide: 0.5, 'surge-alloy': 0.7, carbide: 0.3, 'phase-fabric': 0.2}`.

## Verification evidence

`bun /home/z/tmp-tests/w2h-test.ts` (mirrored at /home/z/tmp-tests/w2h-test.ts; 304 assertions):
counts (22/23/11/6/7/46), exact per-list registration orders, getByName identity, all 22 item hex colors, every item field (hardness/cost/explosiveness/flammability/radioactivity/charge/healthScaling/buildable/hidden/alwaysUnlocked), serpulo/erekir/erekirOnly item lists, every status field incl. interval damage + Infinity + Pal colors, affinity/opposite sets both directions, live transition behavior (opposite halves time & flips; tarred+burning extends to 100), every liquid field incl. gas init effects + canStayOn sets + CellLiquid fields, weather fields (durations, attrs, sounds, fog noiseLayerSclM=0.6 last-wins), planet orbit math + flags + ruleSetter application + asteroid gen params, all 46 sector orders + key fields, tech tree structure (root markers, crawler requirements, biomassFacility-as-child-of-crateredBattleground, objective lists, produce flags, cost multipliers), ItemModule (has/add/remove clamp semantics/round-robin take/capacity/write-read roundtrip incl. big-endian short header), ItemSeq (add/remove/copy isolation/has(seq)/from stacks), ContentType enum ids (item=0, liquid=4, status=5, weather=7, sector=9, planet=13).

dev.log: dev server serving GET / 200 (one historical EADDRINUSE from a duplicate start; not related to my changes — my modules are not yet imported by any page/boot code).
