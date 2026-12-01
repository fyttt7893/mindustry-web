# W7-6 (retry): World edge / out-of-bounds rendering — dark space

**Status: IMPLEMENTED (renderer.ts) + exact blockrenderer.ts patch provided below.**
tsc: my files 0 errors (26 pre-existing errors all in `ui/dialogs-editor.ts`, another
agent's in-flight WIP — untouched by me; it was 0 before that file landed).

## 1. What the original (Java v159.7) actually does — verified line by line

Contrary to the task brief, **v159.7 does NOT render out-of-bounds tiles at all** and
`world.tile()` returns **null** out of bounds (the "shared empty space tile" behavior is
v6-era, gone in v7):

- `mindustry/core/World.java:121-124` — `tile(x,y)` → `tiles.get(x,y)`.
- `mindustry/world/Tiles.java:93-97` — `get()` returns **null** when OOB.
- `mindustry/graphics/FloorRenderer.java:309-318` — `cacheChunkLayer` iterates chunk
  tiles, `if(tile == null) continue;` → no floor quads beyond the map. Chunk cache is
  exactly `ceil(width/30) × ceil(height/30)` (FloorRenderer.java:364) — never extends
  past the map.

The "map blends into dark space" look comes from **two darkness mechanisms**:

1. **Border fade (in-map):** `World.getDarkness` (`core/World.java:479-498`): with
   `rules.borderDarkness` (default **true**, `game/Rules.java:223`), `edgeBlend = 2`;
   for tile distance-to-edge `edgeDst`: darkness = `(2 − edgeDst) · 2` → outermost ring
   (edgeDst 0) = 4 (opaque black), ring 1 = 2 (62.5% black), ring 2+ = 0. Baked into the
   world-sized darkness FBO (`BlockRenderer.updateDarkness`, `BlockRenderer.java:309-342`
   — white fill, gray/black per-tile; `limitMapArea` fills black outside the limit rect,
   lines 313-322).
2. **Full-viewport darkness quad (covers out-of-bounds):** `BlockRenderer.drawDarkness`
   (`BlockRenderer.java:449-451`) draws via
   `Draw.fbo(dark.getTexture(), world.width(), world.height(), tilesize, tilesize/2f)`
   (`arc/graphics/g2d/Draw.java:297-309`): a quad covering the **entire camera viewport**
   (`camera.width × camera.height` at `camera.position`), with UVs computed from world
   coordinates **plus a half-tile offset**, and the FBO texture is CLAMP_TO_EDGE. Every
   pixel beyond the map edge clamps to the outermost texel ring = opaque black →
   out-of-bounds renders as flat black space; the border fade makes the transition
   seamless (no hard edge). The darkness shader (`shaders/darkness.frag`) outputs black
   with `alpha = 1 − texel.r`.

Verified against `agent-ctx/evidence-orig-ingame.png`: original out-of-map area is pure
`(0,0,0)` black from the screen edge to the map. ("Nearly-black space floor with stars"
is the in-map `Blocks.space` floor + `SpaceShader` (stars) that built-in maps bake
around their borders — separate mechanism, already working in our port: atlas has the
`space` sprite, avg RGB (7,0,24).)

The port's "flat beige void" report could not be reproduced from code (GL context is
`alpha:false`, page bg `#000`, clear color black); `evidence-white-area.png` turned out
to be a menu screenshot (beige = UI panels). Regardless, the fix below paints the
out-of-map area opaque black at Layer.darkness exactly like Java's clamped quad, which
guarantees the correct result over anything drawn behind.

## 2. Changes I made (files I own)

### `src/game/mindustry/graphics/renderer.ts`
- Added `private drawOutOfBoundsDarkness()` (~60 lines with docs): reproduces the
  clamped out-of-bounds portion of Java's full-viewport darkness quad as up to 4 black
  `Fill.crect` strips covering the camera-viewport complement of the map rect
  `[0, unitWidth] × [0, unitHeight]`:
  - submitted at `Layer.darkness` (80) **between** `units.drawGround()` (60) and
    `units.drawBullets()` (100) — same relative z-order as Java's overlay;
  - skipped when `state.rules.borderDarkness` is false (Java: border texels white →
    clamped overlay transparent → background shows through) and when the view is inside
    the map (zero quads, zero cost);
  - never covers in-map pixels (strips are strictly outside the map rect), so no
    double-darkening with blockrenderer's in-map dark texture.
- Call site + module header + frame-order docs updated. Import: `Fill` added.
- Camera `clamp()` intentionally untouched (W4 contract).

### `src/game/mindustry/world/world.ts` — **no change (deliberate)**
Already 1:1 for everything this fix needs:
- `tile()` returns null OOB (`world.ts:161-163`) = Java v159.7 (`Tiles.get`).
- `getDarkness()` (`world.ts:480-511`) = Java `World.getDarkness:479-498` incl. the
  `limitMapArea` branch. (The sector-polygon blend, Java 500-530, needs `state.hasSector()`
  which never resolves true yet — tracked as "sector wave" TODO, audit §gap 15.)
- Adding the suggested "shared dark space tile" would make `tile()` non-null OOB and
  change `solid()/build()/pathfinding/input` behavior everywhere — a v6 deviation.
  **Java wins: keep null.**

## 3. EXACT patch needed in `blockrenderer.ts` (READ-ONLY for me — for orchestrator)

This replaces the map-rect darkness quad with Java's full-viewport clamped quad
(1:1 mechanism; makes my renderer.ts strips a redundant-but-harmless fallback — keep or
remove them, visual result identical).

**(a) Replace `drawDarkness()` (currently blockrenderer.ts:1423-1434):**

```ts
  /** Java drawDarkness: darkness texture at Layer.darkness. */
  drawDarkness(): void {
    if (!enableDarkness) return;
    if (this.darkTex === null || this.darkRegion === null || Draw.batch === null) return;
    const cam = blockrenderer.cameraProvider !== null ? blockrenderer.cameraProvider() : null;
    if (cam === null) return;
    const ww = world.width() * Vars.tilesize;
    const wh = world.height() * Vars.tilesize;
    if (ww <= 0 || wh <= 0) return;

    // Java BlockRenderer.drawDarkness (BlockRenderer.java:449-451) →
    // arc Draw.fbo (Draw.java:297-309): a quad covering the WHOLE camera
    // viewport, UVs from world coords + half-tile offset, CLAMP_TO_EDGE —
    // out-of-map pixels sample the black outer border ring (borderDarkness).
    const off = Vars.tilesize / 2;
    const x0 = cam.position.x - cam.width / 2, x1 = cam.position.x + cam.width / 2;
    const y0 = cam.position.y - cam.height / 2, y1 = cam.position.y + cam.height / 2;
    // u is unswapped in darkRegion (u=0 ↔ world x=0); v endpoints keep the
    // invertedVRegion swap (rect-bottom ↔ region.v), so interpolate in order.
    this.darkRegion.u  = (x0 + off) / ww;
    this.darkRegion.u2 = (x1 + off) / ww;
    const v0 = this.darkRegion.v, v1 = this.darkRegion.v2;
    this.darkRegion.v  = v0 + ((y0 + off) / wh) * (v1 - v0);
    this.darkRegion.v2 = v0 + ((y1 + off) / wh) * (v1 - v0);

    Draw.z(Layer.darkness);
    Draw.color(1, 1, 1, 1);
    Draw.rect(this.darkRegion, cam.position.x, cam.position.y, cam.width, cam.height);
    Draw.color();
  }
```

(The `darkTex` upload already uses CLAMP_TO_EDGE — blockrenderer.ts:1293-1294 — and its
per-tile alpha `min((dark+0.5)/4, 1)` equals Java's shader output `1 − colorl(dark)`.)

**(b) `buildWorldTextures()` (blockrenderer.ts:1239-1270): add the `limitMapArea` black
fill** (Java `BlockRenderer.updateDarkness:313-322` — fill black, then white-clear the
limit rect), after the per-tile loop:

```ts
    // Java updateDarkness: fill darkness with black when map area is limited
    // (BlockRenderer.java:313-322) — tiles outside the limit rect stay black.
    if (state.rules.limitMapArea) {
      const r = state.rules;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < r.limitX || y < r.limitY || x >= r.limitX + r.limitWidth || y >= r.limitY + r.limitHeight) {
            darkData[(y * w + x) * 4 + 3] = 255;
          }
        }
      }
    }
```

## 4. Verification

- `./node_modules/.bin/tsc --noEmit --incremental false -p tsconfig.check.json`:
  **0 errors in renderer.ts / world.ts.** 26 pre-existing errors, all in
  `src/game/mindustry/ui/dialogs-editor.ts` (concurrent agent WIP, not mine, not touched).
- Behavioral expectations (needs in-browser check once the dev server is back):
  1. Zoom out until the view exceeds the map (e.g. small map at zoom 0.5): area beyond
     the map edge must be flat black, with the map's outer 2-tile ring fading into it
     (ring 0 fully black, ring 1 ~62% dark) — matches evidence-orig-ingame.png.
  2. Normal zoom (view inside map): zero extra draw calls (strips degenerate).
  3. Maps with baked `space` floor borders (islands etc.): space floor still renders
     (dark navy starfield sprite), fading to black at the map border.
- No server/browser was started (environment restrictions obeyed); forbidden paths
  untouched; no processes killed; no `git add -A`.

## 5. Next actions
1. Orchestrator: apply the two blockrenderer.ts patches in §3 (exact code above).
2. Re-screenshot in-game zoomed-out view vs `evidence-orig-ingame.png`.
3. Optional later waves: sector-polygon darkness (needs sector state), SpaceShader star
   parallax for in-map space floor (needs the surface-shader pipeline), planet
   background behind the void (`Renderer.drawBackground`, Java Renderer.java:432-506).
