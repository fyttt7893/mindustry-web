/**
 * Tile / Tiles — port of mindustry.world.Tile + Tiles (v159.7), plus the
 * PackedTileData bit-packing (@Struct in Tile.java) and the small
 * arc.math.geom / mindustry.world helpers the tile system needs
 * (Point2, Geometry d4/d8 + circle, Edges) which are not yet in the shared
 * arc layer.
 *
 * Deviations from Java (documented):
 * - Java `Tile` holds direct `Block`/`Floor` references; here the GLOBAL ids
 *   (`floorID`/`overlayID`/`blockID`) are stored and the block getters lazily
 *   resolve them through `content.get(ContentType.block, id)`. The id-based
 *   constructor resolves through the ACTIVE save content mapper FIRST (Java
 *   Tile.java L68-70), so ids in tiles are always global — the lazy getters
 *   then never see save-relative ids. This requires `Blocks.air` (id 0) to be
 *   registered first — content/blocks.ts does this.
 * - Java byte fields (`data`, `floorData`, `overlayData`) are numbers 0..255.
 * - Renderer/pathfinder/net hooks (`recache`, `removeFloorIndex`, `*Net`
 *   remote variants) are no-ops / omitted; those systems arrive later.
 * - `PackedTileData` packs 56 bits (int extraData + 3 bytes) into a Java
 *   long; ported with bigint to keep every bit pattern exact (JS numbers
 *   only carry 53 mantissa bits).
 * - Floor-specific fields (`liquidDrop`, `isDeep`, `wallOre`, ...) are read
 *   through the structural `FloorBlock` type; they are optional until the
 *   environment-blocks wave defines `Floor`.
 */
import { Mathf, Rect } from '@/game/arc/util/math';
import { ContentType, content } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { Events, TileChangeEvent, TilePreChangeEvent, TileFloorChangeEvent, TileOverlayChangeEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from './world';
import type { Block } from './block';
import type { Building } from './building';
import type { Item, Liquid } from '../type/types';

/** Tiles are 8x8 world units. */
const tilesize = Vars.tilesize;

// ---------------------------------------------------------------------------
// arc.math.geom.Point2 (port — pack layout: x in the HIGH 16 bits, y in the LOW)
// ---------------------------------------------------------------------------

export class Point2 {
  constructor(public x = 0, public y = 0) {}

  /** Point2.pack: ((short)x << 16) | ((short)y & 0xFFFF), as a 32-bit int. */
  static pack(x: number, y: number): number {
    return (((x & 0xffff) << 16) | (y & 0xffff)) | 0;
  }

  static unpack(pos: number): Point2 {
    return new Point2(Point2.x(pos), Point2.y(pos));
  }

  /** signed high 16 bits (Java: (short)(pos >>> 16)). */
  static x(pos: number): number {
    return pos >> 16;
  }

  /** signed low 16 bits (Java: (short)(pos & 0xFFFF)). */
  static y(pos: number): number {
    return ((pos & 0xffff) << 16) >> 16;
  }

  pack(): number {
    return Point2.pack(this.x, this.y);
  }

  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }

  setp(o: Point2): this {
    return this.set(o.x, o.y);
  }

  cpy(): Point2 {
    return new Point2(this.x, this.y);
  }

  equals(o: Point2): boolean {
    return this.x === o.x && this.y === o.y;
  }
}

// ---------------------------------------------------------------------------
// arc.math.geom.Geometry (subset)
// ---------------------------------------------------------------------------

export const Geometry = {
  /** cardinal directions, starting right, counter-clockwise */
  d4: [new Point2(1, 0), new Point2(0, 1), new Point2(-1, 0), new Point2(0, -1)],
  d4c: [new Point2(1, 0), new Point2(0, 1), new Point2(-1, 0), new Point2(0, -1), new Point2(0, 0)],
  d4x: [1, 0, -1, 0],
  d4y: [0, 1, 0, -1],
  d8: [
    new Point2(1, 0), new Point2(1, 1), new Point2(0, 1), new Point2(-1, 1),
    new Point2(-1, 0), new Point2(-1, -1), new Point2(0, -1), new Point2(1, -1),
  ],
  d8edge: [new Point2(1, 1), new Point2(-1, 1), new Point2(-1, -1), new Point2(1, -1)],

  d4i(i: number): Point2 {
    return this.d4[Mathf.mod(i, 4)];
  },
  d4xi(i: number): number {
    return this.d4x[Mathf.mod(i, 4)];
  },
  d4yi(i: number): number {
    return this.d4y[Mathf.mod(i, 4)];
  },
  d8i(i: number): Point2 {
    return this.d8[Mathf.mod(i, 8)];
  },
  d8edgei(i: number): Point2 {
    return this.d8edge[Mathf.mod(i, 4)];
  },

  /**
   * circle over the map, clipped to [0,width)x[0,height).
   * Java: Geometry.circle (arc/math/geom/Geometry.java L73-81) — the test is
   * `Mathf.within(dx, dy, x, y, radius)`, and within is STRICT `<`
   * (Mathf.java L684-691: dst2 < dst*dst), so the boundary ring is EXCLUDED
   * (r=2 samples the 3x3 square = 9 tiles, not 13).
   */
  circle(x: number, y: number, width: number, height: number, radius: number, cons: (x: number, y: number) => void): void {
    for (let dx = Math.max(x - radius, 0); dx <= Math.min(x + radius, width - 1); dx++) {
      for (let dy = Math.max(y - radius, 0); dy <= Math.min(y + radius, height - 1); dy++) {
        if (Mathf.dst2(dx, dy, x, y) < radius * radius) cons(dx, dy);
      }
    }
  },

  /**
   * unclipped circle.
   * Java: Geometry.circle (Geometry.java L63-71) — `Mathf.within(dx, dy,
   * radius)` is STRICT `<` (Mathf.java L689-691): dx*dx + dy*dy < radius*radius.
   */
  circleUnclipped(x: number, y: number, radius: number, cons: (x: number, y: number) => void): void {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (dx * dx + dy * dy < radius * radius) cons(dx + x, dy + y);
      }
    }
  },
};

// ---------------------------------------------------------------------------
// mindustry.world.Edges (port)
// ---------------------------------------------------------------------------

const maxBlockSize = Vars.maxBlockSize;

function buildEdgeTables(): { edges: Point2[][]; edgeInside: Point2[][] } {
  const edges: Point2[][] = new Array(maxBlockSize);
  const edgeInside: Point2[][] = new Array(maxBlockSize);
  for (let i = 0; i < maxBlockSize; i++) {
    const bot = -Math.trunc(i / 2) - 1;
    const top = Math.trunc(i / 2 + 0.5) + 1;
    const table: Point2[] = new Array((i + 1) * 4);

    let idx = 0;
    for (let j = 0; j < i + 1; j++) {
      // bottom / top / left / right
      table[idx++] = new Point2(bot + 1 + j, bot);
      table[idx++] = new Point2(bot + 1 + j, top);
      table[idx++] = new Point2(bot, bot + j + 1);
      table[idx++] = new Point2(top, bot + j + 1);
    }

    // Java: Arrays.sort by Mathf.angle(x, y) (degrees)
    table.sort((e1, e2) => Mathf.angleDeg(e1.x, e1.y) - Mathf.angleDeg(e2.x, e2.y));
    edges[i] = table;

    const inside: Point2[] = new Array(table.length);
    for (let j = 0; j < table.length; j++) {
      const point = table[j];
      inside[j] = new Point2(
        Mathf.clamp(point.x, -Math.trunc(i / 2), Math.trunc(i / 2 + 0.5)),
        Mathf.clamp(point.y, -Math.trunc(i / 2), Math.trunc(i / 2 + 0.5))
      );
    }
    edgeInside[i] = inside;
  }
  return { edges, edgeInside };
}

const edgeTables = buildEdgeTables();

export const Edges = {
  /** Ring of tiles just outside a block of `size` (center-relative coords). */
  getEdges(size: number): Point2[] {
    if (size < 1 || size > maxBlockSize) throw new Error(`Block size must be between 1 and ${maxBlockSize}`);
    return edgeTables.edges[size - 1];
  },

  /** Tiles just inside a block of `size`. */
  getInsideEdges(size: number): Point2[] {
    if (size < 1 || size > maxBlockSize) throw new Error(`Block size must be between 1 and ${maxBlockSize}`);
    return edgeTables.edgeInside[size - 1];
  },

  /** Tile of `block` at (tilex,tiley) that faces `other`. */
  getFacingEdge(block: Block, tilex: number, tiley: number, other: { x: number; y: number }): { x: number; y: number } {
    if (!block.isMultiblock()) return world.tile(tilex, tiley) ?? { x: tilex, y: tiley };
    const size = block.size;
    return {
      x: tilex + Mathf.clamp(other.x - tilex, -Math.trunc((size - 1) / 2), Math.trunc(size / 2)),
      y: tiley + Mathf.clamp(other.y - tiley, -Math.trunc((size - 1) / 2), Math.trunc(size / 2)),
    };
  },
};

// ---------------------------------------------------------------------------
// PackedTileData (@Struct port) — bit layout from the StructProcessor:
//   extraData   int  : bits [0..32)
//   data        byte : bits [32..40)
//   floorData   byte : bits [40..48)
//   overlayData byte : bits [48..56)
// (56 bits -> Java long; ported as bigint for exactness.)
// ---------------------------------------------------------------------------

export const TilePacking = {
  /** PackedTileData.get(extraData, data, floorData, overlayData) */
  pack(extraData: number, data: number, floorData: number, overlayData: number): bigint {
    return (
      (BigInt(extraData >>> 0) & 0xffffffffn) |
      ((BigInt(data & 0xff) << 32n) & 0xff00000000n) |
      ((BigInt(floorData & 0xff) << 40n) & 0xff0000000000n) |
      ((BigInt(overlayData & 0xff) << 48n) & 0xff000000000000n)
    );
  },
  /** (int)((packed >>> 0) & 0xFFFFFFFF) — signed 32-bit. */
  extraData(packed: bigint): number {
    return Number(BigInt.asIntN(32, packed & 0xffffffffn));
  },
  /** (byte) — kept unsigned 0..255 (port byte convention). */
  data(packed: bigint): number {
    return Number((packed >> 32n) & 0xffn);
  },
  floorData(packed: bigint): number {
    return Number((packed >> 40n) & 0xffn);
  },
  overlayData(packed: bigint): number {
    return Number((packed >> 48n) & 0xffn);
  },
  /** setters return the new packed value (Java struct semantics). */
  setExtraData(packed: bigint, value: number): bigint {
    return (packed & ~0xffffffffn) | (BigInt(value >>> 0) & 0xffffffffn);
  },
  setData(packed: bigint, value: number): bigint {
    return (packed & ~0xff00000000n) | (BigInt(value & 0xff) << 32n);
  },
  setFloorData(packed: bigint, value: number): bigint {
    return (packed & ~0xff0000000000n) | (BigInt(value & 0xff) << 40n);
  },
  setOverlayData(packed: bigint, value: number): bigint {
    return (packed & ~0xff000000000000n) | (BigInt(value & 0xff) << 48n);
  },
};

/**
 * Structural stand-in for `mindustry.world.blocks.environment.Floor` fields
 * that Tile reads but that are only fully defined by the environment-blocks
 * wave. All Floor-only members are optional so plain `Block`s (air) work
 * before then.
 */
export type FloorBlock = Block & {
  liquidDrop?: Liquid | null;
  isLiquid?: boolean;
  wallOre?: boolean;
  isDeep?: () => boolean;
  damages?: () => boolean;
  floorChanged?: (tile: Tile) => void;
};

function asFloor(b: Block): FloorBlock {
  return b as FloorBlock;
}

/**
 * content lookup helper — block id 0 is `air`.
 *
 * Bypasses the temporary save content mapper on purpose. Tiles store GLOBAL
 * ids (the id-based constructor resolves save-relative ids through the ACTIVE
 * mapper first — see resolveBlockID; Java Tile.java L68-70 keeps direct Block
 * references resolved the same way), so re-resolving them through
 * `content.get` — which honors the mapper while a save/map is being read —
 * would look the GLOBAL id up in the SAVE's own content header and hand back
 * an unrelated block (Java's direct references never re-resolve; the mapper
 * only exists at construction time). Map filters run at context.end(), inside
 * SaveVersion.read and still under the mapper, so this getter must read the
 * raw global registry (byType) instead.
 */
function blockByID(id: number): Block {
  const block = content.byType(ContentType.block)[id] as Block | undefined;
  if (block === undefined) {
    throw new Error(`Tile: no block registered with id ${id} (content not initialized?)`);
  }
  return block;
}

/**
 * Java Tile(int x, int y, int floor, int overlay, int wall):
 * `this(x, y, content.block(floor), content.block(overlay), content.block(wall))`
 * (Tile.java L68-70) — the ids are resolved through the ACTIVE temporary save
 * content mapper at construction time. Old maps (v≤13) index the ids in the
 * file into the save's OWN content header (readContentHeader →
 * setTemporaryMapper), which only lines up with the global registry when the
 * map was saved by the same build; every other map would resolve floor/ore/
 * wall ids to unrelated global blocks if resolved lazily after the mapper is
 * cleared. Resolving here — while the mapper is still active during readMap —
 * stores GLOBAL ids, matching Java's direct Block references exactly.
 * Out-of-range ids resolve to air (Java getByID returns null → the map loader
 * replaces air floors with stone; overlays just drop).
 */
function resolveBlockID(id: number): number {
  const block = content.get<Block>(ContentType.block, id);
  return block === undefined ? 0 : block.id;
}

// ---------------------------------------------------------------------------
// Tile
// ---------------------------------------------------------------------------

/** Reused event instances (Java pattern — do not cache). */
const tileChangeEvent = new TileChangeEvent();
const tilePreChangeEvent = new TilePreChangeEvent();
const tileFloorChangeEvent = new TileFloorChangeEvent();
const tileOverlayChangeEvent = new TileOverlayChangeEvent();

export class Tile {
  /** Extra data for specific blocks. Only saved if Block#saveData is true. Bytes 0..255. */
  data = 0;
  floorData = 0;
  overlayData = 0;
  /** Even more data for blocks. Use with caution (32-bit). */
  extraData = 0;
  /** Tile entity, usually null. */
  build: Building | null = null;
  /** grid coords (Java shorts). */
  x: number;
  y: number;
  /** block ids; 0 = air (resolved lazily through content). */
  floorID = 0;
  overlayID = 0;
  blockID = 0;
  /** true while this tile is mid-change (setBlock). */
  changing = false;

  constructor(x: number, y: number);
  constructor(x: number, y: number, floor: Block, overlay: Block, wall: Block);
  constructor(x: number, y: number, floorID: number, overlayID: number, wallID: number);
  constructor(x: number, y: number, floor?: Block | number, overlay?: Block | number, wall?: Block | number) {
    this.x = x & 0xffff;
    this.y = y & 0xffff;
    if (floor !== undefined && overlay !== undefined && wall !== undefined) {
      if (typeof floor === 'number') {
        // ids resolved through the active save content mapper (see
        // resolveBlockID) — the stored ids are GLOBAL registry ids.
        this.floorID = resolveBlockID(floor);
        this.overlayID = resolveBlockID(overlay as number);
        this.blockID = resolveBlockID(wall as number);
      } else {
        this.floorID = floor.id;
        this.overlayID = (overlay as Block).id;
        this.blockID = (wall as Block).id;
      }

      // update entity and create it if needed
      this.changeBuild(Team.derelict, () => this.block.newBuilding(), 0);
      this.changed();
    }
    // else: Java sets block = floor = overlay = Blocks.air -> all ids 0
  }

  // ---------------------------------------------------------------------
  // accessors (Java block()/floor()/overlay() -> getters; ids are fields)
  // ---------------------------------------------------------------------

  /** @return this tile's position as a packed Point2. */
  pos(): number {
    return Point2.pack(this.x, this.y);
  }

  /** @return position in the width*height tile array. */
  array(): number {
    return this.x + this.y * world.tiles.width;
  }

  get floor(): Block {
    return blockByID(this.floorID);
  }

  get block(): Block {
    return blockByID(this.blockID);
  }

  get overlay(): Block {
    return blockByID(this.overlayID);
  }

  worldx(): number {
    return this.x * tilesize;
  }

  worldy(): number {
    return this.y * tilesize;
  }

  /** center of the block occupying this tile (block.offset applied). */
  drawx(): number {
    return this.block.offset + this.worldx();
  }

  drawy(): number {
    return this.block.offset + this.worldy();
  }

  isDarkened(): boolean {
    return this.block.isDarkened(this);
  }

  /** team of the build on this tile, or derelict. */
  team(): Team {
    return this.build === null ? Team.derelict : this.build.team;
  }

  getTeam(): Team {
    return this.team();
  }

  getTeamID(): number {
    return this.team().id;
  }

  /** Do not call unless you know what you are doing! This does not update the indexer! */
  setTeam(team: Team): void {
    if (this.build !== null) {
      this.build.team = team;
    }
  }

  isCenter(): boolean {
    return this.build === null || this.build.tile === this;
  }

  centerX(): number {
    return this.build === null ? this.x : this.build.tile!.x;
  }

  centerY(): number {
    return this.build === null ? this.y : this.build.tile!.y;
  }

  // ---------------------------------------------------------------------
  // mutation
  // ---------------------------------------------------------------------

  setBlock(type: Block): void;
  setBlock(type: Block, team: Team): void;
  setBlock(type: Block, team: Team, rotation: number): void;
  setBlock(type: Block, team: Team, rotation: number, entityprov: () => Building): void;
  setBlock(type: Block, team?: Team, rotation?: number, entityprov?: () => Building): void {
    const teamArg = team ?? Team.derelict;
    const rot = rotation ?? 0;
    const prov = entityprov ?? (() => type.newBuilding());
    this.changing = true;

    if (type.isStatic() || this.block.isStatic()) {
      this.recache();
      this.recacheWall();
    }

    const useTeam = type.forceTeam ?? teamArg;

    this.preChanged();

    this.blockID = type.id;
    this.changeBuild(useTeam, prov, Mathf.mod(rot, 4));

    if (this.build !== null) {
      this.build.team = useTeam;
    }

    // set up multiblock
    if (this.block.isMultiblock()) {
      const offset = -Math.trunc((this.block.size - 1) / 2);
      const entity = this.build;
      const block = this.block;

      // two passes: first one clears, second one sets
      for (let pass = 0; pass < 2; pass++) {
        for (let dx = 0; dx < block.size; dx++) {
          for (let dy = 0; dy < block.size; dy++) {
            const worldx = dx + offset + this.x;
            const worldy = dy + offset + this.y;
            if (!(worldx === this.x && worldy === this.y)) {
              const other = world.tile(worldx, worldy);

              if (other !== null) {
                if (pass === 0) {
                  // first pass: delete existing blocks - this should
                  // automatically trigger removal if overlap exists
                  other.setBlock(airBlock());
                } else {
                  // second pass: assign entity + type so they act as proxies
                  other.build = entity;
                  other.blockID = block.id;
                }
              }
            }
          }
        }
      }

      this.build = entity;
      this.blockID = block.id;
    }

    this.changed();
    this.changing = false;

    this.block.blockChanged(this);
  }

  setFloor(type: Block): void {
    if (this.floorID === type.id) return;

    const prevID = this.floorID;
    this.floorID = type.id;

    // renderer.blocks.removeFloorIndex(this) — renderer wave (no-op)

    this.recache();
    if (this.build !== null) {
      this.build.onProximityUpdate();
    }
    // pathfinder.updateTile(this) — pathfinder wave (no-op)

    if (!world.isGenerating()) {
      tileFloorChangeEvent.set(this, asFloor(blockByID(prevID)), type);
      Events.fire(tileFloorChangeEvent);
    }

    if (this.floorID !== prevID) {
      asFloor(this.floor).floorChanged?.(this);
    }
  }

  isEditorTile(): boolean {
    return false;
  }

  /** Sets the block to air. */
  setAir(): void {
    this.setBlock(airBlock());
  }

  circle(radius: number, cons: (x: number, y: number) => void): void {
    Geometry.circle(this.x, this.y, world.width(), world.height(), radius, cons);
  }

  circleTiles(radius: number, cons: (tile: Tile) => void): void {
    this.circle(radius, (x, y) => cons(world.rawTile(x, y)));
  }

  getFloorColor(): number {
    return this.floor.mapColor.packRgba();
  }

  /** renderer hooks — no-op until the renderer wave. */
  recacheWall(): void {
    /* renderer.blocks.recacheWall(this) — renderer wave */
  }

  recache(): void {
    /* renderer.blocks.floor.recacheTile / minimap / invalidateTile — renderer wave */
  }

  /** remove()-s this tile, clearing multiblock references. */
  remove(): void {
    this.setBlock(airBlock());
  }

  setOverlay(block: Block): void {
    if (this.overlayID === block.id) return;

    const prevID = this.overlayID;
    this.overlayID = block.id;

    this.recache();

    if (!world.isGenerating()) {
      tileOverlayChangeEvent.set(this, asFloor(blockByID(prevID)), block);
      Events.fire(tileOverlayChangeEvent);
    }

    if (!world.isGenerating() && this.build !== null) {
      this.build.onProximityUpdate();
    }
  }

  /** Sets the overlay without a recache. */
  setOverlayQuiet(block: Block): void {
    this.overlayID = block.id;
  }

  clearOverlay(): void {
    this.setOverlay(airBlock());
  }

  // ---------------------------------------------------------------------
  // queries
  // ---------------------------------------------------------------------

  passable(): boolean {
    const floor = asFloor(this.floor);
    const block = this.block;
    return !((floor.solid === true && (this.blockID === 0 || block.solidifes)) || (block.solid && (!block.destructible && !block.update)));
  }

  /** Whether this block was placed by a player/unit. */
  synthetic(): boolean {
    return this.block.update || this.block.destructible;
  }

  solid(): boolean {
    return this.block.solid || asFloor(this.floor).solid === true || (this.build !== null && this.build.checkSolid());
  }

  breakable(): boolean {
    const block = this.block;
    return block.destructible || block.breakable || block.update;
  }

  /** @return whether the floor on this tile deals damage or can be drowned on. */
  dangerous(): boolean {
    const floor = asFloor(this.floor);
    return !this.block.solid && (floor.isDeep?.() === true || floor.damages?.() === true);
  }

  /**
   * Iterates through all tiles linked to this multiblock (or just itself).
   * The result contains all linked tiles, including this tile itself.
   */
  getLinkedTiles(cons: (tile: Tile) => void): void {
    const block = this.block;
    if (block.isMultiblock()) {
      const size = block.size, o = block.sizeOffset;
      for (let dx = 0; dx < size; dx++) {
        for (let dy = 0; dy < size; dy++) {
          const other = world.tile(this.x + dx + o, this.y + dy + o);
          if (other !== null) cons(other);
        }
      }
    } else {
      cons(this);
    }
  }

  getLinkedTilesArray(out: Tile[]): Tile[] {
    out.length = 0;
    this.getLinkedTiles((t) => out.push(t));
    return out;
  }

  getLinkedTilesAs(block: Block, out: Tile[]): Tile[] {
    out.length = 0;
    this.getLinkedTilesAsCons(block, (t) => out.push(t));
    return out;
  }

  getLinkedTilesAsCons(block: Block, cons: (tile: Tile) => void): void {
    if (block.isMultiblock()) {
      const size = block.size, o = block.sizeOffset;
      for (let dx = 0; dx < size; dx++) {
        for (let dy = 0; dy < size; dy++) {
          const other = world.tile(this.x + dx + o, this.y + dy + o);
          if (other !== null) cons(other);
        }
      }
    } else {
      cons(this);
    }
  }

  getHitbox(rect: Rect): Rect {
    const s = this.block.size * tilesize;
    return rect.set(this.drawx() - s / 2, this.drawy() - s / 2, s, s);
  }

  getBounds(rect: Rect): Rect {
    return rect.set(this.x * tilesize - tilesize / 2, this.y * tilesize - tilesize / 2, tilesize, tilesize);
  }

  nearbyPoint(relative: Point2): Tile | null {
    return world.tile(this.x + relative.x, this.y + relative.y);
  }

  nearby(dx: number, dy: number): Tile | null {
    return world.tile(this.x + dx, this.y + dy);
  }

  nearbyRot(rotation: number): Tile | null {
    switch (rotation) {
      case 0: return world.tile(this.x + 1, this.y);
      case 1: return world.tile(this.x, this.y + 1);
      case 2: return world.tile(this.x - 1, this.y);
      case 3: return world.tile(this.x, this.y - 1);
      default: return null;
    }
  }

  nearbyBuild(rotation: number): Building | null {
    switch (rotation) {
      case 0: return world.build(this.x + 1, this.y);
      case 1: return world.build(this.x, this.y + 1);
      case 2: return world.build(this.x - 1, this.y);
      case 3: return world.build(this.x, this.y - 1);
      default: return null;
    }
  }

  interactable(team: Team): boolean {
    return state.teams.canInteract(team, this.team());
  }

  /** @return the ore item on the overlay, else the floor's drop. */
  drop(): Item | null {
    const overlay = asFloor(this.overlay);
    const floor = asFloor(this.floor);
    return this.overlayID === 0 || overlay.itemDrop == null ? (floor.itemDrop ?? null) : overlay.itemDrop;
  }

  wallDrop(): Item | null {
    if (!this.block.solid) return null;
    if (this.block.itemDrop != null) return this.block.itemDrop;
    const overlay = asFloor(this.overlay);
    if (overlay.wallOre === true && !this.synthetic()) return overlay.itemDrop ?? null;
    return null;
  }

  shouldSaveData(): boolean {
    return asFloor(this.floor).saveData === true || asFloor(this.overlay).saveData === true || this.block.saveData === true;
  }

  staticDarkness(): number {
    return this.block.solid && this.block.fillsTile && !this.synthetic() ? this.data : 0;
  }

  /** @return whether this tile is solid for legged units. */
  legSolid(): boolean {
    return this.staticDarkness() >= 2 || (asFloor(this.floor).solid === true && this.blockID === 0);
  }

  /** @return true if these tiles are right next to each other. */
  adjacentTo(tile: Tile): boolean {
    return this.relativeTo(tile) !== -1;
  }

  relativeTo(tile: Tile): number;
  relativeTo(cx: number, cy: number): number;
  relativeTo(tileOrCx: Tile | number, cy?: number): number {
    if (typeof tileOrCx === 'number') return Tile.relativeToCoords(this.x, this.y, tileOrCx, cy!);
    return Tile.relativeToCoords(this.x, this.y, tileOrCx.x, tileOrCx.y);
  }

  /** Return relative rotation to a coordinate. Returns -1 if not near this tile. */
  static relativeToCoords(x: number, y: number, cx: number, cy: number): number {
    if (x === cx && y === cy - 1) return 1;
    if (x === cx && y === cy + 1) return 3;
    if (x === cx - 1 && y === cy) return 0;
    if (x === cx + 1 && y === cy) return 2;
    return -1;
  }

  /** Float variant (used for buildings/multiblocks). */
  static relativeToFloat(x: number, y: number, cx: number, cy: number): number {
    if (Math.abs(x - cx) > Math.abs(y - cy)) {
      if (x <= cx - 1) return 0;
      if (x >= cx + 1) return 2;
    } else {
      if (y <= cy - 1) return 1;
      if (y >= cy + 1) return 3;
    }
    return -1;
  }

  absoluteRelativeTo(cx: number, cy: number): number {
    const size = this.block.size;
    if (size % 2 === 1) {
      if (Math.abs(this.x - cx) > Math.abs(this.y - cy)) {
        if (this.x <= cx - 1) return 0;
        if (this.x >= cx + 1) return 2;
      } else {
        if (this.y <= cy - 1) return 1;
        if (this.y >= cy + 1) return 3;
      }
    } else {
      if (Math.abs(this.x - cx + 0.5) > Math.abs(this.y - cy + 0.5)) {
        if (this.x + 0.5 <= cx - 1) return 0;
        if (this.x + 0.5 >= cx + 1) return 2;
      } else {
        if (this.y + 0.5 <= cy - 1) return 1;
        if (this.y + 0.5 >= cy + 1) return 3;
      }
    }
    return -1;
  }

  /** Flammability of this tile, used for fire calculations. */
  getFlammability(): number {
    const floor = asFloor(this.floor);
    if (this.blockID === 0) {
      if (floor.liquidDrop != null) return floor.liquidDrop.flammability;
      return 0;
    } else if (this.build !== null) {
      const block = this.block;
      let result = 0;

      if (block.hasItems && this.build.items !== null && this.build.items.total > 0) {
        result +=
          (this.build.items.sum((item, amount) => item.flammability * amount) /
            Math.max(block.itemCapacity, 1)) * Mathf.clamp(block.itemCapacity / 2.4, 1, 3);
      }

      if (block.hasLiquids && this.build.liquids !== null) {
        result +=
          (this.build.liquids.sum((liquid, amount) => (liquid.flammability * amount) / 1.6) /
            Math.max(block.liquidCapacity, 1)) * Mathf.clamp(block.liquidCapacity / 30, 1, 2);
      }

      return result;
    }
    return 0;
  }

  inMapArea(): boolean {
    const r = state.rules;
    if (!r.limitMapArea) return true;
    return new Rect(r.limitX, r.limitY, r.limitWidth, r.limitHeight).contains(this.x, this.y);
  }

  /** @return all extra tile data, packed into a single long. */
  getPackedData(): bigint {
    return TilePacking.pack(this.extraData, this.data, this.floorData, this.overlayData);
  }

  setPackedData(packed: bigint): void {
    this.extraData = TilePacking.extraData(packed);
    this.data = TilePacking.data(packed);
    this.floorData = TilePacking.floorData(packed);
    this.overlayData = TilePacking.overlayData(packed);
  }

  toString(): string {
    return `${this.floor.name}:${this.block.name}:${this.overlay.name}[${this.x},${this.y}] entity=${this.build === null ? 'null' : 'Building'}:${this.team()}`;
  }

  // ---------------------------------------------------------------------
  // internals (protected in Java)
  // ---------------------------------------------------------------------

  protected preChanged(): void {
    this.firePreChanged();

    if (this.build !== null) {
      // only call removed() for the center block - this only gets called once.
      this.build.onRemoved();
      this.build.removeFromProximity();

      // remove this tile's dangling entities
      if (this.build.block!.isMultiblock()) {
        const cx = this.build.tileX;
        const cy = this.build.tileY;
        const size = this.build.block!.size;
        const offsetx = -Math.trunc((size - 1) / 2);
        const offsety = -Math.trunc((size - 1) / 2);
        for (let dx = 0; dx < size; dx++) {
          for (let dy = 0; dy < size; dy++) {
            const other = world.tile(cx + dx + offsetx, cy + dy + offsety);
            if (other !== null) {
              // reset entity and block *manually* - thus, preChanged() will not
              // be called anywhere else, for multiblocks
              if (other !== this) {
                // do not remove own entity so it can be processed in changed()
                other.firePreChanged();

                other.build = null;
                other.blockID = 0;

                // manually call changed event
                other.fireChanged();
              }
            }
          }
        }
      }
    }
  }

  protected changeBuild(team: Team, entityprov: () => Building, rotation: number): void {
    if (this.build !== null) {
      const size = this.build.block!.size;
      this.build.remove();
      this.build = null;

      // update edge entities
      const tileSet = new Set<Building>();
      for (const edge of Edges.getEdges(size)) {
        const other = world.build(this.x + edge.x, this.y + edge.y);
        if (other !== null) {
          tileSet.add(other);
        }
      }

      // update proximity, since the multiblock was just removed
      for (const t of tileSet) {
        t.updateProximity();
      }
    }

    if (this.block.hasBuilding()) {
      this.build = entityprov().init(this, team, this.block.update && !state.isEditor, rotation);
    }
  }

  protected changed(): void {
    if (!world.isGenerating()) {
      if (this.build !== null) {
        this.build.updateProximity();
      } else {
        // since the entity won't update proximity for us, update proximity for
        // all nearby tiles manually
        for (const p of Geometry.d4) {
          const tile = world.build(this.x + p.x, this.y + p.y);
          if (tile !== null && !tile.tile!.changing) {
            tile.onProximityUpdate();
          }
        }
      }
    }

    this.fireChanged();

    // recache when static block is added
    if (this.block.isStatic()) {
      this.recache();
    }
  }

  protected fireChanged(): void {
    if (!world.isGenerating()) {
      tileChangeEvent.set(this);
      Events.fire(tileChangeEvent);
    }
  }

  protected firePreChanged(): void {
    if (!world.isGenerating()) {
      tilePreChangeEvent.set(this);
      Events.fire(tilePreChangeEvent);
    }
  }
}

/**
 * The air block (id 0). `Blocks.air` is defined by content/blocks.ts; resolve
 * lazily so this module does not depend on the content wave at import time.
 */
export function airBlock(): Block {
  const air = content.getByName<Block>(ContentType.block, 'air');
  if (air !== null) return air;
  const byID = content.get<Block>(ContentType.block, 0);
  if (byID !== undefined) return byID;
  throw new Error('Tile: no air block registered (content/blocks.ts must register "air" first)');
}

/**
 * Vars.emptyTile — a tile at (Short.MAX_VALUE - 20, Short.MAX_VALUE - 20)
 * (Java Vars.java:387) used for payload buildings; BuildingComp compares by
 * identity (`tile == emptyTile`).
 */
export const emptyTile = new Tile(32767 - 20, 32767 - 20);

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

/** A tile container. */
export class Tiles implements Iterable<Tile> {
  readonly width: number;
  readonly height: number;
  readonly array: (Tile | null)[];

  /** generator scratch state (World generators / MapIO). Java: long[]; these are opaque state slots. */
  tmpFloorState: Float64Array | null = null;
  tmpBlockState: Float64Array | null = null;

  constructor(width: number, height: number) {
    this.array = new Array<Tile | null>(width * height).fill(null);
    this.width = width;
    this.height = height;
  }

  getTmpFloorState(pos: number): number {
    return this.tmpFloorState === null ? 0 : this.tmpFloorState[pos];
  }

  setTmpFloorState(pos: number, value: number): void {
    if (this.tmpFloorState === null || this.tmpFloorState.length !== this.array.length) {
      this.tmpFloorState = new Float64Array(this.array.length);
    }
    this.tmpFloorState[pos] = value;
  }

  getTmpBlockState(pos: number): number {
    return this.tmpBlockState === null ? 0 : this.tmpBlockState[pos];
  }

  setTmpBlockState(pos: number, value: number): void {
    if (this.tmpBlockState === null || this.tmpBlockState.length !== this.array.length) {
      this.tmpBlockState = new Float64Array(this.array.length);
    }
    this.tmpBlockState[pos] = value;
  }

  each(cons: (x: number, y: number) => void): void {
    for (let x = 0; x < this.width; x++) {
      for (let y = 0; y < this.height; y++) {
        cons(x, y);
      }
    }
  }

  /** fills this tile set with empty air tiles. */
  fill(): void {
    for (let i = 0; i < this.array.length; i++) {
      this.array[i] = new Tile(i % this.width, Math.trunc(i / this.width));
    }
  }

  /** set a tile at a position; does not range-check. use with caution. */
  set(x: number, y: number, tile: Tile): void {
    this.array[y * this.width + x] = tile;
  }

  /** set a tile at a raw array position; used for fast iteration / 1-D loops. */
  seti(i: number, tile: Tile): void {
    this.array[i] = tile;
  }

  /** @return whether these coordinates are in bounds. */
  in(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  /** @return a tile at coordinates, or null if out of bounds. */
  get(x: number, y: number): Tile | null {
    return x < 0 || x >= this.width || y < 0 || y >= this.height ? null : (this.array[y * this.width + x] ?? null);
  }

  /** @return a tile at coordinates; throws if out of bounds. */
  getn(x: number, y: number): Tile {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      throw new Error(`${x}, ${y} out of bounds: width=${this.width}, height=${this.height}`);
    }
    return this.array[y * this.width + x]!;
  }

  /** @return a tile at coordinates, clamped. */
  getc(x: number, y: number): Tile {
    x = Mathf.clamp(x, 0, this.width - 1);
    y = Mathf.clamp(y, 0, this.height - 1);
    return this.array[y * this.width + x]!;
  }

  /** @return a tile at an iteration index [0, width*height). */
  geti(idx: number): Tile {
    return this.array[idx]!;
  }

  /** @return a tile at a packed Point2 position (not equivalent to geti). */
  getp(pos: number): Tile | null {
    return this.get(Point2.x(pos), Point2.y(pos));
  }

  eachTile(cons: (tile: Tile) => void): void {
    for (const tile of this.array) {
      if (tile !== null) cons(tile);
    }
  }

  [Symbol.iterator](): Iterator<Tile> {
    let index = 0;
    const array = this.array;
    return {
      next(): IteratorResult<Tile> {
        while (index < array.length) {
          const tile = array[index++];
          if (tile !== null) return { value: tile, done: false };
        }
        return { value: undefined as unknown as Tile, done: true };
      },
    };
  }
}
