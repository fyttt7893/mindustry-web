# W4-c — Production / Transport / Power chain: VERIFY + COMPLETE

**Date:** 2025-11-28 · **Files (mine):** `src/game/mindustry/world/blocks/{distribution,production,powerblocks,storage}.ts`, `src/game/mindustry/world/power.ts` (reviewed, unchanged — already 1:1), `content/blocks-def.ts` (duct-junction sanity only, unchanged)
**Java ref:** `/home/z/mindustry-ref/.../world/blocks/production/Drill.java`, `distribution/{Conveyor,Router,Junction,Duct,DuctJunction}.java`, `world/{DirectionalItemBuffer,ItemBuffer}.java`, `storage/CoreBlock.java`, `power/{PowerNode,PowerGraph,PowerGenerator,ConsumeGenerator,Battery}.java`, `content/{Blocks,Items}.java` (v159.7 on disk)

## 1. Verification setup

- **Test:** `/tmp/w4c-test.ts` (canonical copies: `/home/z/my-project/tmp-tests/w4c-test.ts`, `/tmp/agent-tests/w4c-test.ts`) — real content (`Items/StatusEffects/Liquids/Bullets/UnitTypes/Blocks` + `applyBlockBehaviors()`), real `world` with copper-ore overlay tiles, real `Building`/`PowerGraph`, fake `Draw.batch` + region provider for visual-position capture. Placement mirrors the game flow (`inputhandler.ts`: `setBlock` → `build.placed()`, i.e. Java `ConstructBlock.constructed`).
- **Result: 48/48 checks PASS** (numbers below). Regression: w2c 17/17, w3b 23/23, w3d 49/49 still pass. Dev server :3000 healthy (HTTP 200) after changes.

## 2. Chain verification numbers (all PASS)

| Scenario | Measured | Java expectation |
|---|---|---|
| (a) mechanical drill, 2×2 copper ore, 60 s @60 fps | **produced 21 = expected 21** (exact), `getDrillTime(copper)=650` | delay = (drillTime 600 + hardnessDrillMultiplier 50 × hardness 1) / drillMultipliers.get(copper, 1); progress += delta·dominantItems(4)·speed·warmup, warmup → 1 at 0.015/tick → 21 items / 3600 ticks |
| (b) drill → conveyor×4 → core-shard | **core 21, belts 0, drill 0 — core+belts+drill == produced (no loss/dupes)**, all arrived by t=3600 | same drill cadence; conveyor transit 4×22 ticks |
| (c) conveyor logical+visual | ys advances **0.046/tick**, one tile in **22 ticks**; titanium **0.0801/tick → 13 ticks**; item draw position matches Java `Tmp.v1/v2.trns` formula at rot 0 and rot 90 (was mirrored ±8 px before fix) | `moved = speed·edelta()`; 1/0.046 = 21.7 → 22; 1/0.0801 = 12.5 → 13 |
| (d) router 3-in | **east 1 / north 1 / south 1**, nothing back-stuffed into the input belt | `getTileTarget` round-robin with Java `acceptItem` direction/minitem gating |
| (e) junction pass-through | **5/5 through**, max 3 buffered, first transit **69 ticks** | belt 22 + junction `speed` 26 + belt 22 = 70; capacity 6/side |
| (f) combustion gen + coal + node + battery | production **1/tick**, one graph (6 builds), satisfaction **1** while fueled, battery stored **9.9 → 19.9** rising, after fuel-out stored → **0**, satisfaction → **0**, consumer status → **0** | `powerProduction 1`, `itemDuration 120` (2 coal = 240 ticks), 3× phase-conveyor consumers 0.9/tick, battery 4000 |
| node range | linkValid **true** @ 6 tiles (circle-rect edge 44 ≤ 48), **false** @ 7 tiles (52 > 48); autolink picks only the near battery | `laserRange 6 × tilesize 8 = 48` world units, `maxNodes 10` |
| core-shard capacity | `storageCapacity 4000`; `coreIncinerates=false` → accept false @4000 / true @3999; `handleItem` at cap adds nothing | Java CoreBlock `itemCapacity 4000`, `rules.coreIncinerates` default true |

## 3. duct-junction sanity (blocks-def.ts)

**Java v159.7 Blocks.java registers NO `duct-junction`** (the `DuctJunction` class exists on disk but is never instantiated; `Duct.init()`'s `junctionReplacement` line is commented out). The prior agent's state matches this: `content.getByName(block, 'duct-junction') === null`, no behavior attached (apply.ts documents the same). The TS `DuctJunctionBuild` class was dead code — I rewrote it 1:1 to Java `DuctJunctionBuild` (progress-based pass at `1 − 1/speed`, `times[relative] = −1` on entry, `removeStack`, `write.f/s` per direction) and documented it as intentionally unattached. ✔ sane.

## 4. 1:1 fixes made this wave (failures found by the test + line-level Java diff)

`distribution.ts`:
1. **Conveyor item draw position (visual)** — the lateral belt-slot offset (`xs`) was mirrored: `trnsX/trnsY` were combined with flipped signs vs Java `Vec2.trns(angle, x, y) = (x·cos − y·sin, x·sin + y·cos)`. Now exact (verified rot 0/rot 90).
2. **`insertItem` no longer assigns `lastInserted`** — Java never assigns it (stays 0; only `overwrote` copies it), so the aligned pass-through `nextc.xs[nextc.lastInserted]` targets slot 0 exactly like Java.
3. **`routerFamilyNames`** (Java `block instanceof Router`) — dropped `duct-router` (Java DuctRouter extends Block, not Router, and is not `instantTransfer` → routers pass into it instantly).
4. **Stat-getter defaults Java-exact:** conveyor speed 0 (was 0.025), router speed 8 (was 1), junction capacity 6 (was 3), duct speed 5 (was 2), item-bridge range/transportTime 0 (was 3/2), duct-bridge speed 5 (was 2). (blocks.ts always populates real values; defaults now match the Java field defaults.)
5. **DuctJunctionBuild** rewritten 1:1 (see §3); also fixed `handleItem`/`acceptItem` direction (`source.relativeTo(this)`, was inverted).

`production.ts`:
6. **`DrillStats.drillMultipliers`** was typed/used as `Record<string, number>` while the block carries a `Map<Item, number>` — `drillMultipliers[item.name]` was always `undefined` → the erekir drill multipliers (impact/eruption drill: beryllium ×2) silently never applied. Now `Map.get(item) ?? 1` (Java `drillMultipliers.get(item, 1f)`).
7. **`blockedItems` containment** — the Set held `Item` objects but was probed with `drops.name` (string) → never matched (impact-drill's thorium block was inert). Now `Set<Item>` + `blocked.has(drops)`; also folds a lone `blockedItem` into the set (Java does this in `Drill.init()`, which has no port hook — behaviorally identical, noted in code).
8. Effect chances now Java `Mathf.chanceDelta` exact (no `min(…,1)` clamp; `> 0` guard).

`powerblocks.ts`:
9. **`ConsumeGeneratorBuild` effect chance** — dropped a spurious `× warmup` multiplier (Java: `chanceDelta(effectChance)` only).
10. **`getPotentialLinks` autolink fix (chain blocker)** — `world.builds()` is a cache only invalidated from `Building.add()/remove()`; blocks with `update=false` (battery, power-node) are never "added", so a node placed after them saw a **stale empty candidate list** and autolinked nothing. Java's `team.data().buildingTree` is always current. Workaround (my file): `world.invalidateBuildCache()` before the scan, with a comment documenting the world.ts root cause.

`storage.ts`, `world/power.ts`: **no changes needed** — CoreBuild (shared ItemModule, `storageCapacity`, incinerate branch), StorageBuild, Unloader, PowerGraph (windowed balance, battery charge/discharge, coverage) all verified 1:1 against Java by the passing chain.

## 5. Gaps in files I do NOT own (noted precisely, not edited)

- **`world.ts` (root cause of #10):** `buildsCache` must also be invalidated when a non-updating building is placed/removed (e.g. from `Tile.setBlock`/`changeBuild` or via a `TileChangeEvent` listener). Currently any code path that queries `world.builds()` after placing only-`update=false` blocks sees a stale list. My `invalidateBuildCache()` call in `PowerNodeBuild.getPotentialLinks` covers the node-autolink path; other consumers of `world.builds()` (renderer, minimap, indexer stand-ins) still depend on *some* updating block being placed afterwards to refresh the cache.
- **`building.ts`:** `Building.placed()` base is empty — Java `BuildingComp.placed()` auto-links newly placed powered blocks to nearby nodes (`PowerNode.getNodeLinks`). The game's placement flow (`inputhandler.ts`) calls `tile.build.placed()`, but only `PowerNodeBuild` implements autolink; a battery/generator placed *after* a node won't be picked up by that node (only adjacency conduction works). Java links it via the placed block's own `placed()`.
- **apply.ts (W3-N):** `DuctRouterBuild` extends `RouterBuild`, but Java `DuctRouter` is its own Block family with progress/current pass-through — approximation, out of W4-c chain scope (erekir); `plastanium-conveyor`/`surge-conveyor` (StackConveyor), `mass-driver`, `impact-reactor`, diode etc. remain documented gaps.
- **`Tile.setBlock`** never calls `build.placed()` (matches nothing in Java — Java calls it from `ConstructBlock.constructed`); headless tests and the input handler must call it manually — this is by design in the port (documented at `inputhandler.ts:989`).

## 6. Verify summary

- `bun /tmp/w4c-test.ts` → **48/48 ALL PASS** (numbers printed above).
- `bunx tsc --noEmit` → **0 errors in my files** (only pre-existing errors in `examples/websocket/*` — missing `socket.io` deps — and `skills/image-edit/*`, both outside this task's scope and untouched).
- `bunx eslint <my 5 files + test>` → **clean**.
- Prior waves re-run: w2c 17/17, w3b 23/23, w3d 49/49 — no regressions.
- Dev server :3000 (not restarted): HTTP 200, hot compile clean after edits.
