/**
 * blockrenderer.ts — port of mindustry.graphics.BlockRenderer + FloorRenderer
 * (the terrain cache) plus the building draw pieces of mindustry.gen.BuildingComp.
 *
 * Java references (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/graphics/BlockRenderer.java   (frame pass, shadows/darkness)
 *   mindustry/core/src/mindustry/graphics/FloorRenderer.java   (per-chunk terrain cache)
 *   mindustry/core/src/mindustry/graphics/CacheLayer.java      (layer order)
 *   mindustry/core/src/mindustry/world/blocks/environment/Floor.java      (drawBase/edges/nonLayer)
 *   mindustry/core/src/mindustry/world/blocks/environment/StaticWall.java (wall variants + -large)
 *   mindustry/core/src/mindustry/world/blocks/environment/Cliff.java      (cliffmask tint)
 *   mindustry/core/src/mindustry/entities/comp/BuildingComp.java (draw/drawCracks/drawTeam)
 *
 * ─── The cache (R-E performance fix) ─────────────────────────────────────────
 * Java caches ALL static terrain into per-chunk (30×30 tiles) GPU meshes, one
 * mesh per CacheLayer per chunk, and draws 1 draw call per mesh per frame.
 * This port does exactly the same: `FloorRendererImpl` builds vertex buffers
 * in the shared SpriteBatch vertex format (24 bytes: pos.xy, uv.xy, packed
 * color, pad) and renders them with the sprite shader (the same program the
 * batch uses), one `drawElements` per chunk-layer-texture segment. Cached
 * content: floor variants + edge blending + ore/overlay floors + static walls
 * (incl. `-large` 2×2 walls and cliff masks) — everything Java's FloorRenderer
 * caches. Re-rendered only when a chunk is dirtied (tile/floor/overlay change).
 *
 * Chunk quads reference atlas regions from multiple atlas pages; segments are
 * grouped per texture (JS Map insertion order) so painter order is preserved
 * inside a page. Vertex UVs are recorded in the y-up "world pass" convention
 * (vTop/vBottom normalized) so the cache renders correctly regardless of the
 * atlas region flip state at build time.
 *
 * Frame pass order (Java Renderer.draw):
 *   Layer.floor        — floor cache layers, CacheLayer order (water…normal)
 *   Layer.scorch       — decal entities (DecalComp) — W12-R8 D5
 *   Layer.block - 1    — shadows (world-sized 1px/tile texture) + dynamic-prop
 *                        customShadow sprites — W12-R8 D11
 *   Layer.block - 0.09 — walls cache layer
 *   Layer.block(+.1)   — dynamic blocks (Java blockTree = cacheLayer `normal`)
 *   Layer.darkness     — darkness texture (hoisted to the renderer when
 *                        draw(false) — over ground units, Java z=80)
 *
 * ─── What is and isn't ported ────────────────────────────────────────────────
 * PORTED 1:1:
 *  - FloorRenderer: chunkSize 30, eager pre-cache at world load, dirty-flag
 *    recache of visible chunks, view-range chunk iteration, per-layer meshes,
 *    chunk bounds (± tilesize/2) culling, used-layer scan incl. the ±1 border.
 *  - cacheChunkLayer's three branches: wall blocks (walls layer, dark cliffs
 *    with data ≥ 5 skipped), floor.drawBase (variants + edges + overlay +
 *    liquid overlayAlpha redraw), floor.drawNonLayer (cross-layer edge bleed).
 *  - Floor.drawEdges/drawBlended/doEdge/realBlendId (blendGroup ids, liquid
 *    ore special case, blender sort prioritizing the real floor, the
 *    `|| own edges == null` doEdge clause; edge grids resolved through the
 *    blend GROUP like Java Floor.edges → blendGroup.asFloor().edges).
 *  - FloorRenderer's walls-layer `growSprites` (0.04 world-unit quad grow
 *    while caching the walls layer — FloorRenderBatch.draw).
 *  - StaticWall.drawBase: `-large` 64×64 split into 2×2, eq() group check,
 *    randomSeed(pack) < 0.5 pick, variants; wall ores on top (wallOre).
 *  - Cliff.drawBase: cliffmask[data & 0xff] tinted floor.mapColor × 1.6.
 *  - Block.drawBase variant picks via the bit-exact arc randomSeed INT overload
 *    (layer.ts xorshift128+ port — fixes the 3-variant distribution bug).
 *  - processBlocks visible-tile caching keyed on camera tile pos + range.
 *  - drawBlocks pass: base draw → cracks → foreign-team border. Static blocks
 *    dispatch by class: StaticProp boulders immediate at Layer.block (Java
 *    BuildingCacheLayer.normal=30), dynamic Props queued at blockProp (32) +
 *    '-shadow' at block-1, TallBlock crystals/trees queued at power±1 (69/71)
 *    — flushed by renderer at the groundUnit/darkness layer boundaries
 *    (flushStaticZ; Java sorted-batch equivalent).
 *  - SteamVent (W9-A8): floorDrawMain draws the PARENT floor variant per tile
 *    + ONE 96×96 sprite per complete 3×3 patch at its top-right tile
 *    (SteamVent.java); reload() collects updateFloors patch anchors and
 *    processBlocks() ticks the 15s vent-steam effect (Fx.ventSteam, Pal.vent).
 *  - drawCracks: `cracks-<size>-<idx>` regions (8 stages, sizes 1..7), stage
 *    from health fraction, rotation (pos%4)*90, colorl(0.2, …) — exact.
 *  - Block shadows: world-sized 1px/tile texture (black, alpha 0.71 where
 *    block.displayShadow) drawn with LINEAR filtering at Layer.block-1 — the
 *    same visual as Java's shadow FrameBuffer + darkness shader.
 *  - Darkness overlay: world.getDarkness baked to alpha (1 - colorl) at
 *    Layer.darkness, 9×9 dirty neighborhood on tile change (recacheWall).
 *
 * SIMPLIFICATIONS (visual-only; documented in the work report):
 *  - Java caches drawCached buildings (conveyors' neighbors: routers/sorters/
 *    junctions/conduits…) into SpriteCaches per BuildingCacheLayer. Our content
 *    never sets block.drawCached, so all buildings draw dynamically — the same
 *    visuals, O(visible buildings) quads/frame instead of O(1).
 *  - Water animation IS ported (W12-R8 D4): liquid CacheLayers render
 *    through the effectBuffer + a verbatim <liquid>.frag SurfaceShader
 *    (CacheLayer.ShaderLayer begin/end); with animateWater=false they draw
 *    directly. No fog of war, no block lighting (Drawf.light no-op).
 *  - TiledFloor (tilingVariants) floors are not ported (no vanilla v159.7
 *    content uses them); AUTOTILE floors/walls (metal-tiles-1…13, colored-
 *    floor, metal-wall-1…3, colored-wall — crux occupied zones) ARE ported
 *    (W21-A2) via graphics/floorrenderer.ts (Floor.drawMain autotile branch,
 *    Floor.java L258-273; StaticWall.drawBase autotile branch, StaticWall.java
 *    L41-55; TileBitmask.java). The pre-fix variant fallback missed their
 *    variant sprites (they have none) → skipped tiles (black gaps) or wrong
 *    sprite pieces at tile boundaries — the "floor tearing" issue.
 *  - Static wall blocks with a Building (never occurs — StaticWall/Cliff have
 *    no builds) draw their static sprites.
 *
 * ─── Region flip note ────────────────────────────────────────────────────────
 * Cached vertex data is emitted in the y-up world-pass convention (see
 * MeshRecorder) so it is drawn correctly inside renderer's world pass while
 * the atlas regions are v-flipped, and stays correct if a chunk is rebuilt
 * while they are not. The shadow/darkness textures are renderer-private and
 * use inverted v/v2 UVs directly.
 *
 * ─── Headless safety ─────────────────────────────────────────────────────────
 * Every draw method no-ops (without throwing) while Core.atlas / Draw.batch /
 * GL are absent, so the module is importable and testable headless. With
 * GL absent the chunk cache still BUILDS (CPU vertex data + stats/counters)
 * — the /tmp benchmark harness uses that path.
 */
import { Draw, packColor } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import { TextureRegion } from '@/game/arc/graphics/region';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import { Texture } from '@/game/arc/graphics/texture';
import { Color } from '@/game/arc/graphics/color';
import type { GL } from '@/game/arc/graphics/gl';
import { Mathf } from '@/game/arc/util/math';
import { Log } from '@/game/arc/util/struct';
import { world } from '../world/world';
import type { Block } from '../world/block';
import { CacheLayer } from '../world/block';
import { Building } from '../world/building';
import type { Tile } from '../world/tile';
import type { FloorBlock } from '../content/blocks-def';
import { CliffBlock, OreBlock, OverlayFloorBlock, PropBlock, SpawnBlockDef, StaticPropBlock, StaticWallBlock, StaticTreeBlock, SteamVentBlock, TallBlockDef, TreeBlockDef } from '../content/blocks-def';
import { state } from '../core/state';
import { Effect, Fx, Pal } from '../entities/effects';
import { Time } from '@/game/arc/util/time';
import { Events, TileChangeEvent, TilePreChangeEvent, TileFloorChangeEvent, TileOverlayChangeEvent, WorldLoadEvent } from '../core/events';
import { Vars } from '../core/vars';
import { Layer, BuildingCacheLayer, randomSeedIndex, randomSeedFloat, randomSeedRange } from './layer';
import { floorAutotileRegion, wallAutotileRegion, clearAutotileCaches } from './floorrenderer'; // W21-A2: Floor/StaticWall autotile (Floor.java L258-273 / StaticWall.java L41-55)
import { minimap } from './minimap';

/** mindustry.graphics.BlockRenderer constants. */
export const crackRegions = 8;
export const maxCrackSize = 7;
/** Java BlockRenderer.chunkSize / FloorRenderer.chunksize. */
export const chunkSize = 30;
/** Java FloorRenderer.maxSprites per chunk layer (chunkSize² × 9). */
export const maxSpritesPerChunkLayer = chunkSize * chunkSize * 9;
/** Max quads per GL segment (Uint16 index limit: 16384×4 = 65536 vertices). */
const maxQuadsPerSegment = 16384;

/** Java BlockRenderer.shadowColor (Color(0,0,0,0.71)). */
export const shadowColor = new Color(0, 0, 0, 0.71);
/** Alpha of a shadowed texel after the darkness shader (1 - 0.29 gray). */
const shadowAlpha = 0.71;

/** Java Vars.enableDarkness (web port: no settings wiring yet). */
export let enableDarkness = true;
export function setEnableDarkness(v: boolean): void {
  enableDarkness = v;
}

/**
 * Camera shape needed from the renderer (avoids an import cycle).
 * `combined` is the y-up world projection the batch uses during the world pass.
 */
export interface CameraLike {
  position: { x: number; y: number };
  width: number;
  height: number;
  combined: Float32Array;
}

/** 1×1 px RGBA upload scratch (Java Pixmaps.drawPixel). */
const px = new Uint8Array(4);

/** Java Floor.drawEdges d8 iteration order (Geometry.d8). */
const d8x = [1, 1, 0, -1, -1, -1, 0, 1];
const d8y = [0, 1, 1, 1, 0, -1, -1, -1];

/** Java Tile.nearby(rotation) (Tile.java L547-555): 0→+x, 1→+y, 2→-x, 3→-y. */
const d4x = [1, 0, -1, 0];
const d4y = [0, 1, 0, -1];

/** Java Vars.darkRadius (recacheWall neighborhood). */
const darkRadius = 4;

// ---------------------------------------------------------------------------
// z-deferred static-block draws (Java `Draw.sort(true)` inter-layering).
// Java's sorted SpriteBatch draws a block's z-32 prop sprite / z-69/71 tall
// block AFTER all z-30 blocks and AROUND the ground-unit pass (Layer 60); this
// port defers those draws here and the renderer flushes them at the Java layer
// boundaries (see flushStaticZ below).
// ---------------------------------------------------------------------------

interface ZDraw {
  z: number;
  seq: number;
  fn: () => void;
}

const zDraws: ZDraw[] = [];
let zDrawSeq = 0;

/** Queue a static-block draw at a layer (Java Draw.z + sorted batch). */
export function queueZDraw(z: number, fn: () => void): void { // W12-F1 R3: exported for powerblocks laser z-order
  zDraws.push({ z, seq: zDrawSeq++, fn });
}

/**
 * Run (and remove) queued static-block draws with z < upTo, ordered by
 * (z, insertion) — the renderer calls this at Layer.groundUnit and
 * Layer.darkness so props/tall blocks interleave with units exactly like
 * Java's sorted flush.
 *
 * W17-A5 (R9-7 anti-regression): POWER LINK LASERS (powerblocks.ts
 * PowerNodeBuild.drawLinks / BeamNodeBuild.drawBeamLasers) render through
 * this queue. Two hardenings, mirroring layer.ts flushZ's W15-P2 fix:
 *  1. the queue bookkeeping (run/keep split) happens BEFORE any callback
 *     runs, so a throwing entry can neither wedge the queue nor re-run
 *     stale entries every frame (unbounded growth + duplicate draws);
 *  2. each callback is isolated in try/catch — one throwing queued draw
 *     (prop/tall-block/turret heat/laser) must never abort the remaining
 *     entries. Before this, a single throwing entry killed ALL power lasers
 *     for as long as it kept throwing — the R9-7 "power connection lines
 *     disappeared (again)" failure mode, with zero power-file diffs.
 */
export function flushStaticZ(upTo: number): void {
  if (zDraws.length === 0) return;
  let any = false;
  for (let i = 0; i < zDraws.length; i++) any ||= zDraws[i].z < upTo;
  if (!any) return;
  const run: ZDraw[] = [];
  const keep: ZDraw[] = [];
  for (const e of zDraws) (e.z < upTo ? run : keep).push(e);
  // W17-A5: mutate the queue FIRST (see doc block above).
  zDraws.length = 0;
  for (const e of keep) zDraws.push(e);
  run.sort((a, b) => a.z - b.z || a.seq - b.seq);
  for (const e of run) {
    try {
      e.fn();
    } catch (err) {
      // W17-A5: isolate — log and keep drawing the rest (power lasers!).
      console.error('flushStaticZ', err);
    }
  }
}

/**
 * W20-F2 (R9-15): puddle draw hook, called from draw() at the exact Java
 * sorted-batch position. Java PuddleComp.draw (PuddleComp.java L127-131) is
 * `Draw.z(Layer.debris - 1)` — a Drawc entity in the globally z-sorted batch,
 * i.e. AFTER the scorch decals (Layer.scorch=10) and BEFORE the debris FX
 * (Layer.debris=20) / shadow texture (29) / every block (30): puddles are
 * "liquid on the ground" and never cover walls, units or bullets. The old
 * registration point (renderer.drawOverlays = Layer.overlayUI 120) painted
 * every puddle over the whole world. entities/puddles.ts registers itself
 * here at boot (callback pattern — no import cycle: this module must not
 * import puddles.ts, which imports renderer.ts → this module).
 */
let puddleDrawHook: (() => void) | null = null;

/** Register/replace the puddle pass callback (entities/puddles.ts, R9-15). */
export function setPuddleDrawHook(fn: (() => void) | null): void {
  puddleDrawHook = fn;
}

/** whether Building.draw is overridden by a behavior class. */
function hasDrawOverride(build: Building): boolean {
  return build.draw !== Building.prototype.draw;
}

/** Duck-typed ConstructBuild state (entities/input wave provides it). */
interface ConstructState {
  current?: Block | null;
  previous?: Block | null;
  progress?: number;
}

/** A floor/overlay/wall block viewed with its FloorBlock extension fields. */
type FBlock = Block & FloorBlock;

function asFBlock(b: Block): FBlock {
  return b as FBlock;
}

function isAir(b: Block): boolean {
  return b.id === 0;
}

// ---------------------------------------------------------------------------
// UV helpers — all cached UVs are stored in the y-up "world pass" convention.
// ---------------------------------------------------------------------------

/** A quad's texture mapping, flip-state independent. */
export interface UVRect {
  texture: Texture | null;
  u: number;
  u2: number;
  /** GL v of the sprite's image TOP row (the larger v). */
  vTop: number;
  /** GL v of the sprite's image BOTTOM row (the smaller v). */
  vBottom: number;
  width: number;
  height: number;
  /** atlas region name (debug recording / tests). */
  name?: string;
}

/** Normalizes any TextureRegion (flipped or not) into a UVRect. */
function uvOf(region: TextureRegion): UVRect {
  const vTop = Math.max(region.v, region.v2);
  const vBottom = Math.min(region.v, region.v2);
  return {
    texture: region.texture,
    u: Math.min(region.u, region.u2),
    u2: Math.max(region.u, region.u2),
    vTop,
    vBottom,
    width: region.width,
    height: region.height,
    name: (region as AtlasRegion).name,
  };
}

/** Java CacheLayer.all draw order (arc registers tar before cryofluid — our
 *  block.ts enum swaps them; this array restores the Java order). */
const LAYER_DRAW_ORDER: CacheLayer[] = [
  CacheLayer.water, CacheLayer.mud, CacheLayer.tar, CacheLayer.slag,
  CacheLayer.arkycite, CacheLayer.cryofluid, CacheLayer.space, CacheLayer.normal,
];

// ---------------------------------------------------------------------------
// MeshRecorder — captures quads in the SpriteBatch vertex format.
// Mirrors arc's FloorRenderBatch: no mix color, one packed color per quad.
// ---------------------------------------------------------------------------

const WHITE_PACKED = packColor(1, 1, 1, 1);

/** Growable interleaved vertex buffer (24 bytes / vertex, 4 vertices / quad). */
class QuadBuffer {
  private buf = new ArrayBuffer(2048 * 4 * 24);
  private f32 = new Float32Array(this.buf);
  private u32 = new Uint32Array(this.buf);
  quads = 0;

  private grow(): void {
    const cap = this.quads + 256;
    if (cap * 4 * 24 <= this.buf.byteLength) return;
    let size = this.buf.byteLength;
    while (cap * 4 * 24 > size) size *= 2;
    const next = new ArrayBuffer(size);
    new Float32Array(next).set(this.f32.subarray(0, this.quads * 24));
    this.buf = next;
    this.f32 = new Float32Array(next);
    this.u32 = new Uint32Array(next);
  }

  /** One quad: 4 corners + per-corner uv (world-pass convention) + packed color. */
  push(
    x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number,
    u: number, u2: number, vTop: number, vBottom: number,
    c: number,
  ): void {
    if ((this.quads + 1) * 96 > this.buf.byteLength) this.grow();
    let o = this.quads * 24;
    // corner1 (x, y) → (u, vBottom); corner2 (x, y+h) → (u, vTop);
    // corner3 (x+w, y+h) → (u2, vTop); corner4 (x+w, y) → (u2, vBottom)
    this.f32[o] = x1; this.f32[o + 1] = y1; this.f32[o + 2] = u; this.f32[o + 3] = vBottom; this.u32[o + 4] = c;
    o += 6;
    this.f32[o] = x2; this.f32[o + 1] = y2; this.f32[o + 2] = u; this.f32[o + 3] = vTop; this.u32[o + 4] = c;
    o += 6;
    this.f32[o] = x3; this.f32[o + 1] = y3; this.f32[o + 2] = u2; this.f32[o + 3] = vTop; this.u32[o + 4] = c;
    o += 6;
    this.f32[o] = x4; this.f32[o + 1] = y4; this.f32[o + 2] = u2; this.f32[o + 3] = vBottom; this.u32[o + 4] = c;
    this.quads++;
  }

  /** Exact-size Float32Array copy of the used range (for GL upload / asserts). */
  data(): Float32Array {
    return this.f32.slice(0, this.quads * 24);
  }
}

/** One drawable range: a texture + its vertex data. */
export interface MeshSegment {
  texture: Texture | null;
  data: Float32Array;
  quads: number;
  /** GL handles (null until first draw with a live context). */
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  /** how many quads were drawn through this segment this frame (stats/tests). */
  drawnQuads: number;
}

/**
 * Records static terrain quads. `debugNames` (tests only, enabled via
 * `blockrenderer.debugRecordNames`) collects the region name of every quad.
 */
class MeshRecorder {
  private segments = new Map<Texture | null, QuadBuffer>();
  private colorPacked = WHITE_PACKED;
  quads = 0;
  debugNames: string[] | null = null;
  /**
   * Java FloorRenderBatch grow (FloorRenderer.growSprites): quads recorded
   * while caching the walls layer are expanded by 0.04 world units on every
   * side to hide precision seams between adjacent wall sprites.
   */
  grow = 0;

  setColor(r: number, g: number, b: number, a: number): void {
    this.colorPacked = packColor(Mathf.clamp(r, 0, 1), Mathf.clamp(g, 0, 1), Mathf.clamp(b, 0, 1), Mathf.clamp(a, 0, 1));
  }

  setWhite(): void {
    this.colorPacked = WHITE_PACKED;
  }

  alpha(a: number): void {
    const alpha = (Mathf.clamp(a, 0, 1) * 255) | 0;
    this.colorPacked = ((this.colorPacked & 0x00ffffff) | (alpha << 24)) >>> 0;
  }

  /**
   * Centered rect (Draw.rect semantics): size defaults to region size × Draw.scl;
   * optional CCW rotation about the center (exact SpriteBatch.draw math).
   */
  rect(uv: UVRect, x: number, y: number, rotation?: number, w?: number, h?: number): void {
    const width = w ?? uv.width * Draw.scl;
    const height = h ?? uv.height * Draw.scl;
    let buf = this.segments.get(uv.texture);
    if (buf === undefined) {
      buf = new QuadBuffer();
      this.segments.set(uv.texture, buf);
    }
    const c = this.colorPacked;
    // Java FloorRenderBatch.draw grow: x -= grow; y -= grow; width += grow*2
    // (center unchanged, quad expanded — applied before the rotation branch)
    const px = x - width / 2 - this.grow;
    const py = y - height / 2 - this.grow;
    const gwidth = width + this.grow * 2;
    const gheight = height + this.grow * 2;
    if (rotation === undefined || Mathf.zero(rotation)) {
      const fx2 = px + gwidth;
      const fy2 = py + gheight;
      buf.push(px, py, px, fy2, fx2, fy2, fx2, py, uv.u, uv.u2, uv.vTop, uv.vBottom, c);
    } else {
      // arc Batch.draw rotation (origin = center)
      const worldOriginX = px + gwidth / 2;
      const worldOriginY = py + gheight / 2;
      const fx = -gwidth / 2;
      const fy = -gheight / 2;
      const fx2 = gwidth / 2;
      const fy2 = gheight / 2;
      const cos = Mathf.cosDeg(rotation);
      const sin = Mathf.sinDeg(rotation);
      const x1 = cos * fx - sin * fy + worldOriginX;
      const y1 = sin * fx + cos * fy + worldOriginY;
      const x2 = cos * fx - sin * fy2 + worldOriginX;
      const y2 = sin * fx + cos * fy2 + worldOriginY;
      const x3 = cos * fx2 - sin * fy2 + worldOriginX;
      const y3 = sin * fx2 + cos * fy2 + worldOriginY;
      const x4 = x1 + (x3 - x2);
      const y4 = y3 - (y2 - y1);
      buf.push(x1, y1, x2, y2, x3, y3, x4, y4, uv.u, uv.u2, uv.vTop, uv.vBottom, c);
    }
    this.quads++;
    if (this.debugNames !== null) this.debugNames.push(uv.name ?? '?');
  }

  /** Finish into upload-ready segments (texture insertion order preserved). */
  finish(): MeshSegment[] {
    const out: MeshSegment[] = [];
    for (const [texture, buf] of this.segments) {
      const data = buf.data();
      for (let off = 0; off < buf.quads; off += maxQuadsPerSegment) {
        const quads = Math.min(maxQuadsPerSegment, buf.quads - off);
        out.push({
          texture,
          data: quads === buf.quads ? data : data.slice(off * 24, (off + quads) * 24),
          quads,
          vao: null,
          vbo: null,
          drawnQuads: 0,
        });
      }
    }
    return out;
  }
}

/** A chunk's cached mesh for one CacheLayer. */
export interface ChunkLayerMesh {
  segments: MeshSegment[];
  quads: number;
  /** world-space bounds incl. the ±tilesize/2 pad (Java ChunkMesh.bounds). */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** region names per quad — only while blockrenderer.debugRecordNames (tests). */
  debugNames?: string[];
}

// ---------------------------------------------------------------------------
// StaticMeshRenderer — draws MeshSegments with the sprite shader (the same
// program/uniform set SpriteBatch.flush uses; no mix color, blending on).
// ---------------------------------------------------------------------------

class StaticMeshRenderer {
  private gl: GL | null = null;
  private ibo: WebGLBuffer | null = null;
  private prog: WebGLProgram | null = null;
  private aPos = -1;
  private aUV = -1;
  private aColor = -1;
  private uProj: WebGLUniformLocation | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uColor: WebGLUniformLocation | null = null;
  private iboQuads = 0;

  init(gl: GL | null): void {
    if (this.gl !== null || gl === null) return;
    const raw = gl.raw;
    // shader program comes from the shared sprite batch (SpriteShader)
    const batch = Draw.batch;
    const prog = batch !== null ? batch.shader.program : null;
    if (prog === null) return;
    this.gl = gl;
    this.prog = prog;
    // Attribute probing mirrors SpriteBatch.cacheLocations's fallback lists —
    // GL attribute names are case-sensitive: the sprite shader declares
    // `a_texCoord0` (capital C), so probing only the lowercase variant made
    // getAttribLocation return -1 → segment VAOs got NO uv pointer → WebGL
    // fell back to the constant generic attribute (0,0) → every cached
    // terrain quad sampled one texel (the page's white bottom-left corner)
    // → the "flat white terrain, only buildings visible" bug.
    const attr = (names: string[]): number => {
      for (const n of names) {
        const l = raw.getAttribLocation(prog, n);
        if (l >= 0) return l;
      }
      return -1;
    };
    this.aPos = attr(['a_position', 'a_Position']);
    this.aUV = attr(['a_texcoord0', 'a_texCoord0', 'a_texCoord']);
    this.aColor = attr(['a_color', 'a_Color']);
    this.uProj = gl.getUniformLocationCached(prog, 'u_projTrans');
    this.uTex = gl.getUniformLocationCached(prog, 'u_texture');
    this.uColor = gl.getUniformLocationCached(prog, 'u_color');
    if (this.aPos < 0 || this.aUV < 0 || this.aColor < 0) {
      // Without all three attributes a mesh draw would sample/blend wrong
      // (that is how the white-screen bug manifested) — refuse to draw GL-side
      // and keep the headless accounting path instead of misrendering.
      Log.err('blockrenderer',
        `terrain mesh shader is missing attributes (pos=${this.aPos} uv=${this.aUV} color=${this.aColor}) — cache draws disabled`);
      this.gl = null;
      return;
    }
    this.ibo = raw.createBuffer();
    raw.bindBuffer(raw.ELEMENT_ARRAY_BUFFER, this.ibo);
    this.iboQuads = Math.max(maxQuadsPerSegment, 2048);
    const indices = new Uint16Array(this.iboQuads * 6);
    for (let i = 0, j = 0; i < indices.length; i += 6, j += 4) {
      indices[i] = j;
      indices[i + 1] = j + 1;
      indices[i + 2] = j + 2;
      indices[i + 3] = j + 2;
      indices[i + 4] = j + 3;
      indices[i + 5] = j;
    }
    raw.bufferData(raw.ELEMENT_ARRAY_BUFFER, indices, raw.STATIC_DRAW);
    raw.bindBuffer(raw.ELEMENT_ARRAY_BUFFER, null);
  }

  /** Uploads a segment's VBO/VAO on first use. */
  private ensure(seg: MeshSegment): void {
    const gl = this.gl;
    if (gl === null || seg.vao !== null) return;
    const raw = gl.raw;
    seg.vbo = raw.createBuffer();
    raw.bindBuffer(raw.ARRAY_BUFFER, seg.vbo);
    raw.bufferData(raw.ARRAY_BUFFER, seg.data, raw.STATIC_DRAW);
    seg.vao = raw.createVertexArray();
    raw.bindVertexArray(seg.vao);
    raw.bindBuffer(raw.ARRAY_BUFFER, seg.vbo);
    if (this.aPos >= 0) {
      raw.enableVertexAttribArray(this.aPos);
      raw.vertexAttribPointer(this.aPos, 2, raw.FLOAT, false, 24, 0);
    }
    if (this.aUV >= 0) {
      raw.enableVertexAttribArray(this.aUV);
      raw.vertexAttribPointer(this.aUV, 2, raw.FLOAT, false, 24, 8);
    }
    if (this.aColor >= 0) {
      raw.enableVertexAttribArray(this.aColor);
      raw.vertexAttribPointer(this.aColor, 4, raw.UNSIGNED_BYTE, true, 24, 16);
    }
    raw.bindBuffer(raw.ELEMENT_ARRAY_BUFFER, this.ibo);
    raw.bindVertexArray(null);
    raw.bindBuffer(raw.ARRAY_BUFFER, null);
  }

  /**
   * Draws segments. Caller must have flushed the sprite batch. Mirrors
   * SpriteBatch.flush's GL state (program, uniforms, blending, depthMask).
   */
  drawSegments(segments: MeshSegment[], projection: Float32Array): void {
    const gl = this.gl;
    if (gl === null || this.prog === null) {
      // headless: account only
      for (const seg of segments) seg.drawnQuads = seg.quads;
      return;
    }
    const raw = gl.raw;
    raw.useProgram(this.prog);
    if (this.uProj !== null) raw.uniformMatrix4fv(this.uProj, false, projection);
    if (this.uTex !== null) raw.uniform1i(this.uTex, 0);
    if (this.uColor !== null) raw.uniform4f(this.uColor, 0, 0, 0, 0);
    raw.depthMask(false);
    raw.enable(raw.BLEND);
    raw.blendFuncSeparate(raw.SRC_ALPHA, raw.ONE_MINUS_SRC_ALPHA, raw.ONE, raw.ONE_MINUS_SRC_ALPHA);
    for (const seg of segments) {
      if (seg.texture !== null && seg.texture.glTexture !== null) seg.texture.bind(0);
      this.ensure(seg);
      if (seg.vao === null) continue;
      raw.bindVertexArray(seg.vao);
      raw.drawElements(raw.TRIANGLES, seg.quads * 6, raw.UNSIGNED_SHORT, 0);
      seg.drawnQuads = seg.quads;
    }
    raw.bindVertexArray(null);
  }

  disposeSegment(seg: MeshSegment): void {
    const gl = this.gl;
    if (gl === null) return;
    if (seg.vao !== null) gl.raw.deleteVertexArray(seg.vao);
    if (seg.vbo !== null) gl.raw.deleteBuffer(seg.vbo);
    seg.vao = null;
    seg.vbo = null;
  }
}

// ---------------------------------------------------------------------------
// Water animation — Java CacheLayer.ShaderLayer (effectBuffer + <liquid>.frag)
// (CacheLayer.java L97-112, Renderer.java L41/L318 effectBuffer, Shaders.java
// L332-373 SurfaceShader). Liquid cache layers render into a screen-sized FBO
// and blit through their surface shader when `animateWater` is on; off = the
// direct mesh draw (identical to Java animateWater=false).
// ---------------------------------------------------------------------------

/** Java Renderer.animateWater — read per frame from settings
 *  "animatedwater", DEFAULT TRUE (Renderer.java L169; the default is
 *  registered by SettingsMenuDialog.java L530 checkPref). */
export function animateWaterOn(): boolean {
  return Core.settings === null || Core.settings.getBool('animatedwater', true);
}

/** assets/shaders/screenspace.vert (verbatim body; arc ScreenQuad supplies
 *  a_position in clip space with uv (0,0) at the bottom-left). */
const SS_VERT = `
precision highp float;
attribute vec4 a_position;
attribute vec2 a_texCoord0;

varying vec2 v_texCoords;

void main(){
  v_texCoords = a_texCoord0;
  gl_Position = a_position;
}`;

// The frag bodies below are VERBATIM ports of
// assets/shaders/{water,mud,tar,slag,arkycite,cryofluid,space}.frag with
// `#define HIGHP` exchanged for the equivalent precision statement.

const WATER_FRAG = `
precision highp float;

uniform sampler2D u_texture;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

const float mscl = 40.0;
const float mth = 7.0;

void main(){

        vec2 c = v_texCoords;
        vec2 v = vec2(1.0/u_resolution.x, 1.0/u_resolution.y);
        vec2 coords = vec2(c.x / v.x + u_campos.x, c.y / v.y + u_campos.y);

        float stime = u_time / 5.0;

    vec4 sampled = texture2D(u_texture, c + vec2(sin(stime/3.0 + coords.y/0.75) * v.x, 0.0));
    vec3 color = sampled.rgb * vec3(0.9, 0.9, 1);

    float tester = mod((coords.x + coords.y*1.1 + sin(stime / 8.0 + coords.x/5.0 - coords.y/100.0)*2.0) +
                           sin(stime / 20.0 + coords.y/3.0) * 1.0 +
                           sin(stime / 10.0 - coords.y/2.0) * 2.0 +
                           sin(stime / 7.0 + coords.y/1.0) * 0.5 +
                           sin(coords.x / 3.0 + coords.y / 2.0) +
                           sin(stime / 20.0 + coords.x/4.0) * 1.0, mscl);

    if(tester < mth){
        color *= 1.2;
    }

        gl_FragColor = vec4(color.rgb, min(sampled.a * 100.0, 1.0));
}`;

const MUD_FRAG = `
precision highp float;

#define NSCALE 180.0 / 2.0

uniform sampler2D u_texture;
uniform sampler2D u_noise;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 c = v_texCoords.xy;
    vec2 coords = vec2(c.x * u_resolution.x + u_campos.x, c.y * u_resolution.y + u_campos.y);

    float btime = u_time / 70000.0;
    float noise = sin((texture2D(u_noise, (coords) / NSCALE + vec2(btime) * vec2(-0.9, 0.8)).r + texture2D(u_noise, (coords) / NSCALE + vec2(abs(sin(btime)) * 1.1) * vec2(-0.8, -1.0)).r) / 2.0);
    vec4 color = texture2D(u_texture, c);

    if(noise > 0.54 && noise < 0.68){
        color.rgb *= vec3(1.4);
    }else if(!(noise > 0.40 && noise < 0.54)){
        color.rgb *= vec3(1.2);
    }

    gl_FragColor = color;
}`;

const TAR_FRAG = `
precision highp float;

#define NSCALE 180.0 / 2.0

uniform sampler2D u_texture;
uniform sampler2D u_noise;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 c = v_texCoords.xy;
    vec2 coords = vec2(c.x * u_resolution.x + u_campos.x, c.y * u_resolution.y + u_campos.y);

    float btime = u_time / 8000.0;
    float noise = (texture2D(u_noise, (coords) / NSCALE + vec2(btime) * vec2(-0.9, 0.8)).r + texture2D(u_noise, (coords) / NSCALE + vec2(btime * 1.1) * vec2(-0.8, -1.0)).r) / 2.0;
    vec4 color = texture2D(u_texture, c);

    if(!(noise > 0.54 && noise < 0.58)){
        color.rgb *= vec3(0.6, 0.6, 0.7);
    }

    gl_FragColor = color;
}`;

const SLAG_FRAG = `
precision highp float;

//shades of slag
#define S2 vec3(100.0, 93.0, 49.0) / 100.0
#define S1 vec3(100.0, 60.0, 25.0) / 100.0
#define NSCALE 200.0 / 2.0

uniform sampler2D u_texture;
uniform sampler2D u_noise;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 coords = v_texCoords * u_resolution + u_campos;

    float btime = u_time / 5000.0;
    vec4 orig = texture2D(u_texture, v_texCoords);
    float noise = (texture2D(u_noise, (coords) / NSCALE + vec2(btime) * vec2(-0.9, 0.8)).r + texture2D(u_noise, (coords) / NSCALE + vec2(btime * 1.1) * vec2(0.8, -1.0)).r) / 2.0;

    //TODO: pack noise texture
    vec2 c = v_texCoords + (vec2(
    texture2D(u_noise, (coords) / 170.0 + vec2(btime) * vec2(-0.9, 0.8)).r,
    texture2D(u_noise, (coords) / 170.0 + vec2(btime * 1.1) * vec2(0.8, -1.0)).r
    ) - vec2(0.5)) * 8.0 / u_resolution;

    vec4 color = texture2D(u_texture, c);
    if(color.a < 0.95){
        color = orig;
    }

    if(noise > 0.6){
        color.rgb = S2;
    }else if(noise > 0.54){
        color.rgb = S1;
    }

    gl_FragColor = color;
}`;

const ARKYCITE_FRAG = `
precision highp float;

#define S1 vec4(96.0, 131.0, 66.0, 255.0) / 255.0
#define S2 vec3(132.0, 169.0, 79.0) / 255.0
#define S3 vec3(210.0, 221.0, 118.0) / 255.0

#define NSCALE 170.0 / 2.0
#define DSCALE 160.0 / 2.0

uniform sampler2D u_texture;
uniform sampler2D u_noise;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 c = v_texCoords.xy;
    vec2 coords = (c * u_resolution) + u_campos;

    vec4 orig = texture2D(u_texture, c);

    float atime = u_time / 15000.0;
    float noise = (texture2D(u_noise, (coords) / DSCALE + vec2(atime) * vec2(-0.9, 0.8)).r + texture2D(u_noise, (coords) / DSCALE + vec2(atime * 1.1) * vec2(0.8, -1.0)).r) / 2.0;

    noise = abs(noise - 0.5) * 7.0 + 0.23;

    float btime = u_time / 9000.0;

    c += (vec2(
        texture2D(u_noise, (coords) / NSCALE + vec2(btime) * vec2(-0.9, 0.8)).r,
        texture2D(u_noise, (coords) / NSCALE + vec2(btime * 1.1) * vec2(0.8, -1.0)).r
    ) - vec2(0.5)) * 20.0 / u_resolution;

    vec4 color = texture2D(u_texture, c);

    if(noise > 0.85){
        if(color.g >= (S2).g - 0.1){
            color.rgb = S3;
        }else{
            color.rgb = S2;
        }
    }else if(noise > 0.5){
        color.rgb = S2;
    }

    gl_FragColor = vec4(max(S1, color).rgb, orig.a);
}`;

const CRYOFLUID_FRAG = `
precision highp float;

//shades of cryofluid
#define S1 vec3(53.0, 83.0, 93.0) / 100.0
#define S2 vec3(68.0, 90.0, 97.0) / 100.0
#define NSCALE 100.0 / 2.0

uniform sampler2D u_texture;
uniform sampler2D u_noise;

uniform vec2 u_campos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 c = v_texCoords.xy;
    vec2 coords = vec2(c.x * u_resolution.x + u_campos.x, c.y * u_resolution.y + u_campos.y);

    float btime = u_time / 5000.0;
    float wave = abs(sin(coords.x * 1.1 + coords.y) + 0.1 * sin(2.5 * coords.x) + 0.15 * sin(3.0 * coords.y)) / 30.0;
    float noise = wave + (texture2D(u_noise, (coords) / NSCALE + vec2(btime) * vec2(-0.2, 0.8)).r + texture2D(u_noise, (coords) / NSCALE + vec2(btime * 1.1) * vec2(0.8, -1.0)).r) / 2.0;
    vec4 color = texture2D(u_texture, c);

    if(noise > 0.54 && noise < 0.57){
        color.rgb = S2;
    }else if (noise > 0.49 && noise < 0.62){
        color.rgb = S1;
    }

    gl_FragColor = color;
}`;

const SPACE_FRAG = `
precision highp float;
#define NSCALE 2700.0
#define CAMSCALE (NSCALE*10.0)

uniform sampler2D u_texture;
uniform sampler2D u_stars;

uniform vec2 u_campos;
uniform vec2 u_ccampos;
uniform vec2 u_resolution;
uniform float u_time;

varying vec2 v_texCoords;

void main(){
    vec2 c = v_texCoords.xy;
    vec2 coords = vec2(c.x * u_resolution.x, c.y * u_resolution.y);

    vec4 color = texture2D(u_texture, c);
    color.rgb = texture2D(u_stars, coords/NSCALE + vec2(-0.1, -0.1) + u_ccampos / CAMSCALE).rgb;

    gl_FragColor = color;
}`;

/** Java Shaders.SurfaceShader / SpaceShader (Shaders.java L304-373). */
class SurfaceShaderFx {
  readonly prog: WebGLProgram;
  /** fullscreen quad VAO for this program (arc ScreenQuad: clip-space
   *  positions, uv (0,0) bottom-left — ScreenQuad.java L12-16). */
  private readonly quadVao: WebGLVertexArrayObject | null;
  private readonly uCampos: WebGLUniformLocation | null;
  private readonly uCcampos: WebGLUniformLocation | null;
  private readonly uResolution: WebGLUniformLocation | null;
  private readonly uTime: WebGLUniformLocation | null;
  private readonly uTexture: WebGLUniformLocation | null;
  private readonly uNoise: WebGLUniformLocation | null;
  private readonly uStars: WebGLUniformLocation | null;

  constructor(private readonly gl: GL, fragSrc: string, private readonly space = false) {
    this.prog = gl.createProgram(SS_VERT, fragSrc);
    const raw = gl.raw;
    this.uCampos = gl.getUniformLocationCached(this.prog, 'u_campos');
    this.uCcampos = space ? gl.getUniformLocationCached(this.prog, 'u_ccampos') : null;
    this.uResolution = gl.getUniformLocationCached(this.prog, 'u_resolution');
    this.uTime = gl.getUniformLocationCached(this.prog, 'u_time');
    this.uTexture = gl.getUniformLocationCached(this.prog, 'u_texture');
    this.uNoise = gl.getUniformLocationCached(this.prog, 'u_noise');
    this.uStars = gl.getUniformLocationCached(this.prog, 'u_stars');
    const aPos = raw.getAttribLocation(this.prog, 'a_position');
    const aUV = raw.getAttribLocation(this.prog, 'a_texCoord0');
    if (aPos < 0 || aUV < 0) {
      this.quadVao = null;
      return;
    }
    // a_position (vec4) + a_texCoord0 (vec2), TRIANGLE_STRIP
    const quad = new Float32Array([
      -1, -1, 0, 1, 0, 0,
      1, -1, 0, 1, 1, 0,
      -1, 1, 0, 1, 0, 1,
      1, 1, 0, 1, 1, 1,
    ]);
    const vao = raw.createVertexArray();
    const vbo = raw.createBuffer();
    raw.bindVertexArray(vao);
    raw.bindBuffer(raw.ARRAY_BUFFER, vbo);
    raw.bufferData(raw.ARRAY_BUFFER, quad, raw.STATIC_DRAW);
    raw.enableVertexAttribArray(aPos);
    raw.vertexAttribPointer(aPos, 4, raw.FLOAT, false, 24, 0);
    raw.enableVertexAttribArray(aUV);
    raw.vertexAttribPointer(aUV, 2, raw.FLOAT, false, 24, 16);
    raw.bindVertexArray(null);
    raw.bindBuffer(raw.ARRAY_BUFFER, null);
    this.quadVao = vao;
  }

  /** Whether the program + quad are usable (attribute probing failed → false). */
  get ok(): boolean {
    return this.quadVao !== null;
  }

  /** Whether the ported frag declares u_noise (water does not). */
  get usesNoise(): boolean {
    return this.uNoise !== null;
  }

  /** Whether the ported frag declares u_stars (space only). */
  get usesStars(): boolean {
    return this.uStars !== null;
  }

  /**
   * Java SurfaceShader.apply (L356-371): u_campos = camera bottom-left,
   * u_resolution = camera w/h (WORLD units), u_time = Time.time; SpaceShader
   * (L317-328) overrides with u_campos/u_ccampos = camera center and
   * u_resolution = graphics size (PIXELS) + the u_stars sampler. Then
   * FrameBuffer.blit → Draw.blit (Draw.java L49-51): fullscreen quad.
   */
  apply(cam: CameraLike, srcTex: WebGLTexture, noiseTex: Texture | null, starsTex: Texture | null): void {
    if (this.quadVao === null) return;
    const raw = this.gl.raw;
    raw.useProgram(this.prog);
    if (this.space) {
      if (this.uCampos !== null) {
        raw.uniform2f(this.uCampos, cam.position.x, cam.position.y);
      }
      if (this.uCcampos !== null) {
        raw.uniform2f(this.uCcampos, cam.position.x, cam.position.y);
      }
      const px = Core.graphics !== null ? Core.graphics.width : 0;
      const py = Core.graphics !== null ? Core.graphics.height : 0;
      if (this.uResolution !== null) raw.uniform2f(this.uResolution, px, py);
    } else {
      if (this.uCampos !== null) {
        raw.uniform2f(this.uCampos, cam.position.x - cam.width / 2, cam.position.y - cam.height / 2);
      }
      if (this.uResolution !== null) raw.uniform2f(this.uResolution, cam.width, cam.height);
    }
    if (this.uTime !== null) raw.uniform1f(this.uTime, Time.time);
    if (this.uTexture !== null) raw.uniform1i(this.uTexture, 0);
    // Java: noiseTex.bind(1) only when the shader declares u_noise; the
    // stars texture (space) binds the same way.
    if (this.uNoise !== null && noiseTex !== null && noiseTex.glTexture !== null) {
      noiseTex.bind(1);
      raw.uniform1i(this.uNoise, 1);
    }
    if (this.uStars !== null && starsTex !== null && starsTex.glTexture !== null) {
      starsTex.bind(1);
      raw.uniform1i(this.uStars, 1);
    }
    raw.activeTexture(raw.TEXTURE0);
    raw.bindTexture(raw.TEXTURE_2D, srcTex);
    // blit state mirrors SpriteBatch.flush: blend on, depth write off
    raw.depthMask(false);
    raw.enable(raw.BLEND);
    raw.blendFuncSeparate(raw.SRC_ALPHA, raw.ONE_MINUS_SRC_ALPHA, raw.ONE, raw.ONE_MINUS_SRC_ALPHA);
    raw.bindVertexArray(this.quadVao);
    raw.drawArrays(raw.TRIANGLE_STRIP, 0, 4);
    raw.bindVertexArray(null);
  }
}

/** Java Renderer.effectBuffer (Renderer.java L41; resized to the graphics
 *  size each frame — L318). arc FrameBuffer textures are LINEAR + CLAMP. */
class EffectBuffer {
  private fb: WebGLFramebuffer | null = null;
  tex: WebGLTexture | null = null;
  w = 0;
  h = 0;

  constructor(private readonly gl: GL) {}

  /** FrameBuffer.resize: (re)create on size change. */
  resize(w: number, h: number): void {
    if (this.fb !== null && this.w === w && this.h === h) return;
    const raw = this.gl.raw;
    if (this.fb !== null) raw.deleteFramebuffer(this.fb);
    if (this.tex !== null) raw.deleteTexture(this.tex);
    this.tex = raw.createTexture();
    raw.bindTexture(raw.TEXTURE_2D, this.tex);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, w, h, 0, raw.RGBA, raw.UNSIGNED_BYTE, null);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_S, raw.CLAMP_TO_EDGE);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_T, raw.CLAMP_TO_EDGE);
    this.fb = raw.createFramebuffer();
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.framebufferTexture2D(raw.FRAMEBUFFER, raw.COLOR_ATTACHMENT0, raw.TEXTURE_2D, this.tex, 0);
    raw.bindFramebuffer(raw.FRAMEBUFFER, null);
    this.w = w;
    this.h = h;
  }

  /** ShaderLayer.begin → effectBuffer.begin(Color.clear). */
  begin(): void {
    const raw = this.gl.raw;
    Draw.flush();
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.viewport(0, 0, this.w, this.h);
    raw.clearColor(0, 0, 0, 0);
    raw.clear(raw.COLOR_BUFFER_BIT);
  }

  /** ShaderLayer.end → effectBuffer.end() (back to the screen). */
  end(): void {
    const raw = this.gl.raw;
    // the FBO is unbound BEFORE any pending batch quads flush, so they land
    // on the screen (drawLayerRange already flushed, this is defensive)
    raw.bindFramebuffer(raw.FRAMEBUFFER, null);
    raw.viewport(0, 0, this.w, this.h);
    Draw.flush();
  }

  dispose(): void {
    const raw = this.gl.raw;
    if (this.fb !== null) raw.deleteFramebuffer(this.fb);
    if (this.tex !== null) raw.deleteTexture(this.tex);
    this.fb = null;
    this.tex = null;
    this.w = 0;
    this.h = 0;
  }
}

/** Sprites/noise.png as a standalone REPEAT+LINEAR texture (Java
 *  SurfaceShader.loadNoise, Shaders.java L349-354). */
let fxNoiseTex: Texture | null = null;
let fxNoiseLoaded = false;
function loadFxNoiseTexture(gl: GL): void {
  if (fxNoiseLoaded) return;
  fxNoiseLoaded = true;
  void fetch('/assets/sprites/noise.png')
    .then((res) => (res.ok ? res.blob() : null))
    .then(async (blob) => {
      if (blob == null) return;
      const bmp = await createImageBitmap(blob);
      fxNoiseTex = Texture.fromImage(gl.raw, bmp, { wrapX: 'repeat', wrapY: 'repeat', minFilter: 'linear', magFilter: 'linear' });
      bmp.close();
    })
    .catch(() => { /* headless/missing — liquid layers fall back to direct draw */ });
}

/** Sprites/space.png for Shaders.space (mipmapped, mirrored repeat —
 *  Shaders.java L310-315). */
let fxStarsTex: Texture | null = null;
let fxStarsLoaded = false;
function loadFxStarsTexture(gl: GL): void {
  if (fxStarsLoaded) return;
  fxStarsLoaded = true;
  void fetch('/assets/sprites/space.png')
    .then((res) => (res.ok ? res.blob() : null))
    .then(async (blob) => {
      if (blob == null) return;
      const bmp = await createImageBitmap(blob);
      fxStarsTex = Texture.fromImage(gl.raw, bmp, {
        wrapX: 'mirroredRepeat', wrapY: 'mirroredRepeat',
        minFilter: 'mipmapLinearLinear', magFilter: 'linear',
      });
      bmp.close();
    })
    .catch(() => { /* headless/missing — space layer falls back to direct draw */ });
}



/**
 * Java SteamVent.checkAdjacent (SteamVent.java:84-92): every tile of the 3×3
 * patch whose TOP-RIGHT corner is `tile` (offsets after `sub(1,1)` = the box
 * x-2..x, y-2..y) has this vent floor.
 */
function ventCheckAdjacent(tile: Tile, floor: FBlock): boolean {
  for (let dx = -2; dx <= 0; dx++) {
    for (let dy = -2; dy <= 0; dy++) {
      const other = world.tile(tile.x + dx, tile.y + dy);
      if (other === null || other.floor !== floor) return false;
    }
  }
  return true;
}

/**
 * Floor.drawMain — variant region at the tile center.
 * Java SteamVent.drawMain (SteamVent.java:49-58): draw the PARENT floor's
 * variant on every vent tile, then — only on the top-right tile of a full 3×3
 * vent patch — the single 96×96 (3×3-tile) vent sprite at (worldx-8, worldy-8).
 */
function floorDrawMain(d: MeshRecorder, tile: Tile, floor: FBlock): void {
  const atlas = Core.atlas;
  if (atlas === null) return;
  if (floor instanceof SteamVentBlock) {
    const parent = floor.parent;
    if (parent !== null && parent !== floor && !isAir(parent) && (parent as FloorBlock).variants !== undefined) {
      floorDrawMain(d, tile, parent as FloorBlock);
    }
    if (ventCheckAdjacent(tile, floor)) {
      const vname = floor.variants === 0
        ? floor.name
        : `${floor.name}${randomSeedIndex(tile.pos(), floor.variants - 1) + 1}`;
      const vregion = atlas.opt(vname);
      if (vregion !== null) {
        // Java: Draw.rect(variantRegions[...], tile.worldx() - tilesize, tile.worldy() - tilesize)
        d.rect(uvOf(vregion), tile.worldx() - Vars.tilesize, tile.worldy() - Vars.tilesize);
      }
    }
    return;
  }
  if (floor.autotile) {
    // Java Floor.drawMain autotile branch (Floor.java L258-273 — W21-A2 via
    // graphics/floorrenderer.ts): autotile floors (metal-tiles-*, colored-
    // floor) have NO variant sprites — Floor.load() zeroes variants when
    // autotile (Floor.java L123-125) — and draw the 47-sprite TileBitmask
    // grid instead. The old variant fallback looked up `metal-tiles-21/22/23`:
    // missing for metal-tiles-2…13 → atlas.opt → null → quad SKIPPED (black
    // gap between tiles), and for metal-tiles-1 the names collided with
    // unrelated tile-gen sprites (metal-tiles-11/12/13) → wrong pieces at
    // tile boundaries — the reported floor tearing.
    const autotile = floorAutotileRegion(tile, floor);
    if (autotile !== null) d.rect(uvOf(autotile), tile.worldx(), tile.worldy());
    return;
  }
  const name = floor.variants === 0
    ? floor.name
    : `${floor.name}${randomSeedIndex(tile.pos(), floor.variants - 1) + 1}`;
  const region = atlas.opt(name);
  if (region === null) return;
  d.rect(uvOf(region), tile.worldx(), tile.worldy());
}

/** Floor.blendId — blendGroup (or self) content id. */
function blendIdOf(floor: FBlock): number {
  return (floor.blendGroup ?? floor).id;
}

/** Floor.realBlendId — liquid+overlay special case (ores excluded). */
function realBlendId(floor: FBlock, tile: Tile): number {
  const tfloor = asFBlock(tile.floor);
  const toverlay = asFBlock(tile.overlay);
  if (tfloor.isLiquid && !isAir(tile.overlay) && !(tile.overlay instanceof OreBlock)) {
    return -((blendIdOf(toverlay)) | (blendIdOf(tfloor) << 15));
  }
  return blendIdOf(floor);
}

/** Java Floor.drawEdges + drawBlended (exact port, incl. blender sort). */
function floorDrawEdges(d: MeshRecorder, tile: Tile, floor: FBlock): void {
  const atlas = Core.atlas;
  if (atlas === null) return;
  const blenders: FBlock[] = [];
  const blended = new Set<number>();
  const dirs = [0, 0, 0, 0, 0, 0, 0, 0];
  const realCache = asFBlock(tile.floor).cacheLayer;
  // Java Floor.doEdge: this floor's own (blend-group) edge grid
  const ownEdges = floorEdgeGrid(floor);

  for (let i = 0; i < 8; i++) {
    const other = tile.nearby(d8x[i], d8y[i]);
    if (other === null) continue;
    const ob = (floor === tile.floor || isAir(other.overlay) ? other.floor : other.overlay) as FBlock;
    const obEdges = floorEdgeGrid(ob);
    if (ob.drawEdgeOut
      && (realBlendId(ob, other) > realBlendId(floor, tile) || ownEdges === null)
      && asFBlock(other.floor).cacheLayer === realCache
      && obEdges !== null) {
      if (!blended.has(ob.id)) {
        blended.add(ob.id);
        blenders.push(ob);
      }
      dirs[i] = ob.id;
    }
  }

  // Java: blenders.sort(a -> a.id + (tile.floor() != this && a == tile.floor() ? 99999 : 0))
  const key = (b: FBlock): number => b.id + (tile.floor !== floor && b === tile.floor ? 99999 : 0);
  blenders.sort((a, b) => key(a) - key(b));

  for (const blender of blenders) {
    const edges = floorEdgeGrid(blender)!;
    for (let i = 0; i < 8; i++) {
      const other = tile.nearby(d8x[i], d8y[i]);
      if (other === null) continue;
      const ob = (floor === tile.floor || isAir(other.overlay) ? other.floor : other.overlay) as FBlock;
      if (ob === blender && dirs[i] === blender.id) {
        // Java edge(x, y, 1 - point.x, 1 - point.y) = edges[rx][2 - ry]
        const rx = 1 - d8x[i];
        const ry = 1 - d8y[i];
        const cell = edges[rx]![2 - ry]!;
        d.rect(cell, tile.worldx(), tile.worldy());
      }
    }
  }
}

/** Floor.drawNonLayer — neighbors of `layer` bleed their edges onto this tile. */
function floorDrawNonLayer(d: MeshRecorder, tile: Tile, layer: CacheLayer): void {
  const blenders: FBlock[] = [];
  const blended = new Set<number>();

  for (let i = 0; i < 8; i++) {
    const other = tile.nearby(d8x[i], d8y[i]);
    if (other === null) continue;
    const ofloor = asFBlock(other.floor);
    if (ofloor.drawEdgeOut && ofloor.cacheLayer === layer && floorEdgeGrid(ofloor) !== null) {
      if (!blended.has(ofloor.id)) {
        blended.add(ofloor.id);
        blenders.push(ofloor);
      }
    }
  }
  // Java drawBlended sorts the blenders by id BEFORE the draw loop even
  // when checkId=false — the drawNonLayer path runs through the same
  // drawBlended (Floor.java L377-378 with the +99999 term always 0, since
  // `this` == tile.floor() here); with ≥2 distinct same-layer floors edging
  // one tile, d8-discovery order deviated from vanilla (W12-R8 D7).
  blenders.sort((a, b) => a.id - b.id);
  for (const blender of blenders) {
    const edges = floorEdgeGrid(blender)!;
    for (let i = 0; i < 8; i++) {
      const other = tile.nearby(d8x[i], d8y[i]);
      if (other === null) continue;
      if (other.floor === blender) {
        const rx = 1 - d8x[i];
        const ry = 1 - d8y[i];
        const cell = edges[rx]![2 - ry]!;
        d.rect(cell, tile.worldx(), tile.worldy());
      }
    }
  }
}

/** Floor.drawOverlay — the overlay's drawBase (Java recursion). */
function floorDrawOverlay(d: MeshRecorder, tile: Tile, floor: FBlock): void {
  const overlay = asFBlock(tile.overlay);
  if (!isAir(tile.overlay) && overlay !== floor) {
    overlayDrawBase(d, tile, overlay);
  }
}

/**
 * The overlay block's drawBase — Java dispatches virtually: OverlayFloor
 * subtypes draw the variant region ONLY (OverlayFloor.java L19-21 — no edges,
 * no further overlay recursion); SpawnBlock.drawBase (SpawnBlock.java L14-19)
 * draws nothing unless the tile is an EditorTile (the port has no editor
 * tiles; state.isEditor is the global equivalent). Other floor blocks would
 * take the full Floor.drawBase (Floor.java L238-250).
 */
function overlayDrawBase(d: MeshRecorder, tile: Tile, overlay: FBlock): void {
  if (overlay instanceof SpawnBlockDef && !state.isEditor) return;
  if (overlay instanceof OverlayFloorBlock) {
    // Java: Draw.rect(variantRegions[variant(x, y)], worldx, worldy)
    const atlas = Core.atlas;
    if (atlas === null) return;
    const name = overlay.variants === 0
      ? overlay.name
      : `${overlay.name}${randomSeedIndex(tile.pos(), overlay.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
    return;
  }
  floorDrawBase(d, tile, overlay);
}

/** Floor.drawBase — main + edges + overlay + liquid overlayAlpha redraw. */
function floorDrawBase(d: MeshRecorder, tile: Tile, floor: FBlock): void {
  floorDrawMain(d, tile, floor);
  if (floor.drawEdgeIn) {
    floorDrawEdges(d, tile, floor);
  }
  floorDrawOverlay(d, tile, floor);
  if (!isAir(tile.overlay) && tile.floor === floor && floor.isLiquid) {
    d.alpha(1 - floor.overlayAlpha);
    floorDrawMain(d, tile, floor);
    d.setWhite();
  }
}

// ---------------------------------------------------------------------------
// Java StaticWall / Cliff / Block drawBase (walls cache layer).
// ---------------------------------------------------------------------------

/** StaticWall.eq — the 2×2 tile group is one block. */
function wallEq(block: Block, rx: number, ry: number): boolean {
  if (rx >= world.width() - 1 || ry >= world.height() - 1) return false;
  const a = world.tile(rx + 1, ry);
  const b = world.tile(rx, ry + 1);
  const c = world.tile(rx, ry);
  const e = world.tile(rx + 1, ry + 1);
  return a !== null && b !== null && c !== null && e !== null
    && a.block === block && b.block === block && c.block === block && e.block === block;
}

/** StaticWall.drawBase — -large 2×2 split / variants + wall ores. */
function staticWallDrawBase(d: MeshRecorder, tile: Tile, block: Block): void {
  const atlas = Core.atlas;
  if (atlas === null) return;
  // Java StaticWall.drawBase autotile branch (StaticWall.java L41-55 — W21-A2
  // via graphics/floorrenderer.ts): autotile walls (metal-wall-1…3, colored-
  // wall) use the 47-sprite TileBitmask grid (StaticWall.load L96-105); their
  // variant names (`metal-wall-11/12/21/22`) do not exist in the atlas → the
  // old variant path skipped the quad entirely (black gaps in the walls layer
  // of crux bases). The wall-ore tail below still runs (Java L69-72 — outside
  // the autotile if/else).
  if (block instanceof StaticWallBlock && block.autotile) {
    const autotile = wallAutotileRegion(tile, block);
    if (autotile !== null) d.rect(uvOf(autotile), tile.worldx(), tile.worldy());
  } else {
  const rx = Math.trunc(tile.x / 2) * 2;
  const ry = Math.trunc(tile.y / 2) * 2;
  const large = atlas.opt(`${block.name}-large`);
  const split = large !== null ? splitGrid(large, 2) : null;

  if (large !== null && split !== null && wallEq(block, rx, ry)
    // Java: Mathf.randomSeed(Point2.pack(rx, ry)) = (rx<<16)|(ry&0xffff)
    // (StaticWall.java L60, Point2.java L40-41 — W12-R8 D2 seed swap)
    && randomSeedFloat((rx << 16) | (ry & 0xffff)) < 0.5) {
    d.rect(split[tile.x % 2]![1 - tile.y % 2]!, tile.worldx(), tile.worldy());
  } else if (block.variants > 0) {
    const name = `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
  } else {
    const region = atlas.opt(block.name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
  }
  }

  // wall ores on top (Java StaticWall.drawBase tail: overlay.drawBase →
  // OverlayFloor.drawBase = variant region only)
  const overlay = asFBlock(tile.overlay);
  if (!isAir(tile.overlay) && overlay.wallOre) {
    overlayDrawBase(d, tile, overlay);
  }
}

/**
 * Java StaticTree.drawBase (StaticTree.java L18-46): the base region
 * (variants == 0) copied into Tmp.tr1, then cropped `crop = (width -
 * tilesize*4)/2` px on every side whose neighbor block is a StaticWall
 * (StaticTree extends StaticWall in Java, so adjacent TREES crop each other
 * too) and shifted ±crop/2 px toward that side — arc TextureRegion crop
 * semantics (TextureRegion.java L161-204): setWidth crops the RIGHT edge,
 * setY the TOP edge, setX the LEFT edge, setHeight the BOTTOM edge, with the
 * offsets in sprite px scaled by Draw.scl at draw time. Trees in open ground
 * (no wall neighbors) draw the full 48×48 region, exactly like the old
 * StaticWall path. No wall-ore tail — StaticTree overrides drawBase entirely.
 */
function staticTreeDrawBase(d: MeshRecorder, tile: Tile, block: Block): void {
  const atlas = Core.atlas;
  if (atlas === null) return;
  // variants > 0 ? variantRegions[randomSeed(pos, 0, len-1)] : region
  // (StaticTree's constructor forces variants = 0 → always the base region)
  const reg = block.variants > 0
    ? atlas.opt(`${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`)
    : atlas.opt(block.name);
  if (reg === null) return;
  const r = uvOf(reg); // Tmp.tr1.set(reg)
  const tex = r.texture;
  if (tex === null) return;
  const crop = (r.width - Vars.tilesize * 4) / 2;
  let u = r.u, u2 = r.u2, vTop = r.vTop, vBottom = r.vBottom;
  let w = r.width, h = r.height;
  let ox = 0, oy = 0;

  for (let i = 0; i < 4; i++) {
    const other = tile.nearby(d4x[i], d4y[i]);
    if (other === null || !(other.block instanceof StaticWallBlock)) continue;
    if (i === 0) {
      // r.setWidth(r.width - crop): crop the right edge, ox -= crop/2
      u2 -= crop / tex.width;
      w -= crop;
      ox -= crop / 2;
    } else if (i === 1) {
      // r.setY(r.getY() + crop): crop the top edge, oy -= crop/2
      vTop -= crop / tex.height;
      h -= crop;
      oy -= crop / 2;
    } else if (i === 2) {
      // r.setX(r.getX() + crop): crop the left edge, ox += crop/2
      u += crop / tex.width;
      w -= crop;
      ox += crop / 2;
    } else {
      // r.setHeight(r.height - crop): crop the bottom edge, oy += crop/2
      vBottom += crop / tex.height;
      h -= crop;
      oy += crop / 2;
    }
  }
  // Draw.rect(r, tile.drawx() + ox*Draw.scl, tile.drawy() + oy*Draw.scl)
  d.rect(
    {
      texture: r.texture, u, u2, vTop, vBottom, width: w, height: h,
      name: r.name !== undefined ? `${r.name}:crop` : undefined,
    },
    tile.worldx() + ox * Draw.scl, tile.worldy() + oy * Draw.scl,
  );
}

/** Cliff.drawBase — cliffmask[data & 0xff] tinted by the floor color × 1.6. */
function cliffDrawBase(d: MeshRecorder, tile: Tile): void {
  const atlas = Core.atlas;
  if (atlas === null) return;
  const region = atlas.opt(`cliffmask${tile.data & 0xff}`);
  if (region === null) return;
  const c = tile.floor.mapColor;
  d.setColor(Mathf.clamp(c.r * 1.6, 0, 1), Mathf.clamp(c.g * 1.6, 0, 1), Mathf.clamp(c.b * 1.6, 0, 1), 1);
  d.rect(uvOf(region), tile.worldx(), tile.worldy());
  d.setWhite();
}

/** walls-layer block dispatch (Java tile.block().drawBase(tile) for cacheLayer walls). */
function wallBlockDrawBase(d: MeshRecorder, tile: Tile, block: Block): void {
  if (block instanceof CliffBlock) {
    cliffDrawBase(d, tile);
  } else if (block instanceof StaticTreeBlock) {
    // BEFORE StaticWallBlock — StaticTree extends StaticWall (Java) and
    // overrides drawBase completely (crop, no -large/variants, no ore tail)
    staticTreeDrawBase(d, tile, block);
  } else if (block instanceof StaticWallBlock) {
    staticWallDrawBase(d, tile, block);
  } else {
    // generic static block (Block.drawBase else-branch — Block.java L446-456
    // has NO ore tail; kept defensively, unreachable for vanilla content)
    const atlas = Core.atlas;
    if (atlas === null) return;
    const name = block.variants === 0
      ? block.name
      : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
    const overlay = asFBlock(tile.overlay);
    if (!isAir(tile.overlay) && overlay.wallOre) {
      overlayDrawBase(d, tile, overlay);
    }
  }
}

// ---------------------------------------------------------------------------
// edge/split grids (Java Floor.load: '-edge' 96×96 split 3×3; StaticWall large)
// ---------------------------------------------------------------------------

const edgeGridCache = new Map<string, UVRect[][] | null>();
const splitGridCache = new Map<string, UVRect[][]>();

/**
 * '<blendGroup.name>-edge' split into a 3×3 grid (Java Floor.load
 * `find(name + "-edge").split(tsize, tsize)`; the accessor used at draw time is
 * `Floor.edges(x, y)` → `blendGroup.asFloor().edges` — the grid belongs to the
 * blend GROUP, so e.g. crater-stone/hotrock use stone/basalt edges). The
 * 96×96 edge sprite at tsize=32px (tilesize/Draw.scl) is exactly 3×3.
 */
function floorEdgeGrid(floor: FBlock): UVRect[][] | null {
  const group = asFBlock(floor.blendGroup ?? floor);
  const cached = edgeGridCache.get(group.name);
  if (cached !== undefined) return cached;
  let result: UVRect[][] | null = null;
  const atlas = Core.atlas;
  if (atlas !== null) {
    const src = atlas.opt(`${group.name}-edge`);
    if (src !== null) {
      result = splitGridUV(uvOf(src), 3);
    }
  }
  edgeGridCache.set(group.name, result);
  return result;
}

/** Splits a UVRect into an n×n grid of cells (row 0 = image top, col 0 = left).
 *  Cell `name` = '<src>:<row>-<col>' (debug recording / tests identify edge
 *  cells and `-large` wall splits without a live GL context). */
function splitGridUV(src: UVRect, n: number): UVRect[][] {
  const grid: UVRect[][] = [];
  for (let row = 0; row < n; row++) {
    const cells: UVRect[] = [];
    for (let col = 0; col < n; col++) {
      const du = (src.u2 - src.u) / n;
      const dv = (src.vTop - src.vBottom) / n;
      cells.push({
        texture: src.texture,
        u: src.u + col * du,
        u2: src.u + (col + 1) * du,
        vTop: src.vTop - row * dv,
        vBottom: src.vTop - (row + 1) * dv,
        width: src.width / n,
        height: src.height / n,
        name: src.name !== undefined ? `${src.name}:${row}-${col}` : undefined,
      });
    }
    grid.push(cells);
  }
  return grid;
}

/** StaticWall large-region split (2×2) with cache. */
function splitGrid(src: AtlasRegion, n: number): UVRect[][] {
  const key = src.name;
  const cached = splitGridCache.get(key);
  if (cached !== undefined) return cached;
  const grid = splitGridUV(uvOf(src), n);
  splitGridCache.set(key, grid);
  return grid;
}


// ---------------------------------------------------------------------------
// FloorRendererImpl — port of mindustry.graphics.FloorRenderer
// ---------------------------------------------------------------------------

export class FloorRendererImpl {
  /** cache[cx][cy][layerId] — null layer = not used by that chunk. */
  private cache: (ChunkLayerMesh | null)[][][] | null = null;
  private dirty: boolean[][] | null = null;
  private meshRenderer = new StaticMeshRenderer();
  /** GL context (null headless) — kept for the water-animation pipeline. */
  private gl: GL | null = null;
  /** CacheLayer → Shaders.<name> (lazy; null entry = compile failed). */
  private fxShaders: Partial<Record<CacheLayer, SurfaceShaderFx | null>> | null = null;
  /** Java Renderer.effectBuffer for the ShaderLayer passes. */
  private effectBuffer: EffectBuffer | null = null;
  chunksX = 0;
  chunksY = 0;
  /** frame counters (reset by drawFloor). */
  drawsThisFrame = 0;
  quadsThisFrame = 0;
  quadsTotal = 0;

  init(gl: GL | null): void {
    this.gl = gl;
    this.meshRenderer.init(gl);
  }

  /** Whether the cache exists (world loaded). */
  ready(): boolean {
    return this.cache !== null;
  }

  /** Java FloorRenderer.reload — dispose + allocate + pre-cache every chunk. */
  reload(): void {
    this.dispose();
    if (world.width() <= 0 || world.height() <= 0) return;
    this.chunksX = Math.ceil(world.width() / chunkSize);
    this.chunksY = Math.ceil(world.height() / chunkSize);
    this.cache = [];
    this.dirty = [];
    for (let x = 0; x < this.chunksX; x++) {
      const col: (ChunkLayerMesh | null)[][] = [];
      const dcol: boolean[] = [];
      for (let y = 0; y < this.chunksY; y++) {
        col.push([]);
        dcol.push(true);
      }
      this.cache.push(col);
      this.dirty.push(dcol);
    }
    edgeGridCache.clear();
    splitGridCache.clear();
    clearAutotileCaches(); // W21-A2: autotile region caches (floorrenderer.ts)

    // Java pre-caches all chunks at load (dynamic=false)
    this.quadsTotal = 0;
    for (let x = 0; x < this.chunksX; x++) {
      for (let y = 0; y < this.chunksY; y++) {
        this.cacheChunk(x, y);
      }
    }
  }

  dispose(): void {
    if (this.cache !== null) {
      for (const col of this.cache) {
        for (const cell of col) {
          for (const mesh of cell) {
            if (mesh == null) continue;
            for (const seg of mesh.segments) this.meshRenderer.disposeSegment(seg);
          }
        }
      }
    }
    // effectBuffer is per-world; the surface shader programs stay for the
    // app lifetime (recompiled never, tiny)
    this.effectBuffer?.dispose();
    this.effectBuffer = null;
    this.cache = null;
    this.dirty = null;
    this.chunksX = 0;
    this.chunksY = 0;
    this.quadsTotal = 0;
  }

  /** Java recacheTile — queue one tile's chunk for a rebuild. */
  recacheTile(x: number, y: number): void {
    if (this.dirty === null) return;
    const cx = Math.trunc(x / chunkSize);
    const cy = Math.trunc(y / chunkSize);
    if (cx >= 0 && cy >= 0 && cx < this.dirty.length && cy < this.dirty[0].length) {
      this.dirty[cx][cy] = true;
    }
  }

  /** Java BlockRenderer.recacheWall — darkRadius box of chunks + darkness. */
  recacheWall(tile: Tile): void {
    for (let cx = tile.x - darkRadius; cx <= tile.x + darkRadius; cx++) {
      for (let cy = tile.y - darkRadius; cy <= tile.y + darkRadius; cy++) {
        const other = world.tile(cx, cy);
        if (other !== null) this.recacheTile(other.x, other.y);
      }
    }
  }

  /** Java cacheChunk — rebuild every used layer mesh of a chunk. */
  cacheChunk(cx: number, cy: number): void {
    if (this.cache === null) return;
    const used = new Set<CacheLayer>();
    const x1 = Math.max(cx * chunkSize - 1, 0);
    const y1 = Math.max(cy * chunkSize - 1, 0);
    const x2 = Math.min((cx + 1) * chunkSize + 1, world.width());
    const y2 = Math.min((cy + 1) * chunkSize + 1, world.height());
    for (let tilex = x1; tilex < x2; tilex++) {
      for (let tiley = y1; tiley < y2; tiley++) {
        const tile = world.rawTile(tilex, tiley);
        const wall = tile.block.cacheLayer !== CacheLayer.normal;
        if (wall) used.add(tile.block.cacheLayer);
        if (!wall || world.isAccessible(tilex, tiley)) {
          used.add(asFBlock(tile.floor).cacheLayer);
        }
      }
    }

    const cell = this.cache[cx][cy];
    for (let i = 0; i < cell.length; i++) {
      const mesh = cell[i];
      if (mesh != null) {
        for (const seg of mesh.segments) this.meshRenderer.disposeSegment(seg);
        this.quadsTotal -= mesh.quads;
      }
      cell[i] = null;
    }

    for (const layer of used) {
      cell[layer] = this.cacheChunkLayer(cx, cy, layer);
      if (cell[layer] != null) this.quadsTotal += cell[layer]!.quads;
    }
    if (this.dirty !== null) this.dirty[cx][cy] = false;
  }

  /** Java cacheChunkLayer — record one layer of one chunk. */
  private cacheChunkLayer(cx: number, cy: number, layer: CacheLayer): ChunkLayerMesh | null {
    if (Core.atlas === null) return null;
    const rec = new MeshRecorder();
    if (blockrenderer.debugRecordNames) rec.debugNames = [];
    // Java FloorRenderer.cacheChunkLayer: `if(layer == CacheLayer.walls)
    // growSprites = true` — wall sprites grow 0.04 to hide seams.
    if (layer === CacheLayer.walls) rec.grow = 0.04;

    for (let tilex = cx * chunkSize; tilex < (cx + 1) * chunkSize; tilex++) {
      for (let tiley = cy * chunkSize; tiley < (cy + 1) * chunkSize; tiley++) {
        const tile = world.tile(tilex, tiley);
        if (tile === null) continue;
        const floor = asFBlock(tile.floor);

        if (tile.block.cacheLayer === layer && layer === CacheLayer.walls
          && !(tile.isDarkened() && tile.data >= 5)) {
          wallBlockDrawBase(rec, tile, tile.block);
        } else if (floor.cacheLayer === layer
          && (world.isAccessible(tile.x, tile.y)
            || tile.block.cacheLayer !== CacheLayer.walls
            || !tile.block.fillsTile)) {
          floorDrawBase(rec, tile, floor);
        } else if (floor.cacheLayer !== layer && layer !== CacheLayer.walls) {
          floorDrawNonLayer(rec, tile, layer);
        }
      }
    }

    const chunkunits = chunkSize * Vars.tilesize;
    return {
      segments: rec.finish(),
      quads: rec.quads,
      minX: cx * chunkunits - Vars.tilesize / 2,
      minY: cy * chunkunits - Vars.tilesize / 2,
      maxX: (cx + 1) * chunkunits + Vars.tilesize / 2,
      maxY: (cy + 1) * chunkunits + Vars.tilesize / 2,
      debugNames: rec.debugNames ?? undefined,
    };
  }

  /** Visible chunk index range (Java drawFloor bounds math). */
  private viewRange(): { minx: number; miny: number; maxx: number; maxy: number } | null {
    const cam = blockrenderer.cameraProvider !== null ? blockrenderer.cameraProvider() : null;
    if (cam === null || this.cache === null) return null;
    const chunkunits = chunkSize * Vars.tilesize;
    const pad = Vars.tilesize / 2;
    return {
      minx: Math.max(Math.trunc((cam.position.x - cam.width / 2 - pad) / chunkunits), 0),
      miny: Math.max(Math.trunc((cam.position.y - cam.height / 2 - pad) / chunkunits), 0),
      maxx: Math.min(Math.ceil((cam.position.x + cam.width / 2 + pad) / chunkunits), this.chunksX),
      maxy: Math.min(Math.ceil((cam.position.y + cam.height / 2 + pad) / chunkunits), this.chunksY),
    };
  }

  private chunkInView(mesh: ChunkLayerMesh, cam: CameraLike): boolean {
    return mesh.maxX > cam.position.x - cam.width / 2
      && mesh.minX < cam.position.x + cam.width / 2
      && mesh.maxY > cam.position.y - cam.height / 2
      && mesh.minY < cam.position.y + cam.height / 2;
  }

  /**
   * Java FloorRenderer.drawFloor — all layers except walls, in CacheLayer draw
   * order. `processChanges` re-caches visible dirty chunks first.
   */
  drawFloor(processChanges = true): void {
    const cache = this.cache;
    const range = this.viewRange();
    const cam = blockrenderer.cameraProvider !== null ? blockrenderer.cameraProvider() : null;
    if (cache === null || range === null || cam === null) return;
    this.drawsThisFrame = 0;
    this.quadsThisFrame = 0;

    // preliminary pass: process dirty chunks + collect used layers (Java)
    const drawnLayers: CacheLayer[] = [];
    const seen = new Set<number>();
    for (let x = range.minx; x <= range.maxx; x++) {
      for (let y = range.miny; y <= range.maxy; y++) {
        if (x < 0 || y < 0 || x >= this.chunksX || y >= this.chunksY) continue;
        const cell = cache[x][y];
        if (cell.length === 0 || (this.dirty !== null && this.dirty[x][y] && processChanges)) {
          this.cacheChunk(x, y);
        }
        for (const layer of LAYER_DRAW_ORDER) {
          const mesh = cell[layer];
          if (mesh != null && !seen.has(layer) && this.chunkInView(mesh, cam)) {
            seen.add(layer);
            drawnLayers.push(layer);
          }
        }
      }
    }

    // Java FloorRenderer.drawFloor L185-190: for each drawn layer (sorted by
    // id), drawLayer → layer.begin() / draw / layer.end(). ShaderLayers (the
    // liquid cache layers + space) render through effectBuffer + their
    // SurfaceShader when animateWater is on (CacheLayer.java L97-112 —
    // W12-R8 D4); with it off — or when a shader/texture is unavailable —
    // the layer draws directly (Java animateWater=false behavior).
    const useFx = animateWaterOn() && this.gl !== null;
    for (const layer of drawnLayers) {
      const fx = useFx ? this.liquidFxFor(layer) : null;
      if (fx !== null) this.beginLiquidLayer();
      this.drawLayerRange(layer, range, cam);
      if (fx !== null) this.endLiquidLayer(fx, cam);
    }
  }

  /** Compiles (once) and returns the surface shader for a ShaderLayer. */
  private liquidFxFor(layer: CacheLayer): SurfaceShaderFx | null {
    if (this.gl === null) return null;
    if (this.fxShaders === null) {
      const gl = this.gl;
      const mk = (frag: string, space = false): SurfaceShaderFx | null => {
        try {
          const fx = new SurfaceShaderFx(gl, frag, space);
          return fx.ok ? fx : null;
        } catch (e) {
          Log.err('blockrenderer', `surface shader failed: ${e}`);
          return null;
        }
      };
      // Java CacheLayer.init (CacheLayer.java L76-86): water/mud/tar/slag/
      // arkycite/cryofluid/space are ShaderLayers (normal + walls are not).
      this.fxShaders = {
        [CacheLayer.water]: mk(WATER_FRAG),
        [CacheLayer.mud]: mk(MUD_FRAG),
        [CacheLayer.tar]: mk(TAR_FRAG),
        [CacheLayer.slag]: mk(SLAG_FRAG),
        [CacheLayer.arkycite]: mk(ARKYCITE_FRAG),
        [CacheLayer.cryofluid]: mk(CRYOFLUID_FRAG),
        [CacheLayer.space]: mk(SPACE_FRAG, true),
      };
      loadFxNoiseTexture(gl);
      loadFxStarsTexture(gl);
    }
    const fx = this.fxShaders[layer] ?? null;
    if (fx === null) return null;
    // noise/stars textures load async — until ready, fall back to the direct
    // draw (the shader would sample an unbound unit otherwise)
    if (fx.usesNoise && fxNoiseTex === null) return null;
    if (fx.usesStars && fxStarsTex === null) return null;
    return fx;
  }

  /** ShaderLayer.begin: effectBuffer.begin(Color.clear) (screen-sized). */
  private beginLiquidLayer(): void {
    if (this.gl === null) return;
    if (this.effectBuffer === null) this.effectBuffer = new EffectBuffer(this.gl);
    const raw = this.gl.raw;
    this.effectBuffer.resize(raw.drawingBufferWidth, raw.drawingBufferHeight);
    this.effectBuffer.begin();
  }

  /** ShaderLayer.end: effectBuffer.end() + blit(shader) — Draw.blit quad. */
  private endLiquidLayer(fx: SurfaceShaderFx, cam: CameraLike): void {
    const buffer = this.effectBuffer;
    if (buffer === null || buffer.tex === null) return;
    buffer.end();
    fx.apply(cam, buffer.tex, fxNoiseTex, fxStarsTex);
  }

  /** Java Renderer.draw: floor.beginDraw() + drawLayer(CacheLayer.walls). */
  drawWallsLayer(): void {
    const range = this.viewRange();
    const cam = blockrenderer.cameraProvider !== null ? blockrenderer.cameraProvider() : null;
    if (range === null || cam === null) return;
    this.drawLayerRange(CacheLayer.walls, range, cam);
  }

  /** Draws one layer's visible chunk meshes. */
  private drawLayerRange(layer: CacheLayer, range: { minx: number; miny: number; maxx: number; maxy: number }, cam: CameraLike): void {
    const cache = this.cache;
    if (cache === null) return;
    const toDraw: MeshSegment[] = [];
    for (let x = range.minx; x <= range.maxx; x++) {
      for (let y = range.miny; y <= range.maxy; y++) {
        if (x < 0 || y < 0 || x >= this.chunksX || y >= this.chunksY) continue;
        const mesh = cache[x][y][layer];
        if (mesh == null || !this.chunkInView(mesh, cam)) continue;
        for (const seg of mesh.segments) toDraw.push(seg);
      }
    }
    if (toDraw.length === 0) return;
    Draw.flush();
    this.meshRenderer.drawSegments(toDraw, cam.combined);
    this.drawsThisFrame += toDraw.length;
    for (const seg of toDraw) this.quadsThisFrame += seg.drawnQuads;
  }

  /** Dirty chunk count (diagnostics/tests — Java has no equivalent). */
  dirtyChunkCount(): number {
    if (this.dirty === null) return 0;
    let n = 0;
    for (const col of this.dirty) for (const d of col) if (d) n++;
    return n;
  }

  /** Test/diagnostic: rebuild one chunk's meshes now (debugNames filled when
   *  blockrenderer.debugRecordNames is on). */
  debugRebuildChunk(cx: number, cy: number): void {
    this.cacheChunk(cx, cy);
  }

  /** Mesh of one chunk layer (tests/diagnostics). */
  chunkMesh(cx: number, cy: number, layer: CacheLayer): ChunkLayerMesh | null {
    if (this.cache === null) return null;
    if (cx < 0 || cy < 0 || cx >= this.chunksX || cy >= this.chunksY) return null;
    const mesh = this.cache[cx][cy][layer];
    return mesh ?? null;
  }
}

// ---------------------------------------------------------------------------
// BlockRenderer implementation
// ---------------------------------------------------------------------------

class BlockRendererImpl {
  /** Java BlockRenderer.floor. */
  readonly floor = new FloorRendererImpl();

  /** cracks[size-1][i] regions ('cracks-<size>-<i>'); null until atlas loads. */
  cracks: (AtlasRegion | null)[][] | null = null;

  /** visible-tile cache (Java tileview) + camera key. */
  private tileview: Tile[] = [];
  /** Java BlockRenderer.tileWithConsumerView (L44): own-team consumer
   *  buildings in view — the status-square pass (L825-833) iterates it. */
  private consumerView: Building[] = [];
  private lastCamX = -99;
  private lastCamY = -99;
  private lastRangeX = -1;
  private lastRangeY = -1;

  /**
   * Java BlockRenderer.updateFloors (BlockRenderer.java L47, L252-271):
   * tiles whose floor wants per-frame render updates — SteamVent patches
   * (floor.updateRender = checkAdjacent → the patch's top-right tile).
   * `data` is the Java UpdateRenderState accumulator (Floor.java L424-433).
   */
  private updateFloors: { tile: Tile; floor: SteamVentBlock; data: number }[] = [];

  private gl: GL | null = null;
  private inited = false;
  private warnedNoAtlas = false;

  /** renderer.camera accessor (set by renderer.initGL to break the cycle). */
  cameraProvider: (() => CameraLike | null) | null = null;

  /** Test-only: record region names of cached quads (MeshRecorder.debugNames). */
  debugRecordNames = false;

  /** frame instrumentation (reset in draw()). */
  readonly stats = {
    /** chunk-layer segment draw calls this frame (≈ chunks×layers). */
    meshDraws: 0,
    /** cached quads referenced this frame. */
    meshQuads: 0,
    /** dynamic tiles iterated this frame (Java tileview.size). */
    dynamicTiles: 0,
    /** quads the cache holds in total. */
    cacheQuads: 0,
  };

  // world-size shadow/darkness textures + dirty tiles
  private texWidth = 0;
  private texHeight = 0;
  private shadowTex: Texture | null = null;
  private darkTex: Texture | null = null;
  private shadowRegion: TextureRegion | null = null;
  private darkRegion: TextureRegion | null = null;
  private shadowDirty = new Set<number>();
  private darkDirty = new Set<number>();

  // ── lifecycle ────────────────────────────────────────────────────────────

  /**
   * Called by renderer.initGL. Idempotent. `gl` may be null in headless
   * tests — event subscriptions still work, texture building is skipped.
   */
  init(gl: GL | null): void {
    this.gl = gl;
    this.floor.init(gl);
    if (this.inited) return;
    this.inited = true;

    Events.on(WorldLoadEvent, () => this.reload());
    Events.on(TilePreChangeEvent, (e) => {
      const tile = (e.tile as Tile | null);
      if (tile === null) return;
      // update floor below a *recently removed* solid block (Java MinimapRenderer)
      if (tile.solid() && tile.y > 0) {
        const low = world.tile(tile.x, tile.y - 1);
        if (low !== null && low.block.id === 0) minimap.updatePixel(low);
      }
    });
    Events.on(TileChangeEvent, (e) => {
      const tile = (e.tile as Tile | null);
      if (tile === null) return;
      // Java Tile.setBlock (static) → recacheWall; Tile.changed → shadows/darkness
      this.floor.recacheWall(tile);
      this.markShadowAround(tile);
      this.markDarkAround(tile);
      // Java BlockRenderer.checkChanges: fillsTile blocks recompute wall darkness
      if (tile.block.fillsTile && tile.isCenter()) {
        tile.data = world.getWallDarkness(tile);
      }
      minimap.update(tile);
      this.invalidate();
    });
    // Java Tile.recache(): floor/overlay changes recache this tile + 8 neighbors
    Events.on(TileFloorChangeEvent, (e) => {
      const tile = (e.tile as Tile | null);
      if (tile === null) return;
      this.recacheAround(tile);
      minimap.update(tile);
    });
    Events.on(TileOverlayChangeEvent, (e) => {
      const tile = (e.tile as Tile | null);
      if (tile === null) return;
      this.recacheAround(tile);
      minimap.update(tile);
    });
  }

  /** Java Tile.recache — this tile + its 8 neighbors' chunks. */
  private recacheAround(tile: Tile): void {
    this.floor.recacheTile(tile.x, tile.y);
    for (let i = 0; i < 8; i++) {
      const other = tile.nearby(d8x[i], d8y[i]);
      if (other !== null) this.floor.recacheTile(other.x, other.y);
    }
    this.invalidate();
  }

  /** Force the visible-tile cache to rebuild (Java lastCamX/Y = -99). */
  invalidate(): void {
    this.lastCamX = -99;
    this.lastCamY = -99;
  }

  /** Java BlockRenderer.reload — world (re)loaded: rebuild all caches. */
  reload(): void {
    const atlas = Core.atlas;
    if (atlas !== null && this.cracks === null) {
      this.cracks = [];
      for (let size = 1; size <= maxCrackSize; size++) {
        const row: (AtlasRegion | null)[] = [];
        for (let i = 0; i < crackRegions; i++) {
          row.push(atlas.opt(`cracks-${size}-${i}`));
        }
        this.cracks.push(row);
      }
    }

    this.shadowDirty.clear();
    this.darkDirty.clear();
    this.shadowTex = null;
    this.darkTex = null;
    this.shadowRegion = null;
    this.darkRegion = null;
    this.invalidate();
    this.floor.reload();

    // Java BlockRenderer.reload (BlockRenderer.java L261-271): collect tiles
    // with floor.updateRender(tile) — SteamVent.checkAdjacent (one entry per
    // complete 3×3 vent patch, anchored at its top-right tile). v159.7 has no
    // overlay that implements updateRender, so only floors are scanned.
    this.updateFloors.length = 0;
    const w = world.width();
    const h = world.height();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tile = world.rawTile(x, y);
        const floor = tile.floor;
        if (floor instanceof SteamVentBlock && ventCheckAdjacent(tile, floor)) {
          this.updateFloors.push({ tile, floor, data: 0 });
        }
      }
    }

    if (this.gl !== null && Core.atlas !== null && world.width() > 0 && world.height() > 0) {
      this.buildWorldTextures();
    }
  }

  // ── world textures (shadows / darkness) ─────────────────────────────────

  private buildWorldTextures(): void {
    const w = world.width();
    const h = world.height();
    if (this.gl === null || w <= 0 || h <= 0) return;

    this.texWidth = w;
    this.texHeight = h;
    this.buildShadowTexture();
    this.buildDarknessTexture();
  }

  /**
   * Java BlockRenderer.updateDarkness (BlockRenderer.java L309-342): rebuild
   * ONLY the darkness texture (the shadow texture and the floor cache are
   * untouched). Called at world load AND at runtime by Renderer.
   * updateAllDarkness (Renderer.java L251-254) — the `setrule mapArea` path
   * (LExecutor.checkMapArea L1848-1850/L1877-1879) must NOT re-cache the
   * whole terrain (W12-R8 D6: full reload() caused a mid-tutorial hitch).
   */
  updateDarkness(): void {
    if (this.gl === null || world.width() <= 0 || world.height() <= 0) return;
    this.buildDarknessTexture();
  }

  /** The shadow half of buildWorldTextures (black 0.71 where displayShadow). */
  private buildShadowTexture(): void {
    const w = world.width();
    const h = world.height();
    // full initial upload buffer (RGBA per tile)
    const shadowData = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const tile = world.rawTile(x, y);
        // shadow: black at 0.71 where the block casts one
        if (tile.block.displayShadow(tile)) {
          shadowData[i + 3] = Math.round(shadowAlpha * 255);
        }
      }
    }
    this.shadowTex?.dispose();
    this.shadowTex = this.uploadWorldTexture(shadowData, w, h);
    this.shadowRegion = this.shadowTex !== null ? this.invertedVRegion(this.shadowTex) : null;
  }

  /** The darkness half (getDarkness alpha + limitMapArea black-out). */
  private buildDarknessTexture(): void {
    const w = world.width();
    const h = world.height();
    const darkData = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        // darkness: alpha = 1 - colorl(dark) = min((darkness+0.5)/4, 1)
        const dark = world.getDarkness(x, y);
        if (dark > 0) {
          darkData[i + 3] = Math.round(Math.min((dark + 0.5) / 4, 1) * 255);
        }
      }
    }

    // Java updateDarkness: fill darkness with black when map area is limited
    // (BlockRenderer.java:313-322) — tiles outside the limit rect stay black.
    if (state.rules.limitMapArea) {
      const r = state.rules;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x < r.limitX || y < r.limitY || x >= r.limitX + r.limitWidth || y >= r.limitY + r.limitHeight) {
            darkData[(y * w + x) * 4 + 3] = 255;
          }
        }
      }
    }

    // Java updateDarkness starts with darkEvents.clear() (L310)
    this.darkDirty.clear();
    this.darkTex?.dispose();
    this.darkTex = this.uploadWorldTexture(darkData, w, h);
    this.darkRegion = this.darkTex !== null ? this.invertedVRegion(this.darkTex) : null;
  }

  /** Creates a LINEAR-filtered texture from full RGBA data (flip-Y disabled). */
  private uploadWorldTexture(data: Uint8Array, w: number, h: number): Texture | null {
    const gl = this.gl;
    if (gl === null) return null;
    const raw = gl.raw;
    const tex = new Texture();
    // Texture fields are private in the class contract; direct field init is
    // the texture.ts-supported pattern for hand-built textures.
    (tex as unknown as { gl: WebGL2RenderingContext | null }).gl = raw;
    tex.glTexture = raw.createTexture();
    tex.width = w;
    tex.height = h;
    tex.minFilter = 'linear';
    tex.magFilter = 'linear';
    raw.bindTexture(raw.TEXTURE_2D, tex.glTexture);
    const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, w, h, 0, raw.RGBA, raw.UNSIGNED_BYTE, data);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_S, raw.CLAMP_TO_EDGE);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_T, raw.CLAMP_TO_EDGE);
    return tex;
  }

  /** Full-map region with v/v2 swapped (correct in the y-up world pass). */
  private invertedVRegion(tex: Texture): TextureRegion {
    const region = new TextureRegion(tex, 0, 0, tex.width, tex.height);
    const v = region.v;
    region.v = region.v2;
    region.v2 = v;
    return region;
  }

  /** Single-tile sub-image upload (Java Pixmaps.drawPixel 1×1 texSubImage2D). */
  private uploadTexPixel(tex: Texture, x: number, y: number, alpha: number): void {
    const gl = this.gl;
    if (gl === null || tex.glTexture === null) return;
    const raw = gl.raw;
    px[0] = 0; px[1] = 0; px[2] = 0;
    px[3] = Math.round(Mathf.clamp(alpha, 0, 1) * 255);
    raw.bindTexture(raw.TEXTURE_2D, tex.glTexture);
    const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
    raw.texSubImage2D(raw.TEXTURE_2D, 0, x, y, 1, 1, raw.RGBA, raw.UNSIGNED_BYTE, px);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
  }

  /** Java BlockRenderer.updateShadow(Building) L873-882 — mark the block's
   * tiles for shadow re-upload (fog re-reveal path: BuildingComp
   * .updateFogVisibility → renderer.blocks.updateShadow, BuildingComp.java
   * L2283-2287 — wired via FogRenderHooks.buildingRevealed in renderer.initGL,
   * W14-FOG3 G4). */
  updateShadow(build: Building): void {
    if (build.tile === null || build.block === null || this.shadowTex === null) return;
    const size = build.block.size, of = build.block.sizeOffset;
    const tx = build.tile.x, ty = build.tile.y;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const other = world.tile(x + tx + of, y + ty + of);
        if (other !== null) this.shadowDirty.add(other.pos());
      }
    }
  }

  /** Java BlockRenderer.updateShadow: mark the block's tiles. */
  private markShadowAround(tile: Tile): void {
    if (this.shadowTex === null) return;
    const size = tile.block.size;
    const of = tile.block.sizeOffset;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const other = world.tile(tile.x + of + x, tile.y + of + y);
        if (other !== null) this.shadowDirty.add(other.pos());
      }
    }
  }

  /** Java recacheWall: mark the 9×9 neighborhood for darkness updates. */
  private markDarkAround(tile: Tile): void {
    if (this.darkTex === null) return;
    for (let cx = tile.x - darkRadius; cx <= tile.x + darkRadius; cx++) {
      for (let cy = tile.y - darkRadius; cy <= tile.y + darkRadius; cy++) {
        const other = world.tile(cx, cy);
        if (other !== null) this.darkDirty.add(other.pos());
      }
    }
  }

  /** Apply pending 1×1 uploads (Java processShadows / darkEvents). */
  private processDirty(): void {
    if (this.shadowTex !== null && this.shadowDirty.size > 0) {
      for (const pos of this.shadowDirty) {
        // pos is Point2.pack(x,y) = (x<<16)|y — decode via world.tile like
        // Java processShadows (BlockRenderer.java L432-438); the old
        // row-major math silently dropped every incremental update
        // (W12-R8 D1 — same bug class the minimap fixed).
        const tile = world.tile(pos);
        if (tile === null) continue;
        this.uploadTexPixel(this.shadowTex, tile.x, tile.y, tile.block.displayShadow(tile) ? shadowAlpha : 0);
      }
      this.shadowDirty.clear();
    }
    if (this.darkTex !== null && this.darkDirty.size > 0) {
      for (const pos of this.darkDirty) {
        // Point2-packed decode (W12-R8 D1; Java drawDarkness L487-491).
        const tile = world.tile(pos);
        if (tile === null) continue;
        const dark = world.getDarkness(tile.x, tile.y);
        this.uploadTexPixel(this.darkTex, tile.x, tile.y, dark <= 0 ? 0 : Math.min((dark + 0.5) / 4, 1));
      }
      this.darkDirty.clear();
    }
  }

  // ── visible tile cache (Java processBlocks) ──────────────────────────────

  /** Recompute tileview when the camera cell or size changed. */
  processBlocks(): void {
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    if (cam === null) {
      this.tileview.length = 0;
      this.consumerView.length = 0;
      return;
    }
    const avgx = Math.trunc(cam.position.x / Vars.tilesize);
    const avgy = Math.trunc(cam.position.y / Vars.tilesize);
    const rangex = Math.trunc(cam.width / Vars.tilesize / 2);
    const rangey = Math.trunc(cam.height / Vars.tilesize / 2);

    // Java BlockRenderer.processBlocks (BlockRenderer.java L528-536): the
    // updateFloors render-update loop runs EVERY frame (before the camera-key
    // early return) unless paused. SteamVent.renderUpdate (SteamVent.java
    // L75-81): data accumulates only when the patch's inner tile (-1,-1) is
    // air; at effectSpacing (15s) it emits the vent-steam effect at the patch
    // center (x*8-8, y*8-8) tinted Pal.vent.
    if (!state.isPaused && this.updateFloors.length > 0) {
      for (let i = 0; i < this.updateFloors.length; i++) {
        const u = this.updateFloors[i];
        const inner = u.tile.nearby(-1, -1);
        if (inner !== null && inner.block.id === 0
          && (u.data += Time.delta) >= u.floor.effectSpacing) {
          Fx.ventSteam.at(
            u.tile.x * Vars.tilesize - Vars.tilesize,
            u.tile.y * Vars.tilesize - Vars.tilesize,
            Pal.vent,
          );
          u.data = 0;
        }
      }
    }

    if (avgx === this.lastCamX && avgy === this.lastCamY
      && rangex === this.lastRangeX && rangey === this.lastRangeY) {
      return;
    }

    this.lastCamX = avgx;
    this.lastCamY = avgy;
    this.lastRangeX = rangex;
    this.lastRangeY = rangey;

    this.tileview.length = 0;
    this.consumerView.length = 0;
    // Java BlockRenderer.processBlocks (BlockRenderer.java L554): the visible
    // tile set comes from a quadtree intersect over
    // `camera.bounds(Tmp.r3).grow(tilesize * 2f)` — each tile's hitbox being
    // `setCentered(worldx + block.offset, worldy + block.offset, clipSize,
    // clipSize)` (BlockQuadtree.hitbox, BlockRenderer.java L909-911) with
    // clipSize = max(clipSize, size*tilesize) (Block.java L1418) — i.e. a tile
    // joins tileview when its clipSize hitbox OVERLAPS the camera bounds grown
    // by 16 world units (effective edge margin 16 + clipSize/2 = 20u for 1×1).
    // The old ±2-tile box (16u) was 4u short on every side: conveyors/belts
    // and their in-transit items entered the screen a tile late — the "edge
    // item clipping" residual (W21-A3 §5.4). The quadtree's spatial order is
    // reproduced with row-major (y-major) iteration for stable painter order;
    // membership is now the exact Java rect test.
    const grow = Vars.tilesize * 2;
    const bx1 = cam.position.x - cam.width / 2 - grow;
    const by1 = cam.position.y - cam.height / 2 - grow;
    const bx2 = cam.position.x + cam.width / 2 + grow;
    const by2 = cam.position.y + cam.height / 2 + grow;
    // candidate integer tile box: grown bounds ± 1 tile headroom for the
    // clipSize/2 overhang (Java's quadtree reaches tiles whose hitbox — up to
    // clipSize/2 beyond the tile rect — pokes into the grown bounds).
    const x1 = Math.max(0, Math.floor(bx1 / Vars.tilesize) - 1);
    const y1 = Math.max(0, Math.floor(by1 / Vars.tilesize) - 1);
    const x2 = Math.min(world.width() - 1, Math.ceil(bx2 / Vars.tilesize));
    const y2 = Math.min(world.height() - 1, Math.ceil(by2 / Vars.tilesize));
    // Java scanTiles L566/L579-581: Team pteam = player.team(); every tile in
    // the grown bounds contributes its building to tileWithConsumerView when
    // it has consumers and is on the player's team (multiblock proxy tiles
    // share the center build — Java adds it once per covered tile; the
    // duplicate squares overdraw identically).
    const pteam = Vars.player.team;
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const tile = world.rawTile(x, y);
        // clipSize hitbox overlap (Java BlockQuadtree.hitbox + arc
        // Rect.overlaps — strict inequalities; air's clipSize is the tile
        // itself after init).
        const cs = tile.block.clipSize > 0 ? tile.block.clipSize : Vars.tilesize;
        const cx = tile.worldx() + tile.block.offset;
        const cy = tile.worldy() + tile.block.offset;
        if (cx - cs / 2 < bx2 && cx + cs / 2 > bx1 && cy - cs / 2 < by2 && cy + cs / 2 > by1) {
          this.tileview.push(tile);
          const build = tile.build;
          if (build !== null && tile.block.hasConsumers && build.team === pteam) {
            this.consumerView.push(build);
          }
        }
      }
    }
  }

  // ── shadows / darkness passes ─────────────────────────────────────────────

  /**
   * Java drawShadows (BlockRenderer.java L503-517): a camera-viewport quad,
   * UVs from world coords + half-tile offset, drawn through Shaders.darkness.
   *
   * W8-D2: the previous code drew a FULL-map rect (no offset) — with
   * world→UV = x/ww the shadow texels were half a tile out of phase with the
   * tiles (texel i's center u = (i+0.5)/ww is the center of tile i only when
   * the quad's world x maps to u = (x+tilesize/2)/ww). Every wall shadow bled
   * 4 world units up/right onto the exposed tile diagonally adjacent,
   * blacking out the ore patches that sit next to walls.
   */
  drawShadows(): void {
    if (this.shadowTex === null || this.shadowRegion === null || Draw.batch === null) return;
    this.processDirty();
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    if (cam === null) return;
    const ww = world.width() * Vars.tilesize;
    const wh = world.height() * Vars.tilesize;
    if (ww <= 0 || wh <= 0) return;

    // Java: x/y = camera center + tilesize/2; u/v… = (x∓camera.size/2)/world
    // size; TextureRegion.set(u, v2, u2, v) — the batch maps the quad's top
    // edge to region.v and its bottom edge to region.v2 (same mapping as
    // drawDarkness below; the world textures are uploaded unflipped, so
    // GL v = worldY/wh).
    const off = Vars.tilesize / 2;
    const x0 = cam.position.x - cam.width / 2, x1 = cam.position.x + cam.width / 2;
    const y0 = cam.position.y - cam.height / 2, y1 = cam.position.y + cam.height / 2;
    this.shadowRegion.u = (x0 + off) / ww;
    this.shadowRegion.u2 = (x1 + off) / ww;
    this.shadowRegion.v = (y1 + off) / wh;
    this.shadowRegion.v2 = (y0 + off) / wh;

    Draw.z(Layer.block - 1);
    Draw.color(1, 1, 1, 1);
    Draw.rect(this.shadowRegion, cam.position.x, cam.position.y, cam.width, cam.height);
    Draw.color();
  }

  /** Java drawDarkness: darkness texture at Layer.darkness. */
  drawDarkness(): void {
    if (!enableDarkness) return;
    if (this.darkTex === null || this.darkRegion === null || Draw.batch === null) return;
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    if (cam === null) return;
    const ww = world.width() * Vars.tilesize;
    const wh = world.height() * Vars.tilesize;
    if (ww <= 0 || wh <= 0) return;

    // Java BlockRenderer.drawDarkness (BlockRenderer.java:449-451) →
    // arc Draw.fbo (Draw.java:297-309): a quad covering the WHOLE camera
    // viewport, UVs from world coords + half-tile offset, CLAMP_TO_EDGE —
    // out-of-map pixels sample the black outer border ring (borderDarkness).
    const off = Vars.tilesize / 2;
    const x0 = cam.position.x - cam.width / 2, x1 = cam.position.x + cam.width / 2;
    const y0 = cam.position.y - cam.height / 2, y1 = cam.position.y + cam.height / 2;
    // Draw.fbo recomputes ABSOLUTE UVs every frame — x/y = camera center +
    // offset, u=(x-cam.w/2)/ww, u2=(x+cam.w/2)/ww, v=(y-cam.h/2)/wh,
    // v2=(y+cam.h/2)/wh — then TextureRegion.set(u, v2, u2, v): the arc batch
    // maps the quad's BOTTOM edge to region.v2 and its TOP edge to region.v.
    // The world textures are uploaded unflipped (data row 0 = world y 0 ↔
    // v 0), so world→UV is the direct map below.
    // W8-D2: the previous code lerped v/v2 from the region's own PREVIOUS
    // frame values — a feedback loop that collapsed the v-span to a single
    // texel row within ~4 frames; the whole viewport then sampled one
    // (wall-dense) darkness row and the terrain/ores blacked out.
    this.darkRegion.u = (x0 + off) / ww;
    this.darkRegion.u2 = (x1 + off) / ww;
    this.darkRegion.v = (y1 + off) / wh;
    this.darkRegion.v2 = (y0 + off) / wh;

    Draw.z(Layer.darkness);
    Draw.color(1, 1, 1, 1);
    Draw.rect(this.darkRegion, cam.position.x, cam.position.y, cam.width, cam.height);
    Draw.color();
  }

  // ── destroyed-block ghosts (Java drawDestroyed) ───────────────────────────

  /** Java BlockRenderer.brokenFade — destroyed-block ghost fade (W20-B2). */
  private brokenFade = 0;

  /** W20-B2: lazy control.input.isPlacing() — resolved on first use (the
   *  inputhandler module is guaranteed evaluated by the first drawn frame). */
  private placingState: (() => boolean) | null = null;
  private placingStateResolved = false;

  /**
   * Java BlockRenderer.drawDestroyed (BlockRenderer.java L454-476, W20-B2):
   * half-transparent ghosts of the player team's destroyed-block rebuild
   * plans (TeamData.plans, filled by Building.addPlan), faded in while the
   * player is placing/breaking/rebuild-selecting — the campaign rebuild aid
   * behind the 'destroyedblocks' setting.
   *
   * Deviations (documented): isBreaking()/isRebuildSelecting() are not part
   * of the port's public control API yet (input/** is a different owner's
   * domain) — the fade ramps on isPlacing() only; Java's extra terms only
   * widen WHEN the ghosts appear, not what is drawn. visualRotationOffset is
   * 0 for every vanilla block (Block.java L126, no setter in Blocks.java).
   */
  drawDestroyed(): void {
    // L455: settings gate (registered 'destroyedblocks' default true —
    // dialogs.ts L1492 graphics.checkPref).
    if (Core.settings === null || !Core.settings.getBool('destroyedblocks', true)) return;

    // L457-461: brokenFade lerp (0.1) toward 1 while placing, else toward 0.
    if (!this.placingStateResolved) {
      this.placingStateResolved = true;
      // statuses.ts lazy-bridge pattern: a static import of inputhandler here
      // would close the cycle inputhandler → renderer → blockrenderer →
      // inputhandler; the dynamic import resolves long after module init.
      void import('../input/inputhandler').then(
        (m) => { this.placingState = m.control.isPlacing; },
        () => { /* headless: no input module */ },
      );
    }
    const placing = this.placingState !== null && this.placingState();
    this.brokenFade = Mathf.lerpDelta(this.brokenFade, placing ? 1 : 0, 0.1);

    if (this.brokenFade <= 0.001) return;

    const atlas = Core.atlas;
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    if (atlas === null || Draw.batch === null || cam === null) return;

    // L464: player team's rebuild plans (Java player.team().data().plans).
    const plans = Vars.player.team.data().plans;
    if (plans.length === 0) return;

    // L466: camera bounds grown by 2 tiles vs the plan's block rect.
    const grow = Vars.tilesize * 2;
    const bx0 = cam.position.x - cam.width / 2 - grow, bx1 = cam.position.x + cam.width / 2 + grow;
    const by0 = cam.position.y - cam.height / 2 - grow, by1 = cam.position.y + cam.height / 2 + grow;

    Draw.z(Layer.block);
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i];
      // consumed plans are tombstoned (inputhandler L3280 / build-tower) and
      // spliced lazily — Java's queue would already have dropped them.
      if (plan.removed) continue;
      const b = plan.block as Block | null;
      if (b === null || b.id === 0) continue;

      const s = b.size * Vars.tilesize;
      const px = plan.x * Vars.tilesize + b.offset, py = plan.y * Vars.tilesize + b.offset;
      if (px + s / 2 < bx0 || px - s / 2 > bx1 || py + s / 2 < by0 || py - s / 2 > by1) continue;

      const region = atlas.opt(b.name);
      if (region === null) continue;

      // L468-470: 33% alpha + pulsing white mix; rotated blocks at their
      // saved rotation (visualRotationOffset always 0 in vanilla).
      Draw.alpha(0.33 * this.brokenFade);
      Draw.mixcol(Color.white, 0.2 + Mathf.absin(Time.globalTime, 6, 0.2));
      Draw.rect(region, px, py, b.rotate ? plan.rotation * 90 : 0);
    }
    Draw.reset();
  }

  // ── dynamic block pass (Java drawBlocks) ─────────────────────────────────

  /** Java drawBlocks: base draw + cracks + team overlays for the tileview. */
  drawBlocks(): void {
    // Java drawBlocks L667-670: drawDestroyed() first.
    this.drawDestroyed();

    const atlas = Core.atlas;
    if (atlas === null || Draw.batch === null) {
      if (!this.warnedNoAtlas) {
        this.warnedNoAtlas = true;
        Log.warn('blockrenderer', 'no atlas bound — block pass skipped');
      }
      return;
    }
    const pteam = Vars.player.team;

    for (let i = 0; i < this.tileview.length; i++) {
      const tile = this.tileview[i];
      const block = tile.block;
      const build = tile.build;

      if (block.id === 0) continue; // air
      // Java blockTree indexes cacheLayer == normal only — walls & other
      // cache layers are drawn by the floor cache's wall layer.
      if (block.cacheLayer !== CacheLayer.normal) continue;
      if (build !== null && !tile.isCenter()) continue; // multiblock proxies

      // Java BlockRenderer.java L723-726: `boolean visible = (build == null
      // || !build.inFogTo(pteam)); if(block != Blocks.air && (visible ||
      // build.wasVisible))` — buildings in CURRENT fog still draw when
      // previously seen (wasVisible is sticky: static fog shows discovered
      // terrain + previously-revealed statics); never-seen buildings are not
      // drawn at all. Static blocks (build === null → visible) always draw;
      // the fog OVERLAY (Layer.fogOfWar, z=155) covers them visually.
      // W14-FOG3 G4 (with fog off, inFogTo is false → visible, behavior
      // unchanged for Ground Zero).
      const visible = build === null || !build.inFogTo(pteam);
      if (!(visible || (build !== null && build.wasVisible))) continue;

      Draw.z(Layer.block);

      if (build === null) {
        // static block (boulders, props) — Java Block.drawBase else-branch
        this.drawStaticBlock(tile, block);
      } else if (hasDrawOverride(build)) {
        // behavior drawing (conveyors, turrets, crafters, ...)
        build.draw();
        // Java: every BuildingComp.draw() chain ends with drawTeamTop() —
        // behavior draws that call super.draw() get it from the super call
        // (CoreBlock.CoreBuild.draw), and behavior draws that override without
        // super (Conveyor.Building.draw) belong to blocks with NO team region,
        // where drawTeamTop is a no-op. Drawing it here after the behavior draw
        // is therefore 1:1 with Java for every block that HAS a team region
        // (cores, containers/vaults, projectors) while the TS behavior classes
        // (world/blocks/storage.ts CoreBuild/StorageBuild) draw the base region
        // only. Java: mindustry/entities/comp/BuildingComp.java L1276-1284.
        this.drawTeamTop(build, block);
      } else {
        // plain Building: Java BuildingComp.draw (+construct ghost)
        this.drawDefaultBuild(build, block);
      }

      if (build !== null) {
        // Java: BlockRenderer.java L733-744 — visibleFlags/wasVisible are set
        // ONLY when currently visible (`if(visible)`); on the FIRST visible
        // frame also updateShadow + minimap.update (Java L741-743; the
        // `if(block.drawCached) build.recache()` branch is a no-op — the port
        // draws every building dynamically). wasVisible drives the
        // drill-steam / crafter updateEffect gates (Drill.java L323,
        // GenericCrafter.java L249/L312, WallCrafter L198, BurstDrill L114,
        // BeamNode L218, CoreBlock L98 Fx.spawn, InputHandler
        // drawOverlapCheck L1502) and the minimap realBlock undiscovered→air
        // gate (MinimapRenderer.java L380-383). W14-FOG3 G4: the set was
        // previously unconditional — under rules.fog every on-screen-but-fogged
        // building flipped wasVisible, so the minimap revealed everything.
        if (visible) {
          build.visibleFlags |= 1 << pteam.id;
          if (!build.wasVisible) {
            build.wasVisible = true;
            // Java updateShadow(build) — mark the block's tiles dirty.
            this.markShadowAround(tile);
            // Java renderer.minimap.update(tile) — repaint the revealed pixel
            // (realBlock now returns the real block instead of air).
            minimap.update(tile);
          }
        }
        if (build.damaged()) {
          Draw.z(Layer.blockCracks);
          // Java BlockRenderer.java L748-752 calls the VIRTUAL build.drawCracks()
          // — DrillBuild/SolidPumpBuild (and BurstDrillBuild via DrillBuild)
          // override it with an EMPTY body (Drill.java L339, SolidPump.java L97),
          // drawing their cracks inside draw() instead; ConveyorBuild/
          // StackConveyorBuild route their cracks through the under-pass at
          // z=block-0.15 (W22-R3, Conveyor.java L186-188); ShockMine is empty.
          // Dispatch = the hasDrawOverride pattern: only an override that
          // DIFFERS from the (empty) base method counts — the old
          // `typeof override === 'function'` check was always true (the base
          // Building DOES define drawCracks, building.ts L1948), so the else
          // branch below was dead code and NO plain building ever drew cracks
          // (W22-R3: BuildingComp.java L1236-1244 — walls/routers/etc. cracks
          // restored).
          const override = (build as Building & { drawCracks?(): void }).drawCracks;
          if (override !== undefined && override !== Building.prototype.drawCracks) override.call(build);
          else this.drawCracks(build, block);
          Draw.z(Layer.block);
        }

        // foreign team marker (Java build.drawTeam)
        if (build.team !== pteam && block.drawTeamOverlay) {
          Draw.color(build.team.color);
          Draw.rect('block-border',
            build.x - block.size * Vars.tilesize / 2 + 4,
            build.y - block.size * Vars.tilesize / 2 + 4);
          Draw.color();
        }
      }

      Draw.reset();
    }
    this.stats.dynamicTiles = this.tileview.length;
  }

  /**
   * Static (building-less) block draw (Java Block.drawBase dispatch).
   *
   * - StaticProp boulders draw IMMEDIATELY at Layer.block — Java caches them in
   *   the BuildingCacheLayer SpriteCache at z=BuildingCacheLayer.normal=30
   *   (BuildingCacheLayer.java L5, StaticProp.java L7-9); tile-order vs
   *   cache-order is not visible (boulder sprites stay inside their tile).
   * - Dynamic Props (arkyic-boulder) queue at Layer.blockProp (32); their
   *   black-tinted '-shadow' variant at block-1 is queued by the
   *   queuePropShadows pre-pass (Java Prop.drawBase L24-28 + BlockRenderer.
   *   drawBlocks L731-735 — W12-R8 D11: flushed before the walls layer).
   * - TallBlocks (crystal clusters/orbs/blocks) and trees queue shadow at
   *   Layer.power-1 (69) and sprite at power+1 (71) — ABOVE ground units (60):
   *   units walk behind crystals/trees (TallBlock.java L31-44, TreeBlock.java
   *   L21-44). Rotation is the seeded rand (±rotationRand / 90° steps); the
   *   Java per-vertex wind sway (Draw.rectv) is a documented simplification.
   */
  private drawStaticBlock(tile: Tile, block: Block): void {
    const atlas = Core.atlas!;
    if (block instanceof TallBlockDef || block instanceof TreeBlockDef) {
      const x = tile.drawx();
      const y = tile.drawy();
      const isTree = block instanceof TreeBlockDef;
      const vregion = atlas.opt(block.variants === 0
        ? block.name
        : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
      if (vregion === null) return;
      const sregion = atlas.opt(block.variants === 0
        ? `${block.name}-shadow`
        : `${block.name}-shadow${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
      // Java TallBlock: rot = randomSeedRange(pos+1, rotationRand); TreeBlock:
      // rot = randomSeed(pos, 0, 4) * 90 (+ wind sway — simplified away).
      const rot = isTree
        ? randomSeedIndex(tile.pos(), 4) * 90
        : randomSeedRange(tile.pos() + 1, (block as TallBlockDef).rotationRand);
      const shadowOffset = isTree ? (block as TreeBlockDef).shadowOffset : (block as TallBlockDef).shadowOffset;
      const shadowAlpha = isTree ? -1 : (block as TallBlockDef).shadowAlpha;
      if (sregion !== null) {
        queueZDraw(Layer.power - 1, () => {
          // Java TallBlock tints its shadow black at shadowAlpha; TreeBlock
          // draws the '-shadow' region untinted (TreeBlock.java L30-35).
          if (shadowAlpha >= 0) Draw.color(0, 0, 0, shadowAlpha);
          Draw.rect(sregion, x + shadowOffset, y + shadowOffset, rot);
          Draw.color();
        });
      }
      queueZDraw(Layer.power + 1, () => {
        Draw.rect(vregion, x, y, rot);
      });
      return;
    }
    if (block instanceof PropBlock && !(block instanceof StaticPropBlock)) {
      // dynamic prop (Java Prop.drawBase — Draw.z(Layer.blockProp)); the
      // customShadow '-shadow' variant is queued by the queuePropShadows
      // pre-pass in draw() (z=block-1, flushed before the walls layer —
      // W12-R8 D11), NOT here (drawBlocks runs after the walls layer).
      const vregion = atlas.opt(block.variants === 0
        ? block.name
        : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
      if (vregion === null) return;
      queueZDraw(Layer.blockProp, () => {
        Draw.rect(vregion, tile.drawx(), tile.drawy());
      });
      return;
    }
    const name = block.variants === 0
      ? block.name
      : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region === null) return;
    Draw.rect(region, tile.drawx(), tile.drawy());
  }

  /** Java BuildingComp.draw + drawTeamTop for behavior-less buildings. */
  private drawDefaultBuild(build: Building, block: Block): void {
    const atlas = Core.atlas!;
    const tile = build.tile!;
    const name = block.variants === 0
      ? block.name
      : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) {
      Draw.rect(region, build.x, build.y, build.drawrot());
    }
    // construct ghost: the entities/input wave's ConstructBuild exposes
    // current/previous/progress (Java ConstructBlock.ConstructBuild fields)
    const cbuild = build as unknown as ConstructState;
    if (typeof cbuild.progress === 'number' && cbuild.current != null && cbuild.current.id !== 0) {
      this.drawConstructPreview(build, cbuild.current, cbuild.previous ?? null, cbuild.progress);
      return; // Java ConstructBuild.draw does not call drawTeamTop
    }
    this.drawTeamTop(build, block);
  }

  /**
   * Java ConstructBlock.ConstructBuild.draw — previous block's full icon under,
   * current block's icon with a progress-based accent tint (the Java
   * blockbuild shader's stripe fill becomes an alpha ramp here).
   */
  private drawConstructPreview(
    build: Building, current: Block, previous: Block | null, progress: number,
  ): void {
    const atlas = Core.atlas!;
    if (previous != null && previous.id !== 0) {
      const prevRegion = atlas.opt(previous.icon());
      if (prevRegion !== null) {
        Draw.color(1, 1, 1, 1);
        Draw.rect(prevRegion, build.x, build.y, previous.rotate ? build.rotdeg() : 0);
      }
    }
    const region = atlas.opt(current.icon()) ?? atlas.opt(current.region);
    if (region !== null) {
      // Java: Draw.color(Pal.accent, Pal.remove, constructColor) + blockbuild shader
      const t = Mathf.clamp(progress, 0, 1);
      Draw.color(1 - t, 0.35 + 0.2 * t, 0.15 * t, 0.35 + 0.65 * t);
      Draw.rect(region, build.x, build.y,
        current.size * Vars.tilesize, current.size * Vars.tilesize,
        current.rotate ? build.rotdeg() + current.visualRotationOffset : 0);
      Draw.color();
    }
  }

  /** Java BuildingComp.drawCracks. */
  private drawCracks(build: Building, block: Block): void {
    if (this.cracks === null || !block.drawCracks || block.size > maxCrackSize) return;
    const maxHealth = build.maxHealth > 0 ? build.maxHealth : block.health;
    const healthf = maxHealth > 0 ? build.health / maxHealth : 1;
    const idx = Mathf.clamp(Math.trunc((1 - healthf) * crackRegions), 0, crackRegions - 1);
    const region = this.cracks[block.size - 1]?.[idx] ?? null;
    if (region === null) return;
    Draw.colorla(0.2, 0.1 + (1 - healthf) * 0.6);
    Draw.rect(region, build.x, build.y, (build.tile!.pos() % 4) * 90);
    Draw.color();
  }

  /** Java BuildingComp.drawTeamTop — team-colored '-team' overlay region.
   *  Java: mindustry/entities/comp/BuildingComp.java L1307-1313 + Block.java
   *  L1519-1522 (teamRegions: palette teams get '<name>-team-<team>' palette
   *  variants, drawn UNTINTED; only when no palette variant exists is the
   *  shared '-team' region tinted with the team color). */
  private drawTeamTop(build: Building, block: Block): void {
    const atlas = Core.atlas!;
    const teamRegion = atlas.opt(block.teamRegion);
    if (teamRegion === null) return;
    // Java: teamRegions[team.id] = teamRegion.found() && team.hasPalette
    //   ? Core.atlas.find(name + "-team-" + team.name, teamRegion) : teamRegion;
    let region = teamRegion;
    if (build.team.hasPalette) {
      region = atlas.opt(`${block.name}-team-${build.team.name}`) ?? teamRegion;
    }
    // Java: if(teamRegions[team.id] == teamRegion) Draw.color(team.color);
    // (tint only when the team has no palette variant of the region)
    if (region === teamRegion) Draw.color(build.team.color);
    Draw.rect(region, build.x, build.y);
    Draw.color();
  }

  // ── full terrain+block pass (renderer entry) ─────────────────────────────

  /**
   * The terrain+block portion of the frame (called by renderer.draw between
   * projection setup and unit drawing), in Java Renderer.draw pass order:
   * floors(Layer.floor, cache layers water…normal) → decals(Layer.scorch=10)
   * → debris FX [Layer.debris=20, Layer.blockUnder=29.5) → shadows(block-1)
   * → prop shadows(block-1, dynamic props) → walls cache
   * layer (block-0.09) → dynamic blocks(block+cracks+team) → darkness(Layer.
   * darkness=80) — the darkness pass runs OVER ground units (60) in Java
   * (Renderer.java L356-358), so the renderer hoists it out with
   * `draw(false)` and calls drawDarkness() after its ground-unit pass
   * (W12-R8 D3).
   */
  draw(withDarkness = true): void {
    if (state.isMenu) return;
    this.stats.meshDraws = 0;
    this.stats.meshQuads = 0;
    this.stats.dynamicTiles = 0;
    // drop any static-block z-draws left over from an aborted frame (the
    // renderer flushes them at the groundUnit/darkness layer boundaries)
    zDraws.length = 0;
    zDrawSeq = 0;
    this.processBlocks();
    this.floor.drawFloor(true);
    // Java: decal entities (DecalComp) draw at Layer.scorch=10 — above
    // floors (0), below the shadow texture (29) (DecalComp.java L19-26).
    // drawFloor ends with the batch flushed, so submitting them here is the
    // exact sorted position (W12-R8 D5: was drawn after the whole block
    // pass in renderer.draw — over walls/blocks/darkness).
    Effect.renderDecals();
    Effect.decalPassHooked = true;
    // W20-F2 (R9-15): puddle entities (Java PuddleComp.draw L127-131,
    // Draw.z(Layer.debris - 1) = 19) draw in the sorted batch between the
    // scorch decals (10, drawn just above) and the debris FX (20, below) —
    // under the shadow texture (29), walls and every block. Drawn directly
    // here (same batch, quads in submission order) so the puddle circles
    // precede the debris-FX quads in the very next call.
    if (puddleDrawHook !== null) {
      try {
        puddleDrawHook();
      } catch (err) {
        console.error('puddleDrawHook', err);
      }
    }
    // W14-A8 report patch (exact debris position): debris FX (Layer.debris=20
    // — unitDrop/unitLand/unitDust/unitPickup/crawlDust/ripple/…) draw in the
    // globally z-sorted batch between the scorch decals (10) and the shadow
    // texture (block-1=29) — Java Layer.java L21. Half-open [20, 29.5) so the
    // shadow pass and everything at blockUnder+ stay out. The renderer's old
    // approximation `renderRange(-Infinity, Layer.blockProp)` (over block
    // sprites, z 30) was deleted alongside this insert.
    Effect.renderRange(Layer.debris, Layer.blockUnder);
    this.drawShadows();
    // dynamic-prop shadows (Java Prop.drawBase L24-28: Draw.z(block-1)) sit
    // under the walls cache layer (29.91) and every block (30); queueing
    // them from a pre-pass lets them flush BEFORE the walls layer, even
    // though the blocks pass that owns the prop sprites runs after it
    // (W12-R8 D11: was deferred to the renderer's groundUnit flush →
    // painted over blocks/walls).
    this.queuePropShadows();
    this.queueBuildingUnderPass();
    flushStaticZ(Layer.block - 0.09);
    // Java: Draw.draw(Layer.block - 0.09f, floor.beginDraw + drawLayer(walls))
    this.floor.drawWallsLayer();
    this.drawBlocks();
    // Java Renderer.java L356-358: Draw.draw(Layer.darkness, blocks::drawDarkness)
    // — only drawn here when the caller did not hoist the pass after its
    // ground-unit draw (renderer.draw(false) + explicit drawDarkness()).
    if (withDarkness) this.drawDarkness();
    this.stats.meshDraws = this.floor.drawsThisFrame;
    this.stats.meshQuads = this.floor.quadsThisFrame;
    this.stats.cacheQuads = this.floor.quadsTotal;
  }

  /**
   * Dynamic-prop customShadow pre-pass (W12-R8 D11). Java Prop.drawBase
   * (world/blocks/environment/Prop.java L24-28) draws the black-tinted
   * '-shadow' region at z = Layer.block-1, under the walls cache layer
   * (block-0.09) and every block (Layer.block). drawStaticBlock runs after
   * the walls layer, so the shadow quads are collected from a mirrored
   * tileview pre-scan here instead; draw() flushes them between the shadow
   * texture and the walls layer (the Java sorted-batch position; equal z
   * keeps insertion order — shadow texture first, prop shadows after).
   */
  private queuePropShadows(): void {
    const atlas = Core.atlas;
    if (atlas === null) return;
    for (let i = 0; i < this.tileview.length; i++) {
      const tile = this.tileview[i];
      const block = tile.block;
      if (block.id === 0 || block.cacheLayer !== CacheLayer.normal) continue;
      if (tile.build !== null) continue;
      if (!(block instanceof PropBlock) || block instanceof StaticPropBlock) continue;
      if (!block.customShadow) continue;
      const sregion = atlas.opt(block.variants === 0
        ? `${block.name}-shadow`
        : `${block.name}-shadow${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
      if (sregion === null) continue;
      queueZDraw(Layer.block - 1, () => {
        // Java Block.drawShadow — black at shadowColor.a, z = block-1
        // (sorted: under every block and under the prop sprite).
        Draw.color(0, 0, 0, shadowColor.a);
        Draw.rect(sregion, tile.drawx(), tile.drawy());
        Draw.color();
      });
    }
  }

  /**
   * W21-A1 under-building pre-pass — the port's equivalent of Java's
   * BuildingCacheLayer.under replay + the under-z dynamic submits.
   *
   * Java (v159.7, unchanged in v160.8):
   *  - BlockRenderer.drawBlocks L674-706 replays every `under` SpriteCache
   *    chunk via `Draw.draw(BuildingCacheLayer.under = Layer.block-0.5 =
   *    29.5)` (BuildingCacheLayer.java L4-5) — conduits (Conduit.java L56-57
   *    drawCached=true, layer=under), ducts (Duct.java L53-54).
   *  - The per-tile loop (L715+, `Draw.z(Layer.block)` L721 →
   *    `block.drawBase(tile)` L727) then submits each build's dynamic
   *    sprites: conduit blend tops at Layer.blockUnder (Conduit.java L176),
   *    duct blends+body at blockUnder+0.2 and item at blockUnder+0.1
   *    (Duct.java L152/L165/L174), conveyor blends/body/items at
   *    blockUnder / block-0.2 / block-0.1 (Conveyor.java L148/L158/L162) —
   *    ALL strictly below Layer.block, so in the single z-sorted batch
   *    (Renderer.java L326 Draw.sort(true), arc SpriteBatch sortRequests)
   *    they can never cover a neighboring building's z=30 sprite.
   *
   * This port's batch is pass-ordered (no per-sprite sort), so those sprites
   * are collected here in TWO waves — cached first (Java submits the cache
   * replay runnables before the tileview loop, so equal-z 29.5 entries keep
   * cached-before-dynamic order), then the dynamic `drawUnderDynamic()` hook
   * which queues at its own exact z — and executed by the
   * flushStaticZ(Layer.block - 0.09) right after this call, in (z, seq)
   * order: 29 prop shadows → 29.5 cached bottoms+blend-bottoms → 29.5
   * dynamic blend tops → 29.6 duct items → 29.7 duct tops → 29.8 conveyor
   * bodies → 29.9 conveyor items → walls (29.91) → every z=30 block. That
   * is exactly the Java sorted order (Layer.java L24-27 + Renderer.java
   * L337-341), and the fix for conduits/ducts/conveyors rendering OVER
   * adjacent buildings.
   *
   * Duck-typed like drawCracks (draw() dispatch above): behaviors expose
   * optional `drawCached()` / `drawUnderDynamic()` methods. Fog gate mirrors
   * drawBlocks L723-725 (visible || wasVisible).
   */
  private queueBuildingUnderPass(): void {
    if (Core.atlas === null) return;
    const pteam = Vars.player.team;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.tileview.length; i++) {
        const tile = this.tileview[i];
        const block = tile.block;
        const build = tile.build;
        if (block.id === 0 || block.cacheLayer !== CacheLayer.normal) continue;
        if (build === null || !tile.isCenter()) continue;
        const visible = !build.inFogTo(pteam);
        if (!(visible || build.wasVisible)) continue;

        if (pass === 0) {
          // cached wave — Java BuildingCacheLayer.under replay (29.5). Only
          // behaviors that OVERRIDE the base participate: base
          // Building.drawCached (building.ts, Java BuildingComp.java
          // L1287-1289) just delegates to draw(), so plain buildings must
          // NOT be queued here (hasDrawOverride pattern, see draw() above).
          const cached = build.drawCached;
          if (cached !== Building.prototype.drawCached) {
            queueZDraw(BuildingCacheLayer.under, () => {
              cached.call(build);
            });
          }
        } else {
          // dynamic wave — each behavior queues at its own under-z
          // (duck-typed: no base method, only conduit/duct/conveyor define it)
          const under = (build as Building & { drawUnderDynamic?(): void }).drawUnderDynamic;
          if (typeof under === 'function') under.call(build);
        }
      }
    }
  }

  /** Test/diagnostic hook: currently visible tile count. */
  visibleTileCount(): number {
    return this.tileview.length;
  }

  /**
   * Java BlockRenderer.draw status pass (L825-833): `if(renderer.drawStatus
   * && Lod.l2){ for(build : tileWithConsumerView) if(build.wasVisible)
   * build.drawStatus(); }` — the small status square on every visible
   * own-team consumer building ("blockstatus" setting, default off, F6
   * toggles). The caller (renderer.draw, after the ground-unit pass) owns the
   * renderer.drawStatus + Lod.l2 gates; Building.drawStatus draws at
   * Draw.z(Layer.power + 1 = 71) — over ground units (60), under ventSteam
   * (79) and the darkness overlay (80), the exact Java sorted-batch layer.
   */
  drawStatusPass(): void {
    if (Draw.batch === null) return;
    for (let i = 0; i < this.consumerView.length; i++) {
      const build = this.consumerView[i];
      if (build.wasVisible) build.drawStatus();
    }
  }
}

/** The BlockRenderer singleton (Java Renderer.blocks). */
export const blockrenderer = new BlockRendererImpl();

/** Java Renderer.blocks alias. */
export const blocks = blockrenderer;
