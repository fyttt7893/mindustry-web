# W4-a — Menu background black seams + menu column panel (work record)

Task ID: W4-a. Status: COMPLETE.
Files owned/edited: `src/game/mindustry/ui/menubg.ts` (only this file changed; the
`mainmenu.ts` black6 strip part was audited and needed NO change).
Test: `/tmp/w4a-test.ts` (canonical copy `/home/z/tmp-tests/w4a-test.ts`, pattern copy
`/tmp/agent-tests/w4a-test.ts` — never commit). **122/122 checks PASS.**

## 1. Diagnosis — what the "black seams / missing blending / missing panel" actually were

Re-analyzed the pixel-compare evidence (`/tmp/vlm-cmp.json`, `/tmp/web-menu.png`)
against the Java reference before touching code:

1. **The pure-black stair-step bands (16px, L-shaped along wall runs) are
   Java-faithful wall shadows.** Java `MenuRenderer.cache()` renders one opaque
   black 1×1-px-per-tile shadow FBO and blits it offset (-4,-4) world units;
   the port already drew the equivalent per-tile black quads. Connected-component
   analysis of the screenshot shows exactly 32px tiles with a 16px (-4 world)
   offset — shadows, NOT missing tiles. No fix needed (kept 1:1).
2. **The real terrain bug #1 — edge blending was TRANSPOSED.** Java
   `Floor.edge(x, y, 1 - point.x, 1 - point.y)` indexes the 96×96 `-edge`
   sprite's 3×3 split as `split[col][row]` with `col = 1 - dx`, `row = 1 + dy`
   (arc `TextureRegion.split` is `[col][row]`, image y-down). The port's
   `edgeGrid` builds `[row][col]` grids but indexed them with the Java
   `[col][row]` subscripts → every edge piece (except the unused center) was
   the transpose: horizontal bands where vertical bands belong and corners
   mirrored across the diagonal. Blending looked torn/absent while ~2.7k edge
   quads were being drawn per frame.
3. **The real terrain bug #2 — blenders/dirs were keyed by blendGroup id.**
   Java tracks `blended`/`dirs`/sort by BLOCK id (`ob.id`), so two floors
   sharing a blendGroup (hotrock+magmarock → basalt) each draw their own edge
   pieces; the port deduped by `blendId` (one pass for both) — a rare but real
   deviation.
4. **Missing Java wall rendering.** Java `StaticWall.drawBase` draws the
   `"<name>-large"` 64×64 sprite (split 2×2) on 50% of aligned same-wall 2×2
   groups (per-group seed `randomSeed(pack(rx, ry)) < 0.5` + `eq()` check) —
   that is the original's "big continuous dark wall blocks" look. The port drew
   only the small per-tile variant sprite everywhere (the "chunky repeated
   walls" in the compare). `StaticTree.drawBase` (spore-pine, the menu's only
   variants==0 wall) additionally crops its 48px sprite by 8px per
   wall-adjacent side with ±crop/2 px offsets, and draws at
   `region.width · Draw.scl` (12 world units, not 8) — also missing.
5. **World-edge coverage / camera math were already correct.** Java's
   `scaling = max(Scl.scl(4), max(w/((width-1)·ts), h/((height-1)·ts)))`
   mathematically guarantees viewW ≤ (w-1)·ts and viewH ≤ (h-1)·ts — the
   camera can NEVER show beyond the 100×50 world (792×392 view inside
   800×400). The port's formula is identical (Scl.scl = 1 desktop default,
   verified against `Vars.java` L516 `Scl.setProduct(uiscale/100)` and
   `Control.java` L330 `Draw.scl = 1/scale_marker.width` = 0.25).
6. **Missing region names: NONE.** Parsed the real `sprites.aatls` (5,182
   regions): every variant/edge/large/tree name every generator biome can pick
   resolves (`sand-floor1-3`, `salt` base (variants=0 — Java `Blocks.java`
   L551), `dark-panel-3/4` (variants=0, L832-836), `spore-pine` base
   (StaticTree sets variants=0), all `*-wall1/2` + `*-wall-large`,
   `ore-*1-3`, all blend-group `-edge` except ores which have none by design).
   The port's earlier null-on-missing behavior could only ever trigger on a
   corrupted atlas; it now logs unresolved names once via console.warn.
7. **Menu column panel: already correct.** `mainmenu.ts` builds
   `new Table(Styles.black6)` at `width(230).growY()` after the `W/10` spacer —
   Java `MenuFragment.buildDesktop()` L196-231 exactly. `Styles.black6` =
   `whiteui.tint(0,0,0,0.6)` = Java `Styles.java` L109 (the task text's "25%"
   is a typo — the Java source says 0.6 alpha). The screenshot's left-strip
   darkening (44.7 mean vs 88-98 outside, x 128..358) confirms it renders; the
   VLM's "barely visible" verdict was an artifact of comparing against the
   bright planet-style background of `orig-menu.png`.

## 2. Changes made (menubg.ts only)

1. **Edge cell transposition fix**: `buildEdges` now picks
   `edges[1 + d8y[i]][1 - d8x[i]]` (image row `1+dy`, column `1-dx`) — exactly
   Java `split[1-dx][1+dy]`. Verified with a cell-oracle test (section E).
2. **Block-id blenders**: `blended` set + `dirs[]` + the sort now use `ob.id`
   (Java `Floor.drawEdges`/`drawBlended`), not `blendId(ob)`.
3. **StaticWall large variants**: new `largeCache` + `largeGrid()` +
   `wallEq()` (Java `StaticWall.eq`); `wallQuad()` resolves per tile the
   large 2×2 cell (`[1 - y%2][x%2]` in the port's [row][col] grid = Java
   `split[x%2][1-y%2]`), the seeded variant, or the base region. Wall quads
   are now sized `region.width · Draw.scl` (Java 2-arg `Draw.rect`), which
   also fixes spore-pine's 12-unit draw size.
4. **StaticTree crop**: spore-pine (variants==0 wall) crops its 48px sprite
   8px per wall-adjacent side with ±4px offsets (Java `StaticTree.drawBase`
   d4 order e/n/w/s; `setX/setY/setWidth/setHeight` semantics verified against
   arc `TextureRegion.java` L183-230 — no v-flip in arc, so image-space cells
   compare 1:1 with the port's flipped-v loader).
5. **Unresolved-region logging**: `cacheTiles()` collects names that resolve
   to null and warns once (`[MenuRenderer] unresolved atlas regions (N tiles):
   …`) — a null region would leave a black hole (Java's `find()` would draw
   the error sprite instead).
6. New helpers: `randomSeedFloat` (arc `Mathf.randomSeed(long)` L311-314),
   `subRegion` (shared pixel-space split/crop), `splitGrid` (3×3 edge / 2×2
   large splits, [row][col] with the atlas loader's v-flip convention), d4
   arrays. `edgeGrid` split math refactored onto `splitGrid` (unchanged
   output). Header docs rewritten to record the edge index + wall draw ground
   truth.

## 3. Verification (all green)

- `bunx tsc --noEmit` → 0 errors in `menubg.ts`/`mainmenu.ts`; `bunx eslint`
  on both files → clean.
- `bun /tmp/w4a-test.ts` → **122/122 PASS**:
  - **A** (6 fixed Math.random seeds, incl. different biomes/flyer types):
    every requested atlas region exists (real aatls registry), zero
    unresolved logged, all 5,000 tiles have floor regions, every drawn region
    name exists.
  - **B** exhaustive biome-name audit of every floor/wall/ore generate() can
    pick (variants, blend-group `-edge`, wall `-large`, tree base, ores carry
    no edge).
  - **C** camera: view 320×200 ⊆ [4,796]×[4,396] inside the 800×400 world,
    ≤ (w-1)·ts per axis (Java exact).
  - **D** 1280×800 render: 100% covered-screen ratio (16,000/16,000 8px
    samples inside ≥1 floor quad), quads over-cover the screen, uniform
    32×32 quads, grid columns/rows contiguous (adjacent quads abut — no 1px
    seams).
  - **E** edge-cell oracle: synthetic basalt+dirt world draws exactly the
    Java cell set {(1,2)N, (2,2)NW, (2,1)W, (2,0)SW, (1,0)S} — transposition
    gone; cells are 32px subregions of the 96px dirt-edge.
  - **F** walls: 4×4 stone-wall world draws aligned 2×2 `-large` groups as
    the four 32px quadrants of the 64px sprite; lone spore-pine = full 48px
    sprite; east-wall neighbor crops the right side (u2 shrinks by 8px) and
    shifts ox = -4.
  - **G** flyers: body + `-cell` + `circle-shadow` drawn with real regions,
    rotation 45°, 0.3 darkness overlay last (guards flyerCount=0 — Java
    `random(15)` can yield 0).
  - **H** panel: REAL `Styles.load()` + `menufrag.build()`: buttons table
    background = black6 (whiteui tint rgba(0,0,0,0.6)), 230 wide, full
    height, x = W/10, and drawing it emits the translucent quad (alpha 0.6).
- Software render (real atlas PNGs + recorded quads): before/after diff =
  12.6% of pixels changed, localized at edge + wall tiles; all 1,773 edge
  quads carry visible band pixels. Artifacts: `/tmp/w4a-render-{before,after}.png`,
  `/tmp/w4a-blend-{east,west,north,south}.png`.
- `bun /home/z/tmp-tests/r-a-mainmenu.ts` → same 7 pre-existing failures as
  on stashed HEAD (verified by stash round-trip: 7 before = 7 after); all
  MenuRenderer checks in it pass (tile quads 32px, world center mapping,
  shadow order, darkness tail). w3d (49/49) and w2c (17/17) still pass.
- Dev server (:3000, untouched): `GET /` → 200, hot compile clean.
- Perf: MenuRenderer constructor ≈ 100ms headless (Java logs the same
  generate+cache timing; largeGrid/edgeGrid are cached per block name).

## 4. Notes for other agents / follow-ups

- **Do NOT "fix" the black shadow bands** — they are Java 1:1 (opaque black
  FBO blit at (-4,-4) world units). If the menu ever looks "too black" around
  walls, that is the original's look.
- The 96×96 `-edge` split math has no off-by-one: cells are exact 32px
  (96/3); the earlier problem was the transposed INDEX, not the split.
- `Point2.pack` port is Java-exact (x high 16 bits, y low); arc `Rand` is
  xorshift128+ while the port uses the Java LCG — per-SEED sequences differ
  (documented in the header; irrelevant since the menu seed is random per
  boot, and the atlas only has 3 variants to pick between).
- Blend DIRECTION depends on block registration order (ids); the port's
  content ids follow the Java registration order from the content waves.
  If a future block reorder changes ids, edge priority could flip — content
  wave owns that invariant, not menubg.
- `Draw.scl` must be 0.25 (renderer.initGL sets it from `scale_marker`) for
  the menu wall/tree sizing; headless tests must set it themselves.
- The orig-menu.png reference used by the earlier compare is a planet-style
  background, not the MenuRenderer terrain — biome/appearance verdicts from
  that compare are expected to differ (per task note); only the structural
  findings (seams, blending, panel) were actionable, and all three are now
  resolved or verified-correct.
