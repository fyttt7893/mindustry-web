# W12-R8 PROGRESS — REVIEW track: world/tile rendering fidelity (blockrenderer.ts + renderer.ts tile passes)

Task: deep review of src/game/mindustry/graphics/blockrenderer.ts (+ renderer.ts tile
passes) vs Java BlockRenderer.java / FloorRenderer.java / Floor.java / StaticWall.java /
StaticTree.java / OverlayFloor.java / OreBlock.java / MinimapRenderer.java. Focus: floor
blending, water animation, ore overlay, static walls + variants, shadows, darkness/
lighting (GZ noLighting), minimap colors, fog/mapArea, layer ordering. REPORT ONLY — no
edits, no browser. Central to round-6 complaint #9 (GZ "looks completely different").

## Milestones
- [t0] Briefs read: W12-SHARED-BRIEF (batch 3), W12-D2.md (GZ ground truth), W12-R7.md
  (D3 StaticTree crop → A7c implementing in parallel — review layer regardless),
  W12-D3.md (visual spec), R7 progress.
- [t1] Java side read in full: BlockRenderer.java (reload/updateShadows/updateDarkness/
  processShadows/drawShadows/drawDarkness/processBlocks/drawBlocks + event wiring),
  FloorRenderer.java (chunk cache, FloorRenderBatch grow), Floor.java (drawBase/
  drawEdges/drawBlended/doEdge/realBlendId), OverlayFloor/OreBlock/StaticWall/
  StaticTree/Prop/StaticProp/TallBlock/TreeBlock/Cliff/SteamVent/SpawnBlock/
  ShallowLiquid, CacheLayer.java + ShaderLayer, Layer.java, Shaders darkness.frag +
  water.frag, MinimapRenderer.java colorFor, MapIO.colorFor, World.getDarkness/
  addDarkness/getWallDarkness, ContentLoader.loadColors, arc Point2/TextureRegion/
  Rect/Draw.fbo/Mathf.randomSeed.
- [t2] Port side read in full: blockrenderer.ts (1913 lines at read time), renderer.ts
  draw() + drawOutOfBoundsDarkness, minimap.ts colorFor/update, mapio.ts table,
  content blocks.ts GZ defs (snow/basalt/ice/walls/pine/ores/water), layer.ts
  randomSeed helpers (bit-exact xorshift128+ verified vs arc), world.ts darkness.
- [t3] Atlas verification (tmp/w12r8-atlas-check*.ts): all GZ regions present incl.
  snow/basalt/ice 1-3 + edges, wall 1/2/large, snow-pine 48×48, ores 1-3, hotrock/
  magmarock, metal-floor-damaged 1-3, boulders (as <name>1/<name>2).
- [t4] DEFECTS FOUND (static): (1) processDirty decodes Point2-packed pos with
  row-major math → all incremental shadow/darkness texel updates dropped/corrupted;
  (2) staticWallDrawBase -large pick seed rx/ry SWAPPED vs Point2.pack(rx,ry);
  (3) drawDarkness runs before ground units (Java z=80 > groundUnit 60);
  (4) water animation unported (Java animateWater default TRUE, ShaderLayer blit);
  (5) scorch decals drawn after blocks (Java z=10); (6) setrule mapArea → full
  floor-cache reload vs Java updateAllDarkness-only (perf); LOWs: nonLayer blender
  order, TallBlock hasShadow, sector-polygon darkness, weather-vs-shields z, prop
  customShadow z-defer.
- [t5] MINIMAP COLOR PIPELINE FULLY VERIFIED: tmp/w12r8-mapcolors6.ts — used the GZ
  msav content header (446 names in true Java id order) as ground truth; ALL 410
  colored block_colors.png entries match the port BLOCK_MAP_COLOR_DATA table
  (0 mismatches, 0 missing). Also established v159.7 does NOT run createIcons for
  base content (ClientLauncher: createBaseContent + loadColors only) → ore mapColor
  = ctor item color (port correct; center-pixel path is dead code).
- [t6] A7c landed MID-REVIEW (blockrenderer.ts 1913→2013 lines): StaticTree crop +
  overlayDrawBase (ore = variant-only + spawn editor gate). Both reviewed against
  Java: staticTreeDrawBase L842-892 is 1:1 (arc setX/setY/setWidth/setHeight crop
  semantics, ±crop/2·Draw.scl offsets, crops vs StaticWallBlock incl. other trees);
  overlayDrawBase L756-770 = OverlayFloor.java L22-24 + SpawnBlock.java L14-19 —
  this FIXED the ore-edge-bleed defect I had found statically (pre-patch, ore tiles
  got neighbor floor edges drawn OVER the ore sprite). tsc clean (all 103 errors in
  agent-ctx/skills scripts only).
- [t7] W12-R8.md deliverable written (11 defects + verified-correct list + patches).

