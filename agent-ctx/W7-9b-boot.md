# W7-9b — Boot/Loading Animation: VERIFY + COMPLETE (final report)

**Scope:** `src/game/boot/launcher.ts` (owned), one necessary fix in `src/game/arc/graphics/font.ts`
(shared engine — justified below). `tsc --noEmit -p tsconfig.check.json` = **0 errors** after all edits.

---

## 1. What the previous (killed) agent built

`launcher.ts` (~1580 lines at hand-off, now 1645) contains a complete port of the desktop boot:

- **`LoadRenderer` class** — full port of `mindustry/graphics/LoadRenderer.java` (v159.7): black
  clear → radial light → diamond matrix (`Lines.poly(dx,dy,4,space/2)`) → aspect-1.94 viewport →
  two concentric rotated squares → **four stenciled corner panels** (panei 0: asset list text,
  1: system `Bar[]`, 2: frame-time history, 3: planet wireframe + `<<ready>>` + triangle fill) →
  full-screen skewed progress chevron band with per-bar `fract/pscale` alpha → rotated-square
  centerpiece → `[[ <key> ]] <release  159.7>` status text (arc `Font` markup, `Version` fields).
- **`PanelClipper`** — the GL stencil of the four panels replaced by Sutherland–Hodgman convex
  clipping + polygon fans (incl. per-glyph clipped text rendering). Verified equivalent: arc
  `Draw.beginStencil()` masks color writes (`Gl.colorMask(false,...)`), so the panel quad itself
  never paints color — matching the port's choice not to fill it.
- **`BootAssets`** — virtual `AssetManager` mirroring `ClientLauncher.setup()`'s queue order
  (`sprites/error.png`, `outline`, `tech`, `sprites.aatls`, `maps`, music, sounds, `contentcreate`,
  `mods`, `mergeUI`, module fonts, `schematics`, `contentinit`, `baseparts`, `schematic-background.png`,
  then the ~114 map previews appended at the queue tail by the "maps" run) — verified against
  ClientLauncher.java lines 90–176 (load order incl. `Fonts.loadDefaultFont` = outline+tech and the
  module fonts from Control's Loadable assets).
- **PlanetGrid port** (`PTile`/`PlanetCorner`/`PlanetEdge`, `pgInitialGrid`, `pgSubdividedGrid`,
  `buildPlanetGridSegments`) feeding panei 3's wireframe, plus a hand-derived `Camera3D`/`Mat3D`
  projection (`projectToViewport`) for the fixed cam (pos (2,0,2), lookAt origin, fov 42°).
- **`FadeInElement`** — port of `mindustry/ui/fragments/FadeInFragment.java` (verified line-by-line:
  duration 40, `time += 1/40` per act regardless of delta, `Draw.color(0,0,0,clamp(1-time))`,
  `Fill.crect` full-screen, remove at `time > 1`, fill-parent, touchable disabled).
- **Boot wiring** (`bootGame`) — platform init → loading loop (`loader.draw()` per rAF while tasks
  run, mirroring ClientLauncher.update's `loader.draw()` + `assets.update(1000/loadingFPS)` branch) →
  modules init (`UI.init`, `showMenu`, `soundctl.load`, `control.begin`) → FadeInElement →
  `app.start` (init fires `ClientLoadEvent`, sets `clientLoaded` — same order as Java: modules init
  *then* event). `page.tsx` wiring verified fine (no changes needed).

## 2. Audit results — verified 1:1 against the Java reference

Everything below was checked statement-by-statement against the Java sources:

- **Colors:** `color = Pal.accent.lerp(black,0.5)`, `colorRed = Pal.breakInvalid.lerp(black,0.3)`
  (hex `#d44b3d`), markup strings via 8-digit rgba hex with `(int)(255*c)` truncation (`colorHex8`).
- **Layout math:** light verts/radius, `stroke=5s`, `space=60s`, dotw/doth (incl. Java's
  `(int)(w/space)/2+1` cast semantics), `rad=min(min(w,h)/3.1, min(w,h)/2-rads)`, `rads=110s`,
  `epad/mpad`, panel float vertices (non-portrait + portrait variants, incl. the portrait
  `continue` skip), `Scaling.fit` for aspect 1.94 with `(int)` truncation, portrait no-viewport
  branch, GL-viewport y-flip at DPR scale.
- **Bars panel:** barsUsed formula, barpad `8s`, barspace×0.8 barheight, filled/remainder quads
  with exact vertex order, `Lines.square` (outline) → `rectOutline`, bar text at
  `cx+barheight*1.5, botY+barheight/2+layout.height/2` in black, portrait baseWidth branch
  (`Core.graphics.isPortrait()` = full-screen `H > W`).
- **Frame-times panel:** faithfully reproduces Java's operator-precedence quirk
  `bars = (int)(maxx - minx / barspace) + 1` (~w bars, most clipped away — same as desktop where
  the GPU stencil eats them), `renderTimes` window mean, `scale = val/mean - 0.5`, red above 0.8,
  dimmed remainder `Draw.color(color, black, 0.7)`.
- **Planet panel:** `vx/vy = floats[6..7]`, vcont/vsize/vpad, `<<ready>>` width×1.5 gate, circle,
  sub-viewport planet render, 4 triangle markers at 45°+i·90° on radius `vrad`, black label plate,
  `Lines.square(cx,cy,vcont/2)` outline, left edge line, side chevron bars (`pspace=70s`, slope
  `pw/2`), X fallback, triangle-fill with `randomSeed(longInt(tx+91, ty+55)) < 0.5*(1-progress)`.
- **Camera math:** verified against `arc/extensions/g3d/.../Camera3D.java` + `Mat3D.java`
  (column-major; `setToLookAt` rows = vex/vey/**-vez**, so view z = −fwd·d, clip.w = fwd·d;
  `setToProjection` fd = 1/tan(fov°/2), m00 = fd/aspect, m11 = fd) — `projectToViewport` is exact.
  Grid sphere (radius 1, eye at distance 2.83) never crosses near=1/far=100, so no plane clipping
  is needed. Defaults near=1/far=100/fov=67 confirmed; only fov is overridden to 42.
- **PlanetGrid:** `pgInitialGrid`/`pgSubdividedGrid`/`pgAddCorner`/`pgAddEdge`/pos-tables verified
  against `mindustry/graphics/g3d/PlanetGrid.java` (icosahedron vertex/adjacency tables identical;
  corner ids 0–19 identical; corner-to-corner `% 5` and subdivided `% edgeCount` variants both
  correct; `tileCount/cornerCount/edgeCount` sizing via `i < 12 ? 5 : 6` correct).
  `buildPlanetGridSegments` matches `MeshBuilder.buildPlanetGrid` (per-tile corner outline, scale 1).
- **Boot bars (panei 1) values:** s_proc# (cores/16, red <4), c_aprog (real progress), g_vtype (1.0
  on WebGL), s_mem# (JS heap/200 MB, red >110), v_ver# (build 159 → (159−103)/10, red if modifier
  ≠ release), s_osv (UA-detected 0.35/0.9/0.5/0.2, red on mac), v_worlds# (invalid — matches
  desktop, control.saves isn't ready during load), c_datas# (settings.keySize/50), v_alterc (1/6),
  g_vcomp# (parsed GL VERSION major+minor/4.6, red below 3.2). Web-native sources are the closest
  equivalents of the Java ones; formulas are identical.
- **Status text center:** `[[ key ]]` markup with `[[` escape → renders `[[ ]]`; key selected from
  the current-loading file name (script/content/mod/msav/maps/ogg/mp3/png → scripts/content/mods/
  map/sound/image/system). **Note:** this text is *not* from bundles — Java comments say it's
  untranslated on purpose; bundle "loading…" text belongs to the in-game load fragment, not boot.
- **Timing:** fades are the FadeInFragment's frame-count act (40 frames); LoadRenderer itself has no
  Time-based fades — its "animation" is real asset progress + frame-time history. Port matches.

## 3. What I FIXED (bugs found in the audit)

1. **Progress chevrons were vertically mirrored** (`Fill.rects` middle band). Java's y-up call pair
   puts the skewed edges meeting at the center row; the port's y-down translation had swapped the
   screen halves *without* swapping the x-offset/skew signs, so every chevron pointed the wrong
   way. Fixed by swapping the two calls' offsets/skew signs (launcher.ts ~1212).
2. **Wrong PRNG.** `randomSeed` used math.ts's `Rand`, which is a port of **java.util.Random**
   (48-bit LCG). arc's `Mathf.randomSeed` uses **arc.math.Rand = xorshift128+ (RandomXS128)**
   seeded via `murmurHash3(seed*99999)`. This drives the panei-2 fallback pattern and — visibly —
   the panei-3 red/orange triangle fill (the loading screen's signature "static"). Added a local
   64-bit-exact `ArcRand` (BigInt) transcribed from `arc/math/Rand.java` and switched `randomSeed`
   to it; removed the now-unused `Rand` import. (math.ts's Rand is left alone — other systems
   depend on its java.util.Random semantics.)
3. **Panei-3 markers drawn in colorRed.** `drawPlanet` sets `Draw.color(colorRed)` for the
   wireframe; in Java the mesh render goes through `Shaders.mesh` and does **not** touch Draw's
   color state, so the 4 triangle markers after it draw in `color`. The port leaked colorRed into
   the markers. Fixed with a `Draw.color(this.color)` restore after the planet render.
4. **Panei-0 `[]`-reset color.** Java resets markup to the *font's* color — white on frame 1,
   `Pal.accent` from frame 2 on (each draw() ends with `font.setColor(Pal.accent)`); the port used
   white forever. Changed the asset-list base color to `PAL_ACCENT` (desktop steady state).
5. **`Align.center` did not center without a wrap width** (shared engine, `font.ts`).
   arc `GlyphLayout` applies `shift = targetWidth - lineWidth` (half for center) whenever
   `halign != left` — with targetWidth 0 the text centers *around x*. The port gated this on
   `wrapWidth > 0`, so the boot status text (`font.draw(..., w/2, y, Align.center)`) drew
   left-aligned from screen center. Removed the gate in `layoutInto` (font.ts ~1085). Audited all
   callers: the scene `Label` center-aligns lines itself and passes no align, and no other code
   calls `font.draw` with a non-left align today — no regressions possible; tsc stays at 0.

Also removed dead code: the unused `loadingFPS` const (folded into a comment on
`startLoadingLoop` documenting desktop's `assets.update(1000/loadingFPS)` pacing).

## 4. PlanetGrid duplication (dialogs-campaign.ts)

`dialogs-campaign.ts` contains its **own full PlanetGrid port** (class with `create/cache/tileCount`
statics, "tables copied verbatim") and exports it; `launcher.ts` has a private function-style port.
Both were verified against `PlanetGrid.java` — data and topology are identical (launcher's copy only
adds the wireframe-segment extraction). **Recommendation:** extract a shared module
(e.g. `src/game/mindustry/graphics/g3d/planetgrid.ts`) and have both import it. Not done in this
pass: dialogs-campaign.ts is another agent's file, its class API differs (module-level functions vs
class+cache), and launcher importing the dialog module would drag UI-layer imports into the boot
path (cycle risk). The duplication is ~180 lines, self-contained, and verified correct on both
sides — safe to defer.

## 5. Known, accepted deviations from desktop (documented, intentional)

- **No FxProcessor/BloomFilter.** Java renders the whole loading screen through `fx` (RGBA8888 FBO +
  bloom) and blits it. The port renders identical geometry directly — same colors/layout, missing
  only the soft bloom glow. Porting arc.fx (framebuffers + blur passes) is a standalone follow-up if
  visual parity demands it; noted as the largest remaining visual delta.
- **`OS.username → "<<host>>"`** replacement in the asset list is skipped (browsers have no OS
  username; no asset name contains one).
- **Asset pacing.** Desktop does ~50 ms of asset work per frame (`assets.update(1000/20)`); the
  port's tasks are fetch/async-driven and yield between steps (per-map yield in the preview loop),
  so progress advances in task-sized steps rather than a strict 50 ms slice. Order and total match.
- **Panei-2 circle/polyline joins:** `P.circle` strokes per-segment capped lines instead of arc's
  miter-joined polyline (sub-pixel joint differences only).
- **Boot bar values** use web-native sources (navigator.hardwareConcurrency, performance.memory,
  GL VERSION string, UA) — formulas identical, values necessarily platform-specific.

## 6. Remaining runtime risks (check in-browser when the dev server is back)

1. **Panei-0 text overflow behavior** — asset text can be taller than the panel (Java handles it via
   the `layout.height - (maxy-miny)` term); verify glyphs clip cleanly through the partial-clip
   path (`PanelClipper.glyph`) and that the fan's degenerate second triangle is invisible.
2. **Panei-2 perf quirk:** due to the reproduced Java precedence bug, ~w bars × barmax squares are
   iterated per frame (~10–15k `P.rect` calls at 1920 px) — most are bbox-rejected, but watch frame
   time on low-end devices; desktop pays the same iteration count on the GPU.
3. **`dpr` viewport math** (`canvas.width / W`) assumes `WebGraphics` keeps CSS-size `width/height`;
   re-verify the aspect viewport after a window resize during load (`app.applyResize()` runs in the
   loading loop).
4. **`tech` font metrics:** panei 1 spacing uses `font.lineHeight * 1.4` and the port applies the
   Java `tech.getData().down *= 1.5` parity tweak — confirm barsUsed ≈ 10 at default UI scale (i.e.
   all ten bars fit the panel height).
5. **Map preview pacing:** if `maps.loadDefaultMaps()` rejects (404), the tail loop still completes
   all queued previews (progress reaches 1) — verify total progress hits 100% and the menu fades in.
6. **Chevron direction:** the fix in §3.1 should show the band's skewed edges meeting at the center
   row, chevrons pointing outward exactly like the desktop screenshot — confirm visually.
7. **Bloom absence** (§5) — compare side-by-side with desktop; file an arc.fx port task if the glow
   matters.

## 7. Verification

- `./node_modules/.bin/tsc --noEmit --incremental false -p tsconfig.check.json` → **exit 0, no
  errors** (run after every edit batch).
- `ArcRand` smoke-tested in node: deterministic, output in [0,1), well-distributed across the
  panei-3 seed space (exactness is by construction — transcribed from `arc/math/Rand.java`, which
  was read in full; no JDK compiler available in the sandbox for a cross-check binary).
- Java references read completely: `LoadRenderer.java` (524 lines), `FadeInFragment.java`,
  `ClientLauncher.java` (setup + update loop), `UI.java` (fragment build), `PlanetGrid.java`,
  `MeshBuilder.buildPlanetGrid`, `arc/math/Rand.java`, `arc/math/Mathf.randomSeed`,
  `arc/graphics/g2d/{Font,FontCache,GlyphLayout,Fill,Lines,Draw}.java` (stencil/markup/rects/poly),
  `arc/.../g3d/{Camera3D,Mat3D}.java` (projection/lookAt).
- Note: `Mindustry.java` does **not exist** in this reference checkout (`mindustry/core/src/mindustry/`
  has no such file); boot order was verified via `ClientLauncher.java` + `Vars.java` + `UI.java` instead.
