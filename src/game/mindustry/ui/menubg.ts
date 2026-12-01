/**
 * MenuRenderer — 1:1 port of mindustry.graphics.MenuRenderer (v159.7).
 *
 * Java reference: mindustry/core/src/mindustry/graphics/MenuRenderer.java
 *   - generate()  (L42-168):  a 100×50 (desktop) tile world picked by
 *     Simplex/Ridged noise from the same floor/wall/ore block sets, with
 *     heat / tech / tendril variants and two random ore types;
 *   - cache()     (L170-209): floors + ore overlays, a wall-shadow
 *     FrameBuffer (1 black quad per wall tile, blitted offset (-4,-4)
 *     world units under the wall pass) and the wall sprites themselves;
 *   - render()    (L211-240): camera centered on the world center, view
 *     size screen/max(Scl.scl(4), max(screenW/((w-1)·8), screenH/((h-1)·8))),
 *     then a full-screen black 0.3 overlay on top;
 *   - drawFlyers()/flyers() (L242-271): one random UnitType from the Java
 *     list, count = chance(0.2) ? random(35) : random(15), drifting along
 *     rotation 45° at type speed with an absin wobble, drawn with the
 *     UnitType.draw subset (soft shadow, engines, body, team cell).
 *
 * Port notes:
 *  - The menu background is drawn from the Scene (y-down screen projection),
 *    so the y-up world camera of Java render() is folded into a world→screen
 *    mapping here (see worldX/worldY in render()) and sprite rotations are
 *    negated (90 - rotation instead of rotation - 90).
 *  - Java caches the static tile passes into a SpriteCache; here the resolved
 *    floor/edge/overlay/wall regions are precomputed per tile in cache()
 *    (the same regions every frame) and submitted as quads — the same
 *    per-frame approach the in-game BlockRenderer uses.
 *  - Shadows (W7-2): Java renders the wall shadows into a 100×50 FrameBuffer
 *    (1 texel per tile, black α=1 on transparent) and blits the WHOLE texture
 *    over the world offset (-4,-4) — arc FrameBuffer textures are
 *    LINEAR-filtered (FrameBuffer.java L136), so every shadow edge feathers
 *    across a full tile. The old port drew one hard α=1 black quad per wall
 *    tile, which turned dense wall clusters into stair-stepped pure-black
 *    voids (the reported "black gaps"). The shadow pass is now the same
 *    single linear-filtered blit: one 100×50 texture (row r = tile y r,
 *    uploaded unflipped) drawn as one quad centered at (W·ts/2-4, H·ts/2-4).
 *  - Flyer shadows (W7-2): Java UnitType.drawShadow (L1650-1663) draws
 *    shadowRegion == fullIcon — the unit's OWN sprite — tinted Pal.shadow
 *    (0,0,0,0.22) at world offset (shadowTX, shadowTY) = (-12,-13), rotated
 *    rotation-90; the old circle-shadow stand-in is replaced with that.
 *  - Floor drawing follows Java Floor.drawBase (L238-251): variant main
 *    sprite + drawEdges (L352-396, block-id blenders/dirs, id sort,
 *    '<name>-edge' 96×96 sprites split into a 3×3 grid at 32px) and the ore
 *    overlay via OverlayFloor.drawBase (a plain variant rect). All menu
 *    floors share CacheLayer.normal, so the cacheLayer equality checks in
 *    Floor.drawEdges are no-ops here.
 *  - Edge cell index (Java Floor.edge L410-412): drawBlended calls
 *    edge(x, y, 1 - point.x, 1 - point.y) = split[cx][cy] with cx = 1 - dx
 *    (image COLUMN) and cy = 1 + dy (image ROW, top-down). arc's split()
 *    indexes [column][row]; this port's grids are [row][col], so the cell
 *    is edges[1 + dy][1 - dx] — NOT edges[1 - dx][1 + dy] (that is the
 *    transpose; it drew vertical strips for horizontal neighbors and vice
 *    versa, which is what made the floor blending look torn/absent).
 *  - Walls follow Java StaticWall.drawBase (StaticWall.java L54-71): 50% of
 *    aligned 2×2 wall groups draw the '<name>-large' 64×64 sprite split
 *    into 2×2 (per-group seed randomSeed(pack(rx, ry)) < 0.5, all four
 *    tiles the same wall), the rest draw the per-tile variant; the wall
 *    quads are sized region.width · Draw.scl (8 world units for 32px
 *    sprites). StaticTree walls (spore-pine — the menu's only variants==0
 *    wall) follow StaticTree.drawBase: the 48px sprite cropped against
 *    adjacent wall neighbors (crop 8px/side, offset ±crop/2).
 *  - PRNG: Java Mathf.randomSeed* is seeded through arc's xorshift128+ Rand;
 *    this port uses the Java-LCG Rand from arc/util/math.ts (same
 *    distribution, different per-seed sequences — the menu seed is random
 *    per session in Java too, so no two sessions match anyway).
 */
import { Core } from '@/game/core';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Texture } from '@/game/arc/graphics/texture';
import { Simplex, Ridged } from '@/game/arc/util/noise';
import { Rand, Scl, Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Point2 } from '@/game/mindustry/world/tile';
import { Blocks } from '@/game/mindustry/content/blocks';
import { UnitTypes } from '@/game/mindustry/content/units';
import type { UnitType, UnitEngine } from '@/game/mindustry/content/units';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';

// ---------------------------------------------------------------------------
// Structural block shapes (subsets of content/blocks-def FloorBlock/Block —
// the concrete Blocks fields satisfy these structurally).
// ---------------------------------------------------------------------------

/** Floor / overlay blocks used by the menu (Floor subset). */
interface FloorLike {
  readonly id: number;
  readonly name: string;
  readonly variants: number;
  readonly blendGroup: FloorLike | null;
  readonly drawEdgeIn: boolean;
  readonly drawEdgeOut: boolean;
}

/** Wall blocks (StaticWall subset). */
interface WallLike {
  readonly id: number;
  readonly name: string;
  readonly variants: number;
}

/** One generated tile (Java CachedTile floor/overlay/block triple). */
interface MenuTile {
  floor: FloorLike;
  overlay: FloorLike | null;
  wall: WallLike | null;
}

/** Cached static draw list entry (the port's stand-in for Java's SpriteCache). */
interface CachedTile {
  floorRegion: TextureRegion | null;
  /** edge overlay quads drawn on this tile (Floor.drawEdges output) */
  edgeRegions: TextureRegion[];
  overlayRegion: TextureRegion | null;
  /** wall quad region — StaticWall large 2×2 cell, per-tile variant, or the
   *  (possibly neighbor-cropped) StaticTree sprite */
  wallRegion: TextureRegion | null;
  /** Java StaticTree draw offset in sprite px (× Draw.scl at draw time). */
  wallOffX: number;
  wallOffY: number;
  /** wall casts a shadow quad (world rect, offset Java (-4,-4)) */
  shadow: boolean;
}

// ---------------------------------------------------------------------------
// arc helpers (exact Java semantics)
// ---------------------------------------------------------------------------

/** Java Geometry.d8 — Floor.drawEdges neighbor iteration order. */
const d8x = [1, 1, 0, -1, -1, -1, 0, 1];
const d8y = [0, 1, 1, 1, 0, -1, -1, -1];

/** Java Geometry.d4 — StaticTree.drawBase crop neighbor order (e,n,w,s). */
const d4x = [1, 0, -1, 0];
const d4y = [0, 1, 0, -1];

/** arc Mathf seeded random (Mathf.java L297-324) on the Java-LCG Rand. */
const seedRand = new Rand();

/** Mathf.randomSeed(seed, min, max) — int overload (incl. isPowerOfTwo quirk). */
function randomSeedInt(seed: number, min: number, max: number): number {
  seedRand.setSeed(BigInt(Math.trunc(seed) | 0));
  if (max !== 0 && (max & (max - 1)) === 0) seedRand.nextInt(); // isPowerOfTwo(max)
  return seedRand.nextIntBound(max - min + 1) + min;
}

/** Mathf.randomSeedRange(seed, range) (L321-324). */
function randomSeedRange(seed: number, range: number): number {
  seedRand.setSeed(BigInt((Math.trunc(seed) | 0) * 99999));
  return range * (seedRand.nextFloat() - 0.5) * 2;
}

/** Mathf.randomSeed(seed) — float overload (L311-314). */
function randomSeedFloat(seed: number): number {
  seedRand.setSeed(BigInt((Math.trunc(seed) | 0) * 99999));
  return seedRand.nextFloat();
}

/** arc Mathf.chance (L240-242). */
function chance(d: number): boolean { return d >= 1 || Math.random() < d; }

/** arc Mathf.random(start, end) — float (L285-287). */
function random(min: number, max: number): number { return min + Math.random() * (max - min); }

/** arc Mathf.random(range) — int, inclusive (L245-247). */
function randomInt(range: number): number { return Math.floor(Math.random() * (range + 1)); }

/** Seq.random / Structs.random. */
function pick<T>(list: T[]): T { return list[Math.floor(Math.random() * list.length)]!; }

/** arc Mathf.absin(in, scl, mag) (L78-80): (sin(in/(scl·2))·mag + mag)/2. */
function absin(v: number, scl: number, mag: number): number {
  return (Math.sin(v / (scl * 2)) * mag + mag) / 2;
}

/** Angles.trnsx/trnsy (degrees → vector). */
function trnsx(angle: number, len: number): number { return Math.cos(angle * Mathf.radiansDeg) * len; }
function trnsy(angle: number, len: number): number { return Math.sin(angle * Mathf.radiansDeg) * len; }

/** Java Floor variant pick: Mathf.randomSeed(Point2.pack(x,y), 0, variants-1). */
function variantOf(x: number, y: number, variants: number): number {
  return randomSeedInt(Point2.pack(x, y), 0, Math.max(0, variants - 1));
}

/** Java Floor.blendId: blendGroup.id (blendGroup defaults to `this`). */
function blendId(floor: FloorLike): number {
  return (floor.blendGroup ?? floor).id;
}

/**
 * A pixel-space sub-rectangle of `src` as a new region (arc TextureRegion
 * split/crop math). `px0/py0` are the cell's top-left in IMAGE space; the v
 * coords follow the atlas loader's flip (image top = 1 - v2).
 */
function subRegion(src: TextureRegion, px0: number, py0: number, w: number, h: number): TextureRegion {
  const tex = src.texture!;
  const region = new TextureRegion();
  region.texture = tex;
  region.u = px0 / tex.width;
  region.u2 = (px0 + w) / tex.width;
  region.v = 1 - (py0 + h) / tex.height;
  region.v2 = 1 - py0 / tex.height;
  region.width = Math.round(w);
  region.height = Math.round(h);
  return region;
}

// ---------------------------------------------------------------------------
// MenuRenderer
// ---------------------------------------------------------------------------

/** Java MenuRenderer.darkness. */
const darkness = 0.3;

/** Java shadowTX/shadowTY (UnitType.java L44) — flyer shadow offset, world units. */
const shadowTX = -12, shadowTY = -13;
/** Java Pal.shadow (Pal.java L63) — the flyer shadow tint alpha. */
const palShadowAlpha = 0.22;

export class MenuRenderer {
  private readonly width = !Vars.mobile ? 100 : 60;
  private readonly height = !Vars.mobile ? 50 : 40;

  private tiles: MenuTile[] = [];
  private cache: CachedTile[] = [];
  private time = 0;
  private flyerRot = 45;
  private flyerCount = chance(0.2) ? randomInt(35) : randomInt(15);
  /** no longer random or "dynamic" (Java comment L32) — base-game flyers only */
  private flyerType: UnitType = pick([
    UnitTypes.flare, UnitTypes.horizon, UnitTypes.zenith, UnitTypes.mono, UnitTypes.poly,
    UnitTypes.mega, UnitTypes.alpha, UnitTypes.beta, UnitTypes.gamma,
  ]);

  /** '<blendGroup.name>-edge' 3×3 split cache (Java Floor.load edges split). */
  private edgeCache = new Map<string, (TextureRegion | null)[][] | null>();
  /** '<name>-large' 2×2 split cache (Java StaticWall.load large split). */
  private largeCache = new Map<string, (TextureRegion | null)[][] | null>();
  /** unresolved atlas region names seen by cache() (dev diagnostic). */
  private unresolvedRegions: string[] = [];
  /**
   * Java's `shadows` FrameBuffer, rebuilt as a plain texture: 100×50 RGBA,
   * one texel per tile (black α=1 on wall tiles, transparent elsewhere).
   * Blitted once per frame with linear filtering — the feathered shadow
   * edges are the whole point (see the header notes).
   */
  private shadowTex: Texture | null = null;
  private shadowRegion: TextureRegion | null = null;

  constructor() {
    this.generate();
    this.cacheTiles();
  }

  // ── generate (Java L42-168) ──────────────────────────────────────────────

  private tile(x: number, y: number): MenuTile | null {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    return this.tiles[x + y * this.width] ?? null;
  }

  private generate(): void {
    const w = this.width, h = this.height;
    this.tiles = new Array<MenuTile>(w * h);

    // only uses base game ores now (Java comment L47)
    const ores: FloorLike[] = [
      Blocks.oreCopper, Blocks.oreLead, Blocks.oreScrap, Blocks.oreCoal, Blocks.oreTitanium, Blocks.oreThorium,
    ];
    const offset = randomInt(100000);
    const s1 = offset, s2 = offset + 1, s3 = offset + 2;
    const selected: [FloorLike, WallLike] = pick([
      [Blocks.sand, Blocks.sandWall],
      [Blocks.shale, Blocks.shaleWall],
      [Blocks.ice, Blocks.iceWall],
      [Blocks.sand, Blocks.sandWall],
      [Blocks.shale, Blocks.shaleWall],
      [Blocks.ice, Blocks.iceWall],
      [Blocks.moss, Blocks.sporePine],
      [Blocks.dirt, Blocks.dirtWall],
      [Blocks.dacite, Blocks.daciteWall],
    ] as [FloorLike, WallLike][]);
    const selected2: [FloorLike, WallLike] = pick([
      [Blocks.basalt, Blocks.duneWall],
      [Blocks.basalt, Blocks.duneWall],
      [Blocks.stone, Blocks.stoneWall],
      [Blocks.stone, Blocks.stoneWall],
      [Blocks.moss, Blocks.sporeWall],
      [Blocks.salt, Blocks.saltWall],
    ] as [FloorLike, WallLike][]);

    const ore1 = pick(ores);
    ores.splice(ores.indexOf(ore1), 1);
    const ore2 = pick(ores);

    const tr1 = random(0.65, 0.85);
    const tr2 = random(0.65, 0.85);
    const doheat = chance(0.25);
    const tendrils = chance(0.25);
    const tech = chance(0.25);
    const secSize = 10;

    const floord = selected[0], walld = selected[1];
    const floord2 = selected2[0], walld2 = selected2[1];

    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let floor: FloorLike = floord;
        let ore: FloorLike | null = null;
        let wall: WallLike | null = null;

        if (Simplex.noise2d(s1, 3, 0.5, 1 / 20.0, x, y) > 0.5) {
          wall = walld;
        }

        if (Simplex.noise2d(s3, 3, 0.5, 1 / 20.0, x, y) > 0.5) {
          floor = floord2;
          if (wall != null) {
            wall = walld2;
          }
        }

        if (Simplex.noise2d(s2, 3, 0.3, 1 / 30.0, x, y) > tr1) {
          ore = ore1;
        }

        if (Simplex.noise2d(s2, 2, 0.2, 1 / 15.0, x, y + 99999) > tr2) {
          ore = ore2;
        }

        if (doheat) {
          const heat = Simplex.noise2d(s3, 4, 0.6, 1 / 50.0, x, y + 9999);
          const base = 0.65;

          if (heat > base) {
            ore = null;
            wall = null;
            floor = Blocks.basalt;

            if (heat > base + 0.1) {
              floor = Blocks.hotrock;

              if (heat > base + 0.15) {
                floor = Blocks.magmarock;
              }
            }
          }
        }

        if (tech) {
          const mx = x % secSize, my = y % secSize;
          const sclx = Math.floor(x / secSize), scly = Math.floor(y / secSize);
          if (Simplex.noise2d(s1, 2, Math.fround(1 / 10), Math.fround(0.5), sclx, scly) > 0.4
            && (mx === 0 || my === 0 || mx === secSize - 1 || my === secSize - 1)) {
            floor = Blocks.darkPanel3;
            if (Mathf.dst(mx, my, secSize / 2, secSize / 2) > secSize / 2 + 1) {
              floor = Blocks.darkPanel4;
            }

            if (wall != null && chance(0.7)) {
              wall = Blocks.darkMetal;
            }
          }
        }

        if (tendrils) {
          if (Ridged.noise2d(1 + offset, x, y, Math.fround(1 / 17)) > 0) {
            floor = chance(0.2) ? Blocks.sporeMoss : Blocks.moss;

            if (wall != null) {
              wall = Blocks.sporeWall;
            }
          }
        }

        this.tiles[x + y * w] = { floor, overlay: ore, wall };
      }
    }
  }

  // ── cache (Java L170-209 + Floor.drawBase resolution) ────────────────────

  /** The block's variant region name (Block.load / Floor.load naming). */
  private variantRegion(floor: { name: string; variants: number }, x: number, y: number): TextureRegion | null {
    const atlas = Core.atlas;
    if (atlas == null) return null;
    const name = floor.variants === 0
      ? floor.name
      : `${floor.name}${variantOf(x, y, floor.variants) + 1}`;
    return atlas.opt(name);
  }

  /**
   * Java Floor.load: `if(atlas.has(name + "-edge")) edges = find(name + "-edge")
   * .split(tsize, tsize)` — the 96×96 edge sprite split into a 3×3 grid (32px
   * cells). The grid belongs to the block's blendGroup (Java Floor.edges →
   * blendGroup.asFloor().edges); a floor whose group has no edge sprite has
   * NO grid (null), exactly like Java's null `edges` field.
   */
  private edgeGrid(floor: FloorLike): (TextureRegion | null)[][] | null {
    const key = (floor.blendGroup ?? floor).name;
    const cached = this.edgeCache.get(key);
    if (cached !== undefined) return cached;

    const atlas = Core.atlas;
    let result: (TextureRegion | null)[][] | null = null;
    const src = atlas != null ? atlas.opt(`${key}-edge`) : null;
    if (src != null && src.texture != null) {
      result = this.splitGrid(src, 3, 3);
    }
    this.edgeCache.set(key, result);
    return result;
  }

  /**
   * Java StaticWall.load: `int size = large.width / 2; split = large.split(size,
   * size)` — the 64×64 "-large" wall sprite halved into a 2×2 grid (32px cells).
   * Null when the wall has no "-large" region (StaticTree / spore-pine).
   */
  private largeGrid(wall: WallLike): (TextureRegion | null)[][] | null {
    const cached = this.largeCache.get(wall.name);
    if (cached !== undefined) return cached;

    const atlas = Core.atlas;
    let result: (TextureRegion | null)[][] | null = null;
    const src = atlas != null ? atlas.opt(`${wall.name}-large`) : null;
    if (src != null && src.texture != null && src.width > 1) {
      const size = Math.floor(src.width / 2);
      result = this.splitGrid(src, Math.max(1, Math.floor(src.width / size)), Math.max(1, Math.floor(src.height / size)));
    }
    this.largeCache.set(wall.name, result);
    return result;
  }

  /**
   * Splits `src` into a rows×cols grid of equal cells, grid[row][col] in image
   * space (arc TextureRegion.split is [col][row] — this port stores the
   * transpose; all index sites account for it). UV convention matches the
   * atlas loader (v flipped: image-space top = 1 - v2).
   */
  private splitGrid(src: TextureRegion, cols: number, rows: number): (TextureRegion | null)[][] {
    const tex = src.texture!;
    const px0 = src.u * tex.width;
    const py0 = (1 - src.v2) * tex.height;
    const cw = (src.u2 - src.u) * tex.width / cols;
    const ch = (src.v2 - src.v) * tex.height / rows;
    const grid: (TextureRegion | null)[][] = [];
    for (let row = 0; row < rows; row++) {
      const rrow: (TextureRegion | null)[] = [];
      for (let col = 0; col < cols; col++) {
        rrow.push(subRegion(src, px0 + col * cw, py0 + row * ch, cw, ch));
      }
      grid.push(rrow);
    }
    return grid;
  }

  /** Java Floor.doEdge (L415-417): other.realBlendId > realBlendId(tile) || edges == null. */
  private doEdge(floor: FloorLike, ob: FloorLike): boolean {
    return blendId(ob) > blendId(floor) || this.edgeGrid(floor) == null;
  }

  /** Java Floor.drawEdges + drawBlended (L352-396) for one tile. */
  private buildEdges(x: number, y: number, floor: FloorLike, out: TextureRegion[]): void {
    const tile = this.tile(x, y)!;
    const blenders: FloorLike[] = [];
    const blended = new Set<number>();
    const dirs = [0, 0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < 8; i++) {
      const other = this.tile(x + d8x[i], y + d8y[i]);
      if (other == null) continue;
      // Java: ob = (this == tile.floor() || other.overlay() == air) ? other.floor() : other.overlay()
      const ob: FloorLike = (floor === tile.floor || other.overlay == null)
        ? other.floor
        : other.overlay;

      if (ob.drawEdgeOut && this.doEdge(floor, ob) && this.edgeGrid(ob) != null) {
        // Java tracks blenders/dirs by BLOCK id (ob.id), not blendGroup id —
        // two floors sharing a blendGroup (hotrock/magmarock → basalt) each
        // draw their own edge pieces.
        if (!blended.has(ob.id)) {
          blended.add(ob.id);
          blenders.push(ob);
        }
        dirs[i] = ob.id;
      }
    }

    // Java drawBlended sorts by id (the +99999 tile.floor priority never
    // applies here — drawEdges is only reached from Floor.drawBase where
    // this == tile.floor()).
    blenders.sort((a, b) => a.id - b.id);

    for (const blender of blenders) {
      const edges = this.edgeGrid(blender)!;
      for (let i = 0; i < 8; i++) {
        const other = this.tile(x + d8x[i], y + d8y[i]);
        if (other == null) continue;
        const ob: FloorLike = (floor === tile.floor || other.overlay == null)
          ? other.floor
          : other.overlay;

        if (ob === blender && dirs[i] === blender.id) {
          // Java edge(x, y, 1 - point.x, 1 - point.y) = split[cx][cy] with
          // cx = 1 - point.x (image column) and cy = 2 - (1 - point.y) =
          // 1 + point.y (image row, top-down). This port's grids are
          // [row][col] → edges[1 + dy][1 - dx].
          out.push(edges[1 + d8y[i]]![1 - d8x[i]]!);
        }
      }
    }
  }

  /**
   * Java StaticWall.eq (StaticWall.java L107-112): the aligned 2×2 group at
   * (rx, ry) is fully this wall (and inside the world).
   */
  private wallEq(rx: number, ry: number, wall: WallLike): boolean {
    if (rx >= this.width - 1 || ry >= this.height - 1) return false;
    const a = this.tile(rx, ry), b = this.tile(rx + 1, ry),
      c = this.tile(rx, ry + 1), d = this.tile(rx + 1, ry + 1);
    return a != null && a.wall === wall && b != null && b.wall === wall
      && c != null && c.wall === wall && d != null && d.wall === wall;
  }

  /**
   * Resolves the wall quad for one tile — Java StaticWall.drawBase
   * (StaticWall.java L54-71) for StaticWalls (the menu's variants ≥ 1 walls)
   * and StaticTree.drawBase (StaticTree.java L21-51) for StaticTree
   * (spore-pine — the menu's only variants == 0 wall).
   *
   * StaticWall: 50% of aligned 2×2 same-wall groups draw the "-large" sprite
   * cell split[tile.x % 2][1 - tile.y % 2] (port grid [row][col] →
   * [1 - y%2][x%2]); otherwise the seeded variant (or base) region.
   *
   * StaticTree: the base sprite cropped by `crop = (w - tilesize*4)/2` px on
   * every side that touches a StaticWall neighbor (all menu walls are
   * StaticWall subtypes, so any non-null neighbor wall counts), shifted by
   * ±crop/2 px away from that side — the offsets are stored in sprite px and
   * scaled by Draw.scl at draw time exactly like Java.
   */
  private wallQuad(x: number, y: number, wall: WallLike): { region: TextureRegion; offX: number; offY: number } | null {
    const atlas = Core.atlas;
    if (atlas == null) return null;

    if (wall.variants === 0) {
      // StaticTree (spore-pine)
      const base = atlas.opt(wall.name);
      if (base == null || base.texture == null) return null;
      const tex = base.texture;
      const px0 = base.u * tex.width;
      const py0 = (1 - base.v2) * tex.height;
      const crop = (base.width - Vars.tilesize * 4) / 2;
      let cx = px0, cy = py0, cw = base.width, chh = base.height;
      let ox = 0, oy = 0;
      for (let i = 0; i < 4; i++) {
        const other = this.tile(x + d4x[i], y + d4y[i]);
        if (other == null || other.wall == null) continue;
        if (i === 0) { cw -= crop; ox -= crop / 2; }        // east: crop right
        else if (i === 1) { cy += crop; chh -= crop; oy -= crop / 2; } // north: crop top
        else if (i === 2) { cx += crop; cw -= crop; ox += crop / 2; }  // west: crop left
        else { chh -= crop; oy += crop / 2; }               // south: crop bottom
      }
      // no wall neighbor → the untouched sprite (Java Tmp.tr1.set(reg) copy)
      if (ox === 0 && oy === 0 && cw === base.width && chh === base.height) {
        return { region: base, offX: 0, offY: 0 };
      }
      return { region: subRegion(base, cx, cy, cw, chh), offX: ox, offY: oy };
    }

    // StaticWall: large 2×2 cell when the aligned group qualifies.
    const large = this.largeGrid(wall);
    const rx = Math.floor(x / 2) * 2;
    const ry = Math.floor(y / 2) * 2;
    if (large != null && large.length >= 2 && large[0] != null && large[0]!.length >= 2
      && this.wallEq(rx, ry, wall) && randomSeedFloat(Point2.pack(rx, ry)) < 0.5) {
      // Java split[tile.x % 2][1 - tile.y % 2] — split is [col][row], the
      // port grid is [row][col] → [1 - y%2][x%2].
      const cell = large[1 - (y % 2)]![x % 2]!;
      if (cell != null) return { region: cell, offX: 0, offY: 0 };
    }

    const region = this.variantRegion(wall, x, y);
    return region != null ? { region, offX: 0, offY: 0 } : null;
  }

  /** Java cache(): resolve every tile's static draw list. */
  private cacheTiles(): void {
    this.cache = new Array<CachedTile>(this.width * this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const tile = this.tiles[x + y * this.width]!;
        const edges: TextureRegion[] = [];
        if (tile.floor.drawEdgeIn) {
          this.buildEdges(x, y, tile.floor, edges);
        }
        const floorRegion = this.variantRegion(tile.floor, x, y);
        const overlayRegion = tile.overlay != null ? this.variantRegion(tile.overlay, x, y) : null;
        const wall = tile.wall != null ? this.wallQuad(x, y, tile.wall) : null;
        if (floorRegion == null) this.noteUnresolved(tile.floor.name);
        if (tile.overlay != null && overlayRegion == null) this.noteUnresolved(tile.overlay.name);
        if (tile.wall != null && wall == null) this.noteUnresolved(tile.wall.name);
        this.cache[x + y * this.width] = {
          floorRegion,
          edgeRegions: edges,
          overlayRegion,
          wallRegion: wall != null ? wall.region : null,
          wallOffX: wall != null ? wall.offX : 0,
          wallOffY: wall != null ? wall.offY : 0,
          shadow: tile.wall != null,
        };
      }
    }
    if (this.unresolvedRegions.length > 0) {
      // dev diagnostic — a null region leaves a black hole; Java's
      // atlas.find() would draw the error sprite instead.
      console.warn(`[MenuRenderer] unresolved atlas regions (${this.unresolvedRegions.length} tiles): ${[...new Set(this.unresolvedRegions)].join(', ')}`);
    }
  }

  private noteUnresolved(name: string): void {
    this.unresolvedRegions.push(name);
  }

  /**
   * Builds the shadow texture — Java cache() L170-184: an ortho FB of
   * (width × height) texels, one black α=1 `Fill.rect` per wall tile over a
   * clear background. One texel per tile; row r / column c = tile (y=r, x=c)
   * (uploaded UNflipped — texture row 0 samples at v=0, which the batch maps
   * to the quad's bottom edge, i.e. world y = 0).
   */
  private buildShadowTexture(): boolean {
    const batch = Draw.batch;
    if (batch == null) return false;
    const raw = batch.gl.raw;
    const w = this.width, h = this.height;
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (this.tiles[x + y * w]!.wall != null) {
          const o = (x + y * w) * 4;
          px[o] = 0; px[o + 1] = 0; px[o + 2] = 0; px[o + 3] = 255;
        }
      }
    }
    // arc FrameBuffer.createTexture: linear filtering + clamp to edge — the
    // linear filter is what feathers each shadow texel across its tile.
    // (flip-state save/restore like minimap/blockrenderer raw uploads)
    const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
    const tex = Texture.empty(raw, w, h); // default filter = linear, clamp
    tex.uploadSub(0, 0, w, h, px);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
    const region = new TextureRegion();
    region.texture = tex;
    region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
    region.width = w; region.height = h;
    this.shadowTex = tex;
    this.shadowRegion = region;
    return true;
  }

  // ── render (Java L211-240) ───────────────────────────────────────────────

  // W8-B TEMP DIAGNOSTIC — remove before final
  private diagFrame = 0;

  render(): void {
    const graphics = Core.graphics;
    const atlas = Core.atlas;
    if (graphics == null || atlas == null || Draw.batch == null) return;

    this.time += Time.delta;

    // W8-B TEMP DIAGNOSTIC — log the first 2 frames' draw parameters
    if (this.diagFrame < 2) {
      this.diagFrame++;
      const nm = (r: TextureRegion | null): string => r == null ? 'null'
        : `${(r as unknown as { name?: string }).name ?? 'anon'}@${r.width}x${r.height}`;
      const batch = Draw.batch as unknown as { transformIsIdentity: boolean; transform: ArrayLike<number> };
      const log: string[] = [
        `[W8B diag] frame=${this.diagFrame} screen=${graphics.width}x${graphics.height} ts=${Vars.tilesize}`,
        `scaling=${Math.max(Scl.sclx(4), Math.max(graphics.width / ((this.width - 1) * Vars.tilesize), graphics.height / ((this.height - 1) * Vars.tilesize)))} Draw.scl=${Draw.scl}`,
        `batch.transformIsIdentity=${batch.transformIsIdentity} transform=${batch.transformIsIdentity ? 'identity' : JSON.stringify(Array.from(batch.transform))}`,
        `flyerType=${this.flyerType.name} flyerCount=${this.flyerCount}`,
      ];
      // visible-area category census + samples
      const scaling0 = Math.max(Scl.sclx(4),
        Math.max(graphics.width / ((this.width - 1) * Vars.tilesize), graphics.height / ((this.height - 1) * Vars.tilesize)));
      const viewW0 = graphics.width / scaling0, viewH0 = graphics.height / scaling0;
      const camX0 = this.width * Vars.tilesize / 2, camY0 = this.height * Vars.tilesize / 2;
      const x0 = Math.max(0, Math.floor((camX0 - viewW0 / 2) / Vars.tilesize));
      const x1 = Math.min(this.width - 1, Math.ceil((camX0 + viewW0 / 2) / Vars.tilesize));
      const y0 = Math.max(0, Math.floor((camY0 - viewH0 / 2) / Vars.tilesize));
      const y1 = Math.min(this.height - 1, Math.ceil((camY0 + viewH0 / 2) / Vars.tilesize));
      let nf = 0, ne = 0, no = 0, nw = 0;
      const sf: string[] = [], se: string[] = [], so: string[] = [], sw: string[] = [];
      for (let y = y0; y <= y1 && (sf.length < 3 || se.length < 3); y++) {
        for (let x = x0; x <= x1; x++) {
          const c = this.cache[x + y * this.width]!;
          if (c.floorRegion != null) { nf++; if (sf.length < 3) sf.push(`${nm(c.floorRegion)}@(${x},${y})`); }
          ne += c.edgeRegions.length;
          if (c.edgeRegions.length > 0 && se.length < 3) se.push(`${c.edgeRegions.length}x ${nm(c.edgeRegions[0])}@(${x},${y})`);
          if (c.overlayRegion != null) { no++; if (so.length < 3) so.push(`${nm(c.overlayRegion)}@(${x},${y})`); }
          if (c.wallRegion != null) { nw++; if (sw.length < 3) sw.push(`${nm(c.wallRegion)}@(${x},${y})`); }
        }
      }
      log.push(`visible tiles x${x0}-${x1} y${y0}-${y1} => floors=${nf} edgeQuads=${ne} overlays=${no} walls=${nw}`);
      log.push(`floor samples: ${sf.join(' | ')}`);
      log.push(`edge samples: ${se.join(' | ')}`);
      log.push(`overlay samples: ${so.join(' | ')}`);
      log.push(`wall samples: ${sw.join(' | ')}`);
      const logoR = atlas.opt('logo');
      log.push(`logo region: ${logoR == null ? 'MISSING' : nm(logoR)}`);
      console.log(log.join('\n'));
    }

    const screenW = graphics.width, screenH = graphics.height;
    const ts = Vars.tilesize;

    // Java: scaling = max(Scl.scl(4), max(w/((width-1)*ts), h/((height-1)*ts)))
    const scaling = Math.max(Scl.sclx(4),
      Math.max(screenW / ((this.width - 1) * ts), screenH / ((this.height - 1) * ts)));

    // camera.position.set(width*ts/2, height*ts/2); camera.resize(w/scaling, h/scaling)
    const camX = this.width * ts / 2;
    const camY = this.height * ts / 2;
    const viewW = screenW / scaling, viewH = screenH / scaling;

    // world (y-up) → screen (y-down)
    const worldX = (wx: number): number => screenW / 2 + (wx - camX) * scaling;
    const worldY = (wy: number): number => screenH / 2 - (wy - camY) * scaling;

    const size = ts * scaling;

    // visible tile range (the camera crop in Java's projection)
    const x0 = Math.max(0, Math.floor((camX - viewW / 2) / ts));
    const x1 = Math.min(this.width - 1, Math.ceil((camX + viewW / 2) / ts));
    const y0 = Math.max(0, Math.floor((camY - viewH / 2) / ts));
    const y1 = Math.min(this.height - 1, Math.ceil((camY + viewH / 2) / ts));

    // floor cache pass (floors + edges + ore overlays)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cached = this.cache[x + y * this.width]!;
        const sx = worldX(x * ts + ts / 2);
        const sy = worldY(y * ts + ts / 2);
        if (cached.floorRegion != null) {
          Draw.rect(cached.floorRegion, sx, sy, size, size);
        }
        for (let i = 0; i < cached.edgeRegions.length; i++) {
          Draw.rect(cached.edgeRegions[i], sx, sy, size, size);
        }
        if (cached.overlayRegion != null) {
          Draw.rect(cached.overlayRegion, sx, sy, size, size);
        }
      }
    }

    // shadow pass (Java L226-229): the whole wall-shadow FrameBuffer blitted
    // as ONE linear-filtered quad centered (W·ts/2-4, H·ts/2-4) over
    // W·ts × H·ts world units — the bilinear filtering feathers every shadow
    // edge across a full tile exactly like Java's FBO blit (the old per-tile
    // hard black rects read as "black gaps" on dense wall clusters).
    if (this.shadowRegion == null) this.buildShadowTexture();
    if (this.shadowRegion != null) {
      Draw.color(); // Java blits with white — the texture carries the black
      Draw.rect(this.shadowRegion,
        worldX(this.width * ts / 2 - 4),
        worldY(this.height * ts / 2 - 4),
        this.width * ts * scaling, this.height * ts * scaling);
      Draw.color();
    }

    // wall cache pass (Java 2-arg Draw.rect sizing: region.width · Draw.scl —
    // 32px sprites = ts, the 48px spore-pine = 12 world units)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cached = this.cache[x + y * this.width]!;
        if (cached.wallRegion == null) continue;
        const region = cached.wallRegion;
        const w = region.width * Draw.scl;
        const h = region.height * Draw.scl;
        // Java StaticTree: drawx() + offX * Draw.scl (world y-up → screen y-down)
        Draw.rect(region,
          worldX(x * ts + ts / 2 + cached.wallOffX * Draw.scl),
          worldY(y * ts + ts / 2 + cached.wallOffY * Draw.scl),
          w * scaling, h * scaling);
      }
    }

    this.drawFlyers(worldX, worldY, scaling);

    // Java: Draw.color(0,0,0,darkness); Fill.crect(0,0,w,h)
    Draw.color(0, 0, 0, darkness);
    Fill.crect(0, 0, screenW, screenH);
    Draw.color();
  }

  // ── flyers (Java L242-271) ───────────────────────────────────────────────

  private drawFlyers(worldX: (wx: number) => number, worldY: (wy: number) => number, scaling: number): void {
    const atlas = Core.atlas;
    if (atlas == null) return;
    const type = this.flyerType;
    const ts = Vars.tilesize;

    // sample state (Java L243-247): elevation 1, sharded team, rotation 45°
    const tw = this.width * ts + ts;
    const th = this.height * ts + ts;
    const range = 500;
    const offset = -100;

    const teamColor = Team.sharded.color;
    const body = atlas.opt(type.name);
    // Java cellRegion (UnitType.load L1170): find(name + "-cell",
    // find("power-cell")) — e.g. flare has no own cell sprite and falls back
    // to the shared power-cell.
    const cell = type.drawCell
      ? (atlas.opt(`${type.name}-cell`) ?? atlas.opt('power-cell'))
      : null;

    for (let i = 0; i < this.flyerCount; i++) {
      // Tmp.v1.trns(flyerRot, time * speed)
      const drift = this.time * type.speed;
      const mx = trnsx(this.flyerRot, drift);
      const my = trnsy(this.flyerRot, drift);

      const wx = (randomSeedRange(i, range) + mx
        + absin(this.time + randomSeedRange(i + 2, 500), 10, 3.4) + offset)
        % (tw + randomSeedInt(i + 5, 0, 500));
      const wy = (randomSeedRange(i + 1, range) + my
        + absin(this.time + randomSeedRange(i + 3, 500), 10, 3.4) + offset)
        % th;

      const sx = worldX(wx);
      const sy = worldY(wy);

      // Java UnitType.drawShadow (L1650-1663): shadowRegion == fullIcon — the
      // unit's own sprite tinted Pal.shadow (0,0,0,0.22), at world offset
      // (shadowTX, shadowTY) = (-12,-13), rotated rotation-90. e = 1 (the
      // sample's elevation is clamped to 1), shadowAlpha = 1 (canShadow
      // floors — it jumps to dest on the first frame).
      if (body != null) {
        const sw = body.width * Draw.scl * scaling;
        const shh = body.height * Draw.scl * scaling;
        Draw.color(0, 0, 0, palShadowAlpha);
        Draw.rect(body,
          sx + shadowTX * scaling,
          sy - shadowTY * scaling,
          sw, shh, 90 - this.flyerRot);
        Draw.color();
      }

      // UnitType.draw subset, world rotation → screen rotation (negated).
      // engines (Java UnitEngine.draw, L2015-2051)
      const rot = this.flyerRot - 90;
      const engineColor = type.engineColor ?? teamColor;
      for (let e = 0; e < type.engines.length; e++) {
        const engine: UnitEngine = type.engines[e];
        const ex = engine.x * Math.cos(rot * Mathf.radiansDeg) - engine.y * Math.sin(rot * Mathf.radiansDeg);
        const ey = engine.x * Math.sin(rot * Mathf.radiansDeg) + engine.y * Math.cos(rot * Mathf.radiansDeg);
        const rad = (engine.radius + absin(Time.time, 2, engine.radius / 4));

        Draw.color(engineColor);
        Fill.circle(sx + ex * scaling, sy - ey * scaling, rad * scaling);
        const ang = rot + engine.rotation;
        Draw.color(type.engineColorInner);
        Fill.circle(
          sx + (ex - trnsx(ang, rad / 4)) * scaling,
          sy - (ey - trnsy(ang, rad / 4)) * scaling,
          rad / 2 * scaling,
        );
      }

      // body (Java drawBody: applyColor → white, rotation - 90)
      if (body != null) {
        Draw.color();
        const bw = body.width * Draw.scl * scaling;
        const bh = body.height * Draw.scl * scaling;
        Draw.rect(body, sx, sy, bw, bh, 90 - this.flyerRot);
      }

      // cell — team color (Java drawCell)
      if (cell != null) {
        Draw.color(teamColor);
        const cw = cell.width * Draw.scl * scaling;
        const ch = cell.height * Draw.scl * scaling;
        Draw.rect(cell, sx, sy, cw, ch, 90 - this.flyerRot);
        Draw.color();
      }
    }
  }
}
