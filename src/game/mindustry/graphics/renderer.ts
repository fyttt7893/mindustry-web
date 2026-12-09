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
 * ─── Frame maintenance (R-E fix) ────────────────────────────────────────────
 * Java drives Renderer.update() from the application loop; our launcher's
 * render callback calls renderer.draw() only — so draw() runs the same
 * per-frame maintenance first (zoom lerp, camera viewport, minimap update,
 * screen-shake decay), guarded to run at most once per Time tick. update()
 * remains as the Java-compatible entry (maintenance + draw).
 *
 * ─── Not ported (documented deviations) ────────────────────────────────────
 *  - Launch/landing cutscene (LaunchAnimator), bloom, Pixelator, fog of war,
 *    weather, env renderers (space background) — other waves.
 *  - World edge: out-of-map space is drawn by drawOutOfBoundsDarkness() below
 *    (Java's full-viewport darkness quad, net-equivalent strips).
 *  - Draw.sort: our batch has no sort mode; the frame is a fixed pass
 *    sequence in Layer order instead (see draw()).
 *  - Camera pixel snapping: Mindustry v159.7 has none.
 *  - Menu background: state.isMenu clears to black; the UI wave draws the
 *    planet/menu on top.
 */
import { Draw, Fill, SpriteBatch } from '@/game/arc/graphics/batch';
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
import { flushStaticZ } from './blockrenderer';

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

  /**
   * Frame instrumentation (R-E): per-frame counters of the last draw().
   * drawMs is the CPU time of the world passes; meshDraws ≈ chunks × layers
   * drawn by the terrain cache; batchDrawCalls is the SpriteBatch draw-call
   * delta (the live-draw metric available without a batch subclass).
   */
  readonly stats = {
    frames: 0,
    /** CPU milliseconds of the last draw() world passes. */
    drawMs: 0,
    /** rolling average of drawMs. */
    drawMsAvg: 0,
    /** SpriteBatch.totalDrawCalls delta of the last frame (live draws). */
    batchDrawCalls: 0,
    /** terrain cache segment draws of the last frame (≈ chunks × layers). */
    meshDraws: 0,
    /** cached terrain quads referenced by the last frame. */
    meshQuads: 0,
    /** cached quads held in total. */
    cacheQuads: 0,
    /** dynamic tiles iterated by the block pass. */
    dynamicTiles: 0,
  };

  private gl: GL | null = null;
  private camShakeOffset = new Vec2();
  private warnedNoGl = false;
  private inited = false;
  /** maintenance/shake guards (see module header). */
  private lastMaintainedRaw = -Infinity;
  private shakeApplied = false;
  private lastDrawCalls = 0;
  private drawMsAvgAcc = 0;
  private drawMsAvgN = 0;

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

  /**
   * Java Renderer.update body (minus draw): zoom lerp, camera viewport,
   * minimap update, screen-shake decay. Runs at most once per Time tick.
   */
  private maintainCamera(): void {
    if (this.lastMaintainedRaw === Time.timeRaw) return;
    this.lastMaintainedRaw = Time.timeRaw;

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
        this.shakeIntensity -= this.shakeReduction * Time.delta;
        this.shakeTime -= Time.delta;
        this.shakeIntensity = Mathf.clamp(this.shakeIntensity, 0, 100);
      } else {
        this.camShakeOffset.set(0, 0);
        this.shakeIntensity = 0;
      }
    }
  }

  /** Adds the random shake offset to the camera position (once per draw). */
  private applyShake(): void {
    if (this.shakeApplied || this.shakeTime <= 0) return;
    this.shakeApplied = true;
    // Vec2.setToRandomDirection (arc): random angle, random 0..1 length
    const ang = Math.random() * Math.PI * 2;
    const len = Math.random() * (Mathf.random(this.shakeIntensity) * 0.75);
    this.camShakeOffset.set(Math.cos(ang) * len, Math.sin(ang) * len);
    this.camera.position.add(this.camShakeOffset.x, this.camShakeOffset.y);
  }

  /** Removes the shake offset added by applyShake (once per draw). */
  private removeShake(): void {
    if (!this.shakeApplied) return;
    this.shakeApplied = false;
    this.camera.position.sub(this.camShakeOffset.x, this.camShakeOffset.y);
  }

  /** Java Renderer.update — maintenance + draw. The launcher's render loop
   *  calls draw() directly; mixing both entry points is safe. */
  update(): void {
    this.maintainCamera();
    this.draw();
  }

  // ── the frame (Java Renderer.draw) ───────────────────────────────────────

  /**
   * THE FRAME. Assumes the batch is idle. Pass order (Layer values):
   *   1. frame maintenance (zoom lerp / camera viewport / shake — Java update)
   *   2. clear (black)
   *   3. world projection (y-up camera)
   *   4. [world-pass atlas flip ON]
   *   5. blockrenderer.draw()     — floor cache layers(0) → shadows(29) →
   *                                  walls layer(29.91) → blocks(30) →
   *                                  cracks(30.1) → darkness(80, map rect)
   *   5b. drawOutOfBoundsDarkness() — world-edge black space beyond the map
   *                                  (Java darkness quad's clamped portion;
   *                                  between ground units 60 and bullets 100)
   *   6. unitrenderer.drawUnder() — unit shadows
   *   7. unitrenderer.drawGround()— ground units (60), y-sorted
   *   8. unitrenderer.drawBullets() — bullets (100)
   *   9. Effect.render()          — effects (110, per-effect layers approximated)
   *  10. unitrenderer.drawFlying()— flying units (115)
   *  11. drawOverlays callbacks   — input handler world overlays (120)
   *  12. flushZ()                 — queued z-sorted draws (Layer module):
   *                                  buildBeam (122) + shields (125) — Java
   *                                  Layer order puts both ABOVE flying units
   *                                  (115) and overlayUI (120), so the flush
   *                                  must run AFTER those passes (W10-F8c;
   *                                  Java Renderer has one globally z-sorted
   *                                  batch — Layer.java values define this).
   *  13. [world-pass atlas flip OFF] + flush + stats bookkeeping
   *
   * NOTE (W10-F8c): a single late flush also lifts LOW-z queue entries above
   * their Java layer (blockAdditive 31 heat glows / drawer overlays now draw
   * after flying units instead of between blocks and props). The exact-1:1
   * form is boundary flushes (flushZUpTo(layer) called at each Java pass
   * boundary, like blockrenderer's flushStaticZ) — needs a layer.ts API
   * addition, reported to the orchestrator.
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

    // Java Renderer.update maintenance (launcher calls draw() directly)
    this.maintainCamera();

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
      this.recordStats(0);
      return;
    }

    const start = performance.now();
    this.applyShake();
    try {
      this.camera.update();
      setWorldFlip(true);
      try {
        this.blocks.draw();            // floors + shadows + walls + blocks + darkness
        flushStaticZ(Layer.groundUnit); // queued prop draws (z<60: boulder shadows 29,
                                       // props 32) — Java sorted order: under ground units
        this.units.drawUnder();        // unit shadows
        this.units.drawGround();       // ground units (Layer.groundUnit)
        flushStaticZ(Layer.darkness);  // queued tall-block draws (z<80: crystal/tree
                                       // shadows 69 + sprites 71) — over ground units
        this.drawOutOfBoundsDarkness(); // world-edge dark space (Layer.darkness)
        this.units.drawBullets();      // bullets (Layer.bullet)
        Effect.render();               // effects (Layer.effect)
        this.units.drawFlying();       // flying units (Layer.flyingUnit)

        Draw.z(Layer.overlayUI);
        for (let i = 0; i < this.drawOverlays.length; i++) {
          this.drawOverlays[i]();
        }
        Draw.reset();

        // queued z-sorted draws (layer.ts). Java Layer order is
        // flyingUnit 115 < overlayUI 120 < buildBeam 122 < shields 125, so the
        // shield domes (ForceProjector/BaseShield) and build beams must draw
        // OVER flying units AND the input overlays — the flush runs after both
        // passes (was: before drawFlying — W10-F8c).
        flushZ();
      } finally {
        setWorldFlip(false);
      }

      Draw.flush();
    } finally {
      this.removeShake();
      this.camera.update();
      this.recordStats(performance.now() - start);
    }
  }

  // ── world edge (out-of-bounds dark space) ───────────────────────────────

  /**
   * Out-of-map dark space (W7-6).
   *
   * Java v159.7 never draws tiles beyond the map — `world.tile()` returns null
   * out of bounds (World.java:121-124 → Tiles.get, Tiles.java:93-97) and
   * FloorRenderer.cacheChunkLayer skips null tiles (FloorRenderer.java:311-315).
   * The black "space" the map blends into comes from the darkness overlay:
   *
   *  1. World.getDarkness (World.java:479-498) darkens the outer map ring when
   *     rules.borderDarkness (default true, Rules.java:223): edgeDst 0 →
   *     darkness 4 (opaque black), 1 → 2 (62.5%), 2+ → 0 — a 2-tile fade into
   *     black at the border, baked per-tile into the darkness texture
   *     (BlockRenderer.updateDarkness, BlockRenderer.java:309-342).
   *  2. BlockRenderer.drawDarkness (BlockRenderer.java:449-451) draws that
   *     texture through Draw.fbo (Draw.java:297-309): a quad covering the
   *     WHOLE camera viewport, UVs from world coordinates, CLAMP_TO_EDGE —
   *     every pixel beyond the map edge samples the opaque-black outer ring,
   *     so out-of-bounds renders as flat black space with no hard cut.
   *
   * Our BlockRenderer draws the darkness quad only over the map rect, so the
   * clamped out-of-bounds portion is reproduced here as four black strips
   * covering the viewport complement of the map rect. Net-equivalent to Java:
   *  - submitted at Layer.darkness (80) after ground units (60) and before
   *    bullets (100) — same relative order as Java's z=80 overlay;
   *  - skipped when borderDarkness is off (Java: border texels are white →
   *    the clamped overlay is transparent → the background shows);
   *  - degenerate (zero quads) while the view is inside the map.
   */
  private drawOutOfBoundsDarkness(): void {
    if (Draw.batch === null) return;
    const w = world.unitWidth();
    const h = world.unitHeight();
    if (!state.rules.borderDarkness || w <= 0 || h <= 0) return;

    const cam = this.camera;
    const left = cam.position.x - cam.width / 2;
    const right = cam.position.x + cam.width / 2;
    const bottom = cam.position.y - cam.height / 2;
    const top = cam.position.y + cam.height / 2;

    // vertical strips full-height (also cover the corners)
    const stripL = left < 0 ? -left : 0;
    const stripR = right > w ? right - w : 0;
    // horizontal strips span the map-intersected x range only
    const hx = Math.max(left, 0);
    const hw = Math.min(right, w) - hx;
    const stripB = bottom < 0 ? -bottom : 0;
    const stripT = top > h ? top - h : 0;
    if (stripL <= 0 && stripR <= 0 && stripB <= 0 && stripT <= 0) return;

    Draw.z(Layer.darkness);
    Draw.color(0, 0, 0, 1);
    if (stripL > 0) Fill.crect(left, bottom, stripL, cam.height);
    if (stripR > 0) Fill.crect(w, bottom, stripR, cam.height);
    if (stripB > 0 && hw > 0) Fill.crect(hx, bottom, hw, stripB);
    if (stripT > 0 && hw > 0) Fill.crect(hx, h, hw, stripT);
    Draw.color();
  }

  /** Per-frame stat bookkeeping (called at the end of draw()). */
  private recordStats(drawMs: number): void {
    this.stats.frames++;
    this.stats.drawMs = drawMs;
    this.drawMsAvgAcc += drawMs;
    this.drawMsAvgN++;
    this.stats.drawMsAvg = this.drawMsAvgAcc / this.drawMsAvgN;
    const calls = SpriteBatch.totalDrawCalls;
    this.stats.batchDrawCalls = calls - this.lastDrawCalls;
    this.lastDrawCalls = calls;
    this.stats.meshDraws = this.blocks.stats.meshDraws;
    this.stats.meshQuads = this.blocks.stats.meshQuads;
    this.stats.cacheQuads = this.blocks.stats.cacheQuads;
    this.stats.dynamicTiles = this.blocks.stats.dynamicTiles;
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
