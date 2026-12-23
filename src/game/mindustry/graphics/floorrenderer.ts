/**
 * floorrenderer.ts — FloorRenderer autotile support (W21-A2, Issue 2:
 * 地板贴图撕裂/缝隙/错位 — floor texture tearing/gaps/misalignment).
 *
 * The chunk-cached floor/wall meshes are recorded in blockrenderer.ts
 * (FloorRendererImpl — the port of mindustry/graphics/FloorRenderer.java);
 * this module ports the AUTOTILE machinery those meshes record through:
 *
 *  - mindustry/world/blocks/TileBitmask.java (v159.7)
 *      · `values` — the 256-entry 8-neighbor-bit → 47-sprite lookup (L8-25)
 *      · `load(name)` — regions `name-0 … name-46` (L27-33)
 *      · `loadVariants(name, n)` — regions `name-v-i`, v = 1…n (L35-44)
 *  - mindustry/world/blocks/environment/Floor.java
 *      · load(): `if(autotile) variants = 0` (L123-125), autotileRegions /
 *        autotileVariantRegions (`name-v-i`) / autotileMidRegions
 *        (`name-13`, `name-mid-N`) (L155-166)
 *      · drawMain() autotile branch (L258-273): 8-neighbor bits →
 *        TileBitmask.values[bits] → sprite; bit 13 (fully surrounded) takes a
 *        random mid variant when autotileMidVariants > 1
 *      · checkAutotileSame(tile, other) (L281-283): neighbor floor/overlay is
 *        in the same blend group
 *      · variant(x, y, max) = Mathf.randomSeed(Point2.pack(x, y), 0, max-1)
 *        (L289-291)
 *  - mindustry/world/blocks/environment/StaticWall.java
 *      · load(): autotileRegions + autotileMidRegions (L96-105)
 *      · drawBase() autotile branch (L41-55) — same bits math, mid variants
 *        at bit 13; no autotileVariants for walls
 *      · checkAutotileSame: `other != null && other.block() == this` (L79-81)
 *      · variant(x, y, max) (L75-77)
 *  - arc/math/geom/Geometry.java d8 neighbor order (L25-34).
 *
 * Autotile content (v159.7 Blocks.java L841-952): metal-tiles-1…13 +
 * colored-floor (the metal floors of crux-occupied zones) and metal-wall-1…3 +
 * colored-wall. These have NO `name1…nameN` variant sprites — the pre-fix
 * blockrenderer fallback looked those names up in the atlas, missed
 * (metal-tiles-2…13 / metal-wall-* / colored-floor variants do not exist) and
 * SKIPPED the quad entirely → black gaps between tiles (缝隙/撕裂), or hit
 * unrelated same-named regions (metal-tiles-11/12/13 are tile-gen sprites of
 * metal-tiles-1) → wrong sprite pieces at tile boundaries (错位). With this
 * port they draw the proper 47-sprite bitmask grid, seamlessly, like vanilla.
 *
 * Deviations (documented, out of scope here):
 *  - ColoredFloor/ColoredWall per-tile `extraData` tint, smooth-blend vertex
 *    colors and their color-aware checkAutotileSame overrides
 *    (ColoredFloor.java drawBase/checkAutotileSame; ColoredWall.java drawBase/
 *    checkAutotileSame) are editor features; the port's Tile has no extraData,
 *    so colored-floor/colored-wall now draw the untinted autotile grid
 *    (previously: nothing at all).
 *  - Floor.tilingVariants (Floor.java L129-143 / L254-257) — no vanilla
 *    content uses it; unported (unchanged).
 */

import { Core } from '@/game/core';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import type { Block } from '../world/block';
import type { FloorBlock, StaticWallBlock } from '../content/blocks-def';
import type { Tile } from '../world/tile';
import { randomSeedIndex } from './layer';

/** arc Geometry.d8 (Geometry.java L25-34) — the neighbor order the bitmask
 *  bits are accumulated in (both Floor.drawMain and StaticWall.drawBase). */
const d8x = [1, 1, 0, -1, -1, -1, 0, 1];
const d8y = [0, 1, 1, 1, 0, -1, -1, -1];

/**
 * TileBitmask.values (TileBitmask.java L8-25) — VERBATIM. Maps the 8-neighbor
 * bitmask (bit i = Geometry.d8[i] matches, L263-268) to one of the 47 tile-gen
 * sprites; 13 = fully surrounded (middle tile).
 */
export const TILE_BITMASK_VALUES: readonly number[] = [
  39, 36, 39, 36, 27, 16, 27, 24, 39, 36, 39, 36, 27, 16, 27, 24,
  38, 37, 38, 37, 17, 41, 17, 43, 38, 37, 38, 37, 26, 21, 26, 25,
  39, 36, 39, 36, 27, 16, 27, 24, 39, 36, 39, 36, 27, 16, 27, 24,
  38, 37, 38, 37, 17, 41, 17, 43, 38, 37, 38, 37, 26, 21, 26, 25,
  3, 4, 3, 4, 15, 40, 15, 20, 3, 4, 3, 4, 15, 40, 15, 20,
  5, 28, 5, 28, 29, 10, 29, 23, 5, 28, 5, 28, 31, 11, 31, 32,
  3, 4, 3, 4, 15, 40, 15, 20, 3, 4, 3, 4, 15, 40, 15, 20,
  2, 30, 2, 30, 9, 46, 9, 22, 2, 30, 2, 30, 14, 44, 14, 6,
  39, 36, 39, 36, 27, 16, 27, 24, 39, 36, 39, 36, 27, 16, 27, 24,
  38, 37, 38, 37, 17, 41, 17, 43, 38, 37, 38, 37, 26, 21, 26, 25,
  39, 36, 39, 36, 27, 16, 27, 24, 39, 36, 39, 36, 27, 16, 27, 24,
  38, 37, 38, 37, 17, 41, 17, 43, 38, 37, 38, 37, 26, 21, 26, 25,
  3, 0, 3, 0, 15, 42, 15, 12, 3, 0, 3, 0, 15, 42, 15, 12,
  5, 8, 5, 8, 29, 35, 29, 33, 5, 8, 5, 8, 31, 34, 31, 7,
  3, 0, 3, 0, 15, 42, 15, 12, 3, 0, 3, 0, 15, 42, 15, 12,
  2, 1, 2, 1, 9, 45, 9, 19, 2, 1, 2, 1, 14, 18, 14, 13,
];

// ─── region caches (Java loads these once per block in Floor.load /
//     StaticWall.load; here: per-name module caches, same pattern as
//     blockrenderer's edgeGridCache/splitGridCache) ─────────────────────────

const autotileRegionCache = new Map<string, (AtlasRegion | null)[]>();
const autotileVariantCache = new Map<string, (AtlasRegion | null)[][]>();
const autotileMidCache = new Map<string, (AtlasRegion | null)[]>();

/** TileBitmask.load(name) (TileBitmask.java L27-33): `name-0 … name-46`. */
function autotileRegions(name: string): (AtlasRegion | null)[] {
  let regions = autotileRegionCache.get(name);
  if (regions === undefined) {
    const atlas = Core.atlas;
    regions = [];
    for (let i = 0; i < 47; i++) {
      regions.push(atlas !== null ? atlas.opt(`${name}-${i}`) : null);
    }
    autotileRegionCache.set(name, regions);
  }
  return regions;
}

/** TileBitmask.loadVariants(name, variants) (TileBitmask.java L35-44):
 *  `name-v-i` for v = 1…variants (Floor.load L157-159). */
function autotileVariantRegions(name: string, variants: number): (AtlasRegion | null)[][] {
  let grid = autotileVariantCache.get(name);
  if (grid === undefined) {
    const atlas = Core.atlas;
    grid = [];
    for (let v = 0; v < variants; v++) {
      const row: (AtlasRegion | null)[] = [];
      for (let i = 0; i < 47; i++) {
        row.push(atlas !== null ? atlas.opt(`${name}-${v + 1}-${i}`) : null);
      }
      grid.push(row);
    }
    autotileVariantCache.set(name, grid);
  }
  return grid;
}

/** Floor.load L160-165 / StaticWall.load L99-104: mid variants — sprite 13
 *  (fully surrounded) picks a random one of `name-13`, `name-mid-2`, … */
function autotileMidRegions(name: string, midVariants: number): (AtlasRegion | null)[] {
  let regions = autotileMidCache.get(name);
  if (regions === undefined) {
    const atlas = Core.atlas;
    regions = [];
    for (let i = 0; i < midVariants; i++) {
      regions.push(atlas !== null ? atlas.opt(i === 0 ? `${name}-13` : `${name}-mid-${i + 1}`) : null);
    }
    autotileMidCache.set(name, regions);
  }
  return regions;
}

/** Clear the per-name region caches (called from FloorRendererImpl.reload,
 *  alongside blockrenderer's edgeGridCache/splitGridCache clears). */
export function clearAutotileCaches(): void {
  autotileRegionCache.clear();
  autotileVariantCache.clear();
  autotileMidCache.clear();
}

/** Floor.blendId equivalent: the blend GROUP's content id (blendGroup ?? this,
 *  Floor.java L60 `public Block blendGroup = this` / blockrenderer blendIdOf). */
function blendId(b: Block): number {
  return ((b as FloorBlock).blendGroup ?? b).id;
}

/**
 * Floor.variant(x, y, max) (Floor.java L289-291 / StaticWall.java L75-77):
 * `Mathf.randomSeed(Point2.pack(x, y), 0, Math.max(0, max - 1))` — the INT
 * overload, bit-exact via layer.ts randomSeedIndex (tile.pos() == Point2.pack).
 */
function variant(tile: Tile, max: number): number {
  return randomSeedIndex(tile.pos(), max - 1);
}

/**
 * Floor.drawMain's autotile branch (Floor.java L258-273) — the region one
 * autotile floor tile draws. Returns null when the picked sprite is missing
 * from the atlas (all 47 grids exist for vanilla autotile floors).
 */
export function floorAutotileRegion(tile: Tile, floor: Block & FloorBlock): AtlasRegion | null {
  // L261: autotileVariants > 1 → per-tile random variant GRID, else the base grid
  const regions = floor.autotileVariants > 1
    ? autotileVariantRegions(floor.name, floor.autotileVariants)[variant(tile, floor.autotileVariants)]
    : autotileRegions(floor.name);

  // L263-268: accumulate the 8-neighbor bitmask
  let bits = 0;
  for (let i = 0; i < 8; i++) {
    const other = tile.nearby(d8x[i], d8y[i]);
    if (checkFloorAutotileSame(tile, floor, other)) bits |= 1 << i;
  }

  // L270-271: bitmask → sprite; 13 = middle → random mid variant
  const bit = TILE_BITMASK_VALUES[bits];
  if (bit === undefined) return null;
  if (bit === 13 && floor.autotileMidVariants > 1) {
    return autotileMidRegions(floor.name, floor.autotileMidVariants)[variant(tile, floor.autotileMidVariants)] ?? null;
  }
  return regions[bit] ?? null;
}

/**
 * Floor.checkAutotileSame (Floor.java L281-283): the neighbor's FLOOR (when
 * drawing the tile's floor) or OVERLAY (when an overlay floor is being drawn)
 * belongs to this floor's blend group.
 */
function checkFloorAutotileSame(tile: Tile, floor: Block & FloorBlock, other: Tile | null): boolean {
  if (other === null) return false;
  const ob = floor === tile.floor ? other.floor : other.overlay;
  return blendId(ob) === blendId(floor);
}

/**
 * StaticWall.drawBase's autotile branch (StaticWall.java L41-55) — the region
 * one autotile wall tile draws (no autotileVariants for walls; mid variants at
 * bit 13 like floors).
 */
export function wallAutotileRegion(tile: Tile, block: StaticWallBlock): AtlasRegion | null {
  // L44-49: 8-neighbor bitmask of same-block neighbors
  let bits = 0;
  for (let i = 0; i < 8; i++) {
    const other = tile.nearby(d8x[i], d8y[i]);
    // StaticWall.checkAutotileSame (L79-81): other != null && other.block() == this
    if (other !== null && other.block === block) bits |= 1 << i;
  }

  // L51-53: bitmask → sprite; 13 = middle → random mid variant
  const bit = TILE_BITMASK_VALUES[bits];
  if (bit === undefined) return null;
  if (bit === 13 && block.autotileMidVariants > 1) {
    return autotileMidRegions(block.name, block.autotileMidVariants)[variant(tile, block.autotileMidVariants)] ?? null;
  }
  return autotileRegions(block.name)[bit] ?? null;
}
