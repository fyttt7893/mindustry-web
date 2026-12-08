/**
 * filters-extra.ts — the 8 remaining map generation filters (W18-D1, items
 * 27+28). Companion to gen/generators.ts, which already ports GenerateFilter
 * (base), Scatter, Ore, Noise, RiverNoise, Clear, Mirror, CoreSpawn and
 * EnemySpawn (10/18 of mindustry/maps/filters).
 *
 * SOURCES (mindustry/core/src/mindustry/maps/filters/):
 *   BlendFilter.java      (61 L) — radius blend of block/floor into neighbors
 *   DistortFilter.java    (36 L) — noise-displaced tile sampling
 *   LogicFilter.java      (51 L) — run a logic script on generation
 *   MedianFilter.java     (58 L) — percentile block/floor median smoothing
 *   OreMedianFilter.java  (68 L) — percentile ore overlay smoothing
 *   RandomItemFilter.java (35 L) — random item drops into storage blocks
 *   SpawnPathFilter.java  (72 L) — carve core→spawn corridors (uses Astar)
 *   TerrainFilter.java    (46 L) — noise + circle-falloff terrain walls
 *
 * All 8 close maps/filters to 18/18. Bundled maps only use the previously
 * ported 5 (verified by inflating all 68 public/assets .msav files and
 * scanning their genfilters tags), but CUSTOM maps (editor/workshop) may use
 * any of the 18 — an unknown class name made readFilterObject throw and the
 * whole filter list silently fall back to the DEFAULT filters (wrong
 * terrain).
 *
 * WIRING (cross-task, gen/generators.ts — existing file, not D1's scope):
 *   FILTER_REGISTRY (generators.ts L2236) needs these entries:
 *     ['blend', BlendFilter], ['distort', DistortFilter], ['logic', LogicFilter],
 *     ['median', MedianFilter], ['oreMedian', OreMedianFilter],
 *     ['randomItem', RandomItemFilter], ['spawnPath', SpawnPathFilter],
 *     ['terrain', TerrainFilter],
 *   plus the fully-qualified aliases ('mindustry.maps.filters.BlendFilter',
 *   ... — the existing pattern L2246-2251; pre-v7 maps write io.anuke.
 *   prefixed names too). readFilterObject (L2373) also needs 'string' support
 *   for LogicFilter.code, and ItemStack[] support for RandomItemFilter.drops.
 *
 * WEB-PORT NOTES:
 *  - The Java `isBuffered()` branch of GenerateFilter.apply (deferred writes
 *    through a packed-tile buffer, GenerateFilter.java L22-48) is implemented
 *    here as applyBuffered() — the base class in generators.ts only has the
 *    unbuffered loop. Neighbor reads during the pass see ORIGINAL data.
 *  - FilterOption[]/icon()/name() (editor UI metadata) are not ported — the
 *    editor's MapGenerateDialog is a simplified noise dialog in this port
 *    (dialogs-editor.ts L2966); only the genfilters-JSON loading path needs
 *    these classes.
 */
import { Simplex } from '@/game/arc/util/noise';
import { Mathf } from '@/game/arc/util/math';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { world } from '@/game/mindustry/world/world';
import { airBlock } from '@/game/mindustry/world/tile';
import { Blocks } from '@/game/mindustry/content/blocks';
import { StorageBlock, CoreBlockDef, OreBlock, FloorBlock } from '@/game/mindustry/content/blocks-def';
import { GenerateFilter, GenerateInput } from '@/game/mindustry/gen/generators';
import { pathfind, manhattan } from '@/game/mindustry/ai/astar';
import { LExecutor } from '@/game/mindustry/logic/lexecutor';
import { tickLogicEnv } from '@/game/mindustry/logic/env-binding';
import type { Block } from '@/game/mindustry/world/block';
import type { Tiles, Tile } from '@/game/mindustry/world/tile';
import type { ItemStack } from '@/game/mindustry/type/types';

/** Floor.hasSurface() — !isLiquid && !solid (Floor.java L324-326; generators.ts L103). */
function hasSurface(floor: Block): boolean {
  const f = floor as Block & { isLiquid?: boolean };
  return f.isLiquid !== true && !floor.solid;
}

/**
 * GenerateFilter.apply's isBuffered() branch (GenerateFilter.java L22-48):
 * run the per-tile hook over every tile collecting OUTPUT ids into buffers,
 * then write them back afterwards — neighbor reads (in.tile) see the
 * original tile state during the whole pass.
 */
function applyBuffered(filter: GenerateFilter, tiles: Tiles, input: GenerateInput, applyTile: (in2: GenerateInput) => void): void {
  const len = tiles.width * tiles.height;
  const blockIds = new Int32Array(len);
  const floorIds = new Int32Array(len);
  const overlayIds = new Int32Array(len);

  for (let i = 0; i < len; i++) {
    input.set(tiles.geti(i));
    applyTile(input);

    blockIds[i] = input.block.id;
    floorIds[i] = input.floor.id;
    overlayIds[i] = input.overlay.id;
  }

  // write to buffer (Java L33-48)
  for (let i = 0; i < len; i++) {
    const tile = tiles.geti(i);
    const block = content.get<Block>(ContentType.block, blockIds[i]);
    const floorb = content.get<Block>(ContentType.block, floorIds[i]);
    const overlay = content.get<Block>(ContentType.block, overlayIds[i]);

    // Java: if(floorb instanceof Floor floor) — filters only assign floors.
    tile.setFloor(floorb);
    tile.setOverlay(
      !hasSurface(floorb) && overlay instanceof OreBlock && (overlay as FloorBlock).needsSurface
        ? airBlock()
        : overlay,
    );

    if (!tile.synthetic() && !block.synthetic()) {
      tile.setBlock(block);
    }
  }
}

// ---------------------------------------------------------------------------
// BlendFilter (mindustry/maps/filters/BlendFilter.java)
// ---------------------------------------------------------------------------

/** BlendFilter.java — blend a block/floor into tiles near `block`. */
export class BlendFilter extends GenerateFilter {
  radius = 2;
  block: Block = Blocks.sand;
  floor: Block = Blocks.sandWater;
  ignore: Block = airBlock();

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', radius: 'number', block: 'block', floor: 'block', ignore: 'block' };
  }

  /** Java isBuffered() (L26-29) — true. */
  override apply(tiles: Tiles, input: GenerateInput): void {
    applyBuffered(this, tiles, input, (in2) => this.applyTile(in2));
  }

  /** Java BlendFilter.apply(GenerateInput) (L32-59). */
  override applyTile(in2: GenerateInput): void {
    const floor = this.floor;
    if (in2.floor === this.block || this.block.isAir() || in2.floor === this.ignore ||
      (!isFloor(floor) && (in2.block === this.block || in2.block === this.ignore))) return;

    const rad = Math.trunc(this.radius);
    let found = false;

    outer:
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        if (x * x + y * y > rad * rad) continue;
        const tile = in2.tile(in2.x + x, in2.y + y);

        if (tile.floor === this.block || tile.block === this.block || tile.overlay === this.block) {
          found = true;
          break outer;
        }
      }
    }

    if (found) {
      if (!isFloor(floor)) {
        in2.block = floor;
      } else {
        in2.floor = floor;
      }
    }
  }
}

/** Java Block.isFloor() — `instanceof Floor`; the port marks floors via the blocks-def class. */
function isFloor(block: Block): boolean {
  return block instanceof FloorBlock;
}

// ---------------------------------------------------------------------------
// DistortFilter (mindustry/maps/filters/DistortFilter.java)
// ---------------------------------------------------------------------------

/** DistortFilter.java — sample tiles from a noise-offset position. */
export class DistortFilter extends GenerateFilter {
  scl = 40;
  mag = 5;

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', scl: 'number', mag: 'number' };
  }

  /** Java field alias: "scale" → scl (FilterOption SliderOption "scale"). */
  override fieldAlias(key: string): string {
    return key === 'scale' ? 'scl' : key;
  }

  /** Java isBuffered() (L22-25) — true. */
  override apply(tiles: Tiles, input: GenerateInput): void {
    applyBuffered(this, tiles, input, (in2) => this.applyTile(in2));
  }

  /** Java DistortFilter.apply(GenerateInput) (L27-34). */
  override applyTile(in2: GenerateInput): void {
    // Java: in.tile(in.x + noise(in, scl, mag) - mag / 2f, ...)
    const n0 = Simplex.noise2d(this.seed, 1, 0, 1 / this.scl, in2.x + 10, in2.y + 10) * this.mag;
    // Java: noise(1, in, scl, mag) — seedOffset 1 variant (GenerateFilter L108-110)
    const n1 = Simplex.noise2d(1 + this.seed, 1, 0, 1 / this.scl, in2.x + 10, in2.y + 10) * this.mag;
    const tile = in2.tile(in2.x + n0 - this.mag / 2, in2.y + n1 - this.mag / 2);

    in2.floor = tile.floor;
    if (!tile.block.synthetic() && !in2.block.synthetic()) in2.block = tile.block;
    in2.overlay = tile.overlay;
  }
}

// ---------------------------------------------------------------------------
// MedianFilter (mindustry/maps/filters/MedianFilter.java)
// ---------------------------------------------------------------------------

/** MedianFilter.java — percentile smoothing of floor/block. */
export class MedianFilter extends GenerateFilter {
  radius = 2;
  percentile = 0.5;

  // Java static IntSeqs (L13) — module-local, cleared per tile.
  private static blocks: number[] = [];
  private static floors: number[] = [];

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', radius: 'number', percentile: 'number' };
  }

  /** Java isBuffered() (L27-30) — true. */
  override apply(tiles: Tiles, input: GenerateInput): void {
    applyBuffered(this, tiles, input, (in2) => this.applyTile(in2));
  }

  /** Java MedianFilter.apply(GenerateInput) (L32-56). */
  override applyTile(in2: GenerateInput): void {
    const rad = Math.trunc(this.radius);
    const blocks = MedianFilter.blocks;
    const floors = MedianFilter.floors;
    blocks.length = 0;
    floors.length = 0;
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        if (Mathf.dst2(x, y) > rad * rad) continue;

        const tile = in2.tile(in2.x + x, in2.y + y);
        blocks.push(tile.block.id);
        floors.push(tile.floor.id);
      }
    }

    floors.sort((a, b) => a - b);
    blocks.sort((a, b) => a - b);

    const floor = floors[Math.min(Math.trunc(floors.length * this.percentile), floors.length - 1)];
    const block = blocks[Math.min(Math.trunc(blocks.length * this.percentile), blocks.length - 1)];

    in2.floor = content.get<Block>(ContentType.block, floor);
    const blockB = content.get<Block>(ContentType.block, block);
    if (!blockB.synthetic() && !in2.block.synthetic()) in2.block = blockB;
  }
}

// ---------------------------------------------------------------------------
// OreMedianFilter (mindustry/maps/filters/OreMedianFilter.java)
// ---------------------------------------------------------------------------

/** OreMedianFilter.java — 2x2 de-speckling + percentile ore smoothing. */
export class OreMedianFilter extends GenerateFilter {
  radius = 2;
  percentile = 0.5;

  private static blocks: number[] = [];

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', radius: 'number', percentile: 'number' };
  }

  /** Java isBuffered() (L29-32) — true. */
  override apply(tiles: Tiles, input: GenerateInput): void {
    applyBuffered(this, tiles, input, (in2) => this.applyTile(in2));
  }

  /** Java OreMedianFilter.apply(GenerateInput) (L34-66). */
  override applyTile(in2: GenerateInput): void {
    const air = airBlock();
    if (in2.overlay === Blocks.spawn) return;

    const cx = Math.trunc(in2.x / 2) * 2;
    const cy = Math.trunc(in2.y / 2) * 2;
    if (in2.overlay !== air) {
      // the 2x2 cell must be uniformly this overlay and free of static blocks
      if (!(in2.tile(cx + 1, cy).overlay === in2.overlay && in2.tile(cx, cy).overlay === in2.overlay &&
          in2.tile(cx + 1, cy + 1).overlay === in2.overlay && in2.tile(cx, cy + 1).overlay === in2.overlay &&
          !in2.tile(cx + 1, cy).block.isStatic() && !in2.tile(cx, cy).block.isStatic() &&
          !in2.tile(cx + 1, cy + 1).block.isStatic() && !in2.tile(cx, cy + 1).block.isStatic())) {
        in2.overlay = air;
      }
    }

    const rad = Math.trunc(this.radius);

    const blocks = OreMedianFilter.blocks;
    blocks.length = 0;
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        if (Mathf.dst2(x, y) > rad * rad) continue;

        const tile = in2.tile(in2.x + x, in2.y + y);
        if (tile.overlay !== Blocks.spawn) {
          blocks.push(tile.overlay.id);
        }
      }
    }

    blocks.sort((a, b) => a - b);

    const index = Math.min(Math.trunc(blocks.length * this.percentile), blocks.length - 1);
    const overlay = blocks[index];

    in2.overlay = content.get<Block>(ContentType.block, overlay);
  }
}

// ---------------------------------------------------------------------------
// RandomItemFilter (mindustry/maps/filters/RandomItemFilter.java)
// ---------------------------------------------------------------------------

/** RandomItemFilter.java — random ItemStack drops into non-core storages. */
export class RandomItemFilter extends GenerateFilter {
  drops: ItemStack[] = [];
  chance = 0.3;

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    // 'itemstacks' needs reader support (cross-task note in the header)
    return { seed: 'int', chance: 'number', drops: 'number' as 'int' } as Record<string, 'number' | 'int' | 'bool' | 'block'>;
  }

  /** Java isPost() (L32-34) — true. */
  override apply(tiles: Tiles, input: GenerateInput): void {
    for (const tile of tiles) {
      if (tile.block instanceof StorageBlock && !(tile.block instanceof CoreBlockDef)) {
        for (const stack of this.drops) {
          // Java: Mathf.chance(chance) (Mathf.java L240-242)
          if (this.chance >= 1 || Math.random() < this.chance) {
            // Java: Mathf.random(stack.amount) — [0, amount) float; then min vs itemCapacity
            const amount = Math.min(Math.random() * stack.amount, tile.block.itemCapacity);
            if (tile.build != null && tile.build.items != null) {
              tile.build.items.add(stack.item, Math.trunc(amount));
            }
          }
        }
      }
    }
  }

  /** Per-tile hook unused (full-tileset override). */
  override applyTile(_in2: GenerateInput): void {}
}

// ---------------------------------------------------------------------------
// SpawnPathFilter (mindustry/maps/filters/SpawnPathFilter.java)
// ---------------------------------------------------------------------------

/** SpawnPathFilter.java — stamp a wall corridor from every core to every spawn. */
export class SpawnPathFilter extends GenerateFilter {
  radius = 3;
  block: Block = airBlock();

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', radius: 'int', block: 'block' };
  }

  /** Java field alias: "wall" → block (FilterOption BlockOption "wall"). */
  override fieldAlias(key: string): string {
    return key === 'wall' ? 'block' : key;
  }

  /** Java SpawnPathFilter.apply(Tiles, GenerateInput) (L41-67) — isPost. */
  override apply(tiles: Tiles, _input: GenerateInput): void {
    const cores: Tile[] = [];
    const spawns: Tile[] = [];

    for (const tile of tiles) {
      if (tile.overlay === Blocks.spawn) {
        spawns.push(tile);
      }
      if (tile.block instanceof CoreBlockDef && tile.team() !== state.rules.waveTeam) {
        cores.push(tile);
      }
    }

    for (const core of cores) {
      for (const spawn of spawns) {
        // Java: Astar.pathfind(core.x, core.y, spawn.x, spawn.y, t -> t.solid() ? 100 : 1, Astar.manhattan, tile -> !tile.floor().isDeep())
        const pathTiles = pathfind(core.x, core.y, spawn.x, spawn.y,
          { cost: (t) => (t.solid() ? 100 : 1) }, manhattan,
          (t) => !isDeep(t));
        for (const tile of pathTiles) {
          for (let x = -this.radius; x <= this.radius; x++) {
            for (let y = -this.radius; y <= this.radius; y++) {
              const wx = tile.x + x, wy = tile.y + y;
              if (wx >= 0 && wy >= 0 && wx < world.width() && wy < world.height() && Mathf.within(x, y, this.radius)) {
                const other = tiles.getn(wx, wy);
                if (!other.synthetic()) {
                  other.setBlock(this.block);
                }
              }
            }
          }
        }
      }
    }
  }

  override applyTile(_in2: GenerateInput): void {}
}

/** Floor.isDeep() — drownTime > 0 (Floor.java L327-329; generators.ts L107). */
function isDeep(tile: Tile): boolean {
  return (tile.floor as FloorBlock).drownTime > 0;
}

// ---------------------------------------------------------------------------
// TerrainFilter (mindustry/maps/filters/TerrainFilter.java)
// ---------------------------------------------------------------------------

/** TerrainFilter.java — noise + center-circle falloff terrain. */
export class TerrainFilter extends GenerateFilter {
  scl = 40;
  threshold = 0.9;
  octaves = 3;
  falloff = 0.5;
  magnitude = 1;
  circleScl = 2.1;
  tilt = 0;
  floor: Block = airBlock();
  block: Block = Blocks.stoneWall;

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return {
      seed: 'int', scl: 'number', threshold: 'number', octaves: 'number', falloff: 'number',
      magnitude: 'number', circleScl: 'number', tilt: 'number', floor: 'block', block: 'block',
    };
  }

  /** Java field aliases (SliderOption names): scale→scl, mag→magnitude, circle-scale→circleScl, wall→block. */
  override fieldAlias(key: string): string {
    if (key === 'scale') return 'scl';
    if (key === 'mag') return 'magnitude';
    if (key === 'circle-scale') return 'circleScl';
    if (key === 'wall') return 'block';
    return key;
  }

  /** Java TerrainFilter.apply(GenerateInput) (L38-49). */
  override applyTile(in2: GenerateInput): void {
    const noise = this.noise(in2.x, in2.y + in2.x * this.tilt, this.scl, this.magnitude, this.octaves, this.falloff) +
      Mathf.dst(in2.x / in2.width, in2.y / in2.height, 0.5, 0.5) * this.circleScl;

    if (!this.floor.isAir()) { // != Blocks.air
      in2.floor = this.floor;
    }

    if (noise >= this.threshold) {
      in2.block = this.block;
    }
  }
}

// ---------------------------------------------------------------------------
// LogicFilter (mindustry/maps/filters/LogicFilter.java)
// ---------------------------------------------------------------------------

/** Java LogicFilter.maxInstructionsExecution (L14). */
export const maxInstructionsExecution = 500 * 500 * 25;

/** LogicFilter.java — run a privileged logic script over the map. */
export class LogicFilter extends GenerateFilter {
  code: string | null = null;
  loop = false;

  override fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    // 'string' needs reader support for `code` (cross-task note in header)
    return { seed: 'int', loop: 'bool', code: 'number' as 'int' } as Record<string, 'number' | 'int' | 'bool' | 'block'>;
  }

  /** Java LogicFilter.apply(Tiles, GenerateInput) (L37-45) — isPost. */
  override apply(_tiles: Tiles, _input: GenerateInput): void {
    // this updates map width/height global variables (Java logicVars.update())
    tickLogicEnv();

    LExecutor.runLogicScript(this.code, maxInstructionsExecution, this.loop);
  }

  override applyTile(_in2: GenerateInput): void {}
}
