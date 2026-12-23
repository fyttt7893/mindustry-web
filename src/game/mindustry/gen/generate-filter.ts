/**
 * generate-filter.ts — GenerateFilter + GenerateInput, extracted from
 * gen/generators.ts (W19-C1 / R11).
 *
 * WHY A SEPARATE FILE (1:1 + architecture): in Java this IS its own source
 * file — mindustry/maps/filters/GenerateFilter.java (base class + the
 * GenerateInput inner class + the TileProvider interface). The port had
 * bundled it into gen/generators.ts; W19-C1 extracts it so the 8 filter
 * classes in gen/filters-extra.ts can `extends GenerateFilter` from a leaf
 * module instead of from generators.ts. That breaks the
 * filters-extra → generators import back-edge (generators now imports
 * filters-extra for the FILTER_REGISTRY wiring), which previously made any
 * wiring a TDZ crash: with the base class in generators, `class BlendFilter
 * extends GenerateFilter` evaluated while generators was mid-evaluation
 * (circular host → filters-extra → generators → … → host) throws
 * ReferenceError. This module dereferences NOTHING at module scope (only
 * class/function declarations; airBlock()/Blocks.* run at instance time), so
 * it is cycle-safe under any evaluation order.
 *
 * Also moved here (same reason — filters-extra's base-class dependency
 * closure): GenRand (the bit-exact arc Rand port generators.ts uses),
 * randomSeedFloatBig (Mathf.randomSeed(long)) and hasSurface (Floor
 * .hasSurface), which GenerateFilter.apply/chanceAt reference.
 *
 * generators.ts re-exports GenerateFilter/GenerateInput so every existing
 * importer (world/world, io/mapio, ui/dialogs*, game/waves, filters-extra)
 * keeps working unchanged.
 */
import { Mathf } from '@/game/arc/util/math';
import { Simplex, Ridged } from '@/game/arc/util/noise';
import { airBlock } from '@/game/mindustry/world/tile';
import { OreBlock, FloorBlock } from '@/game/mindustry/content/blocks-def';
import type { Tiles, Tile } from '@/game/mindustry/world/tile';
import type { Block } from '@/game/mindustry/world/block';

// ---------------------------------------------------------------------------
// GenRand (arc.math.Rand) — moved from generators.ts (W19-C1)
// ---------------------------------------------------------------------------

/**
 * arc.math.Rand — bit-exact xorshift128+ port for the generator streams
 * (Rand.java). WHY LOCAL (W10-F5): the two shared "arc-exact" Rand copies
 * (entities/effects.ts ArcRand, graphics/layer.ts ArcRand) are missing the
 * `s1 ^= s1 << 23` shift-XOR step of xorshift128+ (they do `s1 = s1 << 23`),
 * so their streams are NOT arc's — disproven with a Java cross-check against
 * arc/math/Rand.java (see the W10-F5 report; one-line fixes for the shared
 * copies go to the orchestrator). Verified bit-exact for every generator
 * draw kind: setSeed, nextLong, nextLong(n) rejection, nextFloat, nextDouble.
 */
export class GenRand {
  private seed0 = 0n;
  private seed1 = 0n;

  /** Rand.murmurHash3 (Rand.java L53-61) — unsigned >>> shifts, 64-bit wrap. */
  private static murmurHash3(x: bigint): bigint {
    let h = BigInt.asIntN(64, x);
    h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
    h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xff51afd7ed558ccdn));
    h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
    h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xc4ceb9fe1a85ec53n));
    h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
    return h;
  }

  /** Rand.setSeed (Rand.java L180-184): murmur(seed or Long.MIN), then again. */
  setSeed(seed: bigint): void {
    const s0 = GenRand.murmurHash3(seed === 0n ? 0x8000000000000000n : seed);
    this.seed0 = s0;
    this.seed1 = GenRand.murmurHash3(s0);
  }

  /** Rand.nextLong (Rand.java L69-75) — the xorshift128+ step. */
  nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = BigInt.asIntN(64, s1 ^ BigInt.asIntN(64, s1 << 23n)); // s1 ^= s1 << 23
    const next = BigInt.asIntN(64,
      s1 ^ s0 ^ (BigInt.asUintN(64, s1) >> 17n) ^ (BigInt.asUintN(64, s0) >> 26n));
    this.seed1 = next;
    return BigInt.asIntN(64, next + s0);
  }

  /** Rand.nextLong(n) (Rand.java L115-122) — the rejection rule; nextInt(n) delegates here. */
  nextIntBound(n: number): number {
    const bn = BigInt(n);
    for (;;) {
      const bits = BigInt.asUintN(64, this.nextLong()) >> 1n; // >>> 1
      const value = bits % bn;
      if (BigInt.asIntN(64, bits - value + (bn - 1n)) >= 0n) return Number(value);
    }
  }

  /** Rand.nextFloat (Rand.java L142-144): (nextLong() >>> 40) * NORM_FLOAT. */
  nextFloat(): number {
    // 2^-24 as `2 ** -24`: `1 / (1 << 24)` would work too (24 < 32), but see
    // the nextDouble note below for why exponent form is used consistently.
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * 2 ** -24;
  }

  /** Rand.nextDouble (Rand.java L131-133): (nextLong() >>> 11) * NORM_DOUBLE. */
  nextDouble(): number {
    // NORM_DOUBLE = 2^-53. NOT `1 / (1 << 53)`: JS `<<` truncates to 32 bits,
    // so `1 << 53` is 2^21 (the trap logic/logic.ts ArcRand fell into).
    return Number(BigInt.asUintN(64, this.nextLong()) >> 11n) * 2 ** -53;
  }

  /** Rand.random(float max) (Rand.java L194-196): nextFloat() * max. */
  random(max: number): number;
  /** Rand.random(float min, float max) (Rand.java L203-205). */
  random(min: number, max: number): number;
  random(minOrMax: number, max?: number): number {
    if (max === undefined) return this.nextFloat() * minOrMax;
    return minOrMax + (max - minOrMax) * this.nextFloat();
  }
}

// ---------------------------------------------------------------------------
// Floor helpers (moved from generators.ts; Floor.java)
// ---------------------------------------------------------------------------

/** Floor.hasSurface() — !isLiquid && !solid (Floor.java L324-326). */
export function hasSurface(floor: Block): boolean {
  const f = floor as Block & { isLiquid?: boolean };
  return f.isLiquid !== true && !floor.solid;
}

// ---------------------------------------------------------------------------
// GenerateFilter (mindustry/maps/filters/GenerateFilter.java)
// ---------------------------------------------------------------------------

/**
 * Lazily-created seeded rand for chanceAt (self-contained — no shared state).
 */
let filterSeedRand: GenRand | null = null;

/**
 * Mathf.randomSeed(long) (arc Mathf.java L311-314): `seedr.setSeed(seed *
 * 99999); return seedr.nextFloat();` — the 64-bit-seed variant used by
 * GenerateFilter.chance (its input is a Pack.longInt). Java's `seedr` is a
 * single static Rand re-seeded per call, so a module-local instance is
 * equivalent.
 */
function randomSeedFloatBig(seed: bigint): number {
  (filterSeedRand ??= new GenRand()).setSeed(BigInt.asIntN(64, seed * 99999n));
  return filterSeedRand.nextFloat();
}

/** Tile provider for filter queries (GenerateFilter.GenerateInput.TileProvider). */
export type TileProvider = (x: number, y: number) => Tile;

/** genfilters JSON field value types (arc Json readFields; see readFilterObject). */
export type FilterFieldType = 'number' | 'int' | 'bool' | 'block' | 'string' | 'itemstacks';

/** GenerateFilter.GenerateInput (one instance per application). */
export class GenerateInput {
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  floor: Block = airBlock();
  block: Block = airBlock();
  overlay: Block = airBlock();
  packedData = 0n;
  private buffer: TileProvider | null = null;

  begin(width: number, height: number, buffer: TileProvider): void {
    this.buffer = buffer;
    this.width = width;
    this.height = height;
  }

  set(tile: Tile): void {
    this.setRaw(tile.x, tile.y, tile.block, tile.floor, tile.overlay, tile.getPackedData());
  }

  setRaw(x: number, y: number, block: Block, floor: Block, overlay: Block, packedData: bigint): void {
    this.floor = floor;
    this.block = block;
    this.overlay = overlay;
    this.x = x;
    this.y = y;
    this.packedData = packedData;
  }

  tile(x: number, y: number): Tile {
    return this.buffer!(Mathf.clamp(Math.trunc(x), 0, this.width - 1), Mathf.clamp(Math.trunc(y), 0, this.height - 1));
  }
}

/**
 * GenerateFilter — base class (GenerateFilter.java).
 * The apply(Tiles, GenerateInput) wrapper writes each tile's mutated
 * floor/block/overlay + packed data back; subclasses override applyTile (the
 * Java `apply(GenerateInput)` per-tile hook) or the whole apply (CoreSpawn /
 * EnemySpawn operate on the full tile set).
 */
export abstract class GenerateFilter {
  seed = 0;

  /** GenerateFilter.apply(Tiles, GenerateInput) — unbuffered branch (Java L49-63). */
  apply(tiles: Tiles, input: GenerateInput): void {
    for (const tile of tiles) {
      input.set(tile);
      this.applyTile(input);

      // Java: if(input.floor instanceof Floor floor) — filters only ever assign
      // floor blocks here, so the instanceof is always true in practice.
      tile.setFloor(input.floor);
      tile.setOverlay(
        !hasSurface(input.floor) && input.overlay instanceof OreBlock && (input.overlay as FloorBlock).needsSurface
          ? airBlock()
          : input.overlay,
      );

      if (!tile.synthetic() && !input.block.synthetic()) {
        tile.setBlock(input.block);
      }
      tile.setPackedData(input.packedData);
    }
  }

  /** Java apply(GenerateInput) — the per-tile hook. */
  applyTile(_input: GenerateInput): void {}

  /** set the seed to a random number (Java randomize). */
  randomize(): void {
    this.seed = Math.floor(Math.random() * 999999999);
  }

  // -- utility generation functions (Java L106-134; +10 offsets because noise
  //    has similar values at 0,0) ------------------------------------------

  protected noiseTile(input: GenerateInput, scl: number, mag: number): number {
    return Simplex.noise2d(this.seed, 1, 0, 1 / scl, input.x + 10, input.y + 10) * mag;
  }

  protected noiseTileOct(input: GenerateInput, scl: number, mag: number, octaves: number, persistence: number): number {
    return Simplex.noise2d(this.seed, octaves, persistence, 1 / scl, input.x + 10, input.y + 10) * mag;
  }

  protected noise(x: number, y: number, scl: number, mag: number, octaves: number, persistence: number): number {
    return Simplex.noise2d(this.seed, octaves, persistence, 1 / scl, x + 10, y + 10) * mag;
  }

  protected rnoise(x: number, y: number, scl: number, mag: number): number {
    return Ridged.noise2d(this.seed + 1, Math.trunc(x), Math.trunc(y), 1 / scl) * mag;
  }

  protected rnoiseOct(x: number, y: number, octaves: number, scl: number, falloff: number, mag: number): number {
    return Ridged.noise2d(this.seed + 1, Math.trunc(x), Math.trunc(y), octaves, falloff, 1 / scl) * mag;
  }

  /**
   * Java chance(x, y) = Mathf.randomSeed(Pack.longInt(x, y + seed))
   * (GenerateFilter.java L132-134). Pack.longInt packs two 32-bit halves into
   * a long (Pack.java L35-37): `(((long)x) << 32) | (y & 0xffffffffL)` — NOT
   * Point2.pack's 16-bit halves. Renamed from `chance` to `chanceAt`:
   * ScatterFilter has a `chance` FIELD (the JSON option "chance",
   * ScatterFilter.java L10) and a TS class field would shadow this method
   * ("this.chance is not a function"); Java allows the field/method name
   * collision, JavaScript does not.
   */
  protected chanceAt(x: number, y: number): number {
    const packed = BigInt.asIntN(64,
      (BigInt(x | 0) << 32n) | BigInt.asUintN(32, BigInt((y + this.seed) | 0)));
    return randomSeedFloatBig(packed);
  }

  // -- JSON field IO (arc Json readFields against this class) ---------------

  /** field name → value type for genfilters JSON reading. */
  fieldSpec(): Record<string, FilterFieldType> {
    return { seed: 'int' };
  }

  /** JSON key aliases (arc Json field names vs option names). */
  fieldAlias(key: string): string {
    return key;
  }
}
