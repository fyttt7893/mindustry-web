/**
 * Procedural world generation — pragmatic port of the mindustry map
 * generators for the web port:
 *
 *   mindustry/maps/generators/BasicGenerator.java   (ore/terrain/erase/pass helpers)
 *   mindustry/maps/generators/SimplexGenerator.java (noise with 1/scl frequency)
 *   mindustry/maps/planet/SerpuloPlanetGenerator.java (rooms, rivers,
 *     ore selection, spawn/core placement, rules + wave layout)
 *   mindustry/maps/planet/ErekirPlanetGenerator.java (erekir palette, minimal)
 *
 * The planet generators project a 3D planet sector onto 2D; this port uses
 * plain 2D Simplex fields (height + temperature + detail) with the same
 * floor palettes, ore distribution rules, room carving and spawn placement
 * flavor. Generation is fully deterministic for a given seed (seeded arc
 * Rand + seeded Simplex; no Math.random).
 *
 * DEVIATIONS (documented):
 * - No A* pathfinding between rooms (BasicGenerator.pathfind): rooms are
 *   connected with brushed straight lines; liquid along paths is dried to
 *   sand/darksand so ground units can path (Java joinLiquid in reverse).
 * - No BaseGenerator ruins/derelict bases (wave keeps `attackMode` maps to
 *   the real map files; generated worlds are survival-style).
 * - Sector-based rules application is skipped; a serpulo-flavored ruleset +
 *   a `Waves.generate` layout are set on state.rules and stashed via
 *   `setGeneratedSpawns` (waves.ts) so the sibling startGame() rules
 *   replacement does not wipe the layout.
 */
import { Rand, Mathf } from '@/game/arc/util/math';
import { Simplex, Ridged } from '@/game/arc/util/noise';
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state, SpawnGroup, Env, defaultEnv } from '@/game/mindustry/core/state';
import { world } from '@/game/mindustry/world/world';
import { Tiles, Tile, Geometry, Point2, airBlock } from '@/game/mindustry/world/tile';
import { Blocks } from '@/game/mindustry/content/blocks';
import { FloorBlock, OverlayFloorBlock, OreBlock } from '@/game/mindustry/content/blocks-def';
import { Vars } from '@/game/mindustry/core/vars';
import { BlockFlag } from '@/game/mindustry/world/block';
import { mapFallback, modContentNameMap } from '@/game/mindustry/io/saveio';
import { randomSeedFloat } from '@/game/mindustry/graphics/layer';
import type { Block } from '@/game/mindustry/world/block';
import { generateSpawns, setGeneratedSpawns } from '@/game/mindustry/game/waves';

export interface GenOptions {
  width?: number;
  height?: number;
  seed?: number;
  sector?: string;
  planet?: 'serpulo' | 'erekir';
}

const tilesize = Vars.tilesize;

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

function mustBlock(name: string): Block {
  const b = blockByName(name);
  if (b === null) throw new Error(`generator: block "${name}" not registered (content not loaded?)`);
  return b;
}

/** Floor.hasSurface() — !isLiquid && !solid (Floor.java L324-326). */
function hasSurface(floor: Block): boolean {
  const f = floor as Block & { isLiquid?: boolean };
  return f.isLiquid !== true && !floor.solid;
}

/** Floor.isDeep() stand-in (deep waters define isDeep()). */
function isDeep(floor: Block): boolean {
  return (floor as { isDeep?: () => boolean }).isDeep?.() === true;
}

function isLiquid(floor: Block): boolean {
  return (floor as { isLiquid?: boolean }).isLiquid === true;
}

/**
 * Floor.wall resolution (Java Floor.init: wall = content.block(name +
 * "-wall"), with the darksand→dune special case).
 */
function wallOf(floor: Block): Block {
  const byField = (floor as { wall?: Block | null }).wall;
  if (byField != null && !byField.isAir()) return byField;

  const direct = blockByName(`${floor.name}-wall`);
  if (direct !== null) return direct;

  const darksandCase = floor.name === 'darksand' ? blockByName('dune-wall') : null;
  if (darksandCase !== null) return darksandCase;

  return Blocks.stoneWall;
}

/** decoration of a floor (boulders etc.), null → air. */
function decorationOf(floor: Block): Block | null {
  const deco = (floor as { decoration?: Block | null }).decoration;
  return deco != null && !deco.isAir() ? deco : null;
}

// ---------------------------------------------------------------------------
// the generator
// ---------------------------------------------------------------------------

interface Room {
  x: number;
  y: number;
  radius: number;
}

class Generator {
  readonly width: number;
  readonly height: number;
  readonly tiles: Tiles;
  readonly rand: Rand;
  readonly simplex: Simplex;
  readonly planet: 'serpulo' | 'erekir';

  constructor(tiles: Tiles, planet: 'serpulo' | 'erekir', seed: number, rand: Rand) {
    this.tiles = tiles;
    this.width = tiles.width;
    this.height = tiles.height;
    this.planet = planet;
    this.rand = rand;
    this.simplex = new Simplex(seed);
  }

  /** SimplexGenerator.noise: multi-octave [0,1] with 1/scl frequency. */
  noise(x: number, y: number, octaves: number, falloff: number, scl: number): number {
    const frequency = scl === 0 ? 1 : 1 / scl;
    return this.simplex.octave2D(octaves, falloff, frequency, x, y);
  }

  chance(p: number): boolean {
    return this.rand.nextFloat() < p;
  }

  // -- passes (BasicGenerator.pass) ------------------------------------------

  pass(r: (x: number, y: number) => void): void {
    this.tiles.each((x, y) => r(x, y));
  }

  erase(cx: number, cy: number, rad: number): void {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x;
        const wy = cy + y;
        if (this.tiles.in(wx, wy) && Mathf.dst2(x, y, 0, 0) <= rad * rad) {
          this.tiles.getn(wx, wy).setBlock(Blocks.air);
        }
      }
    }
  }

  /** dries liquid floors in a radius so a room/path is ground-passable. */
  dry(cx: number, cy: number, rad: number, replacement: Block): void {
    for (let x = -rad; x <= rad; x++) {
      for (let y = -rad; y <= rad; y++) {
        const wx = cx + x;
        const wy = cy + y;
        if (this.tiles.in(wx, wy) && Mathf.dst2(x, y, 0, 0) <= rad * rad) {
          const tile = this.tiles.getn(wx, wy);
          if (isLiquid(tile.floor)) tile.setFloor(replacement);
        }
      }
    }
  }

  /** Carves a straight brushed path between two rooms (BasicGenerator.brush). */
  brushPath(from: Room, to: Room): void {
    const stroke = this.rand.nextIntBound(7) + 3; // rand.random(3, 9)
    let x = from.x;
    let y = from.y;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 0; i <= steps; i++) {
      this.erase(Math.round(x), Math.round(y), stroke);
      this.dry(Math.round(x), Math.round(y), Math.max(1, stroke - 1), this.beachFloor());
      x += sx;
      y += sy;
    }
  }

  // -- palettes ---------------------------------------------------------------

  beachFloor(): Block {
    return this.planet === 'serpulo' ? Blocks.sand : mustBlock('regolith');
  }

  /** Floor selection table (simplified SerpuloPlanetGenerator.arr). */
  floorAt(x: number, y: number, height: number, temp: number): Block {
    if (this.planet === 'erekir') {
      // rows by temperature, columns by height (erekir palette)
      const rows = [
        ['beryllic-stone', 'beryllic-stone', 'beryllic-stone', 'arkyic-stone', 'arkyic-stone', 'red-stone', 'red-stone', 'dense-red-stone'],
        ['beryllic-stone', 'beryllic-stone', 'arkyic-stone', 'arkyic-stone', 'red-stone', 'red-stone', 'dense-red-stone', 'dense-red-stone'],
      ] as const;
      const row = rows[temp > 0.5 ? 1 : 0];
      return mustBlock(row[Mathf.clamp(Math.trunc(height * row.length), 0, row.length - 1)]);
    }

    const rows = [
      ['ice', 'snow', 'snow', 'ice-snow', 'stone', 'stone', 'snow', 'ice'],
      ['shallow-water', 'sand-water', 'sand-floor', 'sand-floor', 'salt', 'sand-floor', 'stone', 'stone'],
      ['shallow-water', 'darksand-water', 'darksand', 'darksand', 'sand-floor', 'sand-floor', 'stone', 'stone'],
      ['deep-water', 'shallow-water', 'sand-water', 'sand-floor', 'sand-floor', 'sand-floor', 'moss', 'stone'],
      ['deep-water', 'shallow-water', 'sand-floor', 'sand-floor', 'darksand', 'darksand', 'basalt', 'stone'],
      ['deep-water', 'shallow-water', 'darksand', 'darksand', 'basalt', 'hotrock', 'basalt', 'stone'],
    ] as const;

    const row = rows[Mathf.clamp(Math.trunc(temp * rows.length), 0, rows.length - 1)];
    const floorName = row[Mathf.clamp(Math.trunc(height * row.length), 0, row.length - 1)];
    const floor = mustBlock(floorName);

    // darksand patches on stone (mid heights, warm) + moss on cold stone
    if (floor === Blocks.stone) {
      const patch = this.noise(x - 40, y, 2, 0.7, 80);
      if (patch > 0.62) {
        if (temp > 0.55) return Blocks.darksand;
        if (temp < 0.3 && this.noise(x - 90, y, 4, 0.8, 65) > 0.6) return Blocks.moss;
      }
    }

    return floor;
  }

  // -- main -------------------------------------------------------------------

  generate(): { spawn: Room; enemies: Room[] } {
    const w = this.width;
    const h = this.height;

    // 1) floors + walls from a distorted height/temperature field
    const waterLevel = 0.32;
    this.pass((x, y) => {
      // distort(10, 12)-style coordinate warp
      const cx = x + this.noise(x - 155, y - 200, 1, 1, 10) * 12 - 6;
      const cy = y + this.noise(x + 155, y + 155, 1, 1, 10) * 12 - 6;

      let height = this.noise(cx, cy, 5, 0.5, w * 0.6) * 0.65
        + this.noise(cx + 999, cy + 999, 3, 0.5, w * 0.2) * 0.35;

      // bias toward land in the center (rooms live there)
      const nx = x / w - 0.5;
      const ny = y / h - 0.5;
      const centerDist = Math.sqrt(nx * nx + ny * ny) * 2; // 0 center → ~1.4 corners
      height = Mathf.clamp(height + (0.5 - centerDist) * 0.25, 0, 1);

      const temp = this.noise(cx + 337, cy - 451, 4, 0.6, w * 0.9);

      let floor: Block;
      if (height < waterLevel - 0.06) {
        // deep water pools
        floor = this.planet === 'erekir' ? mustBlock('arkycite-floor') : (temp > 0.72 ? Blocks.deepTaintedWater : Blocks.deepwater);
      } else if (height < waterLevel) {
        floor = this.planet === 'erekir' ? mustBlock('arkycite-floor') : (temp > 0.72 ? Blocks.darksandTaintedWater : Blocks.water);
      } else {
        floor = this.floorAt(x, y, (height - waterLevel) / (1 - waterLevel), temp);
      }

      // rocky walls on high noise, never on liquids
      let block: Block = Blocks.air;
      if (!isLiquid(floor)) {
        const rocks = this.noise(x, y, 5, 0.5, 22) * 0.8
          + Mathf.dst(x / w, y / h, 0.5, 0.5) * 0.4;

        // border framing (2 tiles) keeps the map enclosed
        const edgeDist = Math.min(x, y, Math.min(w - 1 - x, h - 1 - y));
        const border = edgeDist < 2 ? 1.5 : edgeDist < 4 ? (4 - edgeDist) / 4 * 0.4 : 0;

        if (rocks + border > 0.86) {
          block = wallOf(floor);
        }
      }

      this.tiles.set(x, y, new Tile(x, y, floor, Blocks.air, block));
    });

    // 2) rooms (SerpuloPlanetGenerator.generate room layout, simplified)
    const radius = w / 2 / Math.sqrt(3);
    const rooms: Room[] = [];
    const roomCount = this.rand.nextIntBound(4) + 2; // rand.random(2, 5)
    for (let i = 0; i < roomCount; i++) {
      const ang = this.rand.nextFloat() * 360;
      const len = this.rand.nextFloat() * (radius / 1.3);
      const rx = Math.round(w / 2 + Math.cos((ang * Math.PI) / 180) * len);
      const ry = Math.round(h / 2 + Math.sin((ang * Math.PI) / 180) * len);
      const maxrad = Math.max(radius - len, 8);
      const rrad = Math.min(this.rand.range(9, Math.min(maxrad / 2, 30)), 30);
      rooms.push({ x: rx, y: ry, radius: Math.max(3, Math.trunc(rrad)) });
    }

    // check positions on the map to place the player spawn (corner-ish)
    let spawn: Room | null = null;
    const enemies: Room[] = [];
    const enemySpawnCount = this.rand.nextIntBound(2) + 1; // 1-2
    const offset = this.rand.nextIntBound(360);
    const waterCheckRad = 5;
    const spawnLen = () => w / 2.55 - (this.rand.nextIntBound(11) + 13); // Java: rand.random(13, 23) subtracted from length

    for (let i = 0; i < 360; i += 5) {
      const angle = offset + i;
      const cx = Math.trunc(w / 2 + (Math.cos((angle * Math.PI) / 180) * spawnLen()));
      const cy = Math.trunc(h / 2 + (Math.sin((angle * Math.PI) / 180) * spawnLen()));

      let waterTiles = 0;
      for (let rx = -waterCheckRad; rx <= waterCheckRad; rx++) {
        for (let ry = -waterCheckRad; ry <= waterCheckRad; ry++) {
          const tile = this.tiles.get(cx + rx, cy + ry);
          if (tile === null || isLiquid(tile.floor)) waterTiles++;
        }
      }

      if (waterTiles <= 4 || i + 5 >= 360) {
        const room = { x: cx, y: cy, radius: this.rand.nextIntBound(8) + 8 }; // rand.random(8, 15)
        rooms.push(room);
        spawn = room;

        for (let j = 0; j < enemySpawnCount; j++) {
          const enemyOffset = (this.rand.nextFloat() * 2 - 1) * 60;
          const baseAng = (Math.atan2(cy - h / 2, cx - w / 2) * 180) / Math.PI + 180 + enemyOffset;
          const ex = Math.trunc(w / 2 + (Math.cos((baseAng * Math.PI) / 180) * (w / 2.55)));
          const ey = Math.trunc(h / 2 + (Math.sin((baseAng * Math.PI) / 180) * (h / 2.55)));
          const espawn = { x: Mathf.clamp(ex, 3, w - 4), y: Mathf.clamp(ey, 3, h - 4), radius: this.rand.nextIntBound(9) + 8 };
          rooms.push(espawn);
          enemies.push(espawn);
        }
        break;
      }
    }

    if (spawn === null) {
      // extremely defensive fallback (never reached in practice)
      spawn = { x: Math.trunc(w / 2), y: Math.trunc(h / 2), radius: 10 };
      rooms.push(spawn);
      const espawn = { x: Math.trunc(w / 4), y: Math.trunc(h / 4), radius: 8 };
      rooms.push(espawn);
      enemies.push(espawn);
    }

    // clear radius around each room
    for (const room of rooms) {
      this.erase(room.x, room.y, room.radius);
      this.dry(room.x, room.y, room.radius, this.beachFloor());
    }

    // connect rooms (spawn connects to every room, plus a few random pairs)
    // Java: rand.random(max(rooms - 1, 1), rooms + 3)
    const minConn = Math.max(roomCount - 1, 1);
    const connections = this.rand.nextIntBound(roomCount + 3 - minConn + 1) + minConn;
    for (let i = 0; i < connections; i++) {
      const a = rooms[this.rand.nextIntBound(rooms.length)];
      const b = rooms[this.rand.nextIntBound(rooms.length)];
      if (a !== b) this.brushPath(a, b);
    }
    for (const room of rooms) {
      this.brushPath(spawn, room);
    }

    // 3) median(2)-lite: remove lone wall specks so paths stay walkable
    this.pass((x, y) => {
      const tile = this.tiles.getn(x, y);
      if (tile.block.isAir()) return;
      if (tile.block === wallOf(tile.floor) && !this.surroundedByWalls(x, y)) {
        tile.setBlock(Blocks.air);
      }
    });

    // 4) ores (SerpuloPlanetGenerator ore section)
    this.generateOres(spawn);

    // 5) decorations (boulders / shrubs / spore clusters)
    this.pass((x, y) => {
      const tile = this.tiles.getn(x, y);
      if (!tile.block.isAir()) return;
      if (!hasSurface(tile.floor)) return;
      // no neighbors with blocks (BasicGenerator.decoration rule)
      for (let i = 0; i < 4; i++) {
        const near = tile.nearby(Geometry.d4x[i], Geometry.d4y[i]);
        if (near !== null && !near.block.isAir()) return;
      }
      if (this.chance(0.012)) {
        const deco = decorationOf(tile.floor);
        if (deco !== null) tile.setBlock(deco);
      }
    });

    // 6) core placement (Schematics.placeLaunchLoadout simplified: core only)
    this.dry(spawn.x, spawn.y, spawn.radius + 2, this.beachFloor());
    this.erase(spawn.x, spawn.y, 6);
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        const tile = this.tiles.get(spawn.x + dx, spawn.y + dy);
        if (tile !== null && isLiquid(tile.floor)) tile.setFloor(Blocks.stone);
      }
    }

    const coreBlock = this.planet === 'erekir' ? Blocks.coreBastion : Blocks.coreShard;
    this.tiles.getn(spawn.x, spawn.y).setFloor(Blocks.coreZone);
    this.tiles.getn(spawn.x, spawn.y).setBlock(coreBlock, state.rules.defaultTeam, 0);

    // 7) enemy spawn points (overlay)
    for (const espawn of enemies) {
      this.erase(espawn.x, espawn.y, 3);
      this.dry(espawn.x, espawn.y, 4, this.beachFloor());
      const tile = this.tiles.getn(espawn.x, espawn.y);
      if (tile.block.isAir()) {
        tile.setOverlay(Blocks.spawn);
      } else {
        // find a nearby free tile
        outer:
        for (let r = 1; r <= 4; r++) {
          for (let dx = -r; dx <= r; dx++) {
            for (let dy = -r; dy <= r; dy++) {
              const other = this.tiles.get(espawn.x + dx, espawn.y + dy);
              if (other !== null && other.block.isAir() && !isLiquid(other.floor)) {
                other.setOverlay(Blocks.spawn);
                espawn.x = other.x;
                espawn.y = other.y;
                break outer;
              }
            }
          }
        }
      }
    }

    return { spawn, enemies };
  }

  private surroundedByWalls(x: number, y: number): boolean {
    let walls = 0;
    for (const p of Geometry.d8) {
      const other = this.tiles.get(x + p.x, y + p.y);
      if (other === null || (!other.block.isAir() && other.block.solid)) walls++;
    }
    return walls >= 5;
  }

  /** Ore pass — BasicGenerator.ores + the Serpulo ore list/frequency logic. */
  private generateOres(spawn: Room): void {
    let ores: Block[];
    if (this.planet === 'erekir') {
      ores = [mustBlock('ore-beryllium'), mustBlock('ore-tungsten')];
    } else {
      ores = [Blocks.oreCopper, Blocks.oreLead];

      // poles: how "north/south" the map is (any stable factor works here;
      // Java uses the sector's position on the planet — we use the seed noise)
      const poles = this.noise(spawn.x, spawn.y, 2, 0.5, 60);
      const nmag = 0.5;
      const scl = 1;

      if (this.simplex.octave2D(2, 0.5, scl, spawn.x, spawn.y) * nmag + poles > 0.25 * 1.3) {
        ores.push(Blocks.oreCoal);
      }
      if (this.simplex.octave2D(2, 0.5, scl, spawn.x + 1, spawn.y) * nmag + poles > 0.5 * 1.3) {
        ores.push(Blocks.oreTitanium);
      }
      if (this.simplex.octave2D(2, 0.5, scl, spawn.x + 2, spawn.y) * nmag + poles > 0.7 * 1.3) {
        ores.push(Blocks.oreThorium);
      }
      if (this.chance(0.25)) {
        ores.push(Blocks.oreScrap);
      }
    }

    const frequencies: number[] = [];
    const poles = this.noise(spawn.x, spawn.y, 2, 0.5, 60);
    for (let i = 0; i < ores.length; i++) {
      // Java: rand.random(-0.1f, 0.01f) - i * 0.01f + poles * 0.04f
      frequencies.push(this.rand.range(-0.1, 0.01) - i * 0.01 + poles * 0.04);
    }

    this.pass((x, y) => {
      const tile = this.tiles.getn(x, y);
      if (!hasSurface(tile.floor)) return;

      const offsetX = x - 4;
      const offsetY = y + 23;
      for (let i = ores.length - 1; i >= 0; i--) {
        const entry = ores[i];
        const freq = frequencies[i];
        if (Math.abs(0.5 - this.noise(offsetX, offsetY + i * 999, 2, 0.7, 40 + i * 2)) > 0.22 + i * 0.01 &&
            Math.abs(0.5 - this.noise(offsetX, offsetY - i * 999, 1, 1, 30 + i * 4)) > 0.37 + freq) {
          tile.setOverlay(entry);
          break;
        }
      }
    });

    // rare-ify late ores near the player spawn (depth flavor): clear thorium
    // directly under the core area so the start is copper/lead focused
    const clearRad = 6;
    for (let dx = -clearRad; dx <= clearRad; dx++) {
      for (let dy = -clearRad; dy <= clearRad; dy++) {
        const tile = this.tiles.get(spawn.x + dx, spawn.y + dy);
        if (tile === null) continue;
        const ov = tile.overlay;
        if (ov === Blocks.oreThorium || ov === Blocks.oreTitanium) {
          if (this.chance(0.6)) tile.clearOverlay();
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// rules application (SerpuloPlanetGenerator.generate tail section)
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

  const rand = new Rand(BigInt(seed));

  // the tile array is (re)created inside; endMapLoad fires WorldLoadEvent,
  // which resets the WaveSpawner spawn list
  world.loadGenerator(width, height, (tiles) => {
    const gen = new Generator(tiles, planet, seed, rand);
    const result = gen.generate();
    lastResult = {
      width,
      height,
      seed,
      planet,
      spawnX: result.spawn.x,
      spawnY: result.spawn.y,
      enemySpawns: result.enemies.map((e) => ({ x: e.x, y: e.y })),
    };
  });

  // serpulo-flavored rules + wave layout (set on the current rules object;
  // the layout is also stashed for the WaveSpawner because startGame()
  // replaces the rules object after world generation)
  const difficulty = 0.25 + rand.nextFloat() * 0.35; // sector threat 0.25..0.6
  applyGeneratedRules(planet, difficulty, rand);

  return Promise.resolve();
}

/**
 * Sets serpulo/erekir rules + spawn layout on `state.rules` and stashes the
 * layout for the WaveSpawner (rules objects are replaced by startGame()).
 */
export function applyGeneratedRules(planet: 'serpulo' | 'erekir', difficulty: number, rand: Rand): SpawnGroup[] {
  const rules = state.rules;
  rules.planet = planet;
  rules.waves = true;
  rules.waveTimer = true;
  // Java: state.rules.env = sector.planet.defaultEnv (serpulo defaultEnv =
  // terrestrial|spores|groundOil|groundWater|oxygen; erekir has no water/spores)
  rules.env = planet === 'serpulo' ? defaultEnv : (Env.terrestrial | Env.scorching | Env.oxygen | Env.groundOil);
  rules.enemyCoreBuildRadius = 600;
  rules.waveSpacing = 2 * Time.toMinutes;
  rules.dropZoneRadius = 300;

  // SerpuloPlanetGenerator: state.rules.spawns = Waves.generate(difficulty, new Rand(sector.id), ...)
  const layout = generateSpawns(difficulty, rand, false, false, false);
  rules.spawns = layout.slice();
  setGeneratedSpawns(layout);

  return layout;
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
   * Java chance(x, y) = Mathf.randomSeed(Pack.longInt(x, y + seed)). Renamed
   * from `chance` to `chanceAt`: ScatterFilter has a `chance` FIELD (the JSON
   * option "chance", ScatterFilter.java L10) and a TS class field would shadow
   * this method ("this.chance is not a function"); Java allows the field/method
   * name collision, JavaScript does not.
   */
  protected chanceAt(x: number, y: number): number {
    return randomSeedFloat(Point2.pack(x, y + this.seed));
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
