/**
 * minimap.ts — port of mindustry.graphics.MinimapRenderer.
 *
 * Java reference (v159.7 @ c9686eb5, AUTHORITATIVE):
 *   mindustry/core/src/mindustry/graphics/MinimapRenderer.java
 *   mindustry/core/src/mindustry/io/MapIO.java (colorFor)
 *   mindustry/core/src/mindustry/ui/Minimap.java (HUD element: zoom + click)
 *
 * ── Pixel layout (DOCUMENTED deviation) ────────────────────────────────────
 *  - Java writes its pixmap y-flipped (`pixmap.set(tile.x, pixmap.height - 1
 *    - tile.y, color)`) because arc uploads textures unflipped and draws the
 *    minimap in a y-up world projection. This port's batch is y-down-native
 *    (see renderer.ts): we store the pixmap UNflipped (row = tileY directly)
 *    and upload with UNPACK_FLIP_Y_WEBGL disabled, so a plain full-texture
 *    region renders north-up in the UI pass. `getPixmap()` therefore returns
 *    a y-DIRECT pixmap (row 0 = map bottom row) — callers that expect the
 *    Java layout must flip.
 *
 * ── Colors (the W2-c black-screen fix) ─────────────────────────────────────
 *  - All block colors go through the verified mapio.ts helpers (`colorFor`,
 *    `packedMapColor`). This port's Block instances do NOT carry loaded
 *    mapColors (Java fills them from sprites/block_colors.png via
 *    ContentLoader.loadColors, which has no web port) — reading
 *    `block.mapColor` directly yields black, which is exactly what blacked
 *    out the minimap before this fix. The same table-backed helpers render
 *    the map previews (verified on 114 real maps).
 *  - `blockMinimapColor()` below mirrors mapio's `previewMinimapColor()`
 *    (Cliff / ColoredFloor / ColoredWall minimapColor overrides that this
 *    port's block classes don't implement).
 *  - Dark multiplies are RGB-only (arc `Color.mul(float)` never touches
 *    alpha); the liquid edge uses arc `mul(0.84, 0.84, 0.9, 1)`.
 *
 * Ported 1:1 otherwise:
 *  - batched tile updates flushed every 2 ticks (updateInterval), applied with
 *    1×1 texSubImage2D per tile (Java Pixmaps.drawPixel).
 *  - colorFor: block.minimapColor → floor fallback → MapIO.colorFor
 *    (synthetic blocks = team color; ore overlay colors; solid walls) →
 *    darkness multiply → under-wall 0.7 darkening → liquid top edge tint.
 *  - zoom (baseSize 16, clamped to map/32) + camera-centered getRegion().
 *  - drawEntities: units as team-colored square markers at the Java scale
 *    (Scl.scl(1f) * tilesize * 3 world px, mapped through the view transform —
 *    Java draws team-mixed unit ICONS, which read as ~3px blobs at default
 *    zoom), camera bounds rect in fullView. Cores are NOT drawn here (Java
 *    relies on the team-colored texture pixels, which this port produces the
 *    same way via colorFor → synthetic → team color).
 *  - input hooks for the UI layer (ui/hud.ts Minimap owns the actual camera
 *    pan): zoomBy/setZoom/getZoom, getRegion, getFullRegion,
 *    clickWorldPosition.
 *
 * Not ported (documented): net player labels/pings, objective markers,
 * ui.editor guards (no editor UI in this port).
 * W10-F6: drawSpawns (spawn/wave indicator, fullView) and attack indicators
 * (both views) ARE ported — see drawEntities + game/attack-indicators.ts.
 * W14-FOG2 G5: the fog-of-war overlay (dynamic+static quads through the fog
 * shader, NEAREST "crisp pixels"), the realBlock undiscovered→air gate and
 * the unit inFogTo skip ARE ported (MinimapRenderer.java L158/L203-237/
 * L380-383) on top of game/fogcontrol.ts + graphics/fogrenderer.ts.
 *
 * `drawEntities` is a UI-SPACE call (y-down top-left screen coordinates, like
 * the scene): call it from the HUD fragment, not from inside renderer.draw's
 * world pass.
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Pal } from '../ui/styles';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import type { GL } from '@/game/arc/graphics/gl';
import { Mathf, Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { world } from '../world/world';
import type { Block } from '../world/block';
import type { Tile, FloorBlock } from '../world/tile';
import { Groups } from '../entities/groups';
import type { Unit } from '../entities/unit';
import { state } from '../core/state';
import { Events, WorldLoadEvent, TileChangeEvent, TilePreChangeEvent, BuildTeamChangeEvent } from '../core/events';
import { Vars } from '../core/vars';
import { waves } from '../game/waves';
import { attackIndicators } from '../game/attack-indicators';
import { Point2, airBlock } from '../world/tile';
import { Icon } from '../ui/icons';
import { Interp } from '../entities/effects';
import type { Glyph } from '@/game/arc/graphics/font';
import type { CameraLike } from './blockrenderer';
import { colorFor as mapIOColorFor, packedMapColor } from '../io/mapio';
import { fogRenderer } from './fogrenderer';

/** Java MinimapRenderer constants. */
const baseSize = 16;
const updateInterval = 2;

/** Java Tmp.c1 (reused scratch). */
const tmpColor = new Color();
/** Java Tmp.c2 (drawSpawns brightened wave color). */
const tmpSpawnColor = new Color();
/** Attack-indicator lerp scratch (Java Draw.color(o, scarlet, s)). */
const tmpIndColor = new Color();
/** Icon.units glyph → region scratch (Java Icon.units.getRegion()). */
const tmpIconRegion = new TextureRegion();
/** 1×1 px RGBA upload scratch (Java Pixmaps.drawPixel). */
const px = new Uint8Array(4);

// ---------------------------------------------------------------------------
// color helpers (arc semantics; see module header)
// ---------------------------------------------------------------------------

/** arc Color.mul(float): multiplies RGB only (alpha untouched) + clamp. */
function mulRgb(c: Color, v: number): void {
  c.r = Math.min(1, c.r * v);
  c.g = Math.min(1, c.g * v);
  c.b = Math.min(1, c.b * v);
}

/**
 * Clamp RGB channels to [0..1] — Java passes >1 float colors to GL which
 * clamps at the framebuffer; the port packs colors into bytes (packColor),
 * where >1 channels would corrupt neighboring bytes. Identical output.
 */
function clampRgb(c: Color): void {
  c.r = Math.min(1, Math.max(0, c.r));
  c.g = Math.min(1, Math.max(0, c.g));
  c.b = Math.min(1, Math.max(0, c.b));
}

/**
 * Java Icon.units.getRegion() (MinimapRenderer.java L300) — the icon is a
 * glyph-backed TextureRegionDrawable in both (Java Fonts.getGlyph builds it
 * from the glyph's page UVs); the port's Icon fields are GlyphDrawables
 * (ui/icons.ts), so the region is assembled from the glyph the same way
 * GlyphDrawable.draw does. Null before Icon.load() / for blank glyphs.
 */
function iconUnitsRegion(): TextureRegion | null {
  const glyph = (Icon.units as unknown as { glyph?: Glyph }).glyph;
  if (glyph == null || glyph.texture == null) return null;
  tmpIconRegion.texture = glyph.texture;
  tmpIconRegion.u = glyph.u;
  tmpIconRegion.v = glyph.v;
  tmpIconRegion.u2 = glyph.u2;
  tmpIconRegion.v2 = glyph.v2;
  tmpIconRegion.width = glyph.width;
  tmpIconRegion.height = glyph.height;
  return tmpIconRegion;
}

/** arc Color.mul(r, g, b, a) on the liquid-edge values. */
function mulLiquidEdge(c: Color): void {
  c.r = Math.min(1, c.r * 0.84);
  c.g = Math.min(1, c.g * 0.84);
  c.b = Math.min(1, c.b * 0.9);
  // a * 1 = unchanged
}

/** packed-rgba × scalar (mirror of mapio.mulColorPacked — Cliff override). */
function mulColorPacked(packed: number, mul: number): number {
  const r = Math.min(1, (((packed >>> 24) & 0xff) / 255) * mul);
  const g = Math.min(1, (((packed >>> 16) & 0xff) / 255) * mul);
  const b = Math.min(1, (((packed >>> 8) & 0xff) / 255) * mul);
  return ((Math.trunc(r * 255) << 24) | (Math.trunc(g * 255) << 16) | (Math.trunc(b * 255) << 8) | 255) >>> 0;
}

/**
 * Block.minimapColor(Tile) with the Java overrides this port's block classes
 * don't implement — mirrors mapio.ts previewMinimapColor() (kept local so
 * minimap.ts stays the only file this wave owns):
 *  - Cliff: floor mapColor brightened by 1.2 (Cliff.java)
 *  - ColoredFloor / ColoredWall: the color stored in tile extraData
 */
function blockMinimapColor(block: Block, tile: Tile): number {
  const base = block.minimapColor(tile);
  if (base !== 0) return base;
  if (block.name === 'cliff') {
    return mulColorPacked(packedMapColor(tile.floor), 1.2);
  }
  if (block.name === 'colored-floor' || block.name === 'colored-wall') {
    return (tile.extraData | 0xff) >>> 0;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// MinimapRenderer implementation
// ---------------------------------------------------------------------------

class MinimapRendererImpl {
  pixmap: Pixmap | null = null;
  texture: Texture | null = null;
  /** full-texture region for UI drawing (reused instance, Java `region`). */
  private region: TextureRegion | null = null;
  /** camera-centered sub-region (Java getRegion, reused). */
  private subRegion: TextureRegion | null = null;
  private zoom = 4;

  private updates = new Set<number>();
  private updateCounter = 0;

  private gl: GL | null = null;
  private inited = false;

  /** renderer.camera accessor (set by renderer.initGL; breaks import cycle). */
  cameraProvider: (() => CameraLike | null) | null = null;

  /** `gl` may be null in headless tests — the pixmap still updates. */
  init(gl: GL | null): void {
    this.gl = gl;
    if (this.inited) return;
    this.inited = true;

    Events.on(WorldLoadEvent, () => {
      this.reset();
      this.updateAll();
    });
    Events.on(TileChangeEvent, (e) => {
      const tile = e.tile as Tile | null;
      if (tile === null) return;
      // Java guards with !ui.editor.isShown() — no editor UI in this port.
      this.update(tile);

      // update floor below block (Java TileChangeEvent handler)
      if (tile.block.solid && tile.y > 0 && tile.isCenter()) {
        tile.getLinkedTiles((t) => {
          const low = world.tile(t.x, t.y - 1);
          if (low !== null && low.block.id === 0) {
            this.update(low);
          }
        });
      }
    });
    Events.on(TilePreChangeEvent, (e) => {
      // update floor below a *recently removed* block (Java)
      const tile = e.tile as Tile | null;
      if (tile === null) return;
      if (tile.solid() && tile.y > 0) {
        const low = world.tile(tile.x, tile.y - 1);
        if (low !== null && low.block.id === 0) this.updatePixel(low);
      }
    });
    Events.on(BuildTeamChangeEvent, (e) => {
      const build = (e as unknown as { build: { tile: Tile | null } | null }).build;
      if (build != null && build.tile != null) this.update(build.tile);
    });
  }

  // ── zoom ─────────────────────────────────────────────────────────────────

  zoomBy(amount: number): void {
    this.setZoom(this.zoom + amount);
  }

  setZoom(amount: number): void {
    this.zoom = Mathf.clamp(amount, 1, Math.min(world.width(), world.height()) / baseSize / 2);
  }

  getZoom(): number {
    return this.zoom;
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  /** Java reset — (re)create the pixmap + texture at world size. */
  reset(): void {
    this.updates.clear();
    if (this.texture !== null) {
      // Java disposes both; the pixmap is GC'd here.
      this.texture.dispose();
      this.texture = null;
    }
    const w = world.width();
    const h = world.height();
    if (w <= 0 || h <= 0) {
      this.pixmap = null;
      this.region = null;
      this.subRegion = null;
      return;
    }
    this.pixmap = new Pixmap(w, h);
    if (this.gl !== null) {
      const data = new Uint8Array(w * h * 4);
      this.texture = this.uploadFull(data, w, h);
      this.region = this.texture !== null ? new TextureRegion(this.texture, 0, 0, w, h) : null;
      this.subRegion = this.texture !== null ? new TextureRegion(this.texture, 0, 0, w, h) : null;
    }
    this.setZoom(4);
  }

  getPixmap(): Pixmap | null {
    return this.pixmap;
  }

  getTexture(): Texture | null {
    return this.texture;
  }

  /** Full RGBA upload with flip-Y disabled (see module header). */
  private uploadFull(data: Uint8Array, w: number, h: number): Texture | null {
    const gl = this.gl;
    if (gl === null) return null;
    const raw = gl.raw;
    const tex = new Texture();
    // Texture.gl is private; poke it so setFilter()/dispose() work later.
    (tex as unknown as { gl: WebGL2RenderingContext | null }).gl = raw;
    tex.glTexture = raw.createTexture();
    tex.width = w;
    tex.height = h;
    tex.minFilter = 'nearest';
    tex.magFilter = 'nearest';
    raw.bindTexture(raw.TEXTURE_2D, tex.glTexture);
    const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, w, h, 0, raw.RGBA, raw.UNSIGNED_BYTE, data);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.NEAREST);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.NEAREST);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_S, raw.CLAMP_TO_EDGE);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_T, raw.CLAMP_TO_EDGE);
    return tex;
  }

  // ── tile updates (batched, every 2 ticks) ────────────────────────────────

  /** Java update() flush + update(Tile) queue (TS merge of the overloads). */
  update(tile?: Tile): void {
    if (tile !== undefined) {
      this.queueTileUpdate(tile);
      return;
    }
    if (this.pixmap === null || this.updates.size === 0) return;
    this.updateCounter += Time.delta;
    if (this.updateCounter < updateInterval) return;
    this.updateCounter %= updateInterval;

    for (const pos of this.updates) {
      // Java: world.tile(pos) — packed Point2 position (this port packs x in
      // the HIGH 16 bits, y in the LOW; the old `% width` row-major decode
      // here silently dropped every queued tile update).
      const t = world.tile(pos);
      if (t === null) continue;
      const color = this.colorFor(t);
      this.pixmap.set(t.x, t.y, color);
      this.uploadPixel(t.x, t.y, color);
    }
    this.updates.clear();
  }

  /** Java update(tile) body — multiblock coverage + floor below solids. */
  private queueTileUpdate(tile: Tile): void {
    if (world.isGenerating() || !state.isGame) return;

    if (tile.build !== null && tile.isCenter()) {
      tile.getLinkedTiles((other) => {
        if (!other.isCenter()) this.updatePixel(other);
        if (tile.block.solid && other.y > 0) {
          const low = world.tile(other.x, other.y - 1);
          if (low !== null && !low.solid()) this.updatePixel(low);
        }
      });
    }
    this.updatePixel(tile);
  }

  /** Java updatePixel — queue a single tile. */
  updatePixel(tile: Tile): void {
    this.updates.add(tile.pos());
  }

  /** Java update(tile) — queue updates for a tile (multiblock-aware). */
  updateTile(tile: Tile): void {
    this.queueTileUpdate(tile);
  }

  /** Java updateAll — recompute every pixel (world load). */
  updateAll(): void {
    const pix = this.pixmap;
    if (pix === null) return;
    for (let y = 0; y < pix.height; y++) {
      for (let x = 0; x < pix.width; x++) {
        const tile = world.rawTile(x, y);
        const color = this.colorFor(tile);
        pix.set(x, y, color);
      }
    }
    if (this.texture !== null && this.gl !== null) {
      const data = new Uint8Array(pix.width * pix.height * 4);
      this.packPixels(pix, data);
      const raw = this.gl.raw;
      raw.bindTexture(raw.TEXTURE_2D, this.texture.glTexture);
      const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
      raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
      raw.texSubImage2D(raw.TEXTURE_2D, 0, 0, 0, pix.width, pix.height, raw.RGBA, raw.UNSIGNED_BYTE, data);
      raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
    }
  }

  /** Pixmap 0xRRGGBBAA → RGBA bytes. */
  private packPixels(pix: Pixmap, out: Uint8Array): void {
    const n = pix.width * pix.height;
    for (let i = 0; i < n; i++) {
      const c = pix.pixels[i];
      out[i * 4] = (c >>> 24) & 0xff;
      out[i * 4 + 1] = (c >>> 16) & 0xff;
      out[i * 4 + 2] = (c >>> 8) & 0xff;
      out[i * 4 + 3] = c & 0xff;
    }
  }

  /** 1×1 texSubImage2D (Java Pixmaps.drawPixel; flip-Y disabled). */
  private uploadPixel(x: number, y: number, rgba: number): void {
    const gl = this.gl;
    if (gl === null || this.texture === null || this.texture.glTexture === null) return;
    const raw = gl.raw;
    px[0] = (rgba >>> 24) & 0xff;
    px[1] = (rgba >>> 16) & 0xff;
    px[2] = (rgba >>> 8) & 0xff;
    px[3] = rgba & 0xff;
    raw.bindTexture(raw.TEXTURE_2D, this.texture.glTexture);
    const prevFlip = raw.getParameter(raw.UNPACK_FLIP_Y_WEBGL) as boolean;
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, false);
    raw.texSubImage2D(raw.TEXTURE_2D, 0, x, y, 1, 1, raw.RGBA, raw.UNSIGNED_BYTE, px);
    raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, prevFlip);
  }

  // ── colors ───────────────────────────────────────────────────────────────

  /**
   * Java realBlock (MinimapRenderer.java L380-383): undiscovered buildings
   * render as AIR on the minimap while fog of war is on (W14-FOG2 G5).
   * `wasVisible` is set by blockrenderer's building draw loop (first on-screen
   * frame) and Building.updateFogVisibility (the fog sweep).
   */
  private realBlock(tile: Tile): Block {
    // Java: tile.build == null ? tile.block() : state.rules.fog &&
    //      !tile.build.wasVisible ? Blocks.air : tile.block()
    return tile.build === null
      ? tile.block
      : state.rules.fog && !tile.build.wasVisible ? airBlock() : tile.block;
  }

  /** Java MinimapRenderer.colorFor — 0xRRGGBBAA packed. */
  colorFor(tile: Tile): number {
    const real = this.realBlock(tile);
    let bc = blockMinimapColor(real, tile);
    if (bc === 0 && tile.block.id === 0 && tile.overlay.id === 0) {
      bc = blockMinimapColor(tile.floor, tile);
    }

    if (bc === 0) {
      // MapIO.colorFor via the verified mapio helpers (see module header):
      // synthetic blocks → team color; wall-ore → ore color; solid walls;
      // otherwise floor / overlay mapColor from the shipped color table.
      tmpColor.rgba8888(mapIOColorFor(real, tile.floor, tile.overlay, tile.team()));
    } else {
      tmpColor.rgba8888(bc >>> 0);
    }
    mulRgb(tmpColor, 1 - Mathf.clamp(world.getDarkness(tile.x, tile.y) / 4, 0, 1));

    // Java: if(real == air && y < h-1 && above.solid) mul(0.7)
    //      else if(floor.isLiquid && (y >= h-1 || !above.floor.isLiquid)) mul(0.84, 0.84, 0.9, 1)
    // (the else-if must chain off the OUTER condition — a liquid tile below a
    // non-solid, non-liquid tile is a pool top edge and gets the tint)
    const above = tile.y < world.height() - 1 ? world.tile(tile.x, tile.y + 1) : null;
    if (real.id === 0 && above !== null && this.realBlock(above).solid) {
      mulRgb(tmpColor, 0.7);
    } else if ((tile.floor as FloorBlock).isLiquid === true
      && (above === null || !((above.floor as FloorBlock).isLiquid === true))) {
      mulLiquidEdge(tmpColor);
    }

    return tmpColor.packRgba();
  }

  // ── region + camera crop ─────────────────────────────────────────────────

  /**
   * Java getRegion — camera-centered sub-region of the texture (adapted to the
   * unflipped pixel layout). Returns null before a world/GL texture exists.
   */
  getRegion(): TextureRegion | null {
    if (this.texture === null || this.subRegion === null) return null;
    const sz = Mathf.clamp(baseSize * this.zoom, baseSize, Math.min(world.width(), world.height()));
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    let dx = cam !== null ? cam.position.x / Vars.tilesize : world.width() / 2;
    let dy = cam !== null ? cam.position.y / Vars.tilesize : world.height() / 2;
    dx = Mathf.clamp(dx, sz, world.width() - sz);
    dy = Mathf.clamp(dy, sz, world.height() - sz);
    const x = dx - sz;
    const y = dy - sz; // unflipped layout: tileY direct
    const width = sz * 2;
    const height = sz * 2;
    const invW = 1 / this.texture.width;
    const invH = 1 / this.texture.height;
    this.subRegion.u = x * invW;
    this.subRegion.v = y * invH;
    this.subRegion.u2 = (x + width) * invW;
    this.subRegion.v2 = (y + height) * invH;
    this.subRegion.width = width;
    this.subRegion.height = height;
    return this.subRegion;
  }

  /**
   * Java drawEntities' `rect` — the world-space rectangle the zoomed minimap
   * view covers (NOTE: Java computes it with the UNclamped baseSize*zoom
   * here, unlike getRegion's clamped sz — kept 1:1).
   */
  getRect(): { x: number; y: number; width: number; height: number } {
    const sz = baseSize * this.zoom;
    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    let dx = cam !== null ? cam.position.x / Vars.tilesize : world.width() / 2;
    let dy = cam !== null ? cam.position.y / Vars.tilesize : world.height() / 2;
    dx = Mathf.clamp(dx, sz, world.width() - sz);
    dy = Mathf.clamp(dy, sz, world.height() - sz);
    return {
      x: (dx - sz) * Vars.tilesize,
      y: (dy - sz) * Vars.tilesize,
      width: sz * 2 * Vars.tilesize,
      height: sz * 2 * Vars.tilesize,
    };
  }

  // ── entity overlays ──────────────────────────────────────────────────────

  /**
   * Java drawEntities — team-colored markers over the terrain image.
   * (x, y) is the top-left of the drawn minimap rect in UI space, w × h its
   * size; fullView = whole-map view (fullscreen map view), else the camera
   * crop (HUD minimap).
   *
   * Not ported (documented in the module header): net player labels/pings,
   * objective markers; units are flat squares instead of rotated team-mixed
   * icons. The fog-of-war overlay + realBlock gate + unit fog skip ARE
   * ported (W14-FOG2 G5).
   */
  drawEntities(x: number, y: number, w: number, h: number, fullView: boolean): void {
    const worldW = world.unitWidth();
    const worldH = world.unitHeight();
    if (worldW <= 0 || worldH <= 0) return;

    // world → minimap transform (Java: trans matrix over `rect`)
    let rectX = 0;
    let rectY = 0;
    let rectW = worldW;
    let rectH = worldH;
    if (!fullView) {
      const r = this.getRect();
      rectX = r.x;
      rectY = r.y;
      rectW = r.width;
      rectH = r.height;
    }
    // Java trans.translate(tilesize/2f, tilesize/2f) (MinimapRenderer.java
    // L152) — a +ts/2 world-space pre-translate applied to EVERYTHING drawn
    // through the transform (W10-R3 finding #4); world y-up → UI y-down;
    // markers clamp into the rect (Java clipBegin).
    const ts = Vars.tilesize;
    const mapX = (wx: number): number => Mathf.clamp(x + ((wx + ts / 2 - rectX) / rectW) * w, x, x + w);
    const mapY = (wy: number): number => Mathf.clamp(y + h - ((wy + ts / 2 - rectY) / rectH) * h, y, y + h);
    // UI px per world px (Java trans.scl(w/rect.width, h/rect.height)); both
    // call sites are uniform (140×140 HUD element / ratio-compensated map).
    const sx = w / rectW;
    const sy = h / rectH;

    // units — Java: scale = Scl.scl(1f) * tilesize * 3 world px, drawn through
    // the view transform (units limited to the crop in the HUD view)
    const unitScale = w / rectW;
    for (const unit of Groups.unit.all as Unit[]) {
      if (!unit.isValid()) continue;
      // Java L158: if(unit.inFogTo(player.team()) || !unit.type.drawMinimap) continue;
      if (unit.inFogTo(Vars.player.team) || !unit.type.drawMinimap) continue;
      if (!fullView
        && (unit.x < rectX || unit.x > rectX + rectW || unit.y < rectY || unit.y > rectY + rectH)) continue;
      Draw.color(unit.team.color);
      const s = Vars.tilesize * 3 * unitScale;
      Fill.crect(mapX(unit.x) - s / 2, mapY(unit.y) - s / 2, s, s);
    }

    // Java L203-237 — fog of war overlay (W14-FOG2 G5): the fog textures over
    // the terrain, UNDER the spawn/camera/indicator overlays. Java draws a
    // full-map rect through the view transform with Shaders.fog; the port maps
    // the world rect into element space UNCLAMPED (the HUD element's
    // clipBegin scissor clips the overflow exactly like Java's element clip).
    if (state.rules.fog) {
      if (fullView) {
        // Java L205-209: max zoom out fixes everything, somehow?
        const z = this.zoom;
        this.setZoom(99999);
        this.getRegion();
        this.setZoom(z);
      }

      // Java L215/L227: TextureFilter.nearest — crisp pixels (drawFog re-sets
      // LINEAR every frame, FogRenderer.java L107-110).
      fogRenderer.setNearestFilters();

      // UNCLAMPED world→element mapping for the full-map rect (mapX/mapY clamp
      // markers into the element; the fog rect must not clamp).
      const fogX0 = x + ((ts / 2 - rectX) / rectW) * w;
      const fogX1 = x + ((worldW + ts / 2 - rectX) / rectW) * w;
      const fogY0 = y + h - ((worldH + ts / 2 - rectY) / rectH) * h; // world NORTH = element top
      const fogY1 = y + h - ((ts / 2 - rectY) / rectH) * h;          // world SOUTH = element bottom

      // Java L223-224: dynamicColor with the 0.5 alpha floor (NaN → 0.5).
      const dyn = state.rules.dynamicColor;
      const dynA = Number.isNaN(dyn.a) ? 0.5 : Math.max(0.5, dyn.a);
      fogRenderer.drawMinimapFogQuad(fogX0, fogY0, fogX1, fogY1, dyn.r, dyn.g, dyn.b, dynA);

      // Java L226-232: static fog — must be black to fit with borders.
      if (state.rules.staticFog) {
        fogRenderer.drawMinimapStaticQuad(fogX0, fogY0, fogX1, fogY1);
      }
    }

    // spawn/wave indicator (Java L240-241: fullView-only drawSpawns()) — BEFORE
    // the camera bounds rect, exactly like Java's statement order
    if (fullView) {
      this.drawSpawns(mapX, mapY, sx, sy);
    }

    // camera view rectangle (Java MinimapRenderer.java L243-250: fullView AND
    // !mobile — "not drawn on mobile because you can't shift it by tapping
    // anyway"; stroke Scl.scl(3f) * scaleFactor, Pal.accent — Scl.scl(3):
    // desktop 3, mobile ~4-6 — W14-R6-02)
    if (fullView && !Vars.mobile) {
      const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
      if (cam !== null) {
        const scaleFactor = rectW / w; // Java: 1 / (w / rect.width)
        Lines.stroke(Scl.sclx(3) * scaleFactor);
        Draw.color(Pal.accent);
        Lines.rect(
          mapX(cam.position.x - cam.width / 2),
          mapY(cam.position.y + cam.height / 2),
          (cam.width / rectW) * w,
          (cam.height / rectH) * h,
        );
      }
    }

    // attack indicators (Java L253-275) — BOTH views (outside the fullView
    // guard); pulsing orange→scarlet squares at damaged-building tiles
    this.drawAttackIndicators(mapX, mapY, sx);

    Draw.color();
  }

  /**
   * Java drawSpawns (MinimapRenderer.java L297-319) — the spawn/wave indicator:
   * Icon.units + pulsing `dropZoneRadius` rings at every spawn tile, in the
   * wave team color brightened to HSV value 1.2. Called from drawEntities
   * under the fullView guard only (Java L240-241). mapX/mapY/sx/sy are the
   * world→UI mapping built by drawEntities (Java draws in world space under
   * the active trans matrix; the port maps each vertex instead).
   */
  private drawSpawns(
    mapX: (wx: number) => number,
    mapY: (wy: number) => number,
    sx: number,
    sy: number,
  ): void {
    // Java L298: if(state.rules.hideSpawns || !state.hasSpawns() || !state.rules.waves) return;
    if (state.rules.hideSpawns || !state.hasSpawns() || !state.rules.waves) return;

    const icon = iconUnitsRegion();

    // Java L302: Lines.stroke(Scl.scl(3f)) — world units; the transform scales
    Lines.stroke(3 * sx);

    // Java L304: Draw.color(waveTeam.color, Tmp.c2.set(color).value(1.2f),
    //                        Mathf.absin(Time.time, 16f, 1f))
    const wave = state.rules.waveTeam.color;
    tmpSpawnColor.setc(wave);
    // arc Color.value(amount): re-interpolate at HSV value = amount (L701-706)
    tmpSpawnColor.fromHSV(tmpSpawnColor.hue(), tmpSpawnColor.saturation(), 1.2);
    clampRgb(tmpSpawnColor); // GL clamps >1 channels; the port's packed color path must not overflow
    Draw.colorLerp(wave, tmpSpawnColor, Mathf.absin(Time.time, 16, 1));

    const rad = state.rules.dropZoneRadius;
    // Java L307: Mathf.curve(Time.time % 240f, 120f, 240f) — one 2s pulse/4s
    const curve = Mathf.curve(Time.time % 240, 120, 240);

    for (const tile of waves.getSpawns()) {
      const tx = tile.worldx();
      const ty = tile.worldy();

      // Java L313: Draw.rect(icon, tx, ty, icon.width, icon.height) — region
      // size in WORLD px, scaled by the view transform
      if (icon !== null) Draw.rect(icon, mapX(tx), mapY(ty), icon.width * sx, icon.height * sy);
      // Java L314-315: Lines.circle world-space rings → ellipse when the view
      // transform is non-uniform (both call sites are uniform, kept for 1:1)
      if (sx === sy) {
        Lines.circle(mapX(tx), mapY(ty), rad * sx);
        if (curve > 0) Lines.circle(mapX(tx), mapY(ty), rad * Interp.pow3Out(curve) * sx);
      } else {
        Lines.ellipseSides(Lines.circleVertices(rad), mapX(tx), mapY(ty), rad * sx, rad * sy, 0);
        if (curve > 0) {
          const r2 = rad * Interp.pow3Out(curve);
          Lines.ellipseSides(Lines.circleVertices(rad), mapX(tx), mapY(ty), r2 * sx, r2 * sy, 0);
        }
      }
    }

    Draw.reset();
  }

  /**
   * Java MinimapRenderer.drawEntities L253-275 — attack indicators: a fading
   * pulse of orange→scarlet `Lines.square` outlines at tiles the player's
   * buildings were damaged on (see game/attack-indicators.ts). Drawn in BOTH
   * the HUD minimap and the fullscreen map (outside the fullView guard).
   */
  private drawAttackIndicators(
    mapX: (wx: number) => number,
    mapY: (wy: number) => number,
    sx: number,
  ): void {
    const indicators = attackIndicators.list();
    if (indicators.length === 0) return;

    const fin = (Time.globalTime / 30) % 1;
    const rad = fin * 5 + Vars.tilesize - 2;
    // Java L256: Lines.stroke(Scl.scl((1f - fin) * 4f + 0.5f)) — world units
    Lines.stroke(((1 - fin) * 4 + 0.5) * sx);

    for (const ind of indicators) {
      const ix = Point2.x(ind.pos);
      const iy = Point2.y(ind.pos);
      let offset = 0;

      // fix multiblock offset - this is suboptimal (Java L266-270)
      const build = world.build(ind.pos);
      if (build != null && build.block != null) {
        offset = build.block.offset / Vars.tilesize;
      }

      // Java L272: Draw.color(Color.orange, Color.scarlet, clamp(time / 70f))
      tmpIndColor.setc(Color.orange).lerp(Color.scarlet, Mathf.clamp(ind.time / 70, 0, 1));
      Draw.color(tmpIndColor);

      // Java L274: Lines.square((ix + 0.5f + offset) * tilesize, ...)
      Lines.square(
        mapX((ix + 0.5 + offset) * Vars.tilesize),
        mapY((iy + 0.5 + offset) * Vars.tilesize),
        rad * sx,
      );
    }

    Draw.reset();
  }

  // ── widget draw + input hooks ────────────────────────────────────────────

  /**
   * The FULL-texture region (whole map) — Java MinimapFragment draws
   * `Draw.wrap(renderer.minimap.getTexture())`; ui/hud.ts uses this for the
   * fullscreen map view. Null before a world + GL texture exists.
   */
  getFullRegion(): TextureRegion | null {
    return this.region;
  }

  /**
   * Java mindustry.ui.Minimap right-click camera pan (Minimap.java L26-40),
   * adapted to the unflipped pixel layout: sx/sy are normalized [0..1]
   * coordinates inside the drawn minimap (y DOWN — screen space; sx=0 west,
   * sy=0 north/top). Returns the world position the camera should pan to, or
   * null when no region exists. The input layer (ui/hud.ts MinimapRegionElement)
   * owns the actual pan (Java: control.input.panCamera → camera.position.set,
   * InputHandler.java L2122-2126).
   *
   * Orientation proof (Java vs this port):
   *  - Java stores the pixmap y-FLIPPED (texture row 0 = north), so its crop
   *    v = north edge and v2 = south edge; the click maps sy through
   *    `lerp(1 - region.v2, 1 - region.v, sy)` — sy=0 (widget top) → north.
   *  - This port stores tiles DIRECTLY (texture row 0 = south), so v = south
   *    edge and v2 = north edge; the equivalent mapping is
   *    `lerp(region.v2, region.v, sy)` — sy=0 → v2 → north. Same world point.
   *  - sx is identical in both (lerp(u, u2, sx); u = west edge).
   *
   * sx/sy are clamped to [0..1] (callers pass a release position inside the
   * element, so inputs only overshoot by the Java margin quirk
   * `(cx - x)/width` with x = 5px margin — Minimap.java L33-35).
   */
  clickWorldPosition(sx: number, sy: number): { x: number; y: number } | null {
    const region = this.getRegion();
    if (region === null) return null;
    const wx = Mathf.lerp(region.u, region.u2, Mathf.clamp(sx, 0, 1)) * world.width() * Vars.tilesize;
    // unflipped layout: v2 = north = top of the drawn rect, v = south = bottom
    const wy = Mathf.lerp(region.v2, region.v, Mathf.clamp(sy, 0, 1)) * world.height() * Vars.tilesize;
    return { x: wx, y: wy };
  }
}

/** The MinimapRenderer singleton (Java renderer.minimap). */
export const minimap = new MinimapRendererImpl();
