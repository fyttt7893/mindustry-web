/**
 * Procedural world generation — faithful port of the mindustry planet
 * generators:
 *
 *   mindustry/maps/generators/BasicGenerator.java    (pass/erase/brush/median/
 *     cells/distort/tech/blend/decoration/inverseFloodFill/trimDark helpers)
 *   mindustry/maps/generators/PlanetGenerator.java   (genTile initial fill +
 *     noise() through the sector rect projection)
 *   mindustry/maps/planet/SerpuloPlanetGenerator.java (13x13 floor palette,
 *     rooms, rivers, shoreline, ore selection, spawn/core placement, rules)
 *   mindustry/maps/planet/ErekirPlanetGenerator.java  (erekir palette,
 *     arkycite/slag passes, steam vents, crystal props)
 *
 * The Java generators project the planet sector being played onto 2D via
 * SectorRect.project (a tangent-plane rect on the planet sphere). This port
 * synthesizes a deterministic "sector patch" — a random point on the unit
 * sphere from the seed with tangent `top`/`right` basis vectors of the same
 * radius Java derives from the sector size — so every 3D noise call
 * (rawHeight / rawTemp / ridges) carries over verbatim. Generation is fully
 * deterministic for a given seed (seeded arc Rand — the bit-exact xorshift128+
 * GenRand in this file, verified against arc/math/Rand.java on a JVM — plus
 * the stateless arc Simplex/Ridged ports).
 *
 * Rand draw order matches Java exactly (W10-F5): the generator stream is arc
 * Rand (PlanetGenerator.generate L188 `rand.setSeed(sec.id + seedOffset +
 * baseSeed)`); Room.join draws the nscl float (SerpuloPlanetGenerator L257)
 * before the stroke; Erekir draws minVents before vent pass 1 (L308); the
 * wave layout gets a FRESH rand (L741 `new Rand(sector.id)`), not the
 * consumed generator stream.
 *
 * DEVIATIONS (documented; carried over from the previous revision):
 * - No A* pathfinding between rooms (BasicGenerator.pathfind → mindustry.ai.
 *   Astar): rooms are connected with brushed straight segments through a
 *   randomized midpoint (Java's randomized-midpoint logic IS ported); the
 *   Erekir core→enemy corridor is routed around the rim (Java's A* heuristic
 *   prefers the rim: cost = maxd - dst/10).
 * - Liquids along carved paths are dried to a passable floor (reverse of Java
 *   joinLiquid) because the port's ground units cannot cross liquids.
 * - No BaseGenerator ruins / enemy bases: generated worlds are survival-style;
 *   Erekir keeps its `spawn` overlay + generated waves instead of Java's
 *   attack-mode rules (state.rules.waves = false there).
 * - The Serpulo `dec` map drops the two Floor-as-Block entries
 *   (taintedWater→water, darksandTaintedWater→darksandWater): the port's
 *   renderer cannot draw floor blocks as prop blocks.
 * - Schematics.placeLaunchLoadout is simplified to placing the core block
 *   (the launch loadout schematics are single-core).
 */
import { Rand, Mathf } from '@/game/arc/util/math';
import { Simplex, Ridged } from '@/game/arc/util/noise';
import { Log } from '@/game/arc/util/struct';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state, SpawnGroup, Env, defaultEnv, GameRules } from '@/game/mindustry/core/state';
import { Events, SaveLoadEvent } from '@/game/mindustry/core/events';
import { world } from '@/game/mindustry/world/world';
import { Tiles, Tile, Geometry, airBlock } from '@/game/mindustry/world/tile';
import { Blocks } from '@/game/mindustry/content/blocks';
import { FloorBlock, OverlayFloorBlock, OreBlock, SteamVentBlock, TallBlockDef } from '@/game/mindustry/content/blocks-def';
import { BlockFlag } from '@/game/mindustry/world/block';
import { mapFallback, modContentNameMap } from '@/game/mindustry/io/saveio';
import type { Block } from '@/game/mindustry/world/block';
import { generateSpawns, setGeneratedSpawns } from '@/game/mindustry/game/waves';
import { Liquids } from '@/game/mindustry/content/liquids';

export interface GenOptions {
  width?: number;
  height?: number;
  seed?: number;
  planet?: 'serpulo' | 'erekir';
  /** Campaign sector identity (W18-A10 — Java PlanetGenerator.generate
   *  L183-206): id seeds the rand stream (sec.id + seedOffset + baseSeed)
   *  and the fresh wave rand; difficulty = sector.threat; the rect is the
   *  REAL SectorRect basis (Java Sector.makeRect) instead of a synthesized
   *  patch. (Replaces the old vestigial `sector?: string` — never read.) */
  sector?: {
    id: number;
    difficulty: number;
    center: Vec3;
    top: Vec3;
    right: Vec3;
  };
}

/** Generated-world info (for reports/tests). */
export interface GenResult {
  width: number;
  height: number;
  seed: number;
  planet: 'serpulo' | 'erekir';
  /** core center tile. */
  spawnX: number;
  spawnY: number;
  /** enemy spawn overlay positions (tile coords). */
  enemySpawns: { x: number; y: number }[];
  /** SerpuloPlanetGenerator L417: waters/total >= 0.19. */
  naval: boolean;
}

let lastResult: GenResult | null = null;

/** Result of the last generateWorld call (null before the first run). */
export function lastGenResult(): GenResult | null {
  return lastResult;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function blockByName(name: string): Block | null {
  return content.getByName<Block>(ContentType.block, name);
}

/** Floor.hasSurface() — !isLiquid && !solid (Floor.java L324-326). */
function hasSurface(floor: Block): boolean {
  const f = floor as Block & { isLiquid?: boolean };
  return f.isLiquid !== true && !floor.solid;
}

/** Floor.isDeep() — drownTime > 0 (Floor.java L327-329). */
function isDeep(floor: Block): boolean {
  return (floor as FloorBlock).drownTime > 0;
}

function isLiquid(floor: Block): boolean {
  return (floor as Block & { isLiquid?: boolean }).isLiquid === true;
}

function isVentFloor(floor: Block): boolean {
  // Java: floor.attributes.get(Attribute.steam) != 0 — only SteamVent floors
  // carry the steam attribute.
  return floor instanceof SteamVentBlock;
}

/**
 * Floor.wall resolution (Java Floor.init L181-187): the explicitly assigned
 * wall, else content.block(name + "-wall"), else the darksand→dune special
 * case, else AIR. (The port's blocks.ts assigns walls exactly where Java's
 * Blocks.java does; the name lookup covers Floor.init's generic fallback.)
 */
function wallOf(floor: Block): Block {
  const byField = (floor as FloorBlock).wall;
  if (byField != null && !byField.isAir()) return byField;

  const direct = blockByName(`${floor.name}-wall`);
  if (direct !== null) return direct;

  const duneCase = blockByName(`${floor.name.replace('darksand', 'dune')}-wall`);
  if (duneCase !== null) return duneCase;

  return Blocks.air; // Java: if(wall == null) wall = Blocks.air
}

/** decoration of a floor (boulders etc.), null → keep air. */
function decorationOf(floor: Block): Block | null {
  const deco = (floor as FloorBlock).decoration;
  return deco != null && !deco.isAir() ? deco : null;
}

/** Minimal 3D vector (arc Vec3 stand-in for the sector projection). */
interface Vec3 {
  x: number;
  y: number;
  z: number;
}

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
class GenRand {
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

function dst3(a: Vec3, x: number, y: number, z: number): number {
  const dx = a.x - x, dy = a.y - y, dz = a.z - z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Synthesized SectorRect (Java Sector.java L255-302): a center on the unit
 * sphere plus tangent `right`/`top` basis vectors of the given radius.
 * project(x, y) uses normalized [0,1] map coordinates (SectorRect L297-302).
 */
class SectorPatch {
  constructor(
    readonly center: Vec3,
    private readonly top: Vec3,
    private readonly right: Vec3,
  ) {}

  /** Deterministic patch from a seed (planet radius = 1, Planets.java L123). */
  static fromSeed(seed: number, radius: number): SectorPatch {
    // port-synthesized stream (no Java counterpart) — arc Rand for uniformity
    // with the generator stream (see class docs).
    const prand = new GenRand();
    prand.setSeed(BigInt(seed) + 0x5f3759dfn);
    // random point on the unit sphere (rejection on degenerate length)
    let cx = 0, cy = 0, cz = 0, len = 0;
    for (let i = 0; i < 8 && len < 1e-4; i++) {
      cx = prand.nextFloat() * 2 - 1;
      cy = prand.nextFloat() * 2 - 1;
      cz = prand.nextFloat() * 2 - 1;
      len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    }
    cx /= len; cy /= len; cz /= len;
    const center: Vec3 = { x: cx, y: cy, z: cz };

    // tangent basis: up × center (fallback near the poles), then center × right
    const ux = 0, uy = 1, uz = 0;
    let rx = uy * cz - uz * cy, ry = uz * cx - ux * cz, rz = ux * cy - uy * cx;
    let rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
    if (rl < 1e-4) { rx = 1; ry = 0; rz = 0; rl = 1; }
    rx = (rx / rl) * radius; ry = (ry / rl) * radius; rz = (rz / rl) * radius;
    const tx = (cy * rz - cz * ry), ty = (cz * rx - cx * rz), tz = (cx * ry - cy * rx);
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;

    return new SectorPatch(center, { x: (tx / tl) * radius, y: (ty / tl) * radius, z: (tz / tl) * radius }, { x: rx, y: ry, z: rz });
  }

  /** SectorRect.project — both coordinates in [0, 1] (L297-302). */
  project(x: number, y: number): Vec3 {
    const nx = (x - 0.5) * 2, ny = (y - 0.5) * 2;
    return {
      x: this.center.x + this.right.x * nx + this.top.x * ny,
      y: this.center.y + this.right.y * nx + this.top.y * ny,
      z: this.center.z + this.right.z * nx + this.top.z * ny,
    };
  }
}

// ---------------------------------------------------------------------------
// the generator (BasicGenerator + PlanetGenerator + per-planet generate())
// ---------------------------------------------------------------------------

interface Room {
  x: number;
  y: number;
  radius: number;
  /** Java Room.connected ObjectSet (one-directional, generate() L245-326). */
  connected: Set<Room>;
}

/**
 * BasicGenerator.pass floor/block/ore mutation state (Java protected fields
 * `floor`, `block`, `ore` written back after the callback, L331-341).
 */
interface PassState {
  floor: Block;
  block: Block;
  ore: Block;
}

type PassFunc = (x: number, y: number, s: PassState) => void;

class Generator {
  readonly width: number;
  readonly height: number;
  readonly tiles: Tiles;
  /** arc.math.Rand (xorshift128+) — BasicGenerator.rand / PlanetGenerator L188. */
  readonly rand: GenRand;
  readonly planet: 'serpulo' | 'erekir';
  /** PlanetGenerator.seed = params.seedOffset + baseSeed (L184). */
  readonly seed: number;
  private readonly patch: SectorPatch;
  private readonly ps: PassState;

  constructor(tiles: Tiles, planet: 'serpulo' | 'erekir', seed: number, rand: GenRand, patch?: SectorPatch) {
    this.tiles = tiles;
    this.width = tiles.width;
    this.height = tiles.height;
    this.planet = planet;
    this.rand = rand;
    this.seed = seed + (planet === 'erekir' ? 2 : 0); // baseSeed: ErekirPlanetGenerator L32
    // rect radius = sectorSize / getSizeScl (PlanetGenerator.getSectorSize
    // L177-180; serpulo scl 3200, erekir 2000*1.07*6/5 L52-54). Campaign
    // launches pass the REAL SectorRect basis (W18-A10); only random maps
    // synthesize the patch from the seed.
    const sizeScl = planet === 'erekir' ? (2000 * 1.07 * 6) / 5 : 3200;
    this.patch = patch ?? SectorPatch.fromSeed(seed, Mathf.clamp(Math.max(tiles.width, tiles.height) / sizeScl, 0.04, 0.3));
    this.ps = { floor: Blocks.air, block: Blocks.air, ore: Blocks.air };
  }

  // -- rand helpers (arc Rand semantics) --------------------------------------

  /**
   * arc Rand.chance (Rand.java L186-188): nextDouble() < chance.
   */
  chance(p: number): boolean {
    return this.rand.nextDouble() < p;
  }

  /** arc Rand.random(int min, int max) (Rand.java L211-214). */
  randInt(min: number, max: number): number {
    if (min >= max) return min;
    return min + this.rand.nextIntBound(max - min + 1);
  }

  /** arc Seq.random(Rand) (Seq.java L1003-1006). */
  randomRoom(rooms: Room[]): Room {
    return rooms[this.randInt(0, rooms.length - 1)]!;
  }

  // -- PlanetGenerator.noise (L167-170) ---------------------------------------

  /**
   * PlanetGenerator.noise: project (x, y) into 3D and sample seeded simplex.
   * The BASE implementation (PlanetGenerator.java L167-170) samples simplex
   * seed 0 over the raw projection — ErekirPlanetGenerator does NOT override
   * it, so every Erekir pass-noise uses seed 0. SerpuloPlanetGenerator
   * overrides it (L236-240): projection scaled by 5, simplex seed `seed`.
   */
  noise(x: number, y: number, octaves: number, falloff: number, scl: number, mag = 1): number {
    const v = this.patch.project(x, y);
    if (this.planet === 'serpulo') {
      return Simplex.noise3d(this.seed, octaves, falloff, 1 / scl, v.x * 5, v.y * 5, v.z * 5) * mag;
    }
    return Simplex.noise3d(0, octaves, falloff, 1 / scl, v.x, v.y, v.z) * mag;
  }

  /** arc Vec2 rotation (CCW, degrees). */
  private static rotate(x: number, y: number, degrees: number): { x: number; y: number } {
    const cos = Mathf.cosDeg(degrees), sin = Mathf.sinDeg(degrees);
    return { x: cos * x - sin * y, y: sin * x + cos * y };
  }

  // -- BasicGenerator passes (L44-490) ----------------------------------------

  /** BasicGenerator.pass (L331-341): per-tile floor/block/ore with writeback. */
  pass(r: PassFunc): void {
    for (const tile of this.tiles) {
      this.ps.floor = tile.floor;
      this.ps.block = tile.block;
      this.ps.ore = tile.overlay;
      r(tile.x, tile.y, this.ps);
      if (this.ps.floor !== tile.floor) tile.setFloor(this.ps.floor);
      if (this.ps.block !== tile.block) tile.setBlock(this.ps.block);
      if (this.ps.ore !== tile.overlay) tile.setOverlay(this.ps.ore);
    }
  }

  /** BasicGenerator.median (L44-78). */
  median(radius: number, percentile = 0.5, targetFloor: Block | null = null): void {
    const w = this.width;
    const blocks = new Int16Array(w * this.height);
    const floors = new Int16Array(w * this.height);
    const ints1: number[] = [];
    const ints2: number[] = [];

    this.tiles.each((x, y) => {
      if (targetFloor !== null && this.tiles.getn(x, y).floor !== targetFloor) return;

      ints1.length = 0;
      ints2.length = 0;
      Geometry.circle(x, y, w, this.height, radius, (cx, cy) => {
        ints1.push(this.tiles.getn(cx, cy).floorID);
        ints2.push(this.tiles.getn(cx, cy).blockID);
      });
      ints1.sort((a, b) => a - b);
      ints2.sort((a, b) => a - b);

      floors[x + y * w] = ints1[Mathf.clamp(Math.trunc(ints1.length * percentile), 0, ints1.length - 1)]!;
      blocks[x + y * w] = ints2[Mathf.clamp(Math.trunc(ints2.length * percentile), 0, ints2.length - 1)]!;
    });

    this.pass((x, y, s) => {
      if (targetFloor !== null && s.floor !== targetFloor) return;
      s.block = content.get<Block>(ContentType.block, blocks[x + y * w]!);
      s.floor = content.get<Block>(ContentType.block, floors[x + y * w]!);
    });
  }

  /** BasicGenerator.distort (L244-261). */
  distort(scl: number, mag: number): void {
    const w = this.width;
    const blocks = new Int16Array(w * this.height);
    const floors = new Int16Array(w * this.height);

    this.tiles.each((x, y) => {
      const idx = y * w + x;
      const cx = x + this.noise(x - 155, y - 200, 1, 1, scl, mag) - mag / 2;
      const cy = y + this.noise(x + 155, y + 155, 1, 1, scl, mag) - mag / 2;
      const other = this.tiles.getn(Mathf.clamp(Math.trunc(cx), 0, w - 1), Mathf.clamp(Math.trunc(cy), 0, this.height - 1));
      blocks[idx] = other.blockID;
      floors[idx] = other.floorID;
    });

    for (let i = 0; i < blocks.length; i++) {
      const tile = this.tiles.geti(i);
      tile.setFloor(content.get<Block>(ContentType.block, floors[i]!));
      tile.setBlock(content.get<Block>(ContentType.block, blocks[i]!));
    }
  }

  /** BasicGenerator.cells (L282-319): cellular automata wall smoothing. */
  cells(iterations: number, birthLimit = 16, deathLimit = 16, cradius = 3): void {
    const w = this.width, h = this.height;
    const write = new Uint8Array(w * h);
    const read = new Uint8Array(w * h);

    this.tiles.each((x, y) => {
      read[y * w + x] = this.tiles.getn(x, y).block.isAir() ? 0 : 1;
    });

    for (let i = 0; i < iterations; i++) {
      this.tiles.each((x, y) => {
        let alive = 0;
        for (let cx = -cradius; cx <= cradius; cx++) {
          for (let cy = -cradius; cy <= cradius; cy++) {
            // Java: skip center and outside the circle (Mathf.within is strict <)
            if ((cx === 0 && cy === 0) || !(cx * cx + cy * cy < cradius * cradius)) continue;
            const wx = x + cx, wy = y + cy;
            if (wx < 0 || wy < 0 || wx >= w || wy >= h || read[wy * w + wx] !== 0) alive++;
          }
        }
        const idx = y * w + x;
        if (read[idx] !== 0) write[idx] = alive >= deathLimit ? 1 : 0;
        else write[idx] = alive > birthLimit ? 1 : 0;
      });
      read.set(write);
    }

    for (const t of this.tiles) {
      t.setBlock(read[t.y * w + t.x] === 0 ? Blocks.air : wallOf(t.floor));
    }
  }

  /** BasicGenerator.erase (L435-445) — within(x, y, rad) is strict <. */
  erase(cx: number, cy: number, rad: number): void {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x, wy = cy + y;
        if (this.tiles.in(wx, wy) && x * x + y * y < rad * rad) {
          this.tiles.getn(wx, wy).setBlock(Blocks.air);
        }
      }
    }
  }

  /**
   * DEVIATION helper: dries liquid floors in a radius so rooms/paths stay
   * ground-passable (reverse of Java joinLiquid's shallow-liquid painting).
   */
  dry(cx: number, cy: number, rad: number, replacement: Block): void {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x, wy = cy + y;
        if (this.tiles.in(wx, wy) && x * x + y * y < rad * rad) {
          const tile = this.tiles.getn(wx, wy);
          if (isLiquid(tile.floor)) tile.setFloor(replacement);
        }
      }
    }
  }

  beachFloor(): Block {
    return this.planet === 'serpulo' ? Blocks.sand : Blocks.regolith;
  }

  /** BasicGenerator.brush (L431-433). */
  brushPath(points: { x: number; y: number }[], rad: number): void {
    for (const p of points) {
      this.erase(p.x, p.y, rad);
      // DEVIATION: dry along carved paths (see class docs)
      this.dry(p.x, p.y, Math.max(1, rad - 1), this.beachFloor());
    }
  }

  /**
   * DEVIATION for BasicGenerator.pathfind (L447-449): a stepped straight line
   * (the port has no Astar port).
   */
  private straightPath(x1: number, y1: number, x2: number, y2: number): { x: number; y: number }[] {
    const pts: { x: number; y: number }[] = [];
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) {
      pts.push({ x: Math.round(x1 + ((x2 - x1) * i) / steps), y: Math.round(y1 + ((y2 - y1) * i) / steps) });
    }
    return pts;
  }

  /** BasicGenerator.tech (L218-242). */
  tech(): void {
    this.techBlocks(Blocks.darkPanel3, Blocks.darkPanel4, Blocks.darkMetal);
  }

  techBlocks(floor1: Block, floor2: Block, wall: Block): void {
    const secSize = 20;
    this.pass((x, y, s) => {
      if (!hasSurface(s.floor)) return;

      const mx = x % secSize, my = y % secSize;
      const sclx = Math.trunc(x / secSize), scly = Math.trunc(y / secSize);
      // Java: noise(sclx, scly, 0.2f, 1f) — 4-arg (scl, mag) overload = 1 octave
      if (this.noise(sclx, scly, 1, 1, 0.2, 1) > 0.63 && this.noise(sclx, scly + 999, 1, 1, 200, 1) > 0.6
        && (mx === 0 || my === 0 || mx === secSize - 1 || my === secSize - 1)) {
        if (this.chance(this.noise(x + 0x231523, y, 1, 1, 40, 1))) {
          s.floor = floor1;
          if (Mathf.dst2(mx, my, secSize / 2, secSize / 2) > (secSize / 2 + 2) * (secSize / 2 + 2)) {
            s.floor = floor2;
          }
        }
        if (s.block.solid && this.chance(0.7)) {
          s.block = wall;
        }
      }
    });
  }

  /** BasicGenerator.blend (L407-429). */
  blend(floor: Block, around: Block, radius: number): void {
    const r2 = radius * radius;
    const cap = Math.ceil(radius);
    const max = this.width * this.height;

    for (let i = 0; i < max; i++) {
      const tile = this.tiles.geti(i);
      if (tile.floor === floor || tile.block === floor) {
        for (let cx = -cap; cx <= cap; cx++) {
          for (let cy = -cap; cy <= cap; cy++) {
            if (cx * cx + cy * cy <= r2) {
              const other = this.tiles.get(tile.x + cx, tile.y + cy);
              if (other !== null && other.floor !== floor) {
                other.setFloor(around);
              }
            }
          }
        }
      }
    }
  }

  /** BasicGenerator.decoration (L392-405). */
  decoration(chance: number): void {
    this.pass((x, y, s) => {
      for (let i = 0; i < 4; i++) {
        const near = this.tiles.get(x + Geometry.d4x[i]!, y + Geometry.d4y[i]!);
        if (near !== null && !near.block.isAir()) return;
      }
      if (this.chance(chance) && hasSurface(s.floor) && s.block.isAir()) {
        const deco = decorationOf(s.floor);
        if (deco !== null) s.block = deco;
      }
    });
  }

  /** BasicGenerator.inverseFloodFill (L464-490). */
  inverseFloodFill(start: Tile): void {
    const w = this.width, h = this.height;
    const used = new Uint8Array(w * h);
    const arr: number[] = [start.y * w + start.x];

    while (arr.length > 0) {
      const i = arr.pop()!;
      const x = i % w, y = Math.trunc(i / w);
      used[i] = 1;
      for (let d = 0; d < 4; d++) {
        const nx = x + Geometry.d4x[d]!, ny = y + Geometry.d4y[d]!;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          const ni = ny * w + nx;
          const child = this.tiles.getn(nx, ny);
          if (child.block.isAir() && used[ni] === 0) {
            used[ni] = 1;
            arr.push(ni);
          }
        }
      }
    }

    for (const t of this.tiles) {
      if (used[t.y * w + t.x] === 0 && t.block.isAir()) {
        t.setBlock(wallOf(t.floor));
      }
    }
  }

  /** BasicGenerator.trimDark (L451-462). */
  trimDark(): void {
    for (const tile of this.tiles) {
      let any = world.getDarkness(tile.x, tile.y) > 0;
      for (let i = 0; i < 4 && !any; i++) {
        any = world.getDarkness(tile.x + Geometry.d4x[i]!, tile.y + Geometry.d4y[i]!) > 0;
      }
      if (any) {
        tile.setBlock(wallOf(tile.floor));
      }
    }
  }

  /** BasicGenerator.nearWall (L343-351). */
  nearWall(x: number, y: number): boolean {
    for (const p of Geometry.d8) {
      const other = this.tiles.get(x + p.x, y + p.y);
      if (other !== null && !other.block.isAir()) return true;
    }
    return false;
  }

  /** BasicGenerator.nearAir (L353-361) — d4 only. */
  nearAir(x: number, y: number): boolean {
    for (let i = 0; i < 4; i++) {
      const other = this.tiles.get(x + Geometry.d4x[i]!, y + Geometry.d4y[i]!);
      if (other !== null && other.block.isAir()) return true;
    }
    return false;
  }

  /** BasicGenerator.near (L377-390) — Mathf.within(x, y, rad) is STRICT < (the boundary ring is excluded). */
  near(cx: number, cy: number, rad: number, block: Block): boolean {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x, wy = cy + y;
        if (this.tiles.in(wx, wy) && x * x + y * y < rad * rad) {
          if (this.tiles.getn(wx, wy).block === block) return true;
        }
      }
    }
    return false;
  }

  /** BasicGenerator.removeWall (L363-375) — Mathf.within(x, y, rad) is STRICT <. */
  removeWall(cx: number, cy: number, rad: number, pred: (b: Block) => boolean): void {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x, wy = cy + y;
        if (this.tiles.in(wx, wy) && x * x + y * y < rad * rad) {
          const other = this.tiles.getn(wx, wy);
          if (pred(other.block)) other.setBlock(Blocks.air);
        }
      }
    }
  }

  // -- room connection (SerpuloPlanetGenerator.generate Room class L245-326) --

  /** Room.join (L256-260) — pathfind replaced by a straight line (deviation). */
  private join(x1: number, y1: number, x2: number, y2: number): void {
    // Java draws nscl = rand.random(100f, 140f) * 6f BEFORE the stroke (L257).
    // nscl only feeds the (unported) A* heuristic, but the float draw keeps
    // the rand stream in sync with Java.
    this.rand.random(100, 140);
    const stroke = this.randInt(3, 9);
    this.brushPath(this.straightPath(x1, y1, x2, y2), stroke);
  }

  /** Room.connect (L262-281). */
  private connect(room: Room, to: Room): void {
    if (room === to || room.connected.has(to)) return;
    room.connected.add(to);

    let mx = (to.x + room.x) * 0.5;
    let my = (to.y + room.y) * 0.5;
    this.rand.nextFloat(); // Java: rand.nextFloat() draw (L266)

    // midpoint += setToRandomDirection(rand).scl(midpoint.dst(room)) (L272)
    const theta = this.rand.nextFloat() * Math.PI * 2;
    const dst = Math.hypot(mx - room.x, my - room.y);
    mx += Math.cos(theta) * dst;
    my += Math.sin(theta) * dst;

    // sub center, limit(width/2/sqrt3), add center (L275)
    const cx = mx - this.width / 2, cy = my - this.height / 2;
    const len = Math.hypot(cx, cy);
    const maxLen = this.width / 2 / Math.sqrt(3);
    if (len > maxLen) {
      mx = this.width / 2 + (cx / len) * maxLen;
      my = this.height / 2 + (cy / len) * maxLen;
    }

    const ix = Math.trunc(mx), iy = Math.trunc(my);
    this.join(room.x, room.y, ix, iy);
    this.join(ix, iy, to.x, to.y);
  }

  /**
   * Room.connectLiquid (L311-325) — DEVIATION: Java carves a shallow-liquid
   * river (joinLiquid); the port dries the corridor to a beach floor instead
   * so ground units can path (no naval AI).
   */
  private connectLiquid(room: Room, to: Room): void {
    if (room === to) return;

    let mx = (to.x + room.x) * 0.5;
    let my = (to.y + room.y) * 0.5;
    this.rand.nextFloat(); // Java: rand.nextFloat() draw (L315)
    const theta = this.rand.nextFloat() * Math.PI * 2;
    const dst = Math.hypot(mx - room.x, my - room.y);
    mx += Math.cos(theta) * dst;
    my += Math.sin(theta) * dst;

    const cx = mx - this.width / 2, cy = my - this.height / 2;
    const len = Math.hypot(cx, cy);
    const maxLen = this.width / 2 / Math.sqrt(3);
    if (len > maxLen) {
      mx = this.width / 2 + (cx / len) * maxLen;
      my = this.height / 2 + (cy / len) * maxLen;
    }

    const rad = this.randInt(7, 11); // Java joinLiquid: rand.random(7, 11)
    const avoid = 2 + rad;
    const path = [
      ...this.straightPath(room.x, room.y, Math.trunc(mx), Math.trunc(my)),
      ...this.straightPath(Math.trunc(mx), Math.trunc(my), to.x, to.y),
    ];
    for (const p of path) {
      // don't place the dry corridor near the target room (Java L290-292)
      if (Mathf.dst2(p.x, p.y, to.x, to.y) <= avoid * avoid) continue;
      for (let x = -rad; x <= rad; x++) {
        for (let y = -rad; y <= rad; y++) {
          const wx = p.x + x, wy = p.y + y;
          if (this.tiles.in(wx, wy) && x * x + y * y <= rad * rad) {
            const other = this.tiles.getn(wx, wy);
            other.setBlock(Blocks.air);
            if (x * x + y * y <= (rad - 1) * (rad - 1) && isLiquid(other.floor)) {
              other.setFloor(this.beachFloor());
            }
          }
        }
      }
    }
  }

  // -- SerpuloPlanetGenerator fields (L29-65) ---------------------------------

  /**
   * SerpuloPlanetGenerator.arr — 13 temp rows x 13 height cols (L34-49).
   * LAZY: Blocks.load() runs during boot (launcher contentcreate), AFTER this
   * module's static initializers — a static field would capture the pre-load
   * nulls. Built on first generation instead.
   */
  private static _serpArr: readonly (readonly Block[])[] | null = null;
  private static get SERP_ARR(): readonly (readonly Block[])[] {
    return (Generator._serpArr ??= [
    [Blocks.water, Blocks.darksandWater, Blocks.darksand, Blocks.darksand, Blocks.darksand, Blocks.darksand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.darksandTaintedWater, Blocks.stone, Blocks.stone],
    [Blocks.water, Blocks.darksandWater, Blocks.darksand, Blocks.darksand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.darksandTaintedWater, Blocks.stone, Blocks.stone, Blocks.stone],
    [Blocks.water, Blocks.darksandWater, Blocks.darksand, Blocks.sand, Blocks.salt, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.darksandTaintedWater, Blocks.stone, Blocks.stone, Blocks.stone],
    [Blocks.water, Blocks.sandWater, Blocks.sand, Blocks.salt, Blocks.salt, Blocks.salt, Blocks.sand, Blocks.stone, Blocks.stone, Blocks.stone, Blocks.snow, Blocks.iceSnow, Blocks.ice],
    [Blocks.deepwater, Blocks.water, Blocks.sandWater, Blocks.sand, Blocks.salt, Blocks.sand, Blocks.sand, Blocks.basalt, Blocks.snow, Blocks.snow, Blocks.snow, Blocks.snow, Blocks.ice],
    [Blocks.deepwater, Blocks.water, Blocks.sandWater, Blocks.sand, Blocks.sand, Blocks.sand, Blocks.moss, Blocks.iceSnow, Blocks.snow, Blocks.snow, Blocks.ice, Blocks.snow, Blocks.ice],
    [Blocks.deepwater, Blocks.sandWater, Blocks.sand, Blocks.sand, Blocks.moss, Blocks.moss, Blocks.snow, Blocks.basalt, Blocks.basalt, Blocks.basalt, Blocks.ice, Blocks.snow, Blocks.ice],
    [Blocks.deepTaintedWater, Blocks.darksandTaintedWater, Blocks.darksand, Blocks.darksand, Blocks.basalt, Blocks.moss, Blocks.basalt, Blocks.hotrock, Blocks.basalt, Blocks.ice, Blocks.snow, Blocks.ice, Blocks.ice],
    [Blocks.darksandWater, Blocks.darksand, Blocks.darksand, Blocks.darksand, Blocks.moss, Blocks.sporeMoss, Blocks.snow, Blocks.basalt, Blocks.basalt, Blocks.ice, Blocks.snow, Blocks.ice, Blocks.ice],
    [Blocks.darksandWater, Blocks.darksand, Blocks.darksand, Blocks.sporeMoss, Blocks.ice, Blocks.ice, Blocks.snow, Blocks.snow, Blocks.snow, Blocks.snow, Blocks.ice, Blocks.ice, Blocks.ice],
    [Blocks.deepTaintedWater, Blocks.darksandTaintedWater, Blocks.darksand, Blocks.sporeMoss, Blocks.sporeMoss, Blocks.ice, Blocks.ice, Blocks.snow, Blocks.snow, Blocks.ice, Blocks.ice, Blocks.ice, Blocks.ice],
    [Blocks.taintedWater, Blocks.darksandTaintedWater, Blocks.darksand, Blocks.sporeMoss, Blocks.moss, Blocks.sporeMoss, Blocks.iceSnow, Blocks.snow, Blocks.ice, Blocks.ice, Blocks.ice, Blocks.ice, Blocks.ice],
    [Blocks.darksandWater, Blocks.darksand, Blocks.snow, Blocks.ice, Blocks.iceSnow, Blocks.snow, Blocks.snow, Blocks.snow, Blocks.ice, Blocks.ice, Blocks.ice, Blocks.ice, Blocks.ice],
    ]);
  }

  /**
   * SerpuloPlanetGenerator.dec (L51-56) — DEVIATION: the two Floor-as-Block
   * entries (taintedWater→water, darksandTaintedWater→darksandWater) are
   * dropped (renderer cannot draw floors as props). Lazy (see SERP_ARR).
   */
  private static _serpDec: ReadonlyMap<Block, Block> | null = null;
  private static get SERP_DEC(): ReadonlyMap<Block, Block> {
    return (Generator._serpDec ??= new Map([
      [Blocks.sporeMoss, Blocks.sporeCluster],
      [Blocks.moss, Blocks.sporeCluster],
    ]));
  }

  /** SerpuloPlanetGenerator.tars (L58-61). Lazy (see SERP_ARR). */
  private static _serpTars: ReadonlyMap<Block, Block> | null = null;
  private static get SERP_TARS(): ReadonlyMap<Block, Block> {
    return (Generator._serpTars ??= new Map([
      [Blocks.sporeMoss, Blocks.shale],
      [Blocks.moss, Blocks.shale],
    ]));
  }

  // SerpuloPlanetGenerator constants (L29-32)
  private static readonly SERP_HEIGHT_Y_OFFSET = 42.7;
  private static readonly SERP_SCL = 5;
  private static readonly SERP_WATER_OFFSET = 0.04;
  private static readonly SERP_HEIGHT_SCL = 1.01;

  /** SerpuloPlanetGenerator.rawHeight (L67-69). */
  private serpRawHeight(position: Vec3): number {
    const s = Generator.SERP_SCL;
    return (Math.pow(Simplex.noise3d(this.seed, 7, 0.5, 1 / 3, position.x * s, position.y * s + Generator.SERP_HEIGHT_Y_OFFSET, position.z * s) * Generator.SERP_HEIGHT_SCL, 2.3)
      + Generator.SERP_WATER_OFFSET) / (1 + Generator.SERP_WATER_OFFSET);
  }

  /** SerpuloPlanetGenerator.getBlock (L194-234; visualOnly branch omitted — no sector mesh). */
  private serpGetBlock(position: Vec3): Block {
    const scl = Generator.SERP_SCL;
    const px = position.x * scl, py = position.y * scl, pz = position.z * scl;

    const rad = scl;
    let temp = Mathf.clamp(Math.abs(py * 2) / rad, 0, 1);
    const tnoise = Simplex.noise3d(this.seed, 7, 0.56, 1 / 3, px, py + 999 - 0.1, pz);
    temp = Mathf.lerp(temp, tnoise, 0.5);

    let height = this.serpRawHeight(position);
    height *= 1.2;
    height = Mathf.clamp(height, 0, 1);

    const tar = Simplex.noise3d(this.seed, 4, 0.55, 1 / 2, px, py + 999, pz) * 0.3 + dst3(position, 0, 0, 1) * 0.2;

    const arr = Generator.SERP_ARR;
    const res = arr[Mathf.clamp(Math.trunc(temp * arr.length), 0, arr[0]!.length - 1)]!
      [Mathf.clamp(Math.trunc(height * arr[0]!.length), 0, arr[0]!.length - 1)]!;
    if (tar > 0.5) {
      return Generator.SERP_TARS.get(res) ?? res;
    }
    return res;
  }

  /** SerpuloPlanetGenerator.genTile (L181-190) — initial fill per tile. */
  private serpGenTile(position: Vec3): { floor: Block; block: Block } {
    const floor = this.serpGetBlock(position);
    let block = wallOf(floor);
    if (Ridged.noise3d(this.seed + 1, position.x, position.y, position.z, 2, 22) > 0.31) {
      block = Blocks.air;
    }
    return { floor, block };
  }

  // -- ErekirPlanetGenerator fields (L19-29) ----------------------------------

  /** ErekirPlanetGenerator.terrain (L29). Lazy (see SERP_ARR). */
  private static _erekTerrain: readonly Block[] | null = null;
  private static get EREK_TERRAIN(): readonly Block[] {
    return (Generator._erekTerrain ??= [
      Blocks.regolith, Blocks.regolith, Blocks.regolith, Blocks.regolith,
      Blocks.yellowStone, Blocks.rhyolite, Blocks.rhyolite, Blocks.carbonStone,
    ]);
  }

  // ErekirPlanetGenerator constants (L19-27)
  private static readonly EREK_HEIGHT_SCL = 0.9;
  private static readonly EREK_OCTAVES = 8;
  private static readonly EREK_PERSISTENCE = 0.7;
  private static readonly EREK_ARK_THRESH = 0.28;
  private static readonly EREK_ARK_SCL = 0.83;
  private static readonly EREK_ARK_SEED = 7;
  private static readonly EREK_ARK_OCT = 2;
  private static readonly EREK_LIQ_THRESH = 0.64;
  private static readonly EREK_LIQ_SCL = 87;
  private static readonly EREK_RED_THRESH = 3.1;
  private static readonly EREK_NO_ARK_THRESH = 0.3;
  private static readonly EREK_CRYSTAL_SEED = 8;
  private static readonly EREK_CRYSTAL_OCT = 2;
  private static readonly EREK_CRYSTAL_SCL = 0.9;
  private static readonly EREK_CRYSTAL_MAG = 0.3;
  private static readonly EREK_AIR_THRESH = 0.13;
  private static readonly EREK_AIR_SCL = 14;

  /** ErekirPlanetGenerator.rawHeight (L56-58). */
  private erekRawHeight(position: Vec3): number {
    return Simplex.noise3d(this.seed, Generator.EREK_OCTAVES, Generator.EREK_PERSISTENCE, 1 / Generator.EREK_HEIGHT_SCL,
      10 + position.x, 10 + position.y, 10 + position.z);
  }

  /** ErekirPlanetGenerator.rawTemp (L60-62). */
  private erekRawTemp(position: Vec3): number {
    return dst3(position, 0, 0, 1) * 2.2
      - Simplex.noise3d(this.seed, 8, 0.54, 1.4, 10 + position.x, 10 + position.y, 10 + position.z) * 2.9;
  }

  /** ErekirPlanetGenerator.getBlock (L64-101). */
  private erekGetBlock(position: Vec3): Block {
    const px = position.x, py = position.y, pz = position.z;

    const ice = this.erekRawTemp(position);
    let height = this.erekRawHeight(position);
    height *= 1.2;
    height = Mathf.clamp(height, 0, 1);

    const terrain = Generator.EREK_TERRAIN;
    let result = terrain[Mathf.clamp(Math.trunc(height * terrain.length), 0, terrain.length - 1)]!;

    if (ice < 0.3 + Math.abs(Ridged.noise3d(this.seed + Generator.EREK_CRYSTAL_SEED, px + 4, py + 8, pz + 1, Generator.EREK_CRYSTAL_OCT, Generator.EREK_CRYSTAL_SCL)) * Generator.EREK_CRYSTAL_MAG) {
      return Blocks.crystallineStone;
    }

    if (ice < 0.6) {
      if (result === Blocks.rhyolite || result === Blocks.yellowStone || result === Blocks.regolith) {
        return Blocks.carbonStone;
      }
    }

    if (ice < Generator.EREK_RED_THRESH - Generator.EREK_NO_ARK_THRESH
      && Ridged.noise3d(this.seed + Generator.EREK_ARK_SEED, px + 2, py + 8, pz + 1, Generator.EREK_ARK_OCT, Generator.EREK_ARK_SCL) > Generator.EREK_ARK_THRESH) {
      result = Blocks.beryllicStone;
    }

    if (ice > Generator.EREK_RED_THRESH) {
      result = Blocks.redStone;
    } else if (ice > Generator.EREK_RED_THRESH - 0.4) {
      result = Blocks.regolith;
    }

    return result;
  }

  /** ErekirPlanetGenerator.genTile (L103-121). */
  private erekGenTile(position: Vec3): { floor: Block; block: Block } {
    let floor = this.erekGetBlock(position);

    if (floor === Blocks.rhyolite && this.chance(0.01)) {
      floor = Blocks.rhyoliteCrater;
    }

    let block = wallOf(floor);
    if (Ridged.noise3d(this.seed + 1, position.x, position.y, position.z, 2, Generator.EREK_AIR_SCL) > Generator.EREK_AIR_THRESH) {
      block = Blocks.air;
    }

    if (Ridged.noise3d(this.seed + 2, position.x, position.y + 4, position.z, 3, 6) > 0.6) {
      floor = Blocks.carbonStone;
    }

    return { floor, block };
  }

  // -- main entry (PlanetGenerator.generate L182-202 + per-planet generate) ---

  generate(difficulty: number): { spawn: Room; enemies: Room[]; naval: boolean } {
    // PlanetGenerator.generate L190-199: initial tile fill from genTile over
    // the projected sector patch
    const w = this.width, h = this.height;
    this.tiles.each((x, y) => {
      const position = this.patch.project(x / w, y / h);
      const gen = this.planet === 'serpulo' ? this.serpGenTile(position) : this.erekGenTile(position);
      this.tiles.set(x, y, new Tile(x, y, gen.floor, Blocks.air, gen.block));
    });

    return this.planet === 'serpulo' ? this.generateSerpulo(difficulty) : this.generateErekir();
  }

  /** SerpuloPlanetGenerator.generate() (L243-742). */
  private generateSerpulo(difficulty: number): { spawn: Room; enemies: Room[]; naval: boolean } {
    const w = this.width, h = this.height;

    // L328-329
    this.cells(4);
    this.distort(10, 12);

    // L331-343: random rooms
    const constraint = 1.3;
    const radius = w / 2 / Math.sqrt(3);
    const roomCount = this.randInt(2, 5);
    const roomseq: Room[] = [];

    for (let i = 0; i < roomCount; i++) {
      const ang = this.rand.random(360);
      const len = this.rand.random(radius / constraint);
      const rx = w / 2 + Mathf.cosDeg(ang) * len;
      const ry = h / 2 + Mathf.sinDeg(ang) * len;
      const maxrad = radius - len;
      const rrad = Math.min(this.rand.random(9, maxrad / 2), 30);
      roomseq.push({ x: Math.trunc(rx), y: Math.trunc(ry), radius: Math.trunc(rrad), connected: new Set() });
    }

    // L345-383: player spawn in a corner-ish position + enemy spawns
    let spawn: Room | null = null;
    const enemies: Room[] = [];
    const enemySpawns = this.randInt(1, Math.max(Math.trunc(difficulty * 4), 1));
    const offset = this.rand.nextIntBound(360);
    const angleStep = 5;
    const waterCheckRad = 5;
    const length = w / 2.55 - this.randInt(13, 23);

    for (let i = 0; i < 360; i += angleStep) {
      const angle = offset + i;
      const cx = Math.trunc(w / 2 + Mathf.cosDeg(angle) * length);
      const cy = Math.trunc(h / 2 + Mathf.sinDeg(angle) * length);

      let waterTiles = 0;
      for (let rx = -waterCheckRad; rx <= waterCheckRad; rx++) {
        for (let ry = -waterCheckRad; ry <= waterCheckRad; ry++) {
          const tile = this.tiles.get(cx + rx, cy + ry);
          // Java L364: `tile.floor().liquidDrop != null` — at this stage every
          // liquid floor in the palette drops water (rivers/tar come later),
          // so the water test is equivalent (R4-audited).
          if (tile === null || (tile.floor as FloorBlock).liquidDrop === Liquids.water) {
            waterTiles++;
          }
        }
      }

      if (waterTiles <= 4 || i + angleStep >= 360) {
        const room: Room = { x: cx, y: cy, radius: this.randInt(8, 15), connected: new Set() };
        roomseq.push(room);
        spawn = room;

        for (let j = 0; j < enemySpawns; j++) {
          const enemyOffset = this.rand.nextFloat() * 120 - 60; // rand.range(60f)
          const rot = Generator.rotate(cx - w / 2, cy - h / 2, 180 + enemyOffset);
          const ex = Mathf.clamp(Math.trunc(rot.x + w / 2), 3, w - 4);
          const ey = Mathf.clamp(Math.trunc(rot.y + h / 2), 3, h - 4);
          const espawn: Room = { x: ex, y: ey, radius: this.randInt(8, 16), connected: new Set() };
          roomseq.push(espawn);
          enemies.push(espawn);
        }

        break;
      }
    }

    if (spawn === null) {
      // defensive fallback (Java loop always terminates via the last-angle check)
      spawn = { x: Math.trunc(w / 2), y: Math.trunc(h / 2), radius: 10, connected: new Set() };
      roomseq.push(spawn);
    }
    const fspawn = spawn;

    // L385-388: clear radius around each room
    for (const room of roomseq) {
      this.erase(room.x, room.y, room.radius);
      // DEVIATION: dry rooms so ground units can enter them
      this.dry(room.x, room.y, room.radius, this.beachFloor());
    }

    // L390-394: randomly connect rooms together
    const connections = this.randInt(Math.max(roomCount - 1, 1), roomCount + 3);
    for (let i = 0; i < connections; i++) {
      this.connect(this.randomRoom(roomseq), this.randomRoom(roomseq));
    }

    // L396-398: spawn connects to every room
    for (const room of roomseq) {
      this.connect(fspawn, room);
    }

    // L402
    this.cells(1);

    // L404-417: naval check — fraction of open tiles covered by water
    const tlen = w * h;
    let total = 0, waters = 0;
    for (let i = 0; i < tlen; i++) {
      const tile = this.tiles.geti(i);
      if (tile.block.isAir()) {
        total++;
        // Java L411: tile.floor().liquidDrop == Liquids.water
        if ((tile.floor as FloorBlock).liquidDrop === Liquids.water) {
          waters++;
        }
      }
    }
    const naval = total > 0 && waters / total >= 0.19;

    // L419-424: water pathway if the map is flooded (DEVIATION: dried corridor)
    if (naval) {
      for (const room of enemies) {
        this.connectLiquid(room, fspawn);
      }
    }

    // L426
    this.distort(10, 6);

    // L428-450: rivers
    this.pass((x, y, s) => {
      if (s.block.solid) return;

      const v = this.patch.project(x, y);
      const rr = Simplex.noise2d(this.seed, 2, 0.6, 1 / 7, x, y) * 0.1;
      const value = Ridged.noise3d(2, v.x, v.y, v.z, 1, 1 / 55) + rr;
      const rrscl = rr * 44 - 2;

      if (value > 0.17 && !(Mathf.dst2(x, y, fspawn.x, fspawn.y) < (12 + rrscl) * (12 + rrscl))) {
        const deep = value > 0.17 + 0.1 && !(Mathf.dst2(x, y, fspawn.x, fspawn.y) < (15 + rrscl) * (15 + rrscl));
        const spore = s.floor !== Blocks.sand && s.floor !== Blocks.salt;
        // do not place rivers on ice, they're frozen; ignore pre-existing liquids
        if (!(s.floor === Blocks.ice || s.floor === Blocks.iceSnow || s.floor === Blocks.snow || isLiquid(s.floor))) {
          s.floor = spore
            ? (deep ? Blocks.taintedWater : Blocks.darksandTaintedWater)
            : (deep ? Blocks.water
              : (s.floor === Blocks.sand || s.floor === Blocks.salt ? Blocks.sandWater : Blocks.darksandWater));
        }
      }
    });

    // L452-474: shoreline setup
    this.pass((x, y, s) => {
      const deepRadius = 3;

      if (isLiquid(s.floor) && (s.floor as FloorBlock).shallow) {
        let clear = true;
        for (let cx = -deepRadius; cx <= deepRadius && clear; cx++) {
          for (let cy = -deepRadius; cy <= deepRadius && clear; cy++) {
            if (cx * cx + cy * cy <= deepRadius * deepRadius) {
              const tile = this.tiles.get(x + cx, y + cy);
              if (tile !== null && (!isLiquid(tile.floor) || !tile.block.isAir())) {
                clear = false;
              }
            }
          }
        }

        if (clear) {
          s.floor = s.floor === Blocks.darksandTaintedWater ? Blocks.taintedWater : Blocks.water;
        }
      }
    });

    // L476-500: deepen water on naval maps
    if (naval) {
      const deepRadius = 2;
      this.pass((x, y, s) => {
        if (isLiquid(s.floor) && !isDeep(s.floor) && !(s.floor as FloorBlock).shallow) {
          let clear = true;
          for (let cx = -deepRadius; cx <= deepRadius && clear; cx++) {
            for (let cy = -deepRadius; cy <= deepRadius && clear; cy++) {
              if (cx * cx + cy * cy <= deepRadius * deepRadius) {
                const tile = this.tiles.get(x + cx, y + cy);
                if (tile !== null && ((tile.floor as FloorBlock).shallow || !isLiquid(tile.floor))) {
                  clear = false;
                }
              }
            }
          }

          if (clear) {
            s.floor = s.floor === Blocks.water ? Blocks.deepwater : Blocks.taintedWater;
          }
        }
      });
    }

    // L502-528: ore selection
    const ores: Block[] = [Blocks.oreCopper, Blocks.oreLead];
    const poles = Math.abs(this.patch.center.y);
    const nmag = 0.5;
    const scl = 1;
    const addscl = 1.3;
    const c = this.patch.center;

    if (Simplex.noise3d(this.seed, 2, 0.5, scl, c.x, c.y, c.z) * nmag + poles > 0.25 * addscl) {
      ores.push(Blocks.oreCoal);
    }
    if (Simplex.noise3d(this.seed, 2, 0.5, scl, c.x + 1, c.y, c.z) * nmag + poles > 0.5 * addscl) {
      ores.push(Blocks.oreTitanium);
    }
    // Java: sector.id != 218 special case (L517) — no sector ids in the port
    if (Simplex.noise3d(this.seed, 2, 0.5, scl, c.x + 2, c.y, c.z) * nmag + poles > 0.7 * addscl) {
      ores.push(Blocks.oreThorium);
    }
    if (this.chance(0.25)) {
      ores.push(Blocks.oreScrap);
    }

    const frequencies: number[] = [];
    for (let i = 0; i < ores.length; i++) {
      frequencies.push(this.rand.random(-0.1, 0.01) - i * 0.01 + poles * 0.04);
    }

    // L530-547: ore pass
    this.pass((x, y, s) => {
      if (!hasSurface(s.floor)) return;

      const offsetX = x - 4, offsetY = y + 23;
      for (let i = ores.length - 1; i >= 0; i--) {
        const entry = ores[i]!;
        const freq = frequencies[i]!;
        if (Math.abs(0.5 - this.noise(offsetX, offsetY + i * 999, 2, 0.7, 40 + i * 2)) > 0.22 + i * 0.01 &&
          Math.abs(0.5 - this.noise(offsetX, offsetY - i * 999, 1, 1, 30 + i * 4)) > 0.37 + freq) {
          s.ore = entry;
          break;
        }
      }

      if (s.ore === Blocks.oreScrap && this.chance(0.33)) {
        s.floor = Blocks.metalFloorDamaged;
      }
    });

    // L549-555
    this.trimDark();
    this.median(2);
    this.inverseFloodFill(this.tiles.getn(fspawn.x, fspawn.y));
    this.tech();

    // L557-631: floor tweaks (moss / tar / hotrock / trees / decoration)
    this.pass((x, y, s) => {
      // random moss
      if (s.floor === Blocks.sporeMoss) {
        if (Math.abs(0.5 - this.noise(x - 90, y, 4, 0.8, 65)) > 0.02) {
          s.floor = Blocks.moss;
        }
      }

      // tar
      if (s.floor === Blocks.darksand) {
        if (Math.abs(0.5 - this.noise(x - 40, y, 2, 0.7, 80)) > 0.25 &&
          Math.abs(0.5 - this.noise(x, y + this.seed * 10, 1, 1, 60)) > 0.41 &&
          !roomseq.some((r) => Mathf.dst2(x, y, r.x, r.y) < 30 * 30)) {
          s.floor = Blocks.tar;
        }
      }

      // hotrock tweaks
      if (s.floor === Blocks.hotrock) {
        if (Math.abs(0.5 - this.noise(x - 90, y, 4, 0.8, 80)) > 0.035) {
          s.floor = Blocks.basalt;
        } else {
          s.ore = Blocks.air;
          let all = true;
          for (let i = 0; i < 4; i++) {
            const other = this.tiles.get(x + Geometry.d4x[i]!, y + Geometry.d4y[i]!);
            if (other === null || (other.floor !== Blocks.hotrock && other.floor !== Blocks.magmarock)) {
              all = false;
            }
          }
          if (all) {
            s.floor = Blocks.magmarock;
          }
        }
      }

      if (this.chance(0.0075)) {
        // random spore trees
        let any = false;
        let all = true;
        for (let i = 0; i < 4; i++) {
          const other = this.tiles.get(x + Geometry.d4x[i]!, y + Geometry.d4y[i]!);
          if (other !== null && other.block.isAir()) {
            any = true;
          } else {
            all = false;
          }
        }
        if (any && ((s.block === Blocks.snowWall || s.block === Blocks.iceWall)
          || (all && s.block.isAir() && s.floor === Blocks.snow && this.chance(0.03)))) {
          s.block = this.chance(0.5) ? Blocks.whiteTree : Blocks.whiteTreeDead;
        }
      }

      // random stuff (dec block, L619-630)
      let decOk = true;
      for (let i = 0; i < 4; i++) {
        const near = this.tiles.get(x + Geometry.d4x[i]!, y + Geometry.d4y[i]!);
        if (near !== null && !near.block.isAir()) {
          decOk = false;
          break;
        }
      }
      if (decOk && this.chance(0.01) && hasSurface(s.floor) && s.block.isAir()) {
        s.block = Generator.SERP_DEC.get(s.floor) ?? decorationOf(s.floor) ?? Blocks.air;
      }
    });

    // L633-710: ruins (BaseGenerator) — SKIPPED (documented deviation)

    // L712-717: remove invalid ores
    for (const tile of this.tiles) {
      if ((tile.overlay as OverlayFloorBlock).needsSurface && !hasSurface(tile.floor)) {
        tile.setOverlay(Blocks.air);
      }
    }

    // L719: Schematics.placeLaunchLoadout(spawn.x, spawn.y) — simplified to
    // the core block (Loadouts.basicShard is a single-core schematic)
    // DEVIATION: dry the landing zone for the player's ground unit
    this.dry(fspawn.x, fspawn.y, 4, this.beachFloor());
    this.tiles.getn(fspawn.x, fspawn.y).setBlock(Blocks.coreShard, state.rules.defaultTeam, 0);

    // L721-723: enemy spawn overlays
    for (const espawn of enemies) {
      this.tiles.getn(espawn.x, espawn.y).setOverlay(Blocks.spawn);
    }

    // L725-731: attack-mode branch skipped (no BaseGenerator enemy bases)
    // L733-741 rules tail is applied by applyGeneratedRules (see below)

    return { spawn: fspawn, enemies, naval };
  }

  /** ErekirPlanetGenerator.generate() (L124-433). */
  private generateErekir(): { spawn: Room; enemies: Room[]; naval: boolean } {
    const w = this.width, h = this.height;

    // L125-147: hot sectors get slag pools (sector center temperature)
    const temp = this.erekRawTemp(this.patch.center);
    if (temp > 0.7) {
      this.pass((x, y, s) => {
        if (s.floor !== Blocks.redIce) {
          const noise = this.noise(x + 782, y, 7, 0.8, 280, 1);
          if (noise > 0.62) {
            if (noise > 0.635) {
              s.floor = Blocks.slag;
            } else {
              s.floor = Blocks.yellowStone;
            }
            s.ore = Blocks.air;
          }

          if (noise > 0.55 && s.floor === Blocks.beryllicStone) {
            s.floor = Blocks.yellowStone;
          }
        }
      });
    }

    // L149
    this.cells(4);

    // L151-156: regolith walls for more dense terrain
    this.pass((x, y, s) => {
      if (s.floor === Blocks.regolith && this.noise(x, y, 3, 0.4, 13, 1) > 0.59) {
        s.block = Blocks.regolithWall;
      }
    });

    // L161-170: spawn + end (antipodal), carved corridor
    const angle = this.rand.random(360);
    const length = w / 2.6;
    const spawnX = Math.trunc(Mathf.cosDeg(angle) * length + w / 2);
    const spawnY = Math.trunc(Mathf.sinDeg(angle) * length + h / 2);
    const endX = Math.trunc(-Mathf.cosDeg(angle) * length + w / 2);
    const endY = Math.trunc(-Mathf.sinDeg(angle) * length + h / 2);

    this.erase(spawnX, spawnY, 15);
    // DEVIATION: Java A* (cost = solid?300 + maxd - dst/10) routes the corridor
    // around the rim; approximated with a two-segment path via a perpendicular
    // rim point.
    {
      const side = (this.rand.nextLong() & 1n) !== 0n ? 1 : -1; // arc Rand.nextBoolean (Rand.java L152-154)
      const rimAngle = angle + 90 * side;
      const rimX = Mathf.clamp(Math.trunc(w / 2 + Mathf.cosDeg(rimAngle) * length), 3, w - 4);
      const rimY = Mathf.clamp(Math.trunc(h / 2 + Mathf.sinDeg(rimAngle) * length), 3, h - 4);
      this.brushPath(this.straightPath(spawnX, spawnY, rimX, rimY), 9);
      this.brushPath(this.straightPath(rimX, rimY, endX, endY), 9);
    }
    this.erase(endX, endY, 15);

    // L172-188: arkycite
    this.pass((x, y, s) => {
      if (s.floor !== Blocks.beryllicStone) return;

      if (Math.abs(this.noise(x, y + 500, 5, 0.6, 40, 1) - 0.5) < 0.09) {
        s.floor = Blocks.arkyicStone;
      }

      if (this.nearWall(x, y)) return;

      const noise = this.noise(x + 300, y - x * 1.6 + 100, 4, 0.8, Generator.EREK_LIQ_SCL, 1);
      if (noise > Generator.EREK_LIQ_THRESH) {
        s.floor = Blocks.arkyciteFloor;
      }
    });

    // L190-204
    this.median(2, 0.6, Blocks.arkyciteFloor);
    this.blend(Blocks.arkyciteFloor, Blocks.arkyicStone, 4);
    this.blend(Blocks.slag, Blocks.yellowStonePlates, 4);

    this.distort(10, 12);
    this.distort(5, 7);

    // does arkycite need smoothing?
    this.median(2, 0.6, Blocks.arkyciteFloor);
    // smooth out slag to prevent random 1-tile patches
    this.median(3, 0.6, Blocks.slag);

    // L206-237: rough rhyolite / spawn plates / walls / dense red stone
    this.pass((x, y, s) => {
      // rough rhyolite
      if (this.noise(x, y + 600 + x, 5, 0.86, 60, 1) < 0.41 && s.floor === Blocks.rhyolite) {
        s.floor = Blocks.roughRhyolite;
      }

      if (s.floor === Blocks.slag
        && Mathf.dst2(x, y, spawnX, spawnY) < Math.pow(30 + this.noise(x, y, 2, 0.8, 9, 15), 2)) {
        s.floor = Blocks.yellowStonePlates;
      }

      if ((s.floor === Blocks.arkyciteFloor || s.floor === Blocks.arkyicStone) && s.block.isStatic()) {
        s.block = Blocks.arkyicWall;
      }

      let max = 0;
      for (const p of Geometry.d8) {
        max = Math.max(max, world.getDarkness(x + p.x, y + p.y));
      }
      if (max > 0) {
        s.block = wallOf(s.floor);
        if (s.block.isAir()) s.block = Blocks.yellowStoneWall;
      }

      if (s.floor === Blocks.yellowStonePlates && this.noise(x + 78 + y, y, 3, 0.8, 6, 1) > 0.44) {
        s.floor = Blocks.yellowStone;
      }

      if (s.floor === Blocks.redStone && this.noise(x + 78 - y, y, 4, 0.73, 19, 1) > 0.63) {
        s.floor = Blocks.denseRedStone;
      }
    });

    // L239
    this.inverseFloodFill(this.tiles.getn(spawnX, spawnY));

    // L242
    this.blend(Blocks.redStoneWall, Blocks.denseRedStone, 4);

    // L244-249: make sure enemies have room + spawn overlay
    this.erase(endX, endY, 6);
    this.tiles.getn(endX, endY).setOverlay(Blocks.spawn);

    // L251-297: ores + crystal props
    this.pass((x, y, s) => {
      if (!s.block.isAir()) {
        if (this.nearAir(x, y)) {
          if (s.block === Blocks.carbonWall && this.noise(x + 78, y, 4, 0.7, 33, 1) > 0.52) {
            s.block = Blocks.graphiticWall;
          } else if (s.block !== Blocks.carbonWall && this.noise(x + 782, y, 4, 0.8, 38, 1) > 0.665) {
            s.ore = Blocks.wallOreBeryllium;
          }
        }
      } else if (!this.nearWall(x, y)) {
        if (this.noise(x + 150, y + x * 2 + 100, 4, 0.8, 55, 1) > 0.76) {
          s.ore = Blocks.oreTungsten;
        }

        if (this.noise(x + 999, y + 600 - x, 4, 0.63, 45, 1) < 0.27 && s.floor === Blocks.crystallineStone) {
          s.ore = Blocks.oreCrystalThorium;
        }
      }

      if (this.noise(x + 999, y + 600 - x, 5, 0.8, 45, 1) < 0.44 && s.floor === Blocks.crystallineStone) {
        s.floor = Blocks.crystalFloor;
      }

      if (s.block.isAir() && (s.floor === Blocks.crystallineStone || s.floor === Blocks.crystalFloor)
        && this.chance(0.09) && this.nearWall(x, y)
        && !this.near(x, y, 4, Blocks.crystalCluster) && !this.near(x, y, 4, Blocks.vibrantCrystalCluster)) {
        s.block = s.floor === Blocks.crystalFloor ? Blocks.vibrantCrystalCluster : Blocks.crystalCluster;
        s.ore = Blocks.air;
      }

      if (s.block === Blocks.arkyicWall && this.chance(0.23) && this.nearAir(x, y) && !this.near(x, y, 3, Blocks.crystalOrbs)) {
        s.block = Blocks.crystalOrbs;
        s.ore = Blocks.air;
      }

      if (s.block === Blocks.regolithWall && this.chance(0.3) && this.nearAir(x, y) && !this.near(x, y, 3, Blocks.crystalBlocks)) {
        s.block = Blocks.crystalBlocks;
        s.ore = Blocks.air;
      }
    });

    // L299-304: remove props near ores, they're too annoying
    this.pass((x, y, s) => {
      if ((s.ore as OreBlock).wallOre || s.block.itemDrop !== null || (s.block.isAir() && !s.ore.isAir())) {
        this.removeWall(x, y, 3, (b) => b instanceof TallBlockDef);
      }
    });

    // L306
    this.trimDark();

    // L308: minVents is drawn BEFORE vent pass 1 (Java L308 precedes the pass-1
    // loop at L311-332) — draw order matters for the shared rand stream.
    const minVents = this.randInt(6, 9);
    let ventCount = 0;

    // L311-332: vents pass 1 — rhyolite fields
    ventLoop1:
    for (const tile of this.tiles) {
      const floor = tile.floor;
      if ((floor === Blocks.rhyolite || floor === Blocks.roughRhyolite) && this.chance(0.002)) {
        const radius = 2;
        for (let x = -radius; x <= radius; x++) {
          for (let y = -radius; y <= radius; y++) {
            const other = this.tiles.get(x + tile.x, y + tile.y);
            if (other === null || (other.floor !== Blocks.rhyolite && other.floor !== Blocks.roughRhyolite) || other.block.solid) {
              continue ventLoop1;
            }
          }
        }

        ventCount++;
        this.placeVent(tile.x, tile.y, Blocks.rhyoliteVent);
      }
    }

    // L334-413: vents pass 2 — bring the count up to minVents (drawn at L308)
    let iterations = 0;
    const maxIterations = 5;

    while (ventCount < minVents && iterations++ < maxIterations) {
      ventLoop2:
      for (const tile of this.tiles) {
        if (this.chance(0.00018 * (1 + iterations)) && !(Mathf.dst2(tile.x, tile.y, spawnX, spawnY) < 25)) {
          // skip crystals, but only when directly on them
          if (tile.floor === Blocks.crystallineStone || tile.floor === Blocks.crystalFloor) {
            continue;
          }

          const radius = 1;
          for (let x = -radius; x <= radius; x++) {
            for (let y = -radius; y <= radius; y++) {
              const other = this.tiles.get(x + tile.x, y + tile.y);
              // skip solids / other vents / arkycite / slag
              if (other === null || other.block.solid || isVentFloor(other.floor) || other.floor === Blocks.slag || other.floor === Blocks.arkyciteFloor) {
                continue ventLoop2;
              }
            }
          }

          // set target material depending on what's encountered (L358-380)
          let floor = Blocks.rhyolite;
          let secondFloor = Blocks.rhyoliteCrater;
          let vent = Blocks.rhyoliteVent;

          let xDir = 1;
          if (tile.floor === Blocks.beryllicStone || tile.floor === Blocks.arkyicStone) {
            floor = secondFloor = Blocks.arkyicStone;
            vent = Blocks.arkyicVent;
          } else if (tile.floor === Blocks.yellowStone || tile.floor === Blocks.yellowStonePlates || tile.floor === Blocks.regolith) {
            floor = Blocks.yellowStone;
            secondFloor = Blocks.yellowStonePlates;
            vent = Blocks.yellowStoneVent;
          } else if (tile.floor === Blocks.redStone || tile.floor === Blocks.denseRedStone) {
            floor = Blocks.denseRedStone;
            secondFloor = Blocks.redStone;
            vent = Blocks.redStoneVent;
            xDir = -1;
          } else if (tile.floor === Blocks.carbonStone) {
            floor = secondFloor = Blocks.carbonStone;
            vent = Blocks.carbonVent;
          }

          ventCount++;
          this.placeVent(tile.x, tile.y, vent);

          // "circle" for blending (L391-409)
          const crad = this.randInt(6, 14);
          const crad2 = crad * crad;
          for (let cx = -crad; cx <= crad; cx++) {
            for (let cy = -crad; cy <= crad; cy++) {
              const rx = cx + tile.x, ry = cy + tile.y;
              // skew circle Y
              const rcy = cy + cx * 0.9;
              if (cx * cx + rcy * rcy <= crad2 - this.noise(rx, ry + rx * 2 * xDir, 2, 0.7, 8, crad2 * 1.1)) {
                const dest = this.tiles.get(rx, ry);
                if (dest !== null && !isVentFloor(dest.floor) && dest.floor !== Blocks.roughRhyolite && dest.floor !== Blocks.arkyciteFloor && dest.floor !== Blocks.slag) {
                  dest.setFloor(this.chance(0.08) ? secondFloor : floor);
                  if (dest.block.isStatic()) {
                    dest.setBlock(wallOf(floor));
                  }
                }
              }
            }
          }
        }
      }
    }

    // L415-419: remove invalid ores
    for (const tile of this.tiles) {
      if ((tile.overlay as OverlayFloorBlock).needsSurface && !hasSurface(tile.floor)) {
        tile.setOverlay(Blocks.air);
      }
    }

    // L421
    this.decoration(0.017);

    // L424-432 rules tail (attack mode deviation: see applyGeneratedRules) —
    // L427-428: remove slag and arkycite around the core, then place loadout
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        const t = this.tiles.get(spawnX + dx, spawnY + dy);
        if (t !== null && (t.floor === Blocks.slag || t.floor === Blocks.arkyciteFloor)) {
          t.setFloor(Blocks.regolith);
        }
      }
    }
    this.tiles.getn(spawnX, spawnY).setBlock(Blocks.coreBastion, state.rules.defaultTeam, 0);

    const enemies: Room[] = [{ x: endX, y: endY, radius: 6, connected: new Set() }];
    return { spawn: { x: spawnX, y: spawnY, radius: 15, connected: new Set() }, enemies, naval: false };
  }

  /**
   * Places a vent floor as the 3x3 neighborhood of (x, y) — Java generator
   * loop `for(var pos : SteamVent.offsets) tiles.get(pos.x + x + 1, pos.y + y
   * + 1).setFloor(vent)` (ErekirPlanetGenerator L327-330; SteamVent.java
   * L28-44 — the offsets are the 3x3 ring shifted by (-1, -1)).
   */
  private placeVent(x: number, y: number, vent: Block): void {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const other = this.tiles.get(x + dx, y + dy);
        if (other !== null) other.setFloor(vent);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// rules application (SerpuloPlanetGenerator.generate tail, L733-741;
// ErekirPlanetGenerator L424-432)
// ---------------------------------------------------------------------------

/**
 * Generates a procedural world and wires serpulo/erekir-flavored rules +
 * wave layout. Async for parity with the sibling `GenerateWorldFn` contract
 * (no awaits are actually needed).
 */
export async function generateWorld(opts: GenOptions = {}): Promise<void> {
  const width = Math.max(16, opts.width ?? 250);
  const height = Math.max(16, opts.height ?? 250);
  const seed = opts.seed ?? Math.floor(Math.random() * 100000);
  const planet = opts.planet ?? 'serpulo';
  const campaign = opts.sector ?? null;

  // Java: PlanetGenerator.generate L188 `rand.setSeed(sec.id + params.
  // seedOffset + baseSeed)` on the arc.math.Rand (xorshift128+) — campaign
  // sectors seed with sector.id (+ baseSeed 2 for erekir; params.seedOffset
  // is 0 for campaign launches, WorldParams.java L6). Random maps use the
  // world seed as the sector-id stand-in. GenRand (this file) is the
  // bit-exact arc/math/Rand.java port (the shared arc/util/math Rand is the
  // java.util.Random LCG, a completely different stream; see GenRand docs).
  const rand = new GenRand();
  rand.setSeed(BigInt(campaign != null ? campaign.id + (planet === 'erekir' ? 2 : 0) : seed));
  // Java difficulty = sector.threat (0..1 by campaign distance); random
  // maps draw a stable early/mid-game threat from the seed.
  const difficulty = campaign != null ? campaign.difficulty : 0.25 + rand.nextFloat() * 0.35;
  // PlanetGenerator.generate L184: this.seed = params.seedOffset + baseSeed
  // (the Generator ctor adds baseSeed itself → pass 0 for campaign runs).
  const genSeed = campaign != null ? 0 : seed;

  // the tile array is (re)created inside; endMapLoad fires WorldLoadEvent,
  // which resets the WaveSpawner spawn list
  let naval = false;
  world.loadGenerator(width, height, (tiles) => {
    const patch = campaign != null
      ? new SectorPatch(campaign.center, campaign.top, campaign.right)
      : undefined;
    const gen = new Generator(tiles, planet, genSeed, rand, patch);
    const result = gen.generate(difficulty);
    naval = result.naval;
    lastResult = {
      width,
      height,
      seed,
      planet,
      spawnX: result.spawn.x,
      spawnY: result.spawn.y,
      enemySpawns: result.enemies.map((e) => ({ x: e.x, y: e.y })),
      naval,
    };
  });

  // Java: Waves.generate(difficulty, new Rand(sector.id), ...) gets a FRESH
  // rand (SerpuloPlanetGenerator L741), not the consumed generator stream.
  // Campaign sectors use sector.id (no baseSeed); random maps use the world
  // seed as the stand-in. generateSpawns (waves.ts) takes the shared Rand
  // class (see W10-F5 report for the waves.ts xorshift follow-up).
  applyGeneratedRules(planet, difficulty, new Rand(BigInt(campaign != null ? campaign.id : seed)), naval);
  // survive startGame's rules replacement (see stashRulesTail)
  stashRulesTail(planet, difficulty);

  return Promise.resolve();
}

/**
 * The generator rules tail (SerpuloPlanetGenerator L730-741 / ErekirPlanet
 * L424-432) — pure field assignments so it can be re-applied to whichever
 * rules object is current when the run actually starts.
 */
function applyRulesTail(rules: GameRules, planet: 'serpulo' | 'erekir', difficulty: number): void {
  rules.planet = planet;
  // DEVIATION for erekir: Java sets waves=false (attack maps with enemy
  // bases from BaseGenerator); the port has no base generation, so generated
  // erekir worlds keep wave spawns at the `spawn` overlay.
  rules.waves = true;
  rules.waveTimer = true;
  // Java: state.rules.env = sector.planet.defaultEnv (SerpuloPlanetGenerator
  // L737 / ErekirPlanetGenerator L424). Serpulo keeps the Planet default
  // (terrestrial|spores|groundOil|groundWater|oxygen); erekir overrides it to
  // scorching|terrestrial (Planets.java L56).
  rules.env = planet === 'serpulo' ? defaultEnv : (Env.scorching | Env.terrestrial);
  rules.enemyCoreBuildRadius = 600; // SerpuloPlanetGenerator L738
  // Java: waveSpacing = lerp(60*65*2, 60*60*1, max(difficulty - 0.4, 0))
  // (SerpuloPlanetGenerator L733-735) — NOT a fixed 2*toMinutes.
  rules.waveSpacing = Mathf.lerp(60 * 65 * 2, 60 * 60, Math.max(difficulty - 0.4, 0));
  rules.dropZoneRadius = 300;
  if (planet === 'serpulo') {
    // Java (no enemy base): winWave = 10 + 5 * max(difficulty*10, 1) (L730)
    rules.winWave = 10 + 5 * Math.max(Math.trunc(difficulty * 10), 1);
  } else {
    rules.placeRangeCheck = true; // ErekirPlanetGenerator L425
    rules.hideSpawns = false; // L432
  }
}

/**
 * Sets serpulo/erekir rules + spawn layout on `state.rules` and stashes the
 * layout for the WaveSpawner (rules objects are replaced by startGame()).
 * `rand` must be a FRESH stream — Java L741 seeds a new one with sector.id;
 * generateWorld passes `new Rand(seed)` (world-seed stand-in).
 */
export function applyGeneratedRules(planet: 'serpulo' | 'erekir', difficulty: number, rand: Rand, naval = false): SpawnGroup[] {
  applyRulesTail(state.rules, planet, difficulty);

  // Java: state.rules.spawns = Waves.generate(difficulty, new Rand(sector.id),
  // attackMode, attackMode && countGroundSpawns() == 0, naval) (L741)
  const layout = generateSpawns(difficulty, rand, false, false, naval);
  state.rules.spawns = layout.slice();
  setGeneratedSpawns(layout);

  return layout;
}

/**
 * startGame() replaces `state.rules` AFTER generation (its contentcreate step
 * builds fresh gamemode rules, then logic.beginRun assigns them). Re-apply the
 * generator tail onto the run's final rules object at beginRun's
 * SaveLoadEvent — the same stash pattern waves.ts uses for spawn layouts
 * (setGeneratedSpawns). The listener is one-shot and only touches generated
 * worlds (state.map.name 'Generated Map', set by startGame for procedural
 * runs; map/save loads keep their own rules).
 */
let tailListener: ((e: SaveLoadEvent) => void) | null = null;

function stashRulesTail(planet: 'serpulo' | 'erekir', difficulty: number): void {
  if (tailListener !== null) Events.remove(SaveLoadEvent, tailListener);
  const listener = (e: SaveLoadEvent): void => {
    if (e.isMap) return; // .msav map loads carry their own rules
    Events.remove(SaveLoadEvent, listener);
    if (tailListener === listener) tailListener = null;
    if (state.map == null || state.map.name !== 'Generated Map') return;
    applyRulesTail(state.rules, planet, difficulty);
  };
  tailListener = listener;
  Events.on(SaveLoadEvent, listener);
}

/** Test/introspection helper: hash every tile id (determinism checks). */
export function tileHash(tiles: Tiles = world.tiles): number {
  let hash = 0;
  for (const tile of tiles) {
    hash = (Math.imul(hash, 31) + tile.floorID) | 0;
    hash = (Math.imul(hash, 31) + tile.overlayID) | 0;
    hash = (Math.imul(hash, 31) + tile.blockID) | 0;
    hash = (Math.imul(hash, 31) + (tile.build === null ? 0 : tile.build.id)) | 0;
  }
  return hash | 0;
}

// ===========================================================================
// map generation filters — port of mindustry.maps.filters.*
// (applied by World.FilterContext after a map file is read; see mapio.ts
//  MapIO.loadMap. Java sources: GenerateFilter.java + the filter classes.)
// ===========================================================================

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
type TileProvider = (x: number, y: number) => Tile;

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
  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int' };
  }

  /** JSON key aliases (arc Json field names vs option names). */
  fieldAlias(key: string): string {
    return key;
  }
}

/** OreFilter.java. */
export class OreFilter extends GenerateFilter {
  scl = 23;
  threshold = 0.81;
  octaves = 2;
  falloff = 0.3;
  tilt = 0;
  ore: Block = Blocks.oreCopper;
  target: Block = airBlock();

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', scl: 'number', threshold: 'number', octaves: 'number', falloff: 'number', tilt: 'number', ore: 'block', target: 'block' };
  }

  applyTile(input: GenerateInput): void {
    const noise = this.noise(input.x, input.y + input.x * this.tilt, this.scl, 1, this.octaves, this.falloff);

    if (noise > this.threshold && input.overlay !== Blocks.spawn
      && (this.target.isAir() || input.floor === this.target || input.overlay === this.target)
      && hasSurface(input.floor)) {
      input.overlay = this.ore;
    }
  }
}

/** ScatterFilter.java. */
export class ScatterFilter extends GenerateFilter {
  chance = 0.013;
  flooronto: Block = airBlock();
  floor: Block = airBlock();
  block: Block = airBlock();

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', chance: 'number', flooronto: 'block', floor: 'block', block: 'block' };
  }

  applyTile(input: GenerateInput): void {
    if (!this.block.isAir() && (input.floor === this.flooronto || this.flooronto.isAir())
      && input.block.isAir() && this.chanceAt(input.x, input.y) <= this.chance) {
      if (!(this.block instanceof OverlayFloorBlock)) {
        input.block = this.block;
      } else {
        input.overlay = this.block;
      }
    }

    if (!this.floor.isAir() && (input.floor === this.flooronto || this.flooronto.isAir())
      && this.chanceAt(input.x, input.y) <= this.chance) {
      input.floor = this.floor;
    }
  }
}

/** NoiseFilter.java. */
export class NoiseFilter extends GenerateFilter {
  scl = 40;
  threshold = 0.5;
  octaves = 3;
  falloff = 0.5;
  tilt = 0;
  floor: Block = Blocks.stone;
  block: Block = Blocks.stoneWall;
  target: Block = airBlock();

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', scl: 'number', threshold: 'number', octaves: 'number', falloff: 'number', tilt: 'number', floor: 'block', block: 'block', target: 'block' };
  }

  /** the "wall" filter option maps to the `block` field (FilterOption L23). */
  fieldAlias(key: string): string {
    return key === 'wall' ? 'block' : key;
  }

  applyTile(input: GenerateInput): void {
    const noise = this.noise(input.x, input.y + input.x * this.tilt, this.scl, 1, this.octaves, this.falloff);

    if (noise > this.threshold && (this.target.isAir() || input.floor === this.target || input.block === this.target)) {
      if (!this.floor.isAir()) input.floor = this.floor;
      if (!this.block.isAir() && !input.block.isAir() && !input.block.synthetic()) input.block = this.block;
    }
  }
}

/** RiverNoiseFilter.java. */
export class RiverNoiseFilter extends GenerateFilter {
  scl = 40;
  threshold = 0;
  threshold2 = 0.1;
  octaves = 1;
  falloff = 0.5;
  floor: Block = Blocks.water;
  floor2: Block = Blocks.deepwater;
  block: Block = Blocks.sandWall;
  target: Block = airBlock();

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', scl: 'number', threshold: 'number', threshold2: 'number', octaves: 'number', falloff: 'number', floor: 'block', floor2: 'block', block: 'block', target: 'block' };
  }

  fieldAlias(key: string): string {
    return key === 'wall' ? 'block' : key;
  }

  applyTile(input: GenerateInput): void {
    const noise = this.rnoiseOct(input.x, input.y, Math.trunc(this.octaves), this.scl, this.falloff, 1);

    if (noise >= this.threshold && (this.target.isAir() || input.floor === this.target || input.block === this.target)) {
      if (!this.floor.isAir()) input.floor = this.floor;

      if (input.block.solid && !this.block.isAir() && !input.block.isAir()) {
        input.block = this.block;
      }

      if (noise >= this.threshold2 && !this.floor2.isAir()) {
        input.floor = this.floor2;
      }
    }
  }
}

/** ClearFilter.java. */
export class ClearFilter extends GenerateFilter {
  target: Block = Blocks.stone;
  replace: Block = airBlock();
  ignore: Block = airBlock();

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', target: 'block', replace: 'block', ignore: 'block' };
  }

  /** the "replacement" filter option is the `replace` field. */
  fieldAlias(key: string): string {
    return key === 'replacement' ? 'replace' : key;
  }

  applyTile(input: GenerateInput): void {
    if (!this.ignore.isAir() && (input.block === this.ignore || input.floor === this.ignore || input.overlay === this.ignore)) return;

    if (input.block === this.target || input.floor === this.target || (this.target instanceof OverlayFloorBlock && input.overlay === this.target)) {
      if (this.replace.isAir()) {
        // special case: when air is the result, replace only the overlay or wall
        if (input.overlay === this.target) {
          input.overlay = airBlock();
        } else {
          input.block = airBlock();
        }
      } else if (this.replace instanceof OverlayFloorBlock) {
        input.overlay = this.replace;
      } else if (this.replace instanceof FloorBlock) {
        input.floor = this.replace;
      } else {
        input.block = this.replace;
      }
    }
  }
}

/** CoreSpawnFilter.java — selects X spawns from the core spawn pool. */
export class CoreSpawnFilter extends GenerateFilter {
  amount = 1;

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', amount: 'int' };
  }

  override apply(tiles: Tiles, _input: GenerateInput): void {
    const spawns: number[] = [];
    for (const tile of tiles) {
      // Java: tile.team() == state.rules.defaultTeam && block() instanceof
      // CoreBlock && isCenter() — core blocks are identified by flag here.
      if (tile.team() === state.rules.defaultTeam && tile.block.flags.has(BlockFlag.core) && tile.isCenter()) {
        spawns.push(tile.pos());
      }
    }

    shuffleArray(spawns);

    const used = Math.min(spawns.length, this.amount);
    for (let i = used; i < spawns.length; i++) {
      const t = tiles.getp(spawns[i]!);
      if (t !== null) t.remove();
    }
  }
}

/** EnemySpawnFilter.java — selects X spawns from the spawn pool. */
export class EnemySpawnFilter extends GenerateFilter {
  amount = 1;

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', amount: 'int' };
  }

  override apply(tiles: Tiles, _input: GenerateInput): void {
    const spawns: number[] = [];
    for (const tile of tiles) {
      if (tile.overlay === Blocks.spawn) {
        spawns.push(tile.pos());
      }
    }

    shuffleArray(spawns);

    const used = Math.min(spawns.length, this.amount);
    for (let i = used; i < spawns.length; i++) {
      const t = tiles.getp(spawns[i]!);
      if (t !== null) t.clearOverlay();
    }
  }
}

/** MirrorFilter.java. */
export class MirrorFilter extends GenerateFilter {
  angle = 45;
  rotate = false;

  fieldSpec(): Record<string, 'number' | 'int' | 'bool' | 'block'> {
    return { seed: 'int', angle: 'int', rotate: 'bool' };
  }

  applyTile(input: GenerateInput): void {
    // v1 = trnsExact(angle - 90, 1), v2 = -v1, both + map center - 0.5
    const ang = this.angle - 90;
    let v1x = Mathf.cosDeg(ang), v1y = Mathf.sinDeg(ang);
    let v2x = -v1x, v2y = -v1y;
    v1x += input.width / 2 - 0.5; v1y += input.height / 2 - 0.5;
    v2x += input.width / 2 - 0.5; v2y += input.height / 2 - 0.5;

    const v3x = input.x, v3y = input.y;

    if (!MirrorFilter.left(v1x, v1y, v2x, v2y, v3x, v3y)) {
      const p = MirrorFilter.mirror(input.width, input.height, v3x, v3y, v1x, v1y, v2x, v2y, this.angle, this.rotate);
      const tile = input.tile(p.x, p.y);
      input.floor = tile.floor;
      if (!tile.synthetic()) {
        input.block = tile.block;
      }
      input.overlay = tile.overlay;
      input.packedData = tile.getPackedData();
    }
  }

  /** Java left(a, b, c). */
  private static left(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
    return (bx - ax) * (cy - ay) > (by - ay) * (cx - ax);
  }

  /** Java mirror(width, height, p, x0, y0, x1, y1). */
  private static mirror(
    width: number, height: number, px: number, py: number,
    x0: number, y0: number, x1: number, y1: number,
    angle: number, rotate: boolean,
  ): { x: number; y: number } {
    if ((width !== height && angle % 90 !== 0) || rotate) {
      // rotational symmetry
      return { x: width - px - 1, y: height - py - 1 };
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const a = (dx * dx - dy * dy) / (dx * dx + dy * dy);
    const b = (2 * dx * dy) / (dx * dx + dy * dy);
    return {
      x: a * (px - x0) + b * (py - y0) + x0,
      y: b * (px - x0) - a * (py - y0) + y0,
    };
  }
}

/** IntSeq.shuffle (arc global random). */
function shuffleArray<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = t;
  }
}

// ---------------------------------------------------------------------------
// genfilters tag parsing (Maps.readFilters + Map.filters)
// ---------------------------------------------------------------------------

/**
 * Filter registry: JsonIO class tag (Strings.camelize of the simple name —
 * Maps.java L352) → constructor, plus the full/old class names that appear in
 * shipped maps' genfilters tags.
 */
const FILTER_REGISTRY: Map<string, new () => GenerateFilter> = (() => {
  const entries: [string, new () => GenerateFilter][] = [
    ['scatter', ScatterFilter],
    ['ore', OreFilter],
    ['noise', NoiseFilter],
    ['riverNoise', RiverNoiseFilter],
    ['clear', ClearFilter],
    ['mirror', MirrorFilter],
    ['coreSpawn', CoreSpawnFilter],
    ['enemySpawn', EnemySpawnFilter],
    ['mindustry.maps.filters.ScatterFilter', ScatterFilter],
    ['mindustry.maps.filters.OreFilter', OreFilter],
    ['mindustry.maps.filters.NoiseFilter', NoiseFilter],
    ['mindustry.maps.filters.RiverNoiseFilter', RiverNoiseFilter],
    ['mindustry.maps.filters.ClearFilter', ClearFilter],
    ['mindustry.maps.filters.MirrorFilter', MirrorFilter],
    ['mindustry.maps.filters.CoreSpawnFilter', CoreSpawnFilter],
    ['mindustry.maps.filters.EnemySpawnFilter', EnemySpawnFilter],
  ];
  return new Map(entries);
})();

/** Java JsonIO Block serializer (JsonIO.java L203-213): name → fallback → air. */
function filterBlock(name: string): Block {
  const direct = content.getByName<Block>(ContentType.block, name);
  if (direct !== null) return direct;
  const fb = mapFallback(name);
  if (fb !== name) {
    const b = content.getByName<Block>(ContentType.block, fb);
    if (b !== null) return b;
  }
  const mod = modContentNameMap.get(name);
  if (mod !== undefined) {
    const b = content.getByName<Block>(ContentType.block, mod);
    if (b !== null) return b;
  }
  return airBlock();
}

type LenientJson = string | number | boolean | null | LenientJson[] | { [key: string]: LenientJson };

/**
 * Parses the genfilters tag format: arc JsonWriter's minimal output — unquoted
 * keys and string values, e.g. `[{class:scatter,chance:0.015,flooronto:stone}]`
 * (JsonIO.read → new JsonReader().parse(str.replace("io.anuke.", ""))).
 */
export function parseLenientJson(text: string): LenientJson {
  let pos = 0;
  const s = text;

  const skipWs = (): void => {
    while (pos < s.length && /\s/.test(s[pos]!)) pos++;
  };

  const parseValue = (): LenientJson => {
    skipWs();
    if (pos >= s.length) throw new Error('unexpected end of genfilters JSON');
    const c = s[pos]!;
    if (c === '{') return parseObject();
    if (c === '[') return parseArray();
    if (c === '"') return parseQuoted();
    return parseBare();
  };

  const parseObject = (): { [key: string]: LenientJson } => {
    pos++; // {
    const out: { [key: string]: LenientJson } = {};
    skipWs();
    if (s[pos] === '}') { pos++; return out; }
    for (;;) {
      skipWs();
      const key = parseKey();
      skipWs();
      if (s[pos] !== ':') throw new Error(`expected ':' at ${pos}`);
      pos++;
      out[key] = parseValue();
      skipWs();
      if (s[pos] === ',') { pos++; continue; }
      if (s[pos] === '}') { pos++; return out; }
      throw new Error(`expected ',' or '}' at ${pos}`);
    }
  };

  const parseArray = (): LenientJson[] => {
    pos++; // [
    const out: LenientJson[] = [];
    skipWs();
    if (s[pos] === ']') { pos++; return out; }
    for (;;) {
      out.push(parseValue());
      skipWs();
      if (s[pos] === ',') { pos++; continue; }
      if (s[pos] === ']') { pos++; return out; }
      throw new Error(`expected ',' or ']' at ${pos}`);
    }
  };

  const parseQuoted = (): string => {
    pos++; // "
    let out = '';
    while (pos < s.length && s[pos] !== '"') {
      out += s[pos] === '\\' ? s[++pos] ?? '' : s[pos]!;
      pos++;
    }
    if (s[pos] !== '"') throw new Error('unterminated string');
    pos++;
    return out;
  };

  const parseKey = (): string => {
    if (s[pos] === '"') return parseQuoted();
    return parseBareToken();
  };

  const parseBare = (): LenientJson => {
    const token = parseBareToken();
    if (token === 'true') return true;
    if (token === 'false') return false;
    if (token === 'null') return null;
    if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(token)) return parseFloat(token);
    return token; // unquoted string (block name etc.)
  };

  const parseBareToken = (): string => {
    const start = pos;
    while (pos < s.length && !'[]{},:'.includes(s[pos]!) && !/\s/.test(s[pos]!)) pos++;
    if (pos === start) throw new Error(`unexpected '${s[pos]}' at ${pos}`);
    return s.slice(start, pos);
  };

  const result = parseValue();
  skipWs();
  if (pos !== s.length) throw new Error(`trailing content at ${pos}`);
  return result;
}

/** Reads one filter object from parsed genfilters JSON (arc Json readFields). */
function readFilterObject(data: { [key: string]: LenientJson }): GenerateFilter {
  const cls = data['class'];
  if (typeof cls !== 'string') throw new Error('genfilters entry missing class');
  const name = cls.replace('io.anuke.', '');
  const ctor = FILTER_REGISTRY.get(name);
  if (ctor === undefined) {
    throw new Error(`unknown filter class "${cls}"`);
  }
  const filter = new ctor();
  const spec = filter.fieldSpec();
  for (const [key, value] of Object.entries(data)) {
    if (key === 'class') continue;
    const field = filter.fieldAlias(key);
    const type = spec[field];
    if (type === undefined) {
      // JsonIO.setIgnoreUnknownElements — tolerated, logged
      Log.warn('genfilters', `filter "${name}": unknown field "${key}" ignored`);
      continue;
    }
    switch (type) {
      case 'number':
        (filter as unknown as Record<string, number>)[field] = typeof value === 'number' ? value : parseFloat(String(value));
        break;
      case 'int':
        (filter as unknown as Record<string, number>)[field] = Math.trunc(typeof value === 'number' ? value : parseFloat(String(value)));
        break;
      case 'bool':
        (filter as unknown as Record<string, boolean>)[field] = value === true || value === 'true';
        break;
      case 'block':
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          throw new Error(`filter "${name}": bad block value for "${field}"`);
        }
        (filter as unknown as Record<string, Block>)[field] = filterBlock(String(value));
        break;
    }
  }
  return filter;
}

/**
 * Maps.readFilters (Maps.java L326-352): parses the genfilters tag; an empty
 * (or unparsable) string yields the DEFAULT filter list — scatter filters for
 * every editor floor with a decoration, then a default ore filter for every
 * ore block with oreDefault (addDefaultOres, Maps.java L354-363). This is
 * what gives ore-less old maps (e.g. Wasteland, build -1, no genfilters tag)
 * their copper/lead/coal/titanium/thorium veins + boulders on load.
 */
export function readFilters(str: string | null | undefined): GenerateFilter[] {
  if (str == null || str.length === 0) {
    const filters: GenerateFilter[] = [];

    for (const block of content.byType(ContentType.block)) {
      const floor = block as FloorBlock;
      if (block instanceof FloorBlock && block.inEditor && floor.decoration != null && !floor.decoration.isAir()) {
        const filter = new ScatterFilter();
        filter.flooronto = block;
        filter.block = floor.decoration;
        filters.push(filter);
      }
    }

    addDefaultOres(filters);

    return filters;
  }

  try {
    const parsed = parseLenientJson(str);
    if (!Array.isArray(parsed)) throw new Error('genfilters is not an array');
    return parsed.map((entry) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        throw new Error('genfilters entry is not an object');
      }
      return readFilterObject(entry);
    });
  } catch (e) {
    Log.err('genfilters', `failed to parse genfilters (${e instanceof Error ? e.message : String(e)}) — using default filters`);
    return readFilters('');
  }
}

/** Maps.addDefaultOres (Maps.java L354-363). */
function addDefaultOres(filters: GenerateFilter[]): void {
  for (const block of content.byType(ContentType.block)) {
    if (block instanceof OverlayFloorBlock && (block as FloorBlock).oreDefault) {
      const filter = new OreFilter();
      filter.threshold = (block as FloorBlock).oreThreshold;
      filter.scl = (block as FloorBlock).oreScale;
      filter.ore = block;
      filters.push(filter);
    }
  }
}

/**
 * Map.filters() (Map.java L120-125): the generation filters this map uses on
 * load. Old maps (build < 83, a build tag present) with no genfilters tag
 * have their ores baked into the map data and get NO filters; everything
 * else parses genfilters (empty → the default ore/decoration list).
 */
export function mapFilters(tags: Map<string, string>): GenerateFilter[] {
  const buildRaw = tags.get('build');
  const build = buildRaw !== undefined && /^\d+$/.test(buildRaw) ? parseInt(buildRaw, 10) : -1;
  const gen = tags.get('genfilters') ?? '';
  if (build !== -1 && build < 83 && gen.length === 0) return [];
  return readFilters(gen);
}

/**
 * World.FilterContext.applyFilters (World.java L647-660): randomize each
 * filter's seed, then apply it over the whole tile set.
 */
export function applyMapFilters(filters: GenerateFilter[]): void {
  if (filters.length === 0) return;
  const input = new GenerateInput();
  for (const filter of filters) {
    filter.randomize();
    input.begin(world.width(), world.height(), (x, y) => world.rawTile(x, y));
    filter.apply(world.tiles, input);
  }
}
