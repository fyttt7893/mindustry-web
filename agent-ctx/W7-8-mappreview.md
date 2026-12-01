# W7-8 — Map preview rendering 1:1 (MapIO.generatePreview / colorFor)

**Status: COMPLETE.** All 114 built-in `.msav` maps now render previews that are
**pixel-for-pixel identical (0 differing pixels across all 12.9M preview pixels)**
to an independently-written, Java-faithful reference implementation of
`mindustry.io.MapIO.generatePreview` (v159.7), including teams + spawn counts.
Previews now also support every save version Java supports (**v1–13**, was v4–13).

## Files changed

- `src/game/mindustry/io/mapio.ts` (owned) — the only code file changed.
- `src/game/mindustry/maps/maps.ts` (owned) — **no changes needed**; verified its
  lazy `getPreview()` cache is the documented deviation from Java's PNG-disk
  cache (`previews/*.png` + `Map.cacheFile()`), and that the preview-consumer
  chain (`dialogs.ts` `maps.getPreview` → `TextureRegionDrawable` 'fit') is intact.

## What was actually wrong (root cause history)

The visual symptoms in the task description (near-black blocks, purple washes,
red blobs, thin-square grids, chunky tiles, blur) belonged to the state at task
assignment. The previous agent (killed by infra) had already landed the big
fixes: the `BLOCK_MAP_COLOR_DATA` table (all 446 shipped
`sprites/block_colors.png` colors keyed by name), the full v4–13 map-region
parser, arc-exact `Pixmap.blend`, and the vertical-flip (`image row =
height-1-worldY`). Its `w7-8-ref-diff.ts` output ("113/114 maps differ,
~12.9M diff pixels") was an artifact of **its own reference implementation
missing the vertical flip** — after flipping the ref image before comparison,
the pre-existing code already matched on 113/113 loadable maps.

Real remaining bugs found and fixed this session (all in `mapio.ts`):

1. **v1–3 maps failed entirely** — `maps/default/canyon.msav` (save v2) threw
   `Unsupported map version for preview: 2`. Java's `MapIO.generatePreview`
   accepts v1–13 (v1–3 via `LegacySaveVersion.readMap`). Added the legacy tile
   format: no packed byte / no tile-data bits, `setBlock` for every tile (the
   "occupied by multiblock part" guard is always false in previews because
   `CachedTile.isCenter()` is always true), legacy short building chunks with
   the team packed into the upper nibble of the rotation byte (nibble 8 ⇒ full
   team byte at offset 4), and air runs skipping `setBlock` while still
   advancing (Java: "air is a waste of time").
2. **`onReadTileData` used the wrong block** — Java's preview reuses ONE
   `CachedTile`; `tile.block()` in `onReadTileData` is the **stale** block from
   the last `setBlock` call (matters for non-center multiblock parts carrying
   data). Ours substituted `air` for non-centers. Now tracked via a
   `cachedBlock` variable updated on every `drawWall` (= `setBlock`).
3. **Cliffs rendered floor×1.2 instead of black** — `Cliff.minimapColor` =
   `tile.floor().mapColor.mul(1.2)` and the preview `CachedTile`'s floor is
   **always air** (`create()` never assigns it), so Java file previews render
   cliffs black. The fake tile is now a real `Tile` instance with
   `floorID = air.id` (also fixes a crash: the previous plain-object fake tile
   had no working `floor` getter). `generatePreviewFromTiles` (live world)
   still passes real tiles and gets floor×1.2 there, matching Java.
4. **Block-id resolution now Java-exact** — the content header is parsed
   preview-locally (`readContentMapper`, mirroring `SaveVersion.readContentHeader`
   + `getByName`'s `modContentNameMap`), and `byId` mirrors
   `ContentLoader.getByID`: null/out-of-range mapper entries resolve to the
   **id-0 block (air)**, never to the global-registry block of the same id
   (which our shared `content.get` does — kept because saveio.ts is not owned
   by this task). This also removed the preview's dependence on
   `SaveIO.getSaveWriterFor` (which only registers v4–13).
5. **Core-team detection** — dropped the extra `name.startsWith('core-')`
   heuristic; `BlockFlag.core` is set exactly by `CoreBlock` in Java, so
   `flags.has(BlockFlag.core)` ⟺ `instanceof CoreBlock`.

## Java quirks replicated 1:1 (documented in mapio.ts header)

- Air floors are replaced by the **global** `stone.id` which is then resolved
  through the map's own content header (`SaveVersion.readMap` line 308).
- Spawn overlays render **black**: `SpawnBlock` extends `OverlayFloor`
  (`useColor=false`), so `colorFor(air, air, spawn, …)` returns the *floor
  argument's* color = air = black. The red `spawn:a93527` mapColor is never
  used by previews.
- Wall "shade" rows (`rgba(0,0,0,0.5)`) written one world-row north of walls
  stay **semi-transparent** in the final image whenever that northern tile has
  no wall itself (`floors.draw(walls, true)` only blends where the wall pixel
  has alpha) — ~0.5–1% of pixels on typical maps.
- Cliff tiles are pure black (see #3); `onReadTileData` minimap-color writes
  only ever fire for Cliff (black) and ColoredFloor/ColoredWall (extraData) —
  `Block.minimapColor` returns 0 by default, and synthetic blocks
  (sorters/illuminators) are excluded by the `!synthetic()` guard.

## Not replicated (documented)

- Java `MapIO.onReadTileData` indexes the overlay array with `tile.array()` =
  `x + y * world.tiles.width` — a **Java bug** (wrong index whenever the live
  world's width differs from the map; reads `overlays[x]` at startup). This
  port indexes with the map width (matching `create()`'s indexing and the
  observable reference output; the Java behavior depends on unrelated runtime
  world state).
- Java caches preview PNGs under `previews/` + a spawns/teams cache file and
  shows `sprites/error.png` on failure; this port caches Pixmaps in memory
  (maps.ts) and keeps the `nomap` placeholder on failure.

## Verification performed (scripts removed after use, per instructions)

1. **Pixel-exact diff vs Java reference** (`tmp-tests/w7-8-ref-diff.ts`, the
   previous agent's independent implementation, orientation bug fixed):
   `maps=114 mapsWithDiffs=0 totalDiffPixels=0 refFails=0 oursFails=0` — every
   map, every pixel, plus teams and spawn counts.
2. **Rule assertions** (`tmp-tests/w7-8-verify.ts`): colorFor sanity (sand
   a7896f / stone 424247 / shallow-water 47548f / deep-water 3d4980 / grass
   548449 / sand-wall ffdfbc / shrubs 70bb67 / ore-copper d99d73 / spawn
   000000ff); a hand-crafted synthetic v10 map proving the cliff-black rule,
   the vertical flip and the map-local id→name mapper; and 6 real maps
   (islands, maze, moltenLake, groundZero, crevice, legacy-v2 canyon) checked
   for terrain colors present, non-monochrome histograms, the opaque+shade
   pixel invariant, spawns>0 and core teams. **ALL CHECKS PASSED.**
3. `tsc --noEmit -p tsconfig.check.json`: **0 errors in the owned files**
   (`mapio.ts`, `maps.ts`). NOTE: `src/game/mindustry/ui/dialogs-schematics.ts`
   (untracked, owned by a parallel agent, mid-edit at 16:30) currently has ~54
   syntax errors that break the global 0-error baseline — not caused by this
   task's changes.

## Follow-ups / notes for other owners

- `saveio.ts` (not owned here): `SaveIO.getSaveWriterFor` registers only v4–13
  and `content.get`/`ContentLoader.get` falls through to the global registry
  for null/out-of-range temporary-mapper entries (Java returns the id-0
  content). If full save *loading* of v1–3 maps is ever needed (previews now
  work), Save1–3 writers + that getByID semantic should be ported there.
- The minimap renderer (`W2-c`) should reuse `previewMinimapColor` semantics
  for cliffs (floor×1.2 with REAL tile floors there — different from previews).
