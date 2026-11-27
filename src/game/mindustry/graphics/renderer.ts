/**
 * renderer.ts — port of mindustry.core.Renderer (the frame orchestrator).
 *
 * Java reference (v159.7 @ c9686eb5): mindustry/core/src/mindustry/core/Renderer.java
 * plus the camera plumbing of arc.graphics.Camera + InputHandler zoom handling.
 *
 * ─── Coordinate system (READ THIS — it drives everything) ───────────────────
 * The game world is Y-UP, exactly like desktop Mindustry: tile (0,0) is the
 * bottom-left, tile.y grows northward, `Camera.yDown = false`. The arc batch
 * port (arc/graphics/batch.ts) is y-DOWN native (its region UVs assume
 * flip-Y uploads — see the batch header), so rendering the y-up world with
 * sprites right side up requires the atlas regions' v/v2 to be swapped for
 * the duration of the world pass. `beginWorldPass()/endWorldPass()` below
 * flips every atlas region once per frame (≈5k regions × 2 float swaps —
 * negligible) around the world draw. Everything that draws world content
 * (this module, blockrenderer, unitrenderer, effects.ts Fx, block behavior
 * draw hooks, and the input handler's `drawOverlays` callbacks) runs INSIDE
 * that bracket and can use plain Mindustry coordinates and rotations
 * (`Draw.rect(region, x, y, rotation - 90)` etc.).
 *
 * The UI/scene pass runs OUTSIDE the bracket with the unflipped atlas (the
 * scene draws top-left y-down, browser native).
 *
 * ─── Zoom model (Java) ─────────────────────────────────────────────────────
 * targetscale is the user zoom target (default Scl.scl(4)); camerascale is
 * the smoothed value actually applied (lerp 0.1/frame). camera.width =
 * graphicsWidth / camerascale. Zoom bounds: minZoom 1.5 / maxZoom 6 for
 * cutscenes, minZoomInGame 0.5 / maxZoomInGame 6 in gameplay.
 *
 * ─── Not ported (documented deviations) ────────────────────────────────────
 *  - Launch/landing cutscene (LaunchAnimator), bloom, Pixelator, fog of war,
 *    weather, env renderers (space background) — other waves.
 *  - Draw.sort: our batch has no sort mode; the frame is a fixed pass
 *    sequence in Layer order instead (see draw()).
 *  - Camera pixel snapping: Mindustry v159.7 has none.
 *  - Menu background: state.isMenu clears to black; the UI wave draws the
 *    planet/menu on top.
 */
import { Draw } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import { Camera } from '@/game/arc/graphics/camera';
import type { GL } from '@/game/arc/graphics/gl';
import { Color } from '@/game/arc/graphics/color';
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Log } from '@/game/arc/util/struct';
import { Time } from '@/game/arc/util/time';
import { world } from '../world/world';
import { state } from '../core/state';
import { Events, ResetEvent } from '../core/events';
import { Effect } from '../entities/effects';
import { registerRegionProvider } from '../world/blocks/behavior-bridge';
import { Vars } from '../core/vars';
import { blockrenderer } from './blockrenderer';
import { unitrenderer } from './unitrenderer';
import { minimap } from './minimap';
import { Layer, flushZ, clearZ } from './layer';

// ---------------------------------------------------------------------------
// world-pass atlas region flip (see module header)
// ---------------------------------------------------------------------------

let regionsFlipped = false;

function setWorldFlip(on: boolean): void {
  const atlas = Core.atlas;
  if (atlas === null || regionsFlipped === on) return;
  regionsFlipped = on;
  const regions = atlas.regions;
  for (let i = 0; i < regions.length; i++) {
    regions[i].flip(false, true);
  }
}

/** Whether the atlas is currently in world-pass (y-up) mode. Tests + asserts. */
export function atlasWorldFlipped(): boolean {
  return regionsFlipped;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

class RendererImpl {
  /** Java Renderer members. */
  readonly blocks = blockrenderer;
  readonly minimap = minimap;
  readonly units = unitrenderer;

  /** minZoom = zooming out, maxZoom = zooming in, used by cutscenes. */
  minZoom = 1.5;
  maxZoom = 6;
  /** gameplay zoom bounds (settings multipliers land here later). */
  minZoomInGame = 0.5;
  maxZoomInGame = 6;

  /** global laser opacities (Java statics, read by power drawing). */
  laserOpacity = 0.5;
  unitLaserOpacity = 1;
  bridgeOpacity = 0.75;

  /** toggles mirrored by settings (wired by the UI wave). */
  drawStatus = false;
  enableEffects = true;
  drawLight = false;
  drawWeather = true;

  clearColor = new Color(0, 0, 0, 1);

  /** target camera scale that is lerped to (Java targetscale = Scl.scl(4)). */
  targetscale = 4;
  /** current actual camera scale. */
  camerascale = this.targetscale;
  /** screen shake state (Java). */
  shakeIntensity = 0;
  shakeReduction = 0;
  shakeTime = 0;
  landTime = 0;

  /**
   * World-space overlay callbacks (block selection, build plan ghosts, laser
   * links, range circles...) — the input handler (W4-S) pushes callbacks here.
   * They run at Layer.overlayUI inside the world pass.
   */
  drawOverlays: (() => void)[] = [];

  /** The world camera. Y-UP (see module header); position = view center. */
  readonly camera = new Camera();

  private gl: GL | null = null;
  private camShakeOffset = new Vec2();
  private warnedNoGl = false;
  private inited = false;

  // ── init ─────────────────────────────────────────────────────────────────

  /**
   * Graphics bootstrap. Call once after the atlas + batch exist.
   * `gl` null = headless mode (event wiring + math only, no drawing).
   */
  initGL(gl: GL | null): void {
    this.gl = gl;
    this.camera.yDown = false; // y-up world (arc/Mindustry convention)

    if (this.inited) return;
    this.inited = true;

    // Java ClientLauncher: Draw.scl = 1 / atlas.find("scale_marker").width
    // (the release atlas is packed at 4× → Draw.scl 0.25, so a 32px block
    // region draws at 8 world units).
    const marker = Core.atlas !== null ? Core.atlas.opt('scale_marker') : null;
    if (marker !== null && marker.width > 0) {
      Draw.scl = 1 / marker.width;
    } else {
      Draw.scl = 0.25;
    }

    // renderer camera access for the sub-renderers (breaks import cycles)
    blockrenderer.cameraProvider = () => this.camera;
    minimap.cameraProvider = () => this.camera;
    blockrenderer.init(gl);
    minimap.init(gl);

    // behavior-bridge region provider (block behaviors draw via findRegion)
    registerRegionProvider((name) => (Core.atlas !== null ? Core.atlas.opt(name) : null));

    // Fx screen shake → renderer.shake (Java Effect.shakeHandler wiring)
    Effect.shakeHandler = (intensity, duration) => this.shake(intensity, duration);

    Events.on(ResetEvent, () => {
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.shakeReduction = 0;
      this.camShakeOffset.set(0, 0);
      clearZ();
    });

    // initial camera placement (world may already be loaded)
    this.resize(graphicsWidth(), graphicsHeight());
    if (world.width() > 0) {
      this.camera.position.set(world.unitWidth() / 2, world.unitHeight() / 2);
      this.camera.update();
    }
  }

  // ── resize / scale ───────────────────────────────────────────────────────

  /** Canvas resize: recompute the camera viewport (Java: camera.width = ...). */
  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.screenWidth = width;
    this.camera.screenHeight = height;
    this.camera.width = width / this.camerascale;
    this.camera.height = height / this.camerascale;
    this.camera.update();
  }

  /** current pixel width (Core.graphics or the last resize). */
  pixelWidth(): number {
    return Core.graphics !== null ? Core.graphics.width : this.camera.screenWidth;
  }

  pixelHeight(): number {
    return Core.graphics !== null ? Core.graphics.height : this.camera.screenHeight;
  }

  /** Java minScale()/maxScale() (Scl.scl = 1 on the web port). */
  minScale(): number {
    return this.minZoomInGame;
  }

  maxScale(): number {
    return Math.round(this.maxZoomInGame);
  }

  /** Java scaleCamera — multiplicative zoom step (amount 1 → ×1.25). */
  scaleCamera(amount: number): void {
    this.targetscale *= (amount / 4) + 1;
    this.clampScale();
  }

  /** Java clampScale. */
  clampScale(): void {
    this.targetscale = Mathf.clamp(this.targetscale, this.minScale(), this.maxScale());
  }

  /** Java getScale/setScale. */
  getScale(): number {
    return this.targetscale;
  }

  setScale(scl: number): void {
    this.targetscale = scl;
    this.clampScale();
  }

  /**
   * Zoom by a multiplicative factor (wheel: use 1.25 / 0.8). Without a screen
   * anchor this mirrors Java DesktopInput (zoom toward the camera center,
   * smoothed by the camerascale lerp). With (sx, sy) the world point under
   * that pixel stays fixed (instant zoom, like most RTS wheels) — screen
   * coordinates use the same space as screenToWorld (see below).
   */
  zoomBy(factor: number, sx?: number, sy?: number): void {
    if (sx !== undefined && sy !== undefined) {
      const before = this.screenToWorld(sx, sy);
      this.targetscale = Mathf.clamp(this.targetscale * factor, this.minScale(), this.maxScale());
      this.camerascale = this.targetscale;
      this.applyCameraScale();
      const after = this.screenToWorld(sx, sy);
      this.camera.position.x += before.x - after.x;
      this.camera.position.y += before.y - after.y;
      this.camera.update();
      this.clamp();
    } else {
      this.targetscale = Mathf.clamp(this.targetscale * factor, this.minScale(), this.maxScale());
      this.applyCameraScale();
    }
  }

  /** Apply camerascale to the camera viewport (Java update() lines). */
  private applyCameraScale(): void {
    this.camera.width = this.pixelWidth() / this.camerascale;
    this.camera.height = this.pixelHeight() / this.camerascale;
    this.camera.update();
  }

  // ── camera movement (input agent API) ────────────────────────────────────

  /**
   * Move the camera by world units (right = +x, up = +y) and clamp it to the
   * map. The input handler calls this with (dx, -dy) of screen-space drags.
   */
  camMove(dx: number, dy: number): void {
    this.camera.position.x += dx;
    this.camera.position.y += dy;
    this.clamp();
    this.camera.update();
  }

  /**
   * Keep the camera view inside the map (view smaller than map: classic edge
   * clamp; view larger: center). Mindustry desktop does not hard-clamp (it
   * follows the player); this port clamps so edge/WASD panning stops at the
   * borders — required by the W4 contract.
   */
  clamp(): void {
    const w = world.unitWidth();
    const h = world.unitHeight();
    if (w <= 0 || h <= 0) return;
    const hw = this.camera.width / 2;
    const hh = this.camera.height / 2;
    if (w >= this.camera.width) {
      this.camera.position.x = Mathf.clamp(this.camera.position.x, hw, w - hw);
    } else {
      this.camera.position.x = w / 2;
    }
    if (h >= this.camera.height) {
      this.camera.position.y = Mathf.clamp(this.camera.position.y, hh, h - hh);
    } else {
      this.camera.position.y = h / 2;
    }
  }

  // ── screen ↔ world (input agent API) ─────────────────────────────────────

  /**
   * Screen (pixels) → world. Screen origin is the TOP-LEFT, y DOWN — the same
   * space as DOM events and Core.input.mouseX/mouseY (the y flip to the arc
   * bottom-left camera convention happens here). Default viewport is
   * Core.graphics (the canvas drawing buffer, device pixels); pass CSS sizes
   * as (vw, vh) when converting element coordinates.
   */
  screenToWorld(sx: number, sy: number, vw?: number, vh?: number): Vec2 {
    const w = vw ?? this.pixelWidth();
    const h = vh ?? this.pixelHeight();
    const v = new Vec2(sx, h - sy);
    return this.camera.unproject(v, 0, 0, w, h) as Vec2;
  }

  /** X component of screenToWorld. */
  screenWorldX(sx: number, vw?: number, vh?: number): number {
    return this.screenToWorld(sx, 0, vw, vh).x;
  }

  /** Y component (world, y-up) of screenToWorld at screen y = sy. */
  screenWorldY(sx: number, sy: number, vw?: number, vh?: number): number {
    return this.screenToWorld(sx, sy, vw, vh).y;
  }

  /** World → screen pixels (top-left origin, y down — inverse of the above). */
  worldToScreen(wx: number, wy: number, vw?: number, vh?: number): Vec2 {
    const w = vw ?? this.pixelWidth();
    const h = vh ?? this.pixelHeight();
    const v = new Vec2(wx, wy);
    this.camera.project(v, 0, 0, w, h);
    v.y = h - v.y;
    return v;
  }

  worldToScreenX(wx: number, wy: number, vw?: number, vh?: number): number {
    return this.worldToScreen(wx, wy, vw, vh).x;
  }

  worldToScreenY(wx: number, wy: number, vw?: number, vh?: number): number {
    return this.worldToScreen(wx, wy, vw, vh).y;
  }

  // ── shake (Java Renderer.shake) ──────────────────────────────────────────

  shake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, Mathf.clamp(intensity, 0, 100));
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeReduction = this.shakeIntensity / Math.max(this.shakeTime, 0.0001);
  }

  // ── per-frame update (Java Renderer.update) ──────────────────────────────

  /** Frame maintenance: zoom lerp, shake decay, minimap batching, then draw(). */
  update(): void {
    const dest = Mathf.clamp(this.targetscale, this.minScale(), this.maxScale());
    this.camerascale = Mathf.lerpDelta(this.camerascale, dest, 0.1);
    if (Mathf.equal(this.camerascale, dest, 0.001)) this.camerascale = dest;

    this.camera.width = this.pixelWidth() / this.camerascale;
    this.camera.height = this.pixelHeight() / this.camerascale;

    if (state.isMenu) {
      this.landTime = 0;
    } else {
      this.minimap.update();
      if (this.shakeTime > 0) {
        // Vec2.setToRandomDirection (arc): random angle, random 0..1 length
        const ang = Math.random() * Math.PI * 2;
        const len = Math.random() * (Mathf.random(this.shakeIntensity) * 0.75);
        this.camShakeOffset.set(Math.cos(ang) * len, Math.sin(ang) * len);
        this.camera.position.add(this.camShakeOffset.x, this.camShakeOffset.y);
        this.shakeIntensity -= this.shakeReduction * Time.delta;
        this.shakeTime -= Time.delta;
        this.shakeIntensity = Mathf.clamp(this.shakeIntensity, 0, 100);
      } else {
        this.camShakeOffset.set(0, 0);
        this.shakeIntensity = 0;
      }
    }

    this.camera.update();
    this.draw();

    if (this.shakeTime > 0) {
      this.camera.position.sub(this.camShakeOffset.x, this.camShakeOffset.y);
      this.camera.update();
    }
  }

  // ── the frame (Java Renderer.draw) ───────────────────────────────────────

  /**
   * THE FRAME. Assumes the batch is idle. Pass order (Layer values):
   *   1. clear (black)
   *   2. world projection (y-up camera)
   *   3. [world-pass atlas flip ON]
   *   4. blockrenderer.draw()     — floors(0) → shadows(29) → blocks(30) →
   *                                  cracks(30.1) → darkness(80)
   *   5. unitrenderer.drawUnder() — unit shadows
   *   6. unitrenderer.drawGround()— ground units (60), y-sorted
   *   7. unitrenderer.drawBullets() — bullets (100)
   *   8. Effect.render()          — effects (110, per-effect layers approximated)
   *   9. flushZ()                 — queued z-sorted draws (Layer module)
   *  10. unitrenderer.drawFlying()— flying units (115)
   *  11. drawOverlays callbacks   — input handler world overlays (120)
   *  12. [world-pass atlas flip OFF] + flush
   */
  draw(): void {
    const gl = this.gl;
    if (gl === null || Core.atlas === null || Draw.batch === null) {
      if (!this.warnedNoGl) {
        this.warnedNoGl = true;
        Log.warn('renderer', 'no GL/atlas/batch — draw skipped (headless?)');
      }
      return;
    }

    this.camera.update();
    if (!Number.isFinite(this.camera.position.x) || !Number.isFinite(this.camera.position.y)) {
      this.camera.position.set(world.unitWidth() / 2, world.unitHeight() / 2);
      this.camera.update();
    }

    const raw = gl.raw;
    raw.clearColor(this.clearColor.r, this.clearColor.g, this.clearColor.b, this.clearColor.a);
    raw.clear(raw.COLOR_BUFFER_BIT);

    Draw.reset();
    Draw.projMat(this.camera.combined);

    if (state.isMenu) {
      Draw.flush();
      return;
    }

    setWorldFlip(true);
    try {
      this.blocks.draw();            // floors + shadows + blocks + darkness
      this.units.drawUnder();        // unit shadows
      this.units.drawGround();       // ground units (Layer.groundUnit)
      this.units.drawBullets();      // bullets (Layer.bullet)
      Effect.render();               // effects (Layer.effect)
      flushZ();                      // queued z-sorted draws (layer.ts)
      this.units.drawFlying();       // flying units (Layer.flyingUnit)

      Draw.z(Layer.overlayUI);
      for (let i = 0; i < this.drawOverlays.length; i++) {
        this.drawOverlays[i]();
      }
      Draw.reset();
    } finally {
      setWorldFlip(false);
    }

    Draw.flush();
  }

  // ── screenshot ───────────────────────────────────────────────────────────

  /**
   * Captures the framebuffer as PNG bytes. MUST be called in the same frame
   * (right after renderer.draw()/update()) — the WebGL context is created
   * without preserveDrawingBuffer. Rows are flipped (readPixels origin is
   * bottom-left) and alpha forced to opaque.
   */
  async screenshot(): Promise<Uint8Array> {
    const gl = this.gl;
    if (gl === null) throw new Error('renderer.screenshot: no GL context');
    const raw = gl.raw;
    const w = raw.drawingBufferWidth;
    const h = raw.drawingBufferHeight;
    const pixels = new Uint8Array(w * h * 4);
    raw.readPixels(0, 0, w, h, raw.RGBA, raw.UNSIGNED_BYTE, pixels);

    // vertical flip + opaque alpha
    const rowBytes = w * 4;
    const row = new Uint8Array(rowBytes);
    for (let y = 0; y < Math.floor(h / 2); y++) {
      const top = y * rowBytes;
      const bot = (h - 1 - y) * rowBytes;
      row.set(pixels.subarray(top, top + rowBytes));
      pixels.copyWithin(top, bot, bot + rowBytes);
      pixels.set(row, bot);
    }
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('renderer.screenshot: no 2d context');
    const img = ctx.createImageData(w, h);
    img.data.set(pixels);
    ctx.putImageData(img, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await blob.arrayBuffer());
  }

  /** whether a landing/launch cutscene is playing (always false so far). */
  isCutscene(): boolean {
    return this.landTime > 0;
  }

  /** Java getDisplayScale. */
  getDisplayScale(): number {
    return this.camerascale;
  }
}

function graphicsWidth(): number {
  return Core.graphics !== null ? Core.graphics.width : 800;
}

function graphicsHeight(): number {
  return Core.graphics !== null ? Core.graphics.height : 600;
}

/** The Renderer singleton (Java `mindustry.core.Vars.renderer`). */
export const renderer = new RendererImpl();

export default renderer;
