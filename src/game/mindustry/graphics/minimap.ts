/**
 * minimap.ts — port of mindustry.graphics.MinimapRenderer.
 *
 * Java reference (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/graphics/MinimapRenderer.java
 *   mindustry/core/src/mindustry/io/MapIO.java (colorFor)
 *
 * Differences from the Java pixel layout (DOCUMENTED):
 *  - Java writes its pixmap y-flipped (`pixmap.set(tile.x, pixmap.height - 1
 *    - tile.y, color)`) because arc uploads textures unflipped and draws the
 *    minimap in a y-up world projection. This port's batch is y-down-native
 *    (see renderer.ts): we store the pixmap UNflipped (row = tileY directly)
 *    and upload with UNPACK_FLIP_Y_WEBGL disabled, so a plain full-texture
 *    region renders north-up in the UI pass. `getPixmap()` therefore returns
 *    a y-DIRECT pixmap (row 0 = map bottom row) — callers that expect the
 *    Java layout must flip.
 *
 * Ported 1:1 otherwise:
 *  - batched tile updates flushed every 2 ticks (updateInterval), applied with
 *    1×1 texSubImage2D per tile (Java Pixmaps.drawPixel).
 *  - colorFor: block.minimapColor → floor color fallback → MapIO.colorFor
 *    (synthetic blocks = team color; ore overlay colors; solid walls) →
 *    darkness multiply → under-wall 0.7 darkening → liquid top edge 0.84 tint.
 *  - zoom (baseSize 16, clamped to map/32) + camera-centered getRegion().
 *
 * `draw()` is a UI-SPACE call (y-down top-left screen coordinates, like the
 * scene): call it from the HUD fragment, not from inside renderer.draw's
 * world pass.
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import type { GL } from '@/game/arc/graphics/gl';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { world } from '../world/world';
import type { Block } from '../world/block';
import type { Tile } from '../world/tile';
import { Groups } from '../entities/groups';
import type { Unit } from '../entities/unit';
import { state } from '../core/state';
import { Events, WorldLoadEvent, TileChangeEvent, TilePreChangeEvent, BuildTeamChangeEvent } from '../core/events';
import { Vars } from '../core/vars';
import { CameraLike } from './blockrenderer';

/** Java MinimapRenderer constants. */
const baseSize = 16;
const updateInterval = 2;

const tmpColor = new Color();
const px = new Uint8Array(4);

/** Java MapIO.colorFor — 0xRRGGBBAA packed. */
function mapIOColorFor(wall: Block, floor: Block, overlay: Block, teamColor: Color): number {
  if (wall.synthetic()) {
    return teamColor.packRgba();
  }
  const overlayFloor = overlay as Block & { wallOre?: boolean };
  const color = overlayFloor.wallOre === true
    ? overlay.mapColor
    : wall.solid
      ? wall.mapColor
      : !overlay.useColor
        ? floor.mapColor
        : overlay.mapColor;
  return color.packRgba();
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
      this.update(tile);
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
      const build = (e as unknown as { build: { tile: Tile | null } }).build;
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
    const w = world.width();
    const h = world.height();
    if (w <= 0 || h <= 0) {
      this.pixmap = null;
      this.texture = null;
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
      const x = pos % this.pixmap.width;
      const y = (pos - x) / this.pixmap.width;
      const t = world.tile(x, y);
      if (t === null) continue;
      const color = this.colorFor(t);
      this.pixmap.set(x, y, color);
      this.uploadPixel(x, y, color);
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
    if (this.texture !== null && this.gl !== null && this.region !== null) {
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

  /** Java realBlock (fog of war not ported — always the actual block). */
  private realBlock(tile: Tile): Block {
    return tile.block;
  }

  /** Java MinimapRenderer.colorFor — 0xRRGGBBAA packed. */
  colorFor(tile: Tile): number {
    const real = this.realBlock(tile);
    let bc = real.minimapColor(tile);
    if (bc === 0 && tile.block.id === 0 && tile.overlay.id === 0) {
      bc = tile.floor.minimapColor(tile);
    }

    tmpColor.set(0, 0, 0, 1);
    if (bc === 0) {
      tmpColor.rgba8888(mapIOColorFor(real, tile.floor, tile.overlay, tile.build !== null ? tile.build.team.color : Vars.player.team.color));
    } else {
      tmpColor.rgba8888(bc >>> 0);
    }
    tmpColor.mulFloat(1 - Mathf.clamp(world.getDarkness(tile.x, tile.y) / 4, 0, 1));

    if (real.id === 0 && tile.y < world.height() - 1) {
      const above = world.tile(tile.x, tile.y + 1);
      if (above !== null && this.realBlock(above).solid) {
        tmpColor.mulFloat(0.7);
      }
    } else if ((tile.floor as Block & { isLiquid?: boolean }).isLiquid === true
      && (tile.y >= world.height() - 1
        || !((world.tile(tile.x, tile.y + 1)!.floor as Block & { isLiquid?: boolean }).isLiquid === true))) {
      // liquid top edge: slightly darker + bluer
      tmpColor.r *= 0.84; tmpColor.g *= 0.84; tmpColor.b *= 0.9;
    }

    return tmpColor.packRgba();
  }

  // ── region + drawing ─────────────────────────────────────────────────────

  /**
   * Java getRegion — camera-centered sub-region of the texture (adapted to the
   * unflipped pixel layout). Returns null before a world exists.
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
   * Draw the minimap into a UI-space rect (x, y = top-left, w × h).
   * fullView = false draws the camera-centered zoom region (HUD); true draws
   * the whole map (map dialogs). Team cores are drawn as team-colored squares
   * and units as 2px dots (Java draws unit icons — simplified, see report).
   */
  draw(x: number, y: number, w: number, h: number, fullView = false): void {
    if (this.pixmap === null || this.texture === null || Draw.batch === null) return;

    // background
    Draw.color(0, 0, 0, 0.35);
    Fill.crect(x - 4, y - 4, w + 8, h + 8);

    Draw.color();
    if (fullView || this.zoom <= 1.001) {
      if (this.region !== null) {
        Draw.rect(this.region, x + w / 2, y + h / 2, w, h);
      }
    } else {
      const region = this.getRegion();
      if (region !== null) {
        Draw.rect(region, x + w / 2, y + h / 2, w, h);
      }
    }

    // entity markers: world → minimap transform
    const worldW = world.unitWidth();
    const worldH = world.unitHeight();
    if (worldW <= 0 || worldH <= 0) return;

    const mapX = (wx: number): number => x + (wx / worldW) * w;
    // world y-up → UI y-down
    const mapY = (wy: number): number => y + h - (wy / worldH) * h;

    // cores (team-colored squares)
    for (const data of state.teams.getActive()) {
      for (const core of data.cores) {
        const cx = (core as unknown as { x: number }).x;
        const cy = (core as unknown as { y: number }).y;
        Draw.color(data.team.color);
        const s = 6;
        Fill.crect(mapX(cx) - s / 2, mapY(cy) - s / 2, s, s);
      }
    }

    // units (team-colored dots)
    Draw.z(Draw.z() + 0.01);
    for (const unit of Groups.unit.all as Unit[]) {
      if (!unit.isValid() || !unit.type.drawMinimap) continue;
      Draw.color(unit.team.color);
      const s = unit.isPlayer() ? 4 : 2.5;
      Fill.crect(mapX(unit.x) - s / 2, mapY(unit.y) - s / 2, s, s);
    }

    // camera view rectangle (Java draws bounds in fullView)
    if (fullView) {
      const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
      if (cam !== null) {
        Lines.stroke(1);
        Draw.color(1, 0.83, 0.5, 0.9); // Pal.accent-ish
        Lines.rect(
          mapX(cam.position.x - cam.width / 2),
          mapY(cam.position.y + cam.height / 2),
          (cam.width / worldW) * w,
          (cam.height / worldH) * h,
        );
      }
    }

    Draw.color();
  }
}

/** The MinimapRenderer singleton (Java renderer.minimap). */
export const minimap = new MinimapRendererImpl();
