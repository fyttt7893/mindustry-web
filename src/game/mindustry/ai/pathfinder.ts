/**
 * pathfinder.ts — port of mindustry.ai.Pathfinder (v159.7 @ c9686eb5):
 * flow-field pathfinding over packed tile data with Dijkstra relaxation from
 * goal tiles (enemy cores / spawn points), per-cost-type tile costs, and unit
 * pathing queries (getTargetTile / getPathPosition).
 *
 * Sources:
 *   mindustry/core/src/mindustry/ai/Pathfinder.java (PathTileStruct bit
 *   packing, PathCost cost table, Flowfield, EnemyCoreField, PositionTarget,
 *   updateFrontier Dijkstra, getTargetTile neighbor selection)
 *
 * Web-port notes / deviations (see final report):
 *  - MAIN THREAD ONLY: no pathfinding worker thread. update() recomputes dirty
 *    flow fields synchronously, throttled to at most one full refresh per 30
 *    ticks (Java: dedicated thread with an 8ms/update budget). Full-map
 *    recompute is O(tiles) — fine for maps up to ~200x200.
 *  - resolution is always 1 (Java supports >1 for large maps; unused in v7
 *    core gameplay).
 *  - Unit avoidance fields (controlPath / avoidanceId) are not ported.
 *  - EnemyCoreField randomWaveAI targeting (random flags per wave) is not
 *    ported — fields always target enemy CORES (+ spawn tiles for the default
 *    team when waves are on, exactly like Java's base branch). Needs the
 *    building indexer + BlockStatus; can be layered in later.
 *  - `CoreBlock instanceof` in packTile is approximated with
 *    `block.flags.has(BlockFlag.core)` (W3-L block classes not present yet).
 *  - Spawn tiles come from a registered provider (`Pathfinder.bindSpawns`);
 *    default is none (Java: spawner.getSpawns()).
 *  - net.client() checks omitted (no net yet).
 */
import { Events, ResetEvent, TileChangeEvent, TilePreChangeEvent, WorldLoadEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import type { Tile } from '@/game/mindustry/world/tile';
import { BlockFlag } from '@/game/mindustry/world/block';
import { Vec2 } from '@/game/arc/util/math';

const tilesize = 8;

// ===========================================================================
// cost / field type indices (Java public static final ints)
// ===========================================================================

export const costGround = 0;
export const costLegs = 1;
export const costNaval = 2;
export const costNeoplasm = 3;
export const costNone = 4;
export const costHover = 5;
export const maxCosts = 8;

export const fieldCore = 0;
export const maxFields = 10;

export const impassable = -1;

/** Java Pathfinder.PathCost. */
export type PathCost = (teamId: number, tile: number) => number;

// ===========================================================================
// PathTile — bit-packed tile data (Java @Struct PathTileStruct)
// layout: health(8) | team(8) | 13 single bits
// ===========================================================================

export const PathTile = {
  get(
    health: number, team: number, solid: boolean, liquid: boolean, legSolid: boolean,
    nearLiquid: boolean, nearGround: boolean, nearSolid: boolean, nearLegSolid: boolean,
    deep: boolean, damages: boolean, allDeep: boolean, nearDeep: boolean, teamPassable: boolean,
  ): number {
    return (
      (health & 0xff) |
      ((team & 0xff) << 8) |
      (solid ? 1 << 16 : 0) |
      (liquid ? 1 << 17 : 0) |
      (legSolid ? 1 << 18 : 0) |
      (nearLiquid ? 1 << 19 : 0) |
      (nearGround ? 1 << 20 : 0) |
      (nearSolid ? 1 << 21 : 0) |
      (nearLegSolid ? 1 << 22 : 0) |
      (deep ? 1 << 23 : 0) |
      (damages ? 1 << 24 : 0) |
      (allDeep ? 1 << 25 : 0) |
      (nearDeep ? 1 << 26 : 0) |
      (teamPassable ? 1 << 27 : 0)
    ) >>> 0;
  },

  health(tile: number): number { return tile & 0xff; },
  team(tile: number): number { return (tile >>> 8) & 0xff; },
  solid(tile: number): boolean { return (tile & (1 << 16)) !== 0; },
  liquid(tile: number): boolean { return (tile & (1 << 17)) !== 0; },
  legSolid(tile: number): boolean { return (tile & (1 << 18)) !== 0; },
  nearLiquid(tile: number): boolean { return (tile & (1 << 19)) !== 0; },
  nearGround(tile: number): boolean { return (tile & (1 << 20)) !== 0; },
  nearSolid(tile: number): boolean { return (tile & (1 << 21)) !== 0; },
  nearLegSolid(tile: number): boolean { return (tile & (1 << 22)) !== 0; },
  deep(tile: number): boolean { return (tile & (1 << 23)) !== 0; },
  damages(tile: number): boolean { return (tile & (1 << 24)) !== 0; },
  allDeep(tile: number): boolean { return (tile & (1 << 25)) !== 0; },
  nearDeep(tile: number): boolean { return (tile & (1 << 26)) !== 0; },
  teamPassable(tile: number): boolean { return (tile & (1 << 27)) !== 0; },

  bitMaskNearSolid: 1 << 21,
  bitMaskNearLegSolid: 1 << 22,
};

// ===========================================================================
// costTypes — 1:1 with Pathfinder.java
// ===========================================================================

/** Java Pathfinder.costTypes, in cost* index order. */
export const costTypes: PathCost[] = [
  // ground
  (team, tile) =>
    (PathTile.allDeep(tile) || (((PathTile.team(tile) === team && !PathTile.teamPassable(tile)) || PathTile.team(tile) === 0) && PathTile.solid(tile)))
      ? impassable
      : 1 +
      PathTile.health(tile) * 5 +
      (PathTile.nearSolid(tile) ? 2 : 0) +
      (PathTile.nearLiquid(tile) ? 6 : 0) +
      (PathTile.deep(tile) ? 6000 : 0) +
      (PathTile.damages(tile) ? 30 : 0),

  // legs
  (_team, tile) =>
    PathTile.legSolid(tile)
      ? impassable
      : 1 +
      (PathTile.deep(tile) ? 6000 : 0) + // leg units can drown
      (PathTile.solid(tile) ? 5 : 0),

  // naval
  (team, tile) =>
    ((!PathTile.liquid(tile) || (PathTile.solid(tile) && (PathTile.team(tile) === team || PathTile.team(tile) === 0))) ? 7000 : 1 + PathTile.health(tile) * 5) +
    (PathTile.nearGround(tile) || PathTile.nearSolid(tile) ? 14 : 0) +
    (PathTile.deep(tile) ? 0 : 1) +
    (PathTile.damages(tile) ? 35 : 0),

  // neoplasm
  (_team, tile) =>
    (PathTile.deep(tile) || (PathTile.team(tile) === 0 && PathTile.solid(tile)))
      ? impassable
      : 1 +
      PathTile.health(tile) * 3 +
      (PathTile.nearSolid(tile) ? 2 : 0) +
      (PathTile.nearLiquid(tile) ? 2 : 0),

  // none (flat cost)
  () => 1,

  // hover
  (team, tile) =>
    (((PathTile.team(tile) === team && !PathTile.teamPassable(tile)) || PathTile.team(tile) === 0) && PathTile.solid(tile))
      ? impassable
      : 1 +
      PathTile.health(tile) * 5 +
      (PathTile.nearSolid(tile) ? 2 : 0),
];

// ===========================================================================
// IntQueue — ring-buffer int deque (arc struct IntQueue subset)
// ===========================================================================

class IntQueue {
  private data: Int32Array;
  private head = 0;
  private count = 0;

  constructor(capacity = 16) {
    this.data = new Int32Array(Math.max(4, capacity));
  }

  get size(): number { return this.count; }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  private ensure(extra: number): void {
    if (this.count + extra <= this.data.length) return;
    const next = new Int32Array(this.data.length * 2);
    for (let i = 0; i < this.count; i++) next[i] = this.data[(this.head + i) % this.data.length];
    this.data = next;
    this.head = 0;
  }

  addFirst(v: number): void {
    this.ensure(1);
    this.head = (this.head - 1 + this.data.length) % this.data.length;
    this.data[this.head] = v;
    this.count++;
  }

  addLast(v: number): void {
    this.ensure(1);
    this.data[(this.head + this.count) % this.data.length] = v;
    this.count++;
  }

  removeFirst(): number {
    const v = this.data[this.head];
    this.head = (this.head + 1) % this.data.length;
    this.count--;
    return v;
  }

  removeLast(): number {
    this.count--;
    return this.data[(this.head + this.count) % this.data.length];
  }
}

// ===========================================================================
// Flowfield
// ===========================================================================

let wwidth = 0;
let wheight = 0;

/** Base flow field (Java Pathfinder.Flowfield). */
export class Flowfield {
  /** Refresh interval in TICKS (Java: milliseconds; <= 0 disables). */
  refreshRate = 0;
  /** Team this path is for. */
  team: Team = Team.derelict;
  /** Cost function index (Java stores the function itself). */
  costTypeIndex: number = costGround;
  /** Whether there are valid weights in the complete array. */
  hasComplete = false;
  /** Needs recompute (set when tiles/targets change). */
  dirty = false;

  /** costs of getting to a specific tile (packed x + y*width). */
  weights: Int32Array = new Int32Array(0);
  /** search IDs — the most recent search wins. */
  searches: Int32Array = new Int32Array(0);
  /** the last "complete" weights of this tilemap. */
  completeWeights: Int32Array = new Int32Array(0);

  readonly resolution: number;
  readonly width: number;
  readonly height: number;

  /** search frontier (packed positions). */
  readonly frontier = new IntQueue();
  /** all target positions; cost 0. */
  targets: number[] = [];
  /** current search ID. */
  search = 1;
  /** last updated tick (web port; Java: millis). */
  lastUpdateTick = 0;
  /** whether this flow field is ready to be used. */
  initialized = false;

  constructor(resolution = 1) {
    this.resolution = resolution;
    this.width = Math.ceil(wwidth / resolution);
    this.height = Math.ceil(wheight / resolution);
  }

  get cost(): PathCost { return costTypes[this.costTypeIndex]; }

  setup(): void {
    const length = this.width * this.height;
    this.weights = new Int32Array(length);
    this.searches = new Int32Array(length);
    this.completeWeights = new Int32Array(length);
    this.frontier.clear();
    this.initialized = true;
  }

  getCost(tiles: Int32Array, pos: number): number {
    return this.cost(this.team.id, tiles[pos]);
  }

  hasTargets(): boolean {
    return this.targets.length > 0;
  }

  /** @return the next tile to travel to for this flowfield. */
  getNextTile(from: Tile, diagonals = true): Tile | null {
    return Pathfinder.getTargetTile(from, this, diagonals);
  }

  hasCompleteWeights(): boolean {
    return this.hasComplete && this.completeWeights !== null;
  }

  updateTargetPositions(): void {
    this.targets.length = 0;
    this.getPositions(this.targets);
  }

  /** @return whether this flow field should be refreshed after tile changes. */
  needsRefresh(): boolean {
    return this.refreshRate === 0;
  }

  passable(pos: number): boolean {
    const amount = this.cost(this.team.id, Pathfinder.tiles[pos]);
    // edge case: naval reports costs of 6000+ for non-liquids
    return amount !== impassable && !(this.costTypeIndex === costNaval && amount >= 6000);
  }

  /** Gets targets to pathfind towards (Java abstract; base = none). */
  getPositions(_out: number[]): void { /* overridden */ }

  // ----- web-port helpers (unit steering queries) -----

  /** Cost weight at a tile (-1 impassable). Uses complete weights if present. */
  getWeight(x: number, y: number): number {
    const values = this.hasComplete ? this.completeWeights : this.weights;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return impassable;
    return values[x + y * this.width];
  }

  /** Normalized direction toward the cheapest neighbor (0,0 when stuck). */
  getDirection(x: number, y: number, out?: Vec2): Vec2 {
    const v = out ?? new Vec2();
    const next = this.nextPos(x, y);
    if (next === null) return v.set(0, 0);
    const nx = (next % this.width) + 0.5;
    const ny = Math.trunc(next / this.width) + 0.5;
    return v.set(nx - (x + 0.5), ny - (y + 0.5)).nor();
  }

  /** Packed position of the best neighbor, or null. */
  nextPos(x: number, y: number): number | null {
    const values = this.hasComplete ? this.completeWeights : this.weights;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    const value = values[x + y * this.width];
    let best: number | null = null;
    let bestCost = 0;
    for (const point of Geometry.d8) {
      const dx = x + point.x, dy = y + point.y;
      if (dx < 0 || dy < 0 || dx >= this.width || dy >= this.height) continue;
      const packed = dx + dy * this.width;
      const cost = values[packed];
      if (cost < value && (best === null || cost < bestCost) && this.passable(packed) &&
        !(point.x !== 0 && point.y !== 0 &&
          (!this.passable((x + point.x) + y * this.width) || !this.passable(x + (y + point.y) * this.width)))) {
        best = packed;
        bestCost = cost;
      }
    }
    return best;
  }
}

/** Java Pathfinder.EnemyCoreField — targets enemy cores (+ wave spawns). */
export class EnemyCoreField extends Flowfield {
  getPositions(out: number[]): void {
    // DEVIGATION: randomWaveAI random target flags not ported (see header)
    state.teams.each((data) => {
      if (data.team === this.team) return;
      for (const core of data.cores) {
        const t = (core as { tile?: Tile | null }).tile;
        if (t != null) out.push(t.array());
      }
    });

    // spawn points are also enemies
    if (state.rules.waves && this.team === state.rules.defaultTeam) {
      for (const other of spawnTiles()) {
        out.push(other.array());
      }
    }
  }
}

/** Java Pathfinder.PositionTarget — single-position goal. */
export class PositionTarget extends Flowfield {
  refreshRateTicks = 900;

  constructor(public position: { x: number; y: number }) {
    super(1);
    this.refreshRate = this.refreshRateTicks;
  }

  getPositions(out: number[]): void {
    out.push(Math.round(this.position.x / tilesize) + Math.round(this.position.y / tilesize) * wwidth);
  }
}

// ===========================================================================
// Pathfinder
// ===========================================================================

/** spawn tile provider (Java spawner.getSpawns()). */
let spawnProvider: (() => Tile[]) | null = null;

function spawnTiles(): Tile[] {
  return spawnProvider !== null ? spawnProvider() : [];
}

export const Pathfinder = {
  /** packed tile data, one int per tile (Java int[] tiles). */
  tiles: new Int32Array(0),

  impassable,

  /** minimum interval between full refreshes, in ticks. */
  refreshIntervalTicks: 30,

  /** iteration list of live fields (Java mainList). */
  fields: [] as Flowfield[],

  /** whether a refresh is queued. */
  needsRefresh: false as boolean,

  tick: 0,
  lastRefreshTick: -1000,

  /** team+cost+type -> field cache (Java cache[256][maxCosts][maxFields]). */
  fieldCache: new Map<number, Flowfield>(),

  // -----------------------------------------------------------------------
  // setup
  // -----------------------------------------------------------------------

  clearCache(): void {
    this.fieldCache.clear();
    this.fields.length = 0;
  },

  /** Packs a tile into its internal representation (Java packTile). */
  packTile(tile: Tile): number {
    let nearLiquid = false, nearSolid = false, nearLegSolid = false, nearGround = false;
    const solid = tile.solid();
    const floor = tile.floor as { isLiquid?: boolean; isDeep?: () => boolean; damages?: () => boolean };
    const deep = floor.isDeep?.() === true;
    let allDeep = deep;
    let nearDeep = deep;

    for (let i = 0; i < 4; i++) {
      const other = tile.nearby(Geometry.d4x[i], Geometry.d4y[i]);
      if (other === null) continue;
      const ofloor = other.floor as { isLiquid?: boolean; isDeep?: () => boolean };
      const osolid = other.solid();
      if (ofloor.isLiquid === true && ofloor.isDeep?.() === true) nearLiquid = true;
      if (osolid && !other.block.teamPassable) nearSolid = true;
      if (ofloor.isLiquid !== true) nearGround = true;
      if (ofloor.isDeep?.() === true) {
        nearDeep = true;
      } else {
        allDeep = false;
      }
      if (other.legSolid()) nearLegSolid = true;

      // other tile is now near solid
      if (solid && !tile.block.teamPassable) {
        const arr = other.array();
        if (arr < this.tiles.length) {
          this.tiles[arr] |= PathTile.bitMaskNearSolid;
        }
      }
    }

    // check diagonals for allDeep
    if (allDeep) {
      for (let i = 0; i < 4; i++) {
        const other = tile.nearby(Geometry.d8edge[i].x, Geometry.d8edge[i].y);
        if (other !== null && (other.floor as { isDeep?: () => boolean }).isDeep?.() !== true) {
          allDeep = false;
          break;
        }
      }
    }

    const tid = tile.getTeamID();

    // DEVIGATION: `tile.block() instanceof CoreBlock` -> core BlockFlag
    const health = tile.build === null || !solid || tile.block.flags.has(BlockFlag.core)
      ? 0
      : Math.min(Math.trunc(tile.build.health / 40), 80);
    const team = tid === 0 && tile.build !== null && state.rules.coreCapture ? 255 : tid;

    return PathTile.get(
      health, team,
      solid,
      floor.isLiquid === true,
      tile.legSolid(),
      nearLiquid, nearGround, nearSolid, nearLegSolid,
      deep,
      floor.damages?.() === true,
      allDeep, nearDeep,
      tile.block.teamPassable,
    );
  },

  /** Packed tile data at (x, y). */
  get(x: number, y: number): number {
    return this.tiles[x + y * wwidth];
  },

  /** Repacks every tile (WorldLoadEvent). */
  repackAll(): void {
    wwidth = world.width();
    wheight = world.height();
    this.tiles = new Int32Array(wwidth * wheight);
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = world.tiles.geti(i);
      this.tiles[i] = tile != null ? this.packTile(tile) : 0;
    }
  },

  /**
   * Update a tile in the internal grid (Java updateTile; main thread).
   * Causes a refresh on the next throttled update().
   */
  updateTile(tile: Tile): void {
    tile.getLinkedTiles((t) => {
      const pos = t.array();
      if (pos < this.tiles.length) {
        this.tiles[pos] = this.packTile(t);
      }
    });

    this.needsRefresh = true;
  },

  /** Marks everything dirty (world changed). */
  worldDirty(): void {
    this.needsRefresh = true;
  },

  // -----------------------------------------------------------------------
  // fields
  // -----------------------------------------------------------------------

  /** Java getField(team, costType, fieldType). */
  getField(team: Team, costType = costGround, fieldType = fieldCore): Flowfield {
    const key = ((team.id & 0xff) << 8) | ((costType & 7) << 4) | (fieldType & 0xf);
    let field = this.fieldCache.get(key);
    if (field === undefined) {
      field = fieldType === fieldCore ? new EnemyCoreField() : new EnemyCoreField();
      field.team = team;
      field.costTypeIndex = costType;
      field.targets.length = 0;
      field.getPositions(field.targets);

      this.fieldCache.set(key, field);
      this.registerPath(field);
    }
    return field;
  },

  /** Java registerPath: initialize + compute to completion (preloadPath). */
  registerPath(field: Flowfield): void {
    field.lastUpdateTick = this.tick;
    field.setup();
    if (!this.fields.includes(field)) this.fields.push(field);

    // fill with impassable, add targets, run to completion (main thread)
    field.weights.fill(impassable);
    this.updateTargets(field);
    this.updateFrontier(field);
    field.hasComplete = true;
    field.completeWeights.set(field.weights);
  },

  /** Java updateTargets — (re)seeds the frontier from target positions. */
  updateTargets(path: Flowfield): void {
    path.search++;

    if (path.search >= 32767) {
      path.searches.fill(0);
      path.search = 1;
    }

    for (let i = 0; i < path.targets.length; i++) {
      const pos = path.targets[i];
      if (pos >= path.weights.length) continue;
      path.weights[pos] = 0;
      path.searches[pos] = path.search;
      path.frontier.addFirst(pos);
    }
  },

  /**
   * Java updateFrontier — Dijkstra relaxation over d4 neighbors until the
   * frontier empties (main thread: no time budget; the overflow bail is kept).
   */
  updateFrontier(path: Flowfield): void {
    const w = path.width, h = path.height;

    while (path.frontier.size > 0) {
      const tile = path.frontier.removeLast();
      const cost = path.weights[tile];

      if (path.frontier.size >= w * h) {
        path.frontier.clear();
        return;
      }

      if (cost !== impassable) {
        for (let i = 0; i < 4; i++) {
          const dx = (tile % w) + Geometry.d4x[i];
          const dy = Math.trunc(tile / w) + Geometry.d4y[i];

          if (dx < 0 || dy < 0 || dx >= w || dy >= h) continue;

          const newPos = dx + dy * w;
          const otherCost = path.getCost(this.tiles, newPos);

          if ((path.weights[newPos] > cost + otherCost || path.searches[newPos] < path.search) && otherCost !== impassable) {
            path.frontier.addFirst(newPos);
            path.weights[newPos] = cost + otherCost;
            path.searches[newPos] = path.search;
          }
        }
      }
    }
  },

  // -----------------------------------------------------------------------
  // main-thread update (Java thread run loop)
  // -----------------------------------------------------------------------

  /**
   * Per-tick update: when dirty and at least `refreshIntervalTicks` since the
   * last refresh, refresh target positions and recompute every field fully.
   */
  update(): void {
    this.tick++;

    if (!this.needsRefresh) return;
    if (this.tick - this.lastRefreshTick < this.refreshIntervalTicks) return;

    this.lastRefreshTick = this.tick;
    this.needsRefresh = false;

    for (const path of this.fields) {
      if (path.needsRefresh()) {
        path.updateTargetPositions();
        path.dirty = true;
      }
    }

    for (const path of this.fields) {
      if (path.dirty) {
        path.weights.fill(impassable);
        this.updateTargets(path);
        this.updateFrontier(path);
        path.completeWeights.set(path.weights);
        path.hasComplete = true;
        path.dirty = false;
      }
    }
  },

  // -----------------------------------------------------------------------
  // queries
  // -----------------------------------------------------------------------

  /**
   * Java getTargetTile(tile, path[, diagonals]); the (team, tile[, costType[,
   * diagonals]]) form is the W3-P contract convenience (uses the team's cached
   * core field).
   */
  getTargetTile(
    a: Tile | Team | null, b?: Flowfield | Tile | null, c?: boolean | number, d?: boolean,
  ): Tile | null {
    if (a instanceof Team) {
      const team = a;
      const tile = b as Tile | null;
      const costType = typeof c === 'number' ? c : costGround;
      const diagonals = typeof d === 'boolean' ? d : true;
      if (tile === null) return null;
      return this.getTargetTile(tile, this.getField(team, costType, fieldCore), diagonals);
    }

    const tile = a as Tile | null;
    const path = b as Flowfield;
    const diagonals = typeof c === 'boolean' ? c : true;
    if (tile === null) return null;

    // uninitialized flowfields / no targets: no destination
    if (!path.initialized || path.targets.length === 0) {
      return tile;
    }

    // refresh-rate fields: queue a refresh (Java does this in getTargetTile)
    if (path.refreshRate > 0 && this.tick - path.lastUpdateTick > path.refreshRate && path.frontier.size === 0) {
      path.lastUpdateTick = this.tick;
      path.updateTargetPositions();
      path.weights.fill(impassable);
      this.updateTargets(path);
      this.updateFrontier(path);
      path.completeWeights.set(path.weights);
      path.hasComplete = true;
    }

    // use complete weights if possible
    const values = path.hasComplete ? path.completeWeights : path.weights;
    const res = path.resolution;
    const ww = path.width;
    const apos = Math.trunc(tile.x / res) + Math.trunc(tile.y / res) * ww;
    const value = values[apos];

    const points = diagonals ? Geometry.d8 : Geometry.d4;

    let current: Tile | null = null;
    let tl = 0;
    for (const point of points) {
      const dx = tile.x + point.x * res;
      const dy = tile.y + point.y * res;

      const other = world.tile(dx, dy);
      if (other === null) continue;

      const packed = Math.trunc(dx / res) + Math.trunc(dy / res) * ww;
      const cost = values[packed];

      if (cost < value && (current === null || cost < tl) && path.passable(packed) &&
        !(point.x !== 0 && point.y !== 0 &&
          (!path.passable(Math.trunc((tile.x + point.x) / res) + Math.trunc(tile.y / res) * ww) ||
            !path.passable(Math.trunc(tile.x / res) + Math.trunc((tile.y + point.y) / res) * ww)))) {
        current = other;
        tl = cost;
      }
    }

    if (current === null || tl === impassable ||
      (path.costTypeIndex === costGround && current.dangerous() && !tile.dangerous())) {
      return tile;
    }

    return current;
  },

  /**
   * Unit steering query: world-space position of the next path tile for
   * `team` (Java units path toward `pathfinder.getTargetTile(...)` center).
   * Returns the unit's own position when no path exists.
   */
  getPathPosition(team: Team, x: number, y: number, out?: Vec2): Vec2 {
    const v = out ?? new Vec2();
    const tile = world.tile(Math.round(x / tilesize), Math.round(y / tilesize));
    if (tile === null) return v.set(x, y);
    const next = this.getTargetTile(team, tile);
    if (next === null || next === tile) return v.set(x, y);
    return v.set(next.worldx(), next.worldy());
  },

  /** Alias kept for the W3-P contract ("pathTarget"). */
  pathTarget(team: Team, x: number, y: number, out?: Vec2): Vec2 {
    return this.getPathPosition(team, x, y, out);
  },

  /** The flow field for a team (default: ground cost, enemy cores). */
  getFieldFor(team: Team, costType = costGround): Flowfield {
    return this.getField(team, costType, fieldCore);
  },

  /**
   * Generic passability check (contract isPassable(tile, flying)).
   * Flying units pass everything; ground uses the ground cost with no
   * own-team match (team -1: natural walls + allDeep are impassable).
   */
  isPassable(tile: Tile, flying = false): boolean {
    if (flying) return true;
    const packed = this.packTile(tile);
    return costTypes[costGround](-1, packed) !== impassable;
  },

  /** Ground tile cost (contract tileCost; team-agnostic like isPassable). */
  tileCost(tile: Tile): number {
    const packed = this.packTile(tile);
    return costTypes[costGround](-1, packed);
  },

  /** Registers the wave spawner's spawn tiles (Java spawner.getSpawns()). */
  bindSpawns(provider: (() => Tile[]) | null): void {
    spawnProvider = provider;
    this.needsRefresh = true;
  },

  /** Clears everything (map unload / reset). */
  clear(): void {
    this.clearCache();
    this.tiles = new Int32Array(0);
    wwidth = 0;
    wheight = 0;
    this.needsRefresh = false;
    this.lastRefreshTick = -1000;
  },

  /** Packed world size accessors (Java package fields). */
  get worldWidth(): number { return wwidth; },
  get worldHeight(): number { return wheight; },
};

// ===========================================================================
// event wiring (Java Pathfinder constructor)
// ===========================================================================

Events.on(WorldLoadEvent, () => {
  Pathfinder.clearCache();
  Pathfinder.repackAll();

  // preload the enemy ground flow field when waves are enabled
  if (state.rules.waves) {
    Pathfinder.getField(state.rules.waveTeam, costGround, fieldCore);

    // preload naval on naval maps
    for (const t of spawnTiles()) {
      if ((t.floor as { isLiquid?: boolean }).isLiquid === true) {
        Pathfinder.getField(state.rules.waveTeam, costNaval, fieldCore);
        break;
      }
    }
  }
});

Events.on(ResetEvent, () => {
  Pathfinder.clear();
});

Events.on(TileChangeEvent, (event) => {
  if (state.isEditor) return;
  if (event.tile === null) return;
  Pathfinder.updateTile(event.tile as unknown as Tile);
});

// remove nearSolid bits from neighbors of a tile that is about to un-solidify
Events.on(TilePreChangeEvent, (event) => {
  if (state.isEditor) return;

  const tile = event.tile as unknown as Tile | null;
  if (tile === null) return;

  if (tile.solid()) {
    for (let i = 0; i < 4; i++) {
      const other = tile.nearby(Geometry.d4x[i], Geometry.d4y[i]);
      if (other !== null) {
        // other tile needs to update its nearSolid if it is not solid itself
        // and this tile just got un-solidified
        if (!other.solid()) {
          let otherNearSolid = false;
          for (let j = 0; j < 4; j++) {
            const othernear = other.nearby(Geometry.d4x[j], Geometry.d4y[j]);
            if (othernear !== null && othernear.solid()) {
              otherNearSolid = true;
              break;
            }
          }
          const arr = other.array();
          if (!otherNearSolid && arr < Pathfinder.tiles.length) {
            Pathfinder.tiles[arr] &= ~PathTile.bitMaskNearSolid;
          }
        }
      }
    }
  }
});
