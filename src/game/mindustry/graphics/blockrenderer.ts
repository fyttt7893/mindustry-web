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
 *   Layer.block - 1    — shadows (world-sized 1px/tile texture)
 *   Layer.block - 0.09 — walls cache layer
 *   Layer.block(+.1)   — dynamic blocks (Java blockTree = cacheLayer `normal`)
 *   Layer.darkness     — darkness texture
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
 *  - No FBO water animation (CacheLayer.ShaderLayer begin/end): liquid floors
 *    draw their variant sprites directly — identical to Java with
 *    animateWater=false. No fog of war, no block lighting (Drawf.light no-op).
 *  - TiledFloor/autotile floors (erekir tile-gen) are not ported; they fall
 *    back to the variant path. erekir maps will need a follow-up.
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
import { CliffBlock, OreBlock, PropBlock, StaticPropBlock, StaticWallBlock, SteamVentBlock, TallBlockDef, TreeBlockDef } from '../content/blocks-def';
import { state } from '../core/state';
import { Fx, Pal } from '../entities/effects';
import { Time } from '@/game/arc/util/time';
import { Events, TileChangeEvent, TilePreChangeEvent, TileFloorChangeEvent, TileOverlayChangeEvent, WorldLoadEvent } from '../core/events';
import { Vars } from '../core/vars';
import { Layer, randomSeedIndex, randomSeedFloat, randomSeedRange } from './layer';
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
function queueZDraw(z: number, fn: () => void): void {
  zDraws.push({ z, seq: zDrawSeq++, fn });
}

/**
 * Run (and remove) queued static-block draws with z < upTo, ordered by
 * (z, insertion) — the renderer calls this at Layer.groundUnit and
 * Layer.darkness so props/tall blocks interleave with units exactly like
 * Java's sorted flush.
 */
export function flushStaticZ(upTo: number): void {
  if (zDraws.length === 0) return;
  let any = false;
  for (let i = 0; i < zDraws.length; i++) any ||= zDraws[i].z < upTo;
  if (!any) return;
  const run: ZDraw[] = [];
  const keep: ZDraw[] = [];
  for (const e of zDraws) (e.z < upTo ? run : keep).push(e);
  run.sort((a, b) => a.z - b.z || a.seq - b.seq);
  for (const e of run) e.fn();
  zDraws.length = 0;
  for (const e of keep) zDraws.push(e);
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
// Java Floor draw code (Floor.drawBase family) against the recorder.
// ---------------------------------------------------------------------------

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

/** Floor.drawOverlay — the overlay's full drawBase (Java recursion). */
function floorDrawOverlay(d: MeshRecorder, tile: Tile, floor: FBlock): void {
  const overlay = asFBlock(tile.overlay);
  if (!isAir(tile.overlay) && overlay !== floor) {
    floorDrawBase(d, tile, overlay);
  }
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
  const rx = Math.trunc(tile.x / 2) * 2;
  const ry = Math.trunc(tile.y / 2) * 2;
  const large = atlas.opt(`${block.name}-large`);
  const split = large !== null ? splitGrid(large, 2) : null;

  if (large !== null && split !== null && wallEq(block, rx, ry)
    && randomSeedFloat((ry << 16) | (rx & 0xffff)) < 0.5) {
    d.rect(split[tile.x % 2]![1 - tile.y % 2]!, tile.worldx(), tile.worldy());
  } else if (block.variants > 0) {
    const name = `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
  } else {
    const region = atlas.opt(block.name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
  }

  // wall ores on top (Java StaticWall.drawBase tail)
  const overlay = asFBlock(tile.overlay);
  if (!isAir(tile.overlay) && overlay.wallOre) {
    floorDrawBase(d, tile, overlay);
  }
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
  } else if (block instanceof StaticWallBlock) {
    staticWallDrawBase(d, tile, block);
  } else {
    // generic static block (Block.drawBase else-branch)
    const atlas = Core.atlas;
    if (atlas === null) return;
    const name = block.variants === 0
      ? block.name
      : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region !== null) d.rect(uvOf(region), tile.worldx(), tile.worldy());
    const overlay = asFBlock(tile.overlay);
    if (!isAir(tile.overlay) && overlay.wallOre) {
      floorDrawBase(d, tile, overlay);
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
  chunksX = 0;
  chunksY = 0;
  /** frame counters (reset by drawFloor). */
  drawsThisFrame = 0;
  quadsThisFrame = 0;
  quadsTotal = 0;

  init(gl: GL | null): void {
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

    // no water animation (ShaderLayer begin/end are no-ops — animateWater off)
    for (const layer of drawnLayers) {
      this.drawLayerRange(layer, range, cam);
    }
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

    // full initial upload buffers (RGBA per tile)
    const shadowData = new Uint8Array(w * h * 4);
    const darkData = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const tile = world.rawTile(x, y);
        // shadow: black at 0.71 where the block casts one
        if (tile.block.displayShadow(tile)) {
          shadowData[i + 3] = Math.round(shadowAlpha * 255);
        }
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

    this.shadowTex = this.uploadWorldTexture(shadowData, w, h);
    this.darkTex = this.uploadWorldTexture(darkData, w, h);
    this.shadowRegion = this.shadowTex !== null ? this.invertedVRegion(this.shadowTex) : null;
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
        const x = pos % this.texWidth;
        const y = (pos - x) / this.texWidth;
        if (x < 0 || y < 0 || x >= this.texWidth || y >= this.texHeight) continue;
        const tile = world.tile(x, y);
        if (tile === null) continue;
        this.uploadTexPixel(this.shadowTex, x, y, tile.block.displayShadow(tile) ? shadowAlpha : 0);
      }
      this.shadowDirty.clear();
    }
    if (this.darkTex !== null && this.darkDirty.size > 0) {
      for (const pos of this.darkDirty) {
        const x = pos % this.texWidth;
        const y = (pos - x) / this.texWidth;
        if (x < 0 || y < 0 || x >= this.texWidth || y >= this.texHeight) continue;
        const dark = world.getDarkness(x, y);
        this.uploadTexPixel(this.darkTex, x, y, dark <= 0 ? 0 : Math.min((dark + 0.5) / 4, 1));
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
    // Java grows the camera bounds by 2 tiles; the quadtree's spatial order is
    // reproduced with row-major (y-major) iteration for stable painter order.
    const x1 = Math.max(0, avgx - rangex - 2);
    const y1 = Math.max(0, avgy - rangey - 2);
    const x2 = Math.min(world.width() - 1, avgx + rangex + 2);
    const y2 = Math.min(world.height() - 1, avgy + rangey + 2);
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        this.tileview.push(world.rawTile(x, y));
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

  // ── dynamic block pass (Java drawBlocks) ─────────────────────────────────

  /** Java drawBlocks: base draw + cracks + team overlays for the tileview. */
  drawBlocks(): void {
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
        if (build.damaged()) {
          Draw.z(Layer.blockCracks);
          this.drawCracks(build, block);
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
   * - Dynamic Props (arkyic-boulder) queue at Layer.blockProp (32) with their
   *   black-tinted '-shadow' variant at block-1 (Java Prop.drawBase L24-28 +
   *   BlockRenderer.drawBlocks L731-735).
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
      // dynamic prop (Java Prop.drawBase — Draw.z(Layer.blockProp))
      const vregion = atlas.opt(block.variants === 0
        ? block.name
        : `${block.name}${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
      if (vregion === null) return;
      if (block.customShadow) {
        const sregion = atlas.opt(block.variants === 0
          ? `${block.name}-shadow`
          : `${block.name}-shadow${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`);
        if (sregion !== null) {
          // Java Block.drawShadow — black at shadowColor.a, z = block-1
          // (sorted: under every block and under the prop sprite).
          queueZDraw(Layer.block - 1, () => {
            Draw.color(0, 0, 0, shadowColor.a);
            Draw.rect(sregion, tile.drawx(), tile.drawy());
            Draw.color();
          });
        }
      }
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
   * floors(Layer.floor, cache layers water…normal) → shadows(block-1) →
   * walls cache layer (block-0.09) → dynamic blocks(block+cracks+team) →
   * darkness(Layer.darkness).
   */
  draw(): void {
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
    this.drawShadows();
    // Java: Draw.draw(Layer.block - 0.09f, floor.beginDraw + drawLayer(walls))
    this.floor.drawWallsLayer();
    this.drawBlocks();
    this.drawDarkness();
    this.stats.meshDraws = this.floor.drawsThisFrame;
    this.stats.meshQuads = this.floor.quadsThisFrame;
    this.stats.cacheQuads = this.floor.quadsTotal;
  }

  /** Test/diagnostic hook: currently visible tile count. */
  visibleTileCount(): number {
    return this.tileview.length;
  }
}

/** The BlockRenderer singleton (Java Renderer.blocks). */
export const blockrenderer = new BlockRendererImpl();

/** Java Renderer.blocks alias. */
export const blocks = blockrenderer;
