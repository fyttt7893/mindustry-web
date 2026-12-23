# W2-f — BlockRenderer performance (static-tile cache) + ores + floor edge blending

Task ID: W2-f. Status: COMPLETE. All checks green:
- `bun /tmp/w2f-test.ts` (mirror: `/home/z/tmp-tests/w2f-test.ts`) → **32 passed, 0 failed, PASS** — all 4 mandatory cases (a)-(d) + atlas facts, walls-grow parity, blendGroup/doEdge semantics, and TWO real maps.
- `bunx tsc --noEmit` → **0 errors in src/game** (only pre-existing `examples/`+`skills/` errors, unchanged since before W2-f).
- `bunx eslint src/game/mindustry/graphics/blockrenderer.ts` → clean (exit 0).

## Starting state (important — read before assuming)
The "earlier agent's uncommitted work" was already **committed** (2e79d41, wave-1 checkpoint): `blockrenderer.ts` contained a full port of Java v159.7 `FloorRenderer` **mesh caching** (per-chunk, per-CacheLayer), Floor.drawBase/drawEdges family, StaticWall/Cliff, shadows/darkness textures, processBlocks/drawBlocks — 1592 lines. The task's STATE description (FPS ~16, no ores, uniform floors) described the symptoms that port already fixed; my job was **verification against the authoritative Java + targeted parity fixes**, not a rewrite. I changed **only** `src/game/mindustry/graphics/blockrenderer.ts` (+65/-24 lines). No other repo files touched (mainmenu.ts/styles.ts have uncommitted edits from a concurrent UI agent — not mine, left alone).

## Design decision: MESH cache, not per-chunk FBOs
The task suggested "per-chunk (16x16) framebuffer textures". Java v159.7 (AUTHORITATIVE) does **not** use FBOs: `FloorRenderer` builds one CPU-recorded **Mesh per chunk (chunkSize=30) per CacheLayer** and draws it with 1 draw call (its own 3-float packed vertex shader; `FloorRenderBatch` records quads with positions normalized into [0,1] UV-pairs). The in-place port matches that architecture 1:1 (24-byte SpriteBatch-format vertices, segments grouped per atlas page, drawn with the shared sprite shader) — kept. FBO caching would deviate from the reference and lose per-`CacheLayer` splitting (water/tar/… layer order + `drawNonLayer` cross-layer bleed). gl.ts FBO helpers exist but are unused by this design (no missing batch/GL capability — everything needed was implementable with existing wrappers).

## Fixes landed (blockrenderer.ts)
1. **Edge grids resolve through the blend GROUP** (`Floor.edges(x,y)` → `blendGroup.asFloor().edges`). `floorEdgeGrid()` keyed by `floor.name` → now `(floor.blendGroup ?? floor).name`. Affects crater-stone/char/hotrock/magmarock/ferric-craters/rhyolite-crater/vents (no own `-edge` sprite; use stone/basalt/… edges — atlas-verified).
2. **doEdge missing clause**: Java `doEdge` = `ob.realBlendId > realBlendId || edges(tile) == null`. The `|| ownEdges === null` half was dropped; restored (`ownEdges` hoisted out of the d8 loop). This is what lets neighbor floors bleed edges onto **ore overlays** (ores have no `-edge` sprite) — directly fixes "ore patches look pasted on" at floor borders.
3. **splitGridUV cell names** (`'<src>-<row>-<col>'`, e.g. `darksand-edge:0-1`, `stone-wall-large:1-0`): edge/wall-split cells were anonymous, so headless tests could not verify edge quads at all (the R-E bench's (d)/(e) "0 edge quads" failures were this). Names are test/diagnostics-only (debugNames path).
4. **Walls-layer `growSprites` parity**: Java `FloorRenderer.cacheChunkLayer` sets `growSprites=true` while caching the walls layer → every wall quad grows 0.04 world units/side (seam fix). Added `MeshRecorder.grow`, set for `CacheLayer.walls` (applies before the rotation branch, like Java). Verified: wall quads 8.080 wide, floor quads exactly 8.000.

Also updated the module header's PORTED list to record 1-2/4.

## Verification (all numbers from /tmp/w2f-test.ts)
- **(0) atlas**: `ore-{copper,lead,scrap,titanium,thorium,coal}1..3` present (32px, env+main pages, 3 variants per ore); `stone/grass/darksand/sand-floor/basalt/rhyolite-edge` present (96×96 → 3×3 @ tsize=32 = tilesize/Draw.scl); `crater-stone-edge`/`rhyolite-crater-edge` correctly absent (blendGroup supplies them).
- **(a) perf**: 250×250 checkerboard world, camera 1280×800: **24 CPU-submitted quads/frame** (0 batch + 24 chunk-mesh draws) vs **33,585 tile quads/frame** pre-cache (>10000 ✓ <400 ✓); steady-state 0.22ms/frame avg over 100 frames; 96,258 quads held in cache, 0 dirty.
- **(b) invalidation**: `setFloor` mid-chunk (135,135; 3×3 recache neighborhood stays in chunk 4,4) → exactly **1 dirty chunk**; `draw()` rebuilt **exactly that chunk** (mesh-object identity proof across all 9×9 chunks) and 0 dirty after; rebuilt chunk contains the new sand-floor variants (257 quads).
- **(c) real maps** (loaded via `MapIO.loadMap` into `world`, not synthetic):
  - **ruinousShores.msav** 298×298: 2,846 ore tiles (scrap 928, lead 767, copper 682, coal 469) → **2,740 ore quads** (== drawable ore tiles; the rest sit under non-accessible walls exactly like Java), correct `ore-<item>1..3` names, 3/3 variants per type, 18,836 edge-cell quads.
  - **groundZero.msav** 256×256: ore counts **byte-exact vs the known reference** (copper 312 / lead 239 / scrap 67 — re-proven), 523 ore quads, 4,521 edge cells.
- **(d) edges**: stone-in-darksand → exactly 8 `darksand-edge` cells (one per neighbor) and 0 `stone-edge` (lower blendId never bleeds onto higher); east neighbor → cell `darksand-edge:0-1` (Java `edges[1-dx][2-(1-dy)]`); same blendGroup (crater-stone vs stone) → 0 edges; ore overlay → +1 darksand-edge and +7 stone-edge cells on the ore tile (the doEdge null clause, counts derived from the Java algorithm by hand).
- **(e)**: walls layer quads 8.080×8.080 (grow 0.04×2), normal layer exactly 8.000.

## Parity review performed (Java v159.7 cross-read, no changes needed)
`FloorRenderer` reload/recacheTile/cacheChunk (±1 border used-layer scan, isAccessible floor rule, 3-branch cacheChunkLayer, chunk bounds ±tilesize/2, dirty-in-view-only rebuild = Java `drawFloor`), `CacheLayer` order (TS enum swaps tar/cryofluid; `LAYER_DRAW_ORDER` restores Java id order water→normal; walls excluded from drawFloor, drawn at Layer.block−0.09), `realBlendId` liquid+non-ore-overlay special case, `StaticWall.drawBase` (−large 2×2 + eq + randomSeed(pack)<0.5 + wallOre), `Cliff.drawBase` (cliffmask[data&0xff], mapColor×1.6), variant picks (bit-exact arc xorshift128+ INT overload), shadows/darkness (world-sized 1px/tile LINEAR textures ≡ Java FBO+darkness shader), `processBlocks` camera-key caching, `drawBlocks`/cracks/team overlay, event wiring (TileChange/TileFloorChange/TileOverlayChange → recacheWall 9×9 / recacheAround 3×3 = Java Tile.recache; Tile.recache()/recacheWall() stubs in tile.ts are intentionally covered by these subscriptions).

## Notes / known gaps (documented, not W2-f bugs)
- `/home/z/tmp-tests/r-e-render-bench.ts` (previous wave's harness) still fails 2 checks, both explained: (b) dirties an **off-camera** chunk (tile 100,50 → chunk y=1, view starts at y=2) — Java only rebuilds dirty chunks in view, our behavior is correct (my w2f (b) proves the in-view case); (f) crashes in `unitrenderer.drawGround` → `batch.ts whiteRegion` — mock-batch/fake-atlas incompatibility in a file family I do not own (works in-game; live GL path creates the white texture).
- Water animation (`CacheLayer.ShaderLayer` FBO begin/end), fog of war, block lighting, erekir autotile/tiled floors, `drawCached` building SpriteCaches — still the documented simplifications in the file header (none regress vs the task scope).
- Duplicate-region resolution: `TextureAtlas.load` "last wins" matches arc's index put — ore sprites exist on 2 pages, both 32×32 (no visual impact).

## Next actions
- In-game smoke check on the dev server (load ruinousShores/groundZero): expect ores visible with edge blending at floor borders, ≥60 FPS at 1280×800 (headless numbers: 24 draws/frame, 0.2ms CPU). Cannot be done from this agent (no browser).
- Optional follow-up: water animation via `CacheLayer.ShaderLayer` + the gl.ts FBO helpers when someone owns renderer.ts; erekir autotile floors (TileBitmask) for erekir maps.
