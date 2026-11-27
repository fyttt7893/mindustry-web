/**
 * blockrenderer.ts — port of mindustry.graphics.BlockRenderer (+ the Floor
 * draw path from world/blocks/environment/Floor.java and the building draw
 * pieces of mindustry.gen.BuildingComp).
 *
 * Java references (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/graphics/BlockRenderer.java
 *   mindustry/core/src/mindustry/world/blocks/environment/Floor.java
 *   mindustry/core/src/mindustry/entities/comp/BuildingComp.java  (draw/drawCracks/drawTeam/drawTeamTop)
 *   mindustry/core/src/mindustry/world/blocks/ConstructBlock.java (construct preview)
 *
 * ─── What is and isn't ported ────────────────────────────────────────────────
 * PORTED 1:1:
 *  - processBlocks visible-tile caching keyed on camera tile pos + range
 *    (Java lastCamX/Y/rangex/rangey), with Tile(Pre)Change invalidation.
 *  - drawBlocks pass ordering: Draw.z(Layer.block) → block.drawBase(tile) →
 *    customShadow → cracks (Layer.blockCracks) → team overlay for foreign
 *    teams (block-border tinted) → teamRegion top overlay (cores/containers).
 *  - drawCracks: `cracks-<size>-<idx>` regions (8 stages, sizes 1..7), stage
 *    from health fraction, rotation (pos%4)*90, colorl(0.2, ...) — exact.
 *  - Floor draw: variant pick Mathf.randomSeed(tile.pos(), 0, variants-1),
 *    edge blending across the 8 neighbors (Floor.drawEdges/drawBlended with
 *    `<name>-edge` 96×96 sprites split into a 3×3 grid at 32px), ore overlays.
 *  - Block shadows: a world-sized 1px/tile texture (black, alpha 0.71 where
 *    block.displayShadow) drawn with LINEAR filtering at Layer.block-1 — the
 *    same visual as Java's shadow FrameBuffer + darkness shader
 *    (shader output = vec4(0,0,0,1-r); our texture stores exactly that).
 *  - Darkness overlay: world.getDarkness baked to alpha (1 - colorl) at
 *    Layer.darkness, matching BlockRenderer.updateDarkness/drawDarkness.
 *
 * SIMPLIFICATIONS (visual-only; documented in the work report):
 *  - No SpriteCache/BuildingCacheLayer static caching — every visible block is
 *    drawn each frame (the batch is fast; maps are ≤ ~500×500).
 *  - No FBO-based water animation / CacheLayer shaders; liquid floors draw
 *    their variant sprites directly.
 *  - No block lighting pass (Drawf.light is a no-op until a light renderer
 *    exists) and no fog of war.
 *  - Power-node lasers are drawn by the behavior's draw() at Layer.block
 *    (Java draws them at Layer.power).
 *  - ConstructBlock preview draws the target block's icon with a progress
 *    alpha tint instead of the blockbuild shader (diagonal stripes).
 *
 * ─── Region flip note ────────────────────────────────────────────────────────
 * This module's draws happen inside renderer's world pass, where the shared
 * atlas regions are v-flipped for the y-up world camera (see renderer.ts).
 * The shadow/darkness textures below are renderer-private and use inverted
 * v/v2 UVs directly (v=1 at row 0 = world bottom), so they render correctly
 * in both world and UI projections without touching the flip.
 *
 * ─── Headless safety ─────────────────────────────────────────────────────────
 * Every draw method no-ops (without throwing) while Core.atlas / Draw.batch /
 * GL are absent, so the module is importable and testable headless.
 */
import { Draw } from '@/game/arc/graphics/batch';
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
import { Building } from '../world/building';
import type { Tile } from '../world/tile';
import type { FloorBlock } from '../content/blocks-def';
import { state } from '../core/state';
import { Events, TileChangeEvent, TilePreChangeEvent, WorldLoadEvent } from '../core/events';
import { Vars } from '../core/vars';
import { Layer, randomSeedIndex } from './layer';
import { minimap } from './minimap';

/** mindustry.graphics.BlockRenderer constants. */
export const crackRegions = 8;
export const maxCrackSize = 7;

/** Java BlockRenderer.shadowColor (Color(0,0,0,0.71)). */
export const shadowColor = new Color(0, 0, 0, 0.71);
/** Alpha of a shadowed texel after the darkness shader (1 - 0.29 gray). */
const shadowAlpha = 0.71;

/** Java Vars.enableDarkness (web port: no settings wiring yet). */
export let enableDarkness = true;
export function setEnableDarkness(v: boolean): void {
  enableDarkness = v;
}

/** Camera shape needed from the renderer (avoids an import cycle). */
export interface CameraLike {
  position: { x: number; y: number };
  width: number;
  height: number;
}

/** 1×1 px RGBA upload scratch (Java Pixmaps.drawPixel). */
const px = new Uint8Array(4);

/** Java Floor.drawEdges d8 iteration order (Geometry.d8). */
const d8x = [1, 1, 0, -1, -1, -1, 0, 1];
const d8y = [0, 1, 1, 1, 0, -1, -1, -1];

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

// ---------------------------------------------------------------------------
// BlockRenderer implementation
// ---------------------------------------------------------------------------

class BlockRendererImpl {
  /** cracks[size-1][i] regions ('cracks-<size>-<i>'); null until atlas loads. */
  cracks: (AtlasRegion | null)[][] | null = null;

  /** visible-tile cache (Java tileview) + camera key. */
  private tileview: Tile[] = [];
  private lastCamX = -99;
  private lastCamY = -99;
  private lastRangeX = -1;
  private lastRangeY = -1;

  private gl: GL | null = null;
  private inited = false;
  private warnedNoAtlas = false;

  /** renderer.camera accessor (set by renderer.initGL to break the cycle). */
  cameraProvider: (() => CameraLike | null) | null = null;

  /** floor '<name>-edge' 3×3 split cache. */
  private floorEdgeCache = new Map<string, TextureRegion[][] | null>();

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

  /** Called by renderer.initGL. Idempotent. `gl` may be null in headless
   *  tests — event subscriptions still work, texture building is skipped. */
  init(gl: GL | null): void {
    this.gl = gl;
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
      // shadows + darkness around the changed tile (Java shadowEvents + recacheWall)
      this.markShadowAround(tile);
      this.markDarkAround(tile);
      // Java BlockRenderer.checkChanges: fillsTile blocks recompute wall darkness
      if (tile.block.fillsTile && tile.isCenter()) {
        tile.data = world.getWallDarkness(tile);
      }
      minimap.update(tile);
      this.invalidate();
    });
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

    this.floorEdgeCache.clear();
    this.shadowDirty.clear();
    this.darkDirty.clear();
    this.shadowTex = null;
    this.darkTex = null;
    this.shadowRegion = null;
    this.darkRegion = null;
    this.invalidate();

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
    const r = 4; // Vars.darkRadius
    for (let cx = tile.x - r; cx <= tile.x + r; cx++) {
      for (let cy = tile.y - r; cy <= tile.y + r; cy++) {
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

  // ── floor pass ───────────────────────────────────────────────────────────

  /** Java Floor.drawBase for one tile: main variant + edges + overlay. */
  private drawFloorTile(tile: Tile): void {
    const floor = tile.floor as Block & FloorBlock;
    this.drawFloorMain(tile, floor);

    // drawEdges (Java Floor.drawEdges)
    if (floor.drawEdgeIn) {
      this.drawFloorEdges(tile, floor);
    }

    // drawOverlay: the ore/overlay floor on top
    const overlay = tile.overlay as Block & FloorBlock;
    if (overlay.id !== 0 && overlay !== floor) {
      this.drawFloorMain(tile, overlay);
    }
  }

  /** Java Floor.drawMain — variant region at the tile center. */
  private drawFloorMain(tile: Tile, floor: Block & FloorBlock): void {
    const atlas = Core.atlas;
    if (atlas === null) return;
    const name = floor.variants === 0
      ? floor.name
      : `${floor.name}${randomSeedIndex(tile.pos(), floor.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region === null) return;
    Draw.rect(region, tile.worldx(), tile.worldy());
  }

  /** Java Floor.drawEdges + drawBlended (blendGroup → id inequality here). */
  private drawFloorEdges(tile: Tile, floor: Block & FloorBlock): void {
    const blenders: (Block & FloorBlock)[] = [];
    const dirs = [0, 0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < 8; i++) {
      const other = tile.nearby(d8x[i], d8y[i]);
      if (other === null) continue;
      // Java: ob = (this == tile.floor() || other.overlay() == air) ? other.floor() : other.overlay()
      const ob = (floor === tile.floor || other.overlay.id === 0
        ? other.floor
        : other.overlay) as Block & FloorBlock;
      if (ob.drawEdgeOut && ob.id !== floor.id && this.floorEdges(ob) !== null) {
        if (!blenders.includes(ob)) blenders.push(ob);
        dirs[i] = ob.id;
      }
    }

    for (const blender of blenders) {
      const edges = this.floorEdges(blender)!;
      for (let i = 0; i < 8; i++) {
        const other = tile.nearby(d8x[i], d8y[i]);
        if (other === null) continue;
        const ob = (floor === tile.floor || other.overlay.id === 0
          ? other.floor
          : other.overlay) as Block & FloorBlock;
        if (ob === blender && dirs[i] === blender.id) {
          // Java edge(x, y, 1 - point.x, 1 - point.y) = edges[rx][2 - ry]
          const rx = 1 - d8x[i];
          const ry = 1 - d8y[i];
          const region = edges[rx]![2 - ry]!;
          Draw.rect(region, tile.worldx(), tile.worldy());
        }
      }
    }
  }

  /** '<name>-edge' split into a 3×3 grid (Java load(): split(tsize=32, 32)). */
  private floorEdges(floor: Block & FloorBlock): TextureRegion[][] | null {
    const cached = this.floorEdgeCache.get(floor.name);
    if (cached !== undefined) return cached;
    const atlas = Core.atlas;
    let result: TextureRegion[][] | null = null;
    if (atlas !== null) {
      const src = atlas.opt(`${floor.name}-edge`);
      if (src !== null && src.texture !== null) {
        const tex = src.texture;
        const px0 = src.u * tex.width;
        const px1 = src.u2 * tex.width;
        // region v is flipped by the atlas loader: image-space top = (1 - v2)
        const py0 = (1 - src.v2) * tex.height;
        const py1 = (1 - src.v) * tex.height;
        const cw = (px1 - px0) / 3;
        const ch = (py1 - py0) / 3;
        result = [];
        for (let row = 0; row < 3; row++) {
          const rrow: TextureRegion[] = [];
          for (let col = 0; col < 3; col++) {
            const region = new TextureRegion();
            region.texture = tex;
            const x0 = px0 + col * cw;
            const y0 = py0 + row * ch;
            region.u = x0 / tex.width;
            region.u2 = (x0 + cw) / tex.width;
            region.v = 1 - (y0 + ch) / tex.height;
            region.v2 = 1 - y0 / tex.height;
            region.width = Math.round(cw);
            region.height = Math.round(ch);
            rrow.push(region);
          }
          result.push(rrow);
        }
      }
    }
    this.floorEdgeCache.set(floor.name, result);
    return result;
  }

  // ── block passes ─────────────────────────────────────────────────────────

  /** Java Renderer: Draw.draw(Layer.floor, blocks.floor::drawFloor). */
  drawFloors(): void {
    if (Core.atlas === null || Draw.batch === null) return;
    Draw.z(Layer.floor);
    for (let i = 0; i < this.tileview.length; i++) {
      this.drawFloorTile(this.tileview[i]);
    }
    Draw.color();
  }

  /** Java drawShadows: world shadow texture scaled ×tilesize, linear filter. */
  drawShadows(): void {
    if (this.shadowTex === null || this.shadowRegion === null || Draw.batch === null) return;
    this.processDirty();
    const w = world.width() * Vars.tilesize;
    const h = world.height() * Vars.tilesize;
    if (w <= 0 || h <= 0) return;
    Draw.z(Layer.block - 1);
    Draw.color(1, 1, 1, 1);
    Draw.rect(this.shadowRegion, w / 2, h / 2, w, h);
    Draw.color();
  }

  /** Java drawDarkness: darkness texture at Layer.darkness. */
  drawDarkness(): void {
    if (!enableDarkness) return;
    if (this.darkTex === null || this.darkRegion === null || Draw.batch === null) return;
    const w = world.width() * Vars.tilesize;
    const h = world.height() * Vars.tilesize;
    if (w <= 0 || h <= 0) return;
    Draw.z(Layer.darkness);
    Draw.color(1, 1, 1, 1);
    Draw.rect(this.darkRegion, w / 2, h / 2, w, h);
    Draw.color();
  }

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
      if (build !== null && !tile.isCenter()) continue; // multiblock proxies

      Draw.z(Layer.block);

      if (build === null) {
        // static block (walls, boulders, props) — Java Block.drawBase else-branch
        this.drawStaticBlock(tile, block);
      } else if (hasDrawOverride(build)) {
        // behavior drawing (conveyors, turrets, crafters, ...)
        build.draw();
      } else {
        // plain Building: Java BuildingComp.draw (+construct ghost)
        this.drawDefaultBuild(build, block);
      }

      if (block.customShadow) {
        Draw.z(Layer.block - 1);
        this.drawCustomShadow(tile, block);
        Draw.z(Layer.block);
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
  }

  /** Static (building-less) block draw with variants (Java Block.drawBase). */
  private drawStaticBlock(tile: Tile, block: Block): void {
    const atlas = Core.atlas!;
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

  /** Java Block.drawShadow (customShadow blocks). */
  private drawCustomShadow(tile: Tile, block: Block): void {
    const atlas = Core.atlas!;
    const name = block.variants === 0
      ? `${block.name}-shadow`
      : `${block.name}-shadow${randomSeedIndex(tile.pos(), block.variants - 1) + 1}`;
    const region = atlas.opt(name);
    if (region === null) return;
    Draw.color(0, 0, 0, shadowColor.a);
    Draw.rect(region, tile.drawx(), tile.drawy());
    Draw.color();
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

  /** Java BuildingComp.drawTeamTop — team-colored '-team' overlay region. */
  private drawTeamTop(build: Building, block: Block): void {
    const atlas = Core.atlas!;
    const teamRegion = atlas.opt(block.teamRegion);
    if (teamRegion === null) return;
    // Java: palette teams get '<name>-team-<team>' variants, others are tinted
    let region = teamRegion;
    if (build.team.hasPalette) {
      region = atlas.opt(`${block.name}-team-${build.team.name}`) ?? teamRegion;
    }
    Draw.color(build.team.color);
    Draw.rect(region, build.x, build.y);
    Draw.color();
  }

  // ── full terrain+block pass (renderer entry) ─────────────────────────────

  /**
   * The terrain+block portion of the frame (called by renderer.draw between
   * projection setup and unit drawing):
   * floors(Layer.floor) → shadows(block-1) → blocks(block+cracks+team)
   * → darkness(Layer.darkness).
   */
  draw(): void {
    if (state.isMenu) return;
    this.processBlocks();
    this.drawFloors();
    this.drawShadows();
    this.drawBlocks();
    this.drawDarkness();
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
