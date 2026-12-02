# W10-F5 PROGRESS — generator fidelity bug fixes (batch 3)

Task: fix the 5 real fidelity bugs from reviewer W10-R4 in map generators
(+2 type errors in my files: generators.ts:931/991 liquidDrop on Block).

Ownership: `src/game/mindustry/gen/generators.ts`, `src/game/mindustry/world/tile.ts`
(+ `src/game/arc/util/geometry.ts` ONLY if the circle fix belongs at the source — verify all callers first).

Bugs (from W10-R4.md):
- F1 (MED-HIGH): Geometry.circle `<=` vs arc strict `<` (Mathf.within) → median() samples 13 vs 9 tiles @ r=2. Fix at source if port Geometry is wrong; verify all callers want arc semantics.
- F2 (MED-LOW): generators.ts near()/removeWall() `<=` vs strict `<`.
- F3 (MED): Erekir noise() passes world seed; Java base PlanetGenerator.noise uses simplex seed 0 for Erekir.
- F4 (LOW-MED): java.util.Random LCG instead of arc Rand (xorshift128+); draw-order drifts (join() missing random(100,140), minVents draw order, wave layout fresh Rand).
- F5 (LOW): filter chanceAt uses Point2.pack (16-bit halves) instead of Pack.longInt (32-bit halves).
- Type errors generators.ts:931/991 — `Property 'liquidDrop' does not exist on type 'Block'`.

## Milestones

- [2025-06-10] Read W10-SHARED-BRIEF.md (all addendums) + W10-R4.md. Starting file reads.
- [2025-06-10] Verified arc Geometry.java L63-81 + Mathf.java L684-691: `circle` uses `Mathf.within` = STRICT `<`. Port's Geometry lives in world/tile.ts L93-137 (no arc/util/geometry.ts exists). Audited ALL callers of port Geometry.circle/circleUnclipped/Tile.circle/circleTiles: generators.ts:315 (median — Java BasicGenerator.median L61 calls the same arc circle), waves.ts:512 (direct port of WaveSpawner.java L152 — same arc call), tile.ts:553 Tile.circle (Java Tile.circle delegates to Geometry.circle), circleUnclipped (no callers). ALL want arc semantics → fixed at the source in tile.ts. Other `<= r²` hits (math.ts:152 Circle.contains, damage.ts:95, dialogs-editor.ts:711 MapEditor brush with its own `brushSize-0.5+0.0001` radius) are separate functions, not Geometry.circle call sites — untouched.
  - F1 LANDED: tile.ts L121-147 — both comparisons `<=` → `<` with Java citations.
  - Static before/after (median r=2, interior tile): BEFORE sampled offsets with dx²+dy² ≤ 4 → 13 tiles (3×3 square + (±2,0),(0,±2)); AFTER dx²+dy² < 4 → 9 tiles (exactly the 3×3 neighborhood) = Java. r=3: 29 → 25 (drops (±3,0),(0,±3)); note R4's report said 25 vs 21 for r=3 — recounted by hand: ≤ gives 29, < gives 25 (R4's r=3 counts were off by 4; r=2 counts 13→9 confirmed correct).
- [2025-06-10] F2-F5 + type errors LANDED in gen/generators.ts:
  - F2: near() L588 / removeWall() L601 `<=` → `<` (Java BasicGenerator L377-390/L363-375 use Mathf.within, strict <). Static: near(r=4) no longer matches blocks at (±4,0),(0,±4) — Erekir crystal clusters/orbs/blocks spacing now excludes the boundary ring, like Java.
  - F3: noise() L286-299 — serpulo branch unchanged (seed + 5× projection, SerpuloPlanetGenerator L236-240); erekir branch now `Simplex.noise3d(0, ...)` over the RAW projection (base PlanetGenerator.noise L167-170; ErekirPlanetGenerator does not override). rawHeight/rawTemp/getBlock/genTile keep this.seed (Java does too).
  - F4: generator stream swapped to a NEW module-private GenRand (bit-exact arc/math/Rand.java xorshift128+): header no longer lies. join() restores the `rand.random(100,140)` float draw BEFORE the stroke (SerpuloPlanetGenerator L257). minVents moved before vent pass 1 (Java L308). generateWorld passes a FRESH `new Rand(BigInt(seed))` to applyGeneratedRules for the wave layout (Java L741 `new Rand(sector.id)`; wave rand stays the shared LCG class because waves.ts generateSpawns takes that type — waves.ts unowned, xorshift follow-up noted in report).
  - **DISCOVERY (pre-existing bug, NOT fixed — files unowned)**: the port's two shared "arc-exact" xorshift Rand copies are BOTH missing the `s1 ^= s1 << 23` shift-XOR step: entities/effects.ts ArcRand L93 and graphics/layer.ts ArcRand L244 do `s1 = BigInt.asIntN(64, s1 << 23n)` (plain shift) instead of `s1 ^= s1 << 23`. Verified by running arc/math/Rand.java's algorithm on a real JVM (java 21 single-file) vs the port's ArcRand: streams DIVERGE from the very first nextFloat. Affects Fx particle randomness + Floor/Block variant picks (randomSeedIndex via layer.ts) — all claim Java parity but don't have it. Orchestrator patch in W10-F5.md (one line each). generators.ts therefore uses its own verified-exact GenRand instead of reusing the broken shared class.
  - F5: chanceAt now packs via 32-bit halves like arc Pack.longInt (Pack.java L35-37) + new local randomSeedFloatBig (= Mathf.randomSeed(long), setSeed(seed*99999)+nextFloat, Mathf.java L311-314). Verified against JVM reference incl. edge cases (x=-1, seed=0 → Long.MIN path, large coords, negative y+seed) — all 5 test values match Java exactly. Removed now-unused imports (Point2, randomSeedFloat).
  - Type errors: L931/L991 → `(tile.floor as FloorBlock).liquidDrop` with Java citations (L364 `!= null` equivalence note, L411 `== Liquids.water`).
- [2025-06-10] VERIFICATION: `bunx tsc --noEmit` (src/ filter): generators.ts + tile.ts CLEAN (my 2 type errors gone); no new errors in waves.ts/effects.ts/world.ts/dialogs-editor.ts. Remaining src/ errors are all in other agents' files (bullets/puddles/weather → C2-R2, inputhandler → G17, lcanvas → not mine). Java-vs-TS cross-check of GenRand/chanceAt: ALL reference values match (see milestone above).
- [2025-06-10] RUNTIME SMOKE TEST (bun, content booted like launcher.ts contentcreate, in a /tmp hardlink copy of the tree with drawers.ts's transient probe stripped — never touched the real tree):
  - Both planets generate end-to-end; terrain fully deterministic per seed (floor/overlay/block hash identical across runs; tileHash differs only by session-global building ids).
  - CAUGHT A REAL BUG IN MY OWN FIX: first run had erekir vents=0 on EVERY seed. Root cause: my GenRand.nextDouble used `1 / (1 << 53)` — JS `<<` truncates to 32 bits so `1 << 53` = 2^21 → nextDouble ∈ [0, 2^32) → chance(p<1) never fired. Fixed to `2 ** -53` (nextFloat also switched to `2 ** -24` for consistency; `1 << 24` was already correct). Re-verified against JVM reference: nextDouble[6] seed 4242 and 4 more values seed 31339 match Java to the last digit. chance() instrumentation: serpulo 12995 calls/437 true, erekir 67347/926 — sane.
  - After fix: erekir 250×250 vents = 81/63/63/72/63 tiles (7-9 vents = minVents-driven ✓, e.g. carbon-vent:63 on a crystalline map) across 5 seeds; floor biomes vary sensibly (crystalline-heavy, arkyic-heavy, temperate) — the old LCG prand had a BIASED sphere distribution (first-float clustering: all patch centers x≈+0.75), GenRand gives uniform points.
  - tsc re-run after the fix: my files clean. (Lint: 2 runs used, both 0 errors — the 1 warning is weather.ts, C2-R2's file. The post-lint nextDouble fix is a one-token expression change; type-checked clean.)
  - ALSO VERIFIED pre-existing shift-trap: `(1 << 53)` exists in exactly 2 places in src/game — my GenRand (fixed) and logic/logic.ts ArcRand.NORM_DOUBLE L218 (BROKEN: mlog `rand` op returns up to ~4e9 instead of [0, max); reported, unowned). arc Circle.contains uses `<=` (math.ts:152 is correct — no false alarm).
- [2025-06-10] All 5 bugs + 2 type errors LANDED and verified. Writing final report W10-F5.md.



