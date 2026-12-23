/**
 * World — port of mindustry.core.World (v159.7) + mindustry.world.WorldContext.
 *
 * Skipped for later waves (documented): sector loading/generation
 * (generator wave), `FilterContext` (maps wave), Groups/entity bounds
 * (entities wave), pathfinder hooks, `world.generate()`.
 *
 * Web-port additions (standing in for Groups.build + the BlockIndexer until
 * those waves land):
 * - cached `builds()` list (invalidated on building add/remove),
 * - `addBuild` / `removeBuild` / `updateBuildTeam` maintain per-team building
 *   lists (`TeamData.buildings`, per-block `getBuildings(block)` caches and
 *   core lists) and fire `CoreChangeEvent` for core blocks.
 *
 * NOTE: `world.tiles` is a lazy getter instead of a field initializer. Java
 * initializes `tiles = new Tiles(0, 0)` in the constructor; here the
 * tile.ts <-> world.ts import cycle (all uses are runtime-deferred) makes
 * eager construction evaluation-order dependent. Behavior is identical for
 * consumers.
 */
import { Rect } from '@/game/arc/util/math';
import { Events, TileChangeEvent, TileFloorChangeEvent, WorldLoadEvent, WorldLoadBeginEvent, WorldLoadEndEvent, CoreChangeEvent } from '@/game/mindustry/core/events';
// World.java L21 imports mindustry.maps.filters.* for FilterContext below; the
// cycle world <-> generators mirrors the existing world <-> tile / world <->
// block cycles (all uses are runtime-deferred).
import { applyMapFilters, type GenerateFilter } from '@/game/mindustry/gen/generators';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { Tile, Tiles, Geometry, airBlock } from './tile';
import { BlockFlag } from './block';
import type { Building } from './building';
import type { Block } from './block';

const tilesize = Vars.tilesize;
/** Vars.darkRadius */
const darkRadius = 4;
/** Vars.finalWorldBounds */
const finalWorldBounds = 250;

export interface WorldContext {
  /** Return a tile in the tile array (iteration index). */
  tile(index: number): Tile;
  /** Create the tile array. */
  resize(width: number, height: number): void;
  /** This should create a tile and put it into the tile array, then return it. */
  create(x: number, y: number, floorID: number, overlayID: number, wallID: number): Tile;
  /** Returns whether the world is already generating. */
  isGenerating(): boolean;
  /** Begins generating. */
  begin(): void;
  /** End generating, prepares tiles. */
  end(): void;
  /** Called when a building is finished reading. */
  onReadBuilding?(): void;
  /** Called when data finishes reading for a tile. */
  onReadTileData?(): void;
  getSector?(): unknown | null;
  /** @return whether the SaveLoadEvent fired after the end should be counted as a new map load. */
  isMap?(): boolean;
}

export class World {
  public readonly context: Context;

  private _tiles: Tiles | null = null;
  /** The number of times tiles have changed in this session. Used by blocks that need to poll world state, but not frequently. */
  public tileChanges = 1;
  public floorChanges = 1;

  private generating = false;
  private invalidMap = false;

  /** builds() cache — invalidated by addBuild/removeBuild (Groups.build stand-in). */
  private buildsCache: Building[] | null = null;

  constructor() {
    this.context = new Context(this);

    Events.on(TileChangeEvent, () => this.tileChanges++);
    Events.on(TileFloorChangeEvent, () => this.floorChanges++);

    Events.on(WorldLoadEvent, () => {
      this.tileChanges = -1;
      this.floorChanges = -1;

      // Java BlockIndexer WorldLoadEvent (BlockIndexer.java L69-100): rebuild
      // the whole block/team index after load — readMap creates buildings via
      // tile.setBlock(block) under the DEFAULT team; readBase then assigns the
      // real team directly without re-indexing (W12-A7c D8: all loaded
      // buildings sat under Team.derelict; enemy targeting + team queries
      // found nothing).
      for (const t of Team.all) {
        if (t === undefined) continue;
        const data = t.data();
        data.buildings.length = 0;
        data.buildingTypes.clear();
        data.cores.length = 0;
        data.lastCore = null;
      }
      for (const build of this.builds()) {
        const data = build.team.data();
        if (!data.buildings.includes(build)) data.buildings.push(build);
        const byType = data.getBuildings(build.block!);
        if (!byType.includes(build)) byType.push(build);
        if (build.block!.flags.has(BlockFlag.core)) state.teams.registerCore(build);
      }

      // make each building check if it can update in the given map area
      for (const build of this.builds()) {
        build.checkAllowUpdate();
      }
    });
  }

  /** The tile grid. Lazily created (see module note). */
  get tiles(): Tiles {
    if (this._tiles === null) this._tiles = new Tiles(0, 0);
    return this._tiles;
  }

  set tiles(tiles: Tiles) {
    this._tiles = tiles;
    this.invalidateBuildCache();
  }

  public isInvalidMap(): boolean {
    return this.invalidMap;
  }

  public setInvalidMap(invalid: boolean): void {
    this.invalidMap = invalid;
  }

  public solid(x: number, y: number): boolean {
    const tile = this.tile(x, y);
    return tile === null || tile.solid();
  }

  public passable(x: number, y: number): boolean {
    const tile = this.tile(x, y);
    return tile !== null && tile.passable();
  }

  public wallSolid(x: number, y: number): boolean {
    const tile = this.tile(x, y);
    return tile === null || tile.block.solid;
  }

  public wallSolidFull(x: number, y: number): boolean {
    const tile = this.tile(x, y);
    return tile === null || (tile.block.solid && tile.block.fillsTile);
  }

  public isAccessible(x: number, y: number): boolean {
    return !this.wallSolid(x, y - 1) || !this.wallSolid(x, y + 1) || !this.wallSolid(x - 1, y) || !this.wallSolid(x + 1, y);
  }

  public width(): number {
    return this.tiles.width;
  }

  public height(): number {
    return this.tiles.height;
  }

  public unitWidth(): number {
    return this.width() * tilesize;
  }

  public unitHeight(): number {
    return this.height() * tilesize;
  }

  /** @return the floor, or air when out of bounds. */
  public floor(x: number, y: number): Block {
    const tile = this.tile(x, y);
    return tile === null ? airBlock() : tile.floor;
  }

  public floorWorld(x: number, y: number): Block {
    const tile = this.tileWorld(x, y);
    return tile === null ? airBlock() : tile.floor;
  }

  /** @return a tile at (x, y) or a packed position, or null if out of bounds. */
  public tile(x: number, y?: number): Tile | null {
    return y === undefined ? this.tiles.getp(x) : this.tiles.get(x, y);
  }

  public tileBuilding(x: number, y: number): Tile | null {
    const tile = this.tiles.get(x, y);
    if (tile === null) return null;
    if (tile.build !== null) {
      return tile.build.tile;
    }
    return tile;
  }

  /** @return the building at (x, y) or a packed position, or null. */
  public build(x: number, y?: number): Building | null {
    const tile = y === undefined ? this.tiles.getp(x) : this.tiles.get(x, y);
    if (tile === null) return null;
    return tile.build;
  }

  /** unclamped index access — throws when out of bounds (Java tiles.getn). */
  public rawTile(x: number, y: number): Tile {
    return this.tiles.getn(x, y);
  }

  public tileWorld(x: number, y: number): Tile | null {
    return this.tile(Math.round(x / tilesize), Math.round(y / tilesize));
  }

  public buildWorld(x: number, y: number): Building | null {
    return this.build(Math.round(x / tilesize), Math.round(y / tilesize));
  }

  /** Convert from world to logic tile coordinates. Whole numbers are at centers of tiles. */
  public static conv(coord: number): number {
    return coord / tilesize;
  }

  /** Convert from tile to world coordinates. */
  public static unconv(coord: number): number {
    return coord * tilesize;
  }

  public static toTile(coord: number): number {
    return Math.round(coord / tilesize);
  }

  public packArray(x: number, y: number): number {
    return x + y * this.tiles.width;
  }

  // -------------------------------------------------------------------------
  // building registry (Groups.build + BlockIndexer stand-in)
  // -------------------------------------------------------------------------

  /** All (center) buildings on the map. Cached; invalidated on add/remove. */
  public builds(): Building[] {
    if (this.buildsCache === null) {
      const out: Building[] = [];
      for (const tile of this.tiles) {
        if (tile.build !== null && tile.isCenter()) out.push(tile.build);
      }
      this.buildsCache = out;
    }
    return this.buildsCache;
  }

  /** Called by Building.add(). */
  public addBuild(build: Building): void {
    this.buildsCache = null;
    if (build.block === null || build.tile === null) return;

    const data = build.team.data();
    if (!data.buildings.includes(build)) data.buildings.push(build);
    const byType = data.getBuildings(build.block);
    if (!byType.includes(build)) byType.push(build);

    if (build.block.flags.has(BlockFlag.core)) {
      state.teams.registerCore(build);
      Events.fire(new CoreChangeEvent(build));
    }
  }

  /** Called by Building.remove(). */
  public removeBuild(build: Building): void {
    this.buildsCache = null;
    if (build.block === null) return;

    const data = build.team.data();
    let idx = data.buildings.indexOf(build);
    if (idx !== -1) data.buildings.splice(idx, 1);

    const byType = data.getBuildings(build.block);
    idx = byType.indexOf(build);
    if (idx !== -1) byType.splice(idx, 1);

    if (build.block.flags.has(BlockFlag.core)) {
      state.teams.unregisterCore(build);
      Events.fire(new CoreChangeEvent(build));
    }
  }

  /** Indexer stand-in: remove team-data lists for a building (Java indexer.removeIndex). */
  public removeBuildTeamLists(build: Building): void {
    const block = build.block;
    if (block === null) return;

    const data = build.team.data();
    let idx = data.buildings.indexOf(build);
    if (idx !== -1) data.buildings.splice(idx, 1);

    const byType = data.getBuildings(block);
    idx = byType.indexOf(build);
    if (idx !== -1) byType.splice(idx, 1);

    if (block.flags.has(BlockFlag.core)) {
      state.teams.unregisterCore(build);
    }
  }

  /** Indexer stand-in: add team-data lists for a building (Java indexer.addIndex). */
  public addBuildTeamLists(build: Building): void {
    if (build.block === null || build.tile === null) return;

    const data = build.team.data();
    if (!data.buildings.includes(build)) data.buildings.push(build);
    const byType = data.getBuildings(build.block);
    if (!byType.includes(build)) byType.push(build);

    if (build.block.flags.has(BlockFlag.core)) {
      state.teams.registerCore(build);
      Events.fire(new CoreChangeEvent(build));
    }
  }

  public invalidateBuildCache(): void {
    this.buildsCache = null;
  }

  public clearBuildings(): void {
    for (const tile of this.tiles) {
      if (tile !== null && tile.build !== null) {
        tile.build.remove();
      }
    }
  }

  /** Clears the world entirely (web-port helper used on game reset). */
  public clear(): void {
    this.clearBuildings();
    this._tiles = new Tiles(0, 0);
    this.invalidateBuildCache();
    this.tileChanges = 1;
    this.floorChanges = 1;
  }

  // -------------------------------------------------------------------------
  // map load lifecycle
  // -------------------------------------------------------------------------

  /**
   * Resizes the tile array to the specified size and returns the resulting
   * tile array. Only use for loading saves!
   */
  public resize(width: number, height: number): Tiles {
    this.clearBuildings();

    if (this.tiles.width !== width || this.tiles.height !== height) {
      this._tiles = new Tiles(width, height);
      this.invalidateBuildCache();
    }

    return this.tiles;
  }

  /**
   * Call to signify the beginning of map loading.
   * TileEvents will not be fired until endMapLoad().
   */
  public beginMapLoad(): void {
    this.generating = true;
    Events.fire(new WorldLoadBeginEvent());
  }

  /**
   * Call to signify the end of map loading. Updates tile proximities and sets
   * up physics for the world. A WorldLoadEvent will be fired.
   */
  public endMapLoad(): void {
    Events.fire(new WorldLoadEndEvent());

    for (const tile of this.tiles) {
      if (tile.build !== null) {
        tile.build.updateProximity();
      }
    }

    this.addDarkness(this.tiles);

    // Groups.resize(-finalWorldBounds, ...) — entities wave

    this.generating = false;
    Events.fire(new WorldLoadEvent());
  }

  public setGenerating(gen: boolean): void {
    this.generating = gen;
  }

  public isGenerating(): boolean {
    return this.generating;
  }

  public loadGenerator(width: number, height: number, generator: (tiles: Tiles) => void): void {
    this.beginMapLoad();

    this.resize(width, height);
    generator(this.tiles);

    this.endMapLoad();
  }

  public getQuadBounds(): Rect {
    return new Rect(
      -finalWorldBounds, -finalWorldBounds,
      this.width() * tilesize + finalWorldBounds * 2,
      this.height() * tilesize + finalWorldBounds * 2
    );
  }

  // -------------------------------------------------------------------------
  // darkness (wall shading / map borders)
  // -------------------------------------------------------------------------

  public addDarkness(tiles: Tiles): void {
    const dark = new Uint8Array(tiles.width * tiles.height);
    const writeBuffer = new Uint8Array(tiles.width * tiles.height);

    const darkIterations = darkRadius;

    for (let i = 0; i < dark.length; i++) {
      const tile = tiles.geti(i);
      if (tile !== null && tile.isDarkened()) {
        dark[i] = darkIterations;
      }
    }

    for (let i = 0; i < darkIterations; i++) {
      for (const tile of tiles) {
        const idx = tile.y * tiles.width + tile.x;
        let min = false;
        for (const point of Geometry.d4) {
          const newX = tile.x + point.x, newY = tile.y + point.y;
          const nidx = newY * tiles.width + newX;
          if (tiles.in(newX, newY) && dark[nidx] < dark[idx]) {
            min = true;
            break;
          }
        }
        writeBuffer[idx] = Math.max(0, dark[idx] - (min ? 1 : 0));
      }

      dark.set(writeBuffer);
    }

    for (const tile of tiles) {
      const idx = tile.y * tiles.width + tile.x;

      if (tile.isDarkened()) {
        tile.data = dark[idx];
      }

      if (dark[idx] === darkRadius) {
        let full = true;
        for (const p of Geometry.d4) {
          const px = p.x + tile.x, py = p.y + tile.y;
          const nidx = py * tiles.width + px;
          if (tiles.in(px, py) && !(tile.isDarkened() && dark[nidx] === 4)) {
            full = false;
            break;
          }
        }

        if (full) tile.data = darkRadius + 1;
      }
    }
  }

  /**
   * Java World.filterContext(map) (World.java L336-338): `new FilterContext(map)`.
   * Takes the already-parsed filter list (Java reads `map.filters()` lazily
   * inside applyFilters; the port's MapIO.loadMap parses them from the map's
   * tags via generators.mapFilters — Maps.java L326-363 / Map.java L120-125).
   */
  public filterContext(filters: GenerateFilter[]): FilterContext {
    return new FilterContext(this, filters);
  }

  public getWallDarkness(tile: Tile): number {
    if (tile.isDarkened()) {
      let minDst = darkRadius + 1;
      for (let cx = tile.x - darkRadius; cx <= tile.x + darkRadius; cx++) {
        for (let cy = tile.y - darkRadius; cy <= tile.y + darkRadius; cy++) {
          if (this.tiles.in(cx, cy) && !this.rawTile(cx, cy).isDarkened()) {
            minDst = Math.min(minDst, Math.abs(cx - tile.x) + Math.abs(cy - tile.y));
          }
        }
      }

      return Math.max(minDst - 1, 0);
    }
    return 0;
  }

  public checkMapArea(x: number, y: number, w: number, h: number): void {
    for (const team of state.teams.present) {
      for (const build of team.buildings as Building[]) {
        // reset map-area-based disabled blocks that were not in the previous map area
        if (!build.enabled && build.block !== null && build.block.autoResetEnabled && !new Rect(x, y, w, h).contains(build.tile!.x, build.tile!.y)) {
          build.enabled = true;
        }

        // if the map area contracts, disable the block
        build.checkAllowUpdate();
      }
    }
  }

  /** TODO(sector wave): polygon sector-border darkness is not ported. */
  public getDarkness(x: number, y: number): number {
    let dark = 0;

    if (state.rules.borderDarkness) {
      const edgeBlend = 2;
      let edgeDst: number;

      if (!state.rules.limitMapArea) {
        edgeDst = Math.min(x, Math.min(y, Math.min(-(x - (this.tiles.width - 1)), -(y - (this.tiles.height - 1)))));
      } else {
        const r = state.rules;
        edgeDst = Math.min(
          x - r.limitX,
          Math.min(y - r.limitY, Math.min(
            -(x - (r.limitX + r.limitWidth - 1)),
            -(y - (r.limitY + r.limitHeight - 1))
          ))
        );
      }

      if (edgeDst <= edgeBlend) {
        dark = Math.max((edgeBlend - edgeDst) * (4 / edgeBlend), dark);
      }
    }

    const tile = this.tile(x, y);
    if (tile !== null && tile.isDarkened()) {
      dark = Math.max(dark, tile.data);
    }

    return dark;
  }

  // -------------------------------------------------------------------------
  // raycasting
  // -------------------------------------------------------------------------

  public static raycastEachWorld(x0: number, y0: number, x1: number, y1: number, cons: (x: number, y: number) => boolean | void): void {
    World.raycastEach(World.toTile(x0), World.toTile(y0), World.toTile(x1), World.toTile(y1), cons);
  }

  public static raycastEach(x1: number, y1: number, x2: number, y2: number, cons: (x: number, y: number) => boolean | void): void {
    let x = x1, dx = Math.abs(x2 - x), sx = x < x2 ? 1 : -1;
    let y = y1, dy = Math.abs(y2 - y), sy = y < y2 ? 1 : -1;
    let e2: number, err = dx - dy;

    for (;;) {
      if (cons(x, y)) break;
      if (x === x2 && y === y2) break;

      e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }

      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  public static raycast(x1: number, y1: number, x2: number, y2: number, cons: (x: number, y: number) => boolean): boolean {
    let x = x1, dx = Math.abs(x2 - x), sx = x < x2 ? 1 : -1;
    let y = y1, dy = Math.abs(y2 - y), sy = y < y2 ? 1 : -1;
    let e2: number, err = dx - dy;

    for (;;) {
      if (cons(x, y)) return true;
      if (x === x2 && y === y2) return false;

      e2 = 2 * err;
      if (e2 > -dy) {
        err = err - dy;
        x = x + sx;
      }

      if (e2 < dx) {
        err = err + dx;
        y = y + sy;
      }
    }
  }

  /** @return true if the coordinates are in bounds. */
  public valid(x: number, y: number): boolean {
    return this.tiles.in(x, y);
  }

  public toString(): string {
    return `World{width=${this.width()}, height=${this.height()}}`;
  }
}

// -------------------------------------------------------------------------
// Context — World's WorldContext implementation (Java inner class)
// -------------------------------------------------------------------------

export class Context implements WorldContext {
  constructor(private readonly outer: World) {}

  tile(index: number): Tile {
    return this.outer.tiles.geti(index);
  }

  resize(width: number, height: number): void {
    this.outer.resize(width, height);
  }

  create(x: number, y: number, floorID: number, overlayID: number, wallID: number): Tile {
    const tile = new Tile(x, y, floorID, overlayID, wallID);
    this.outer.tiles.set(x, y, tile);
    return tile;
  }

  isGenerating(): boolean {
    return this.outer.isGenerating();
  }

  begin(): void {
    this.outer.beginMapLoad();
  }

  end(): void {
    this.outer.endMapLoad();
  }

  onReadBuilding(): void {}

  onReadTileData(): void {}

  getSector(): unknown | null {
    return null;
  }

  isMap(): boolean {
    return false;
  }
}

/**
 * World.FilterContext (World.java L632-664) — the WorldContext that applies the
 * map's generation filters when a map file finishes loading. `end()` runs the
 * filters BEFORE the regular endMapLoad() work (proximity updates, darkness,
 * WorldLoadEvent), so they run while `world.isGenerating() === true` and their
 * per-tile setFloor/setOverlay calls fire no renderer events (Java
 * Tile.setOverlay checks isGenerating the same way).
 *
 * This is what gives the shipped ore-less built-in maps (no `genfilters` tag,
 * e.g. Ancient Caldera v4) their copper/lead/coal/titanium/thorium ore veins
 * and boulder decorations: Maps.readFilters("") builds the default filter
 * list (Maps.java L326-363) and FilterContext applies it after the tile data
 * is read. Campaign sectors use the same context (FileMapGenerator.java L71).
 */
export class FilterContext extends Context {
  constructor(outer: World, private readonly filters: GenerateFilter[]) {
    super(outer);
  }

  /** Java FilterContext.end (World.java L641-645): applyFilters() then super.end(). */
  override end(): void {
    this.applyFilters();
    super.end();
  }

  /** Java FilterContext.applyFilters (World.java L647-660) — generators.applyMapFilters. */
  applyFilters(): void {
    if (this.filters.length === 0) return;
    applyMapFilters(this.filters);
  }
}

export const world = new World();
