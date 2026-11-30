# W2-c — Minimap black-screen fix (work record)

Task: `src/game/mindustry/graphics/minimap.ts` — fix the minimap rendering
ENTIRELY BLACK (frame/border visible, terrain image black), port the remaining
MinimapRenderer surface (colors via mapio helpers, texture upload, region/zoom,
entity markers, frame, input API hooks). COMPLETE.

## Root cause (verified by repro before the fix)

`MinimapRendererImpl.colorFor()` read `block.mapColor` directly (via a local
`mapIOColorFor` clone). In this port `Block.mapColor` is **not loaded** — Java
fills it from `sprites/block_colors.png` (ContentLoader.loadColors), which has
no web port — so every block/floor reports `new Color(0,0,0,1)` = black.
Measured on real `wasteland.msav` (300×300): **100.0% of minimap pixels were
`#000000xx`** (black RGB, scrambled alpha from the dark multiplies). The
verified-correct colors live in the mapio table (`BLOCK_MAP_COLOR_DATA`) behind
`packedMapColor()` / `colorFor()` — the same helpers the map preview path uses
(verified on 114 real maps).

Two additional latent bugs found while verifying root causes 2–3:

1. **Queued tile updates were silently dropped**: the flush loop decoded
   `tile.pos()` as a row-major index (`pos % width`), but `pos()` is a packed
   Point2 (this port packs x in the HIGH 16 bits). Every decoded (x, y) was
   out of bounds → `world.tile(...) === null` → `continue`. Incremental tile
   changes NEVER reached the pixmap/texture after the initial `updateAll()`.
   Fixed with Java's `world.tile(pos)` packed-position overload.
2. **Liquid top-edge tint never applied**: the under-wall `mul(0.7)` check was
   nested INSIDE the `real == air && y < h-1` branch, so when the tile above
   was not solid the `else if (floor.isLiquid && ...)` edge tint was skipped.
   Restructured to Java's exact chained `if / else if` (caught by a
   pixel-parity diff against an independent Java reference — 1865 mismatches
   on wasteland, all tar/pooled-cryofluid edges → 0 after the fix).

## Changes in `src/game/mindustry/graphics/minimap.ts` (only file edited)

- **Colors**: replaced the local `mapIOColorFor` with mapio's exported
  `colorFor(wall, floor, overlay, team)` (packedMapColor-backed) +
  `packedMapColor()`; added `blockMinimapColor()` mirroring mapio's
  `previewMinimapColor()` (Cliff = floor color ×1.2, ColoredFloor/Wall =
  `tile.extraData | 0xff` — overrides this port's Block classes don't
  implement). Team color for synthetic blocks via `tile.team()`
  (build→team, else derelict — Java semantics; previously fell back to
  `Vars.player.team`).
- **Arc mul semantics**: dark multiplies are RGB-only (`arc Color.mul(float)`
  never touches alpha; old code used `mulFloat` which also nuked alpha);
  liquid edge uses `mul(0.84, 0.84, 0.9, 1)`. Both clamp to 1 like arc.
- **update() flush**: packed-pos decode fix (see above); still 1×1
  `texSubImage2D` per queued tile at Java's `updateInterval = 2` ticks.
- **reset()**: disposes the previous GL texture (Java disposes both; avoids a
  GPU leak on world reload).
- **TileChangeEvent**: full Java handler body ported (update(tile) + floor
  below solid center blocks via getLinkedTiles). `ui.editor.isShown()` guard
  omitted (no editor UI — documented).
- **draw()**: HUD view now ALWAYS uses the camera-centered `getRegion()`
  (Java mindustry.ui.Minimap; the old code drew the full map at zoom ≤ 1);
  `fullView = true` draws the whole texture (Java MinimapFragment). Frame =
  translucent pane bg + 4px margin + hairline (the gold border stays in
  hud.ts' widget).
- **drawEntities(x, y, w, h, fullView)** (new, Java-faithful name/signature):
  world→UI transform over the camera crop rect (Java `rect`, unclamped
  `baseSize*zoom` like Java) or the whole map in fullView; cores as team
  squares, units as team-colored dots filtered to the view rect (Java
  updateUnitArray), camera bounds rect in fullView (accent stroke). Markers
  clamp into the rect (Java clipBegin approximation).
- **Input API hooks** (for inputhandler.ts / W4-R, which own the camera):
  `zoomBy / setZoom / getZoom` (Java clamp 1..map/32), `getRegion()`,
  **`clickWorldPosition(sx, sy)`** — Java mindustry.ui.Minimap right-click pan
  math adapted to the unflipped layout (returns world pos; caller pans).
- Import hygiene: `CameraLike` is now a type-only import (drops the
  blockrenderer graph from minimap's static imports); removed unused `Core`.

Documented as NOT ported (module header): fog-of-war shading, net player
labels/pings, drawSpawns, attack indicators, objective markers, editor guards.
Known deviations (all in header comments): unflipped pixmap layout (batch is
y-down-native), unit dots instead of team-mixed icons, core squares.

## Verification (all reproducible)

- `bunx tsc --noEmit` → **0 errors from minimap.ts / src/game** (repo total:
  3 pre-existing errors in `examples/` + `skills/` only).
- `bunx eslint src/game/mindustry/graphics/minimap.ts` → **clean** (exit 0).
- **Mandated headless test — `/tmp/w2c-test.ts`** (also
  `tmp-tests/w2c-test.ts` + `/home/z/tmp-tests/w2c-test.ts`; self-contained:
  boots content directly, no logic/UI chain): fake 32×32 world via the REAL
  `world.loadGenerator` (stone floor, 5×5 copper-ore patch, stone wall,
  sharded core-shard), recording mock GL. **17/17 PASS**: 87.9% non-black;
  stone pixel == `packedMapColor(Blocks.stone)` (#424247ff, alpha 255); ore ==
  #d99d73ff; wall == #7a7a7fff; core == sharded #ffd37fff; under-wall stone
  darkened ×0.7 non-black; reset() texImage2D ×1 + updateAll() full
  texSubImage2D 32×32 + NEAREST min/mag + flip-Y disabled; tile change
  deferred to the 2-tick cadence then applied as 1×1 texSubImage2D (×2 —
  event handler + multiblock pass) with the exact new pixel color;
  clickWorldPosition(0.5,0.5)→(128,128), (0,0)→north-west; zoom clamped to 1.
- **Real-map parity** (`tmp-tests/w2c-parity.ts`, also /home/z/tmp-tests):
  `minimap.colorFor` vs an independent Java-faithful reference implementation
  over all 90 000 tiles of `maps/default/wasteland.msav`:
  **0 mismatches**; the 4158 remaining black pixels are all `getDarkness ≥ 4`
  (Java border-darkness/wall shading — correct game behavior), 0 unexplained.
  Before the fix: 100% black.

## Notes for downstream agents (HUD integration)

- The live HUD minimap is currently `MinimapElement` in `ui/hud.ts` (this
  wave's fallback, drawn with mapio colors + its own gold border). W4-R (or a
  later HUD wave) can swap it to the real renderer with:
  `minimap.draw(x, y, w, h, false)` per frame (UI pass, y-down),
  `renderer.minimap` is already wired: `renderer.ts` calls `minimap.init(gl)`
  + `minimap.update()` each tick and sets `cameraProvider`; `blockrenderer.ts`
  feeds tile-change events. Right-click pan:
  `const p = minimap.clickWorldPosition((cx-x)/w, (cy-y)/h)` → pan camera;
  scroll: `minimap.zoomBy(scrollAmount)`; click: toggle the fullscreen map
  (draw with `fullView = true`).
- `getPixmap()` returns a y-DIRECT pixmap (row 0 = map bottom) — flip if a
  consumer expects Java's y-flipped layout (documented in the header).
- Concurrent-agent note: blockrenderer.ts / hud.ts / ui files were being
  edited by other agents during this task; my tests avoid the logic/UI import
  chain (self-contained boot) so they stay runnable regardless.

## Test artifacts

- `/tmp/w2c-test.ts` — mandated test (absolute-import variant; `bun /tmp/w2c-test.ts`).
- `tmp-tests/w2c-test.ts`, `/home/z/tmp-tests/w2c-test.ts` — alias-import copies.
- `tmp-tests/w2c-parity.ts`, `/home/z/tmp-tests/w2c-parity.ts` — real-map pixel parity vs Java reference.
