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
 * W22-R5 zoom audit (measured, do NOT "fix"): the chain above is 1:1 with
 * Java and pixel-verified equivalent — Java xvfb (1280x720, DPR 1) renders
 * 32 px/tile at default zoom, and so does this port (js-ingame.png
 * autocorrelation: exact 32-px period on both axes). The DPR mapping is
 * ALSO equivalent: Java HdpiMode.logical (SdlConfig.java L11 — graphics
 * width is LOGICAL px, GL viewport is the physical back buffer, SdlGraphics
 * L124-130 + L93) gives camerascale CSS-px per world unit; the port's
 * camera.width = cssWidth/camerascale + viewport = backing px (webapp.ts
 * applyResize) gives exactly the same. Tile size in CSS px = 8 × camerascale
 * on BOTH sides at any DPR — no constant to re-tune.
 *
 * ─── Frame maintenance (R-E fix) ────────────────────────────────────────────
 * Java drives Renderer.update() from the application loop; our launcher's
 * render callback calls renderer.draw() only — so draw() runs the same
 * per-frame maintenance first (zoom lerp, camera viewport, minimap update,
 * screen-shake decay), guarded to run at most once per Time tick. update()
 * remains as the Java-compatible entry (maintenance + draw).
 *
 * ─── Not ported (documented deviations) ────────────────────────────────────
 *  - Launch/landing cutscene (LaunchAnimator) — W14-A3 hooked; Pixelator,
 *    weather system, env renderers (space background) — other waves.
 *    Bloom post-processing IS ported (W22-R6, graphics/bloom.ts — arc
 *    Bloom.java 1:1): capture at Layer.bullet-0.02 / composite at
 *    Layer.effect+0.02 inside draw(). Remaining bloom gap: the MENU planet
 *    view's own Bloom instance (PlanetRenderer.java L24) — unported with the
 *    rest of the planet renderer; Java's Renderer.resume() → bloom.resume()
 *    has no port (desktop context is never lost; resume only re-binds
 *    uniforms that this port re-sets on every change).
 *  - Fog of war (FogRenderer + FogControl): Java draws it LAST among world
 *    passes at Layer.fogOfWar=155 (Renderer.java L405 `Draw.draw(Layer.
 *    fogOfWar, fog::drawFog)`), covering everything below 155 incl. effects
 *    (110) and flying units (115). The port has no fog DATA either (G10) —
 *    the fog draw call belongs after flushZ() in draw(); see the FOG OF WAR
 *    note in the draw() doc (W14-A8).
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
import { Mathf, Scl, Vec2 } from '@/game/arc/util/math';
import { Log } from '@/game/arc/util/struct';
import { Time } from '@/game/arc/util/time';
import { world } from '../world/world';
import { state } from '../core/state';
import { Events, ResetEvent } from '../core/events';
import { Effect, FxFlags } from '../entities/effects';
import { registerRegionProvider } from '../world/blocks/behavior-bridge';
import { Vars } from '../core/vars';
import { blockrenderer } from './blockrenderer';
import { unitrenderer } from './unitrenderer';
import { minimap } from './minimap';
import { Layer, flushZ, flushZUpTo, clearZ, drawZ } from './layer';
import type { LaunchAnimator } from '../game/launchanim';
import { flushStaticZ } from './blockrenderer';
import { Lod } from './drawf'; // status pass gate (drawf↔renderer is runtime-only — no top-level access)
import { flushHeatGlowsBelow } from './drawparts';
import { fogRenderer } from './fogrenderer';
import { fogControl, FogRenderHooks } from '../game/fogcontrol';
import { addCustomChunk } from '../io/saveio';
import { settings } from '@/game/arc/settings'; // W17-A5: Java Renderer.update L165-167 per-frame reads
import type { TextureFilterName } from '@/game/arc/graphics/region'; // W21-A2: atlas filter setting (SettingsMenuDialog L545-557)
import { drawGroundLegsPass } from '../entities/legs'; // W17-R3: legged/mech unit legs pre-pass
import { Bloom } from './bloom'; // W22-R6: Java Renderer.bloom (arc Bloom.java port)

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
  /**
   * Java Renderer members. Lazy getters (NOT field initializers): the
   * graphics module graph is cyclic (renderer ⟷ blockrenderer/unitrenderer/
   * minimap/fogrenderer via entities/game/world imports), and a field
   * initializer `= blockrenderer` evaluates the import binding at
   * `new RendererImpl()` (module scope, L1114) — under turbopack's chunk
   * order that hit a TDZ "Cannot access 'blockrenderer' before
   * initialization" and killed the whole page boot (W21-A8b). Live bindings
   * read lazily from a getter resolve after the module graph settles.
   */
  get blocks() { return blockrenderer; }
  get minimap() { return minimap; }
  get units() { return unitrenderer; }
  /** Java Renderer.fog — the FogRenderer singleton (Renderer.java L43). */
  get fog() { return fogRenderer; }

  /** minZoom = zooming out, maxZoom = zooming in, used by cutscenes. */
  minZoom = 1.5;
  maxZoom = 6;
  /** gameplay zoom bounds (settings multipliers land here later). */
  minZoomInGame = 0.5;
  maxZoomInGame = 6;

  /** global laser opacities (Java statics, read by power drawing).
   *
   * W17-A5 (R9-7, 1:1): Java re-reads these from settings EVERY FRAME
   * (Renderer.java L165-167 `laserOpacity = settings.getInt("lasersopacity")
   * / 100f` — the SettingsMenuDialog slider registers default 100, so the
   * effective default is 1.0, NOT the 0.5 static initializer). draw() below
   * performs that per-frame read; the 0.5 initializer only matches Java's
   * pre-first-update static value. The old always-0.5 default rendered
   * power lasers at HALF Java's opacity. */
  laserOpacity = 0.5;
  unitLaserOpacity = 1;
  bridgeOpacity = 0.75;

  /** Java Renderer.java L39: `public @Nullable Bloom bloom` — created by
   * setupBloom() (L277-289) when the "bloom" setting is on (default true),
   * disposed by toggleBloom(false) (L291-302). W22-R6. */
  bloom: Bloom | null = null;

  /** toggles mirrored by settings (wired by the UI wave). */
  drawStatus = false;
  enableEffects = true;
  drawLight = false;
  drawWeather = true;

  clearColor = new Color(0, 0, 0, 1);

  /** target camera scale that is lerped to (Java targetscale = Scl.scl(4)). */
  targetscale = Scl.sclx(4);
  /** current actual camera scale. */
  camerascale = this.targetscale;
  /** screen shake state (Java). */
  shakeIntensity = 0;
  shakeReduction = 0;
  shakeTime = 0;
  /** Java Renderer.java L62-63: starts at launchDuration, ends at 0; if
   * positive, a core is landing/launching (the launch cutscene). */
  landTime = 0;
  /** Java Renderer.java L54-55 + L70-71: the currently landing/launching
   * core (LaunchAnimator), null when none/finished. */
  launchAnimator: LaunchAnimator | null = null;
  /** Java Renderer.java L70-71: for landTime > 0 — true = launching, false = landing. */
  private launching = false;
  /** W14-A3: post-landing thruster draw hook (set by game/launchanim.ts at
   * boot — Java CoreBuild.draw thrusterTime branch, CoreBlock.java L283-300). */
  landedThrusterDraw: (() => void) | null = null;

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

    // W21-A2 (Issue 2): Java applies the "linear" texture filter setting to
    // every atlas page at startup (SettingsMenuDialog.java L552-557: `if
    // (Core.settings.getBool("linear")) for(Texture tex : Core.atlas.getTextures())
    // tex.setFilter(TextureFilter.linear, TextureFilter.linear)`; the default
    // is `!mobile` → ON for desktop, registered at L545). The port loaded the
    // .aatls page filters (all NEAREST — what the desktop release declares in
    // its atlas file) and only registered the setting (dialogs.ts L1526 "gap"
    // comment) without ever applying it, so every sprite — the cached floor
    // meshes included — rendered NEAREST: at non-integer zoom/scale that
    // duplicates texels unevenly per tile (visible as boundary shimmer /
    // 撕裂感 in motion) and is globally crunchier than vanilla's smooth
    // bilinear look. The release atlas pages carry a 1px DUPLICATED border
    // around every region (verified pixel-level on sprites2.png grass1 /
    // stone1 padding rings — Mindustry packs with PixmapPacker padding=2,
    // duplicateBorder=true, MultiPacker.java L24), so LINEAR cannot bleed
    // across regions — the same reason vanilla ships it on desktop.
    // Runs BEFORE the inited guard so canvas-swap re-inits re-apply it to
    // fresh atlas textures; the live settings-toggle callback (Java L546-550)
    // is handed off to the dialogs owner — call renderer.applyAtlasFilterSetting().
    this.applyAtlasFilterSetting();

    if (this.inited) return;
    this.inited = true;

    // Java Renderer.init() L103-105: `if(settings.getBool("bloom", true))
    // setupBloom()` — desktop default ON (the settings checkbox,
    // SettingsMenuDialog.java L531). Headless mode (gl null) never creates
    // it; draw() no-ops without GL anyway (W22-R6).
    if (gl !== null && settings.getBool('bloom', true)) {
      this.setupBloom();
    }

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
    // W14-FOG2 G3: Java Renderer.fog = new FogRenderer() (its ctor subscribes
    // WorldLoadEvent inside fogrenderer.ts) — GL bootstrap + camera provider.
    fogRenderer.init(gl);
    fogRenderer.cameraProvider = () => this.camera;

    // W14-FOG2 G3/G6 (deferred to initGL — NOT module init — to stay clear of
    // the saveio ↔ fogcontrol ↔ world ↔ generators module cycle):
    //  - Java FogControl.pushEvent forwards player-team static events to
    //    renderer.fog.handleEvent (FogControl.java L172-174); the port routes
    //    through fogcontrol's FogRenderHooks seam (no graphics imports there).
    //  - Java BuildingComp.updateFogVisibility → renderer.blocks.updateShadow
    //    + renderer.minimap.update(tile) (BuildingComp.java L2283-2287). Both
    //    wired below (W14-FOG3 G4: blockrenderer.updateShadow(Building)).
    //  - Java FogControl's constructor registers the "static-fog-data" save
    //    chunk (FogControl.java L97); G6's registry lives in io/saveio.ts.
    FogRenderHooks.handleEvent = (event) => fogRenderer.handleEvent(event);
    FogRenderHooks.buildingRevealed = (build) => {
      // Java BuildingComp.updateFogVisibility L2283-2287:
      // renderer.blocks.updateShadow(build) + renderer.minimap.update(tile)
      // (the `if(block.drawCached) recache()` branch has no port equivalent —
      // every building draws dynamically). W14-FOG3 G4 wired updateShadow.
      blockrenderer.updateShadow(build);
      if (build.tile !== null) minimap.update(build.tile);
    };
    addCustomChunk('static-fog-data', fogControl);

    // behavior-bridge region provider (block behaviors draw via findRegion)
    registerRegionProvider((name) => (Core.atlas !== null ? Core.atlas.opt(name) : null));

    // Fx screen shake → renderer.shake (Java Effect.shakeHandler wiring)
    Effect.shakeHandler = (intensity, duration) => this.shake(intensity, duration);

    // W11-F2 (W11-A3 patch): camera position provider for Effect.shake's
    // distance falloff (Java Effect.shake L201-208 uses Core.camera.position;
    // without this every explosion shakes the screen at full strength).
    Effect.cameraPosition = () => this.camera.position;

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

  /** Java Renderer.setupBloom (Renderer.java L277-289): create/replace the
   * Bloom(true) instance; on failure disable the setting + log (Java also
   * shows the "@error.bloom" modal — no cycle-free UI import exists from the
   * renderer, documented deviation, the path is practically unreachable on
   * WebGL2). */
  private setupBloom(): void {
    if (this.gl === null) return; // headless — no GL context to bloom with
    try {
      if (this.bloom !== null) {
        this.bloom.dispose();
        this.bloom = null;
      }
      this.bloom = new Bloom(this.gl, true);
    } catch (e) {
      settings.put('bloom', false);
      Log.err('renderer', `bloom setup failed (Java setupBloom L284-287): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Java Renderer.toggleBloom (Renderer.java L291-302) — the settings
   * checkbox changed-handler (SettingsMenuDialog.java L531). */
  toggleBloom(enabled: boolean): void {
    if (enabled) {
      if (this.bloom === null) {
        this.setupBloom();
      }
    } else {
      if (this.bloom !== null) {
        this.bloom.dispose();
        this.bloom = null;
      }
    }
  }

  /**
   * Java SettingsMenuDialog L540-552 — apply the "linear" atlas filter
   * setting (desktop default ON, `checkPref("linear", !mobile, …)` at L540;
   * L547-552 applies linear to every atlas page at startup when enabled) to
   * every atlas page texture. Exposed for the settings live-toggle callback
   * (Java L541-544; dialogs.ts registers it with this method).
   *
   * W22-R5 filter audit: this is the Java-faithful state — Mindustry desktop
   * defaults to LINEAR filtering ("Linear Filtering" setting, bundle key
   * setting.linear.name — present in the running v146 jar AND the v160.8
   * ref; GLTexture.java L18-19 default NEAREST only covers textures nobody
   * re-filters, and the atlas startup loop overrides it to linear).
   * switching the atlas to NEAREST would DEViate from vanilla; nearest is
   * correct only for the minimap (MinimapRenderer.java L215/L227 → minimap.ts
   * uploadFull). Measured color check: java vs port central-crop RGB
   * percentiles match within ~1-2/255 per channel.
   */
  applyAtlasFilterSetting(): void {
    const atlas = Core.atlas;
    if (atlas === null) return;
    // Java L540: default `!mobile` (desktop ON); L541-552: linear when on,
    // nearest when off.
    const filter: TextureFilterName = settings.getBool('linear', !Vars.mobile) ? 'linear' : 'nearest';
    for (const tex of atlas.textures) {
      tex.setFilter(filter, filter);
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

  /** W12-R10 D2: logic-cutscene state provider (set from dialogs-messages at
   *  boot to avoid the renderer→env-binding→renderer import cycle). */
  cutsceneProvider: (() => { active: boolean; zoom: number }) | null = null;

  /** Java minScale()/maxScale() (Renderer.java L521-527: Scl.scl(minZoom…)/
   *   round(Scl.scl(maxZoom…))). During a logic cutscene the bounds are the
   *   RAW zoom limits — W12-R10 D2. (W14-M2b: Scl is no longer always 1 —
   *   mobile boots with the arc density-based scale, so the bounds scale too;
   *   desktop Scl=1 keeps the old values exactly.) */
  minScale(): number {
    return this.cutsceneProvider !== null && this.cutsceneProvider().active
      ? Scl.sclx(this.minZoom) : Scl.sclx(this.minZoomInGame);
  }

  maxScale(): number {
    return this.cutsceneProvider !== null && this.cutsceneProvider().active
      ? Math.round(Scl.sclx(this.maxZoom)) : Math.round(Scl.sclx(this.maxZoomInGame));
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

    // Java Renderer.java L180-195: the launch/landing cutscene drives the
    // camera zoom (zoomLaunch also re-pins the camera to the core every
    // frame) and ticks landTime; the normal zoom lerp is bypassed entirely.
    if (this.launchAnimator === null) this.landTime = 0;
    if (this.landTime > 0) {
      if (!state.isPaused) this.launchAnimator!.updateLaunch();

      // weatherAlpha = 0f during the cutscene (weather not ported)
      this.camerascale = this.launchAnimator!.zoomLaunch();

      if (!state.isPaused) this.landTime -= Time.delta;
    }

    if (this.launchAnimator !== null && this.landTime <= 0) {
      // Java L193-195: launchAnimator.endLaunch(); launchAnimator = null;
      this.launchAnimator.endLaunch();
      this.launchAnimator = null;
    }

    // Java Renderer.java L156-160: during a logic cutscene the target zoom is
    // lerped by logicCutsceneZoom (default -1 → clamped to minZoom 1.5), so
    // the GZ intro pans zoomed-out; the player's targetscale returns after
    // (W12-R10 D2 — targetscale itself is never overwritten).
    let baseTarget = this.targetscale;
    const cs = this.cutsceneProvider !== null ? this.cutsceneProvider() : null;
    if (cs !== null && cs.active) {
      baseTarget = Mathf.lerp(this.minZoom, this.maxZoom, cs.zoom);
    }
    if (this.landTime > 0) {
      // cutscene zoom is assigned directly above (no lerp, no clamp — Java
      // zoomLaunch returns 0.02..4 which the normal clamp would break)
      this.camera.width = this.pixelWidth() / this.camerascale;
      this.camera.height = this.pixelHeight() / this.camerascale;
    } else {
      const dest = Mathf.clamp(baseTarget, this.minScale(), this.maxScale());
      this.camerascale = Mathf.lerpDelta(this.camerascale, dest, 0.1);
      if (Mathf.equal(this.camerascale, dest, 0.001)) this.camerascale = dest;

      this.camera.width = this.pixelWidth() / this.camerascale;
      this.camera.height = this.pixelHeight() / this.camerascale;
    }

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
    // Java Renderer.java L210-211:
    //   float intensity = shakeIntensity * (settings.getInt("screenshake", 4) / 4f) * 0.75f;
    //   camShakeOffset.setToRandomDirection().scl(Mathf.random(intensity));
    // The "screenshake" slider (Settings→Graphics, default 4, range 0-8 —
    // dialogs.ts sliderPref) scales the amplitude; 0.75 is the global damp.
    // W20-F2 (R9-01): the old form was `Math.random() * (Mathf.random(
    // shakeIntensity) * 0.75)` — it multiplied a SECOND independent random
    // into the length (mean amplitude ≈ half of Java's) and never read the
    // setting, so the slider had no effect. Length is now a single uniform
    // draw, exactly like scl(Mathf.random(intensity)).
    const intensity = this.shakeIntensity * (settings.getInt('screenshake', 4) / 4) * 0.75;
    // Vec2.setToRandomDirection (arc Vec2.java L591-594): unit vector at
    // Mathf.random(0, PI2); then .scl(Mathf.random(intensity)).
    const ang = Mathf.random(0, Mathf.PI2);
    const len = Mathf.random(intensity);
    this.camShakeOffset.set(Mathf.cos(ang) * len, Mathf.sin(ang) * len);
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
   *   5. blockrenderer.draw(false) — floor cache layers(0) → decals(scorch
   *                                  10) → debris FX [20, 29.5) → shadows(29)
   *                                  → prop shadows(29) → walls layer(29.91)
   *                                  → blocks(30) → cracks(30.1); darkness is
   *                                  HOISTED (D3)
   *   5b. Effect.renderRange sub-passes — W14-A8: Java sorts effects INTO the
   *                                  world passes (EffectState = Drawc entity,
   *                                  one globally z-sorted batch), so the
   *                                  former single Effect.render() pass is
   *                                  split at every pass boundary: z<32 debris
   *                                  FX inside blocks.draw (5), 32..60
   *                                  (turret-5) after the prop flush, 60..80
   *                                  (ventSteam darkness-1) before
   *                                  drawDarkness, 80..100 before bullets,
   *                                  100..115 (Layer.effect) after bullets,
   *                                  115..120 after flying, 120..122 after
   *                                  overlays, >=122 (shields 125) after
   *                                  flushZ — see the inline citations.
   *   6. unitrenderer.drawUnder() — unit shadows (ground/mid-rise, ≈59)
   *   6b. unitrenderer.drawFlyingShadows() — high-flier shadows (W20-F2
   *       R9-09: Java min(Layer.darkness, flyingLayer-1) = 80, above the
   *       darkness quad; called after drawOutOfBoundsDarkness)
   *   7. unitrenderer.drawGround()— ground units (60), y-sorted
   *   7b. blocks.drawDarkness() + drawOutOfBoundsDarkness() — the darkness
   *                                  texture + world-edge black space, both at
   *                                  Layer.darkness=80: OVER ground units,
   *                                  UNDER flying units (Java Renderer.java
   *                                  L356-358 — W12-R8 D3)
   *   8. unitrenderer.drawBullets() — bullets (100)
   *  8b. BLOOM BRACKET (W22-R6, Java Renderer.java L391-397): bloom.capture()
   *                                  at Layer.bullet-0.02 (99.98) → bullets +
   *                                  100.01 beams + FX [99.98, 110.02) render
   *                                  into the full-res capture FBO →
   *                                  bloom.render() composites them (threshold
   *                                  → blur → alpha-blend) back onto the screen
   *                                  at Layer.effect+0.02 (110.02)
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
   * FOG OF WAR (W14-FOG2 G3 — ported): Java Renderer.java L404-405 draws the
   * fog LAST among world passes — `Draw.draw(Layer.overlayUI,
   * overlays::drawTop); if(state.rules.fog) Draw.draw(Layer.fogOfWar,
   * fog::drawFog);` at Layer.fogOfWar=155, AFTER buildBeam(122)/shields(125)/
   * weather(130)/light(140)/playerName(150). It covers EVERYTHING below 155 —
   * blocks, units, bullets(100), effects(110), flying units(115), overlays —
   * only Layer.space (160, launch/land cutscene) and the UI render above it
   * (the flushZUpTo/flushZ split below reproduces exactly that). The fog
   * composite itself lives in graphics/fogrenderer.ts (FogRenderer.java) on
   * top of the game/fogcontrol.ts data layer (W14-FOG1); editor playtests
   * disable it (Java MapEditorDialog.java L337 rules.fog=false — no editor
   * in this port).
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

    // W17-A5 (R9-7, 1:1 with Java Renderer.java L165-167): per-frame settings
    // reads — laserOpacity default 100 → 1.0 (was a frozen 0.5 = half-opacity
    // power lasers). Writers (F5 toggle in inputhandler, Graphics slider in
    // dialogs) put the setting; this read makes every frame authoritative.
    this.laserOpacity = settings.getInt('lasersopacity', 100) / 100;
    // W20-F2 (R9-11): Java Renderer.java L168 `animateShields = settings
    // .getBool("animatedshields")` — per-frame sync (W17-A5 pattern) so the
    // Settings→Graphics checkbox (dialogs.ts L1521, default true) is live for
    // the ForceField/ShieldArc ability draws (unitrenderer.ts) like it already
    // is for defense.ts/drawf.ts.
    FxFlags.animateShields = settings.getBool('animatedshields', true);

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
        // W12-R8 D3: Java draws darkness at Layer.darkness=80 (Renderer.java
        // L356-358) — OVER ground units (60), UNDER flying units (115) — so the
        // pass is hoisted out of blocks.draw (draw(false)) and runs after the
        // ground-unit pass below. Decals (Layer.scorch=10, W12-R8 D5) and
        // dynamic-prop shadows (block-1, W12-R8 D11) now draw INSIDE
        // blocks.draw, under the walls/blocks layers.
        this.blocks.draw(false);       // floors + decals + shadows + walls + blocks
        // W14-A3: post-landing core thruster draw (Java CoreBuild.draw
        // thrusterTime branch — CoreBlock.java L283-300, 90 ticks after the
        // landing). The renderer owns only the hook point: launchanim.ts
        // registers `landedThrusterDraw` at boot and it queues at the block
        // layer via drawZ (Java draws it inside the block pass in tile
        // order — the z-queue draws it over all blocks; edge-case ordering
        // difference documented in W14-A3.md).
        if (this.landedThrusterDraw !== null) {
          drawZ(Layer.block + 0.05, this.landedThrusterDraw);
        }
        // W14-A8: in Java every effect is a Drawc entity inside the ONE
        // globally z-sorted batch (Renderer.java `Draw.sort(true)` +
        // `Groups.draw`, Effect.java L177-179 `Draw.z(layer)`), so effects
        // interleave with the world passes at their exact layer. The former
        // single Effect.render() pass is replaced by Effect.renderRange()
        // sub-passes at every Java pass boundary. FX z<32 (Layer.debris=20)
        // moved INTO blocks.draw — blockrenderer.ts renders the half-open
        // [Layer.debris, Layer.blockUnder) range between the decal and shadow
        // passes, the exact Java spot (W14-A8 report patch; the old
        // renderRange(-Infinity, Layer.blockProp) approximation here would
        // have drawn them a second time — deleted).
        // W22-R3 (Issue 1, W10-F8c residual / W21-A1 handover #4): flush the
        // layer.ts z-queue below Layer.blockProp RIGHT AFTER the block pass —
        // Java's sorted batch draws every blockAdditive(31) entry (StackConveyor
        // + StackRouter power glows, heat.ts turbine/therm. glows, drawers.ts
        // additive DrawBlock layers, the L30.05 landed thruster) BETWEEN the
        // cracks (30.1/30.2) and the props (32). Before this they flushed at
        // the flyingUnit boundary below — after ground units AND the darkness
        // overlay — so every additive glow painted OVER units/darkness (the
        // 管道/Router 贴图重叠 class of bug, now at the 31 layer).
        flushZUpTo(Layer.blockProp);
        flushStaticZ(Layer.groundUnit); // queued prop sprites (z<60: boulder/arkyic
                                       // props 32) — Java sorted order: under
                                       // ground units (shadows flushed in blocks.draw)
        // FX 32..60 (turret-5=45: coreBuildBlock/upgradeCore) — under the unit
        // shadow pass (59) and ground units (60). Residual: over turret
        // sprites(50) — turrets draw inside blocks.draw (W14-A8).
        Effect.renderRange(Layer.blockProp, Layer.groundUnit);
        // W22-R3 (Issue 1, W10-F8c residual / W21-A1 handover #4): flush the
        // layer.ts z-queue below Layer.groundUnit HERE — Java's single sorted
        // batch draws every blockOver(35)/blockBuilding(40)/turret-ish
        // (z<60) entry under the unit-shadow pass (59) and the ground units
        // (60). Before this they stayed queued until the flushZUpTo(
        // Layer.flyingUnit) call below — AFTER the darkness overlay (80) and
        // the ground-unit pass — e.g. drawers.ts DrawBlock blockOver layers
        // painted over units + the darkness quad.
        flushZUpTo(Layer.groundUnit);
        // turret PART heat glows queued during the blocks pass (drawparts
        // heatGlowQueue at turretHeatLayer 50.1 / 49.8) — Java's sorted batch
        // draws them UNDER ground units (60) and unit shadows (59); the unit
        // passes only flush the z>=60 remainder (W13-A2 P4)
        flushHeatGlowsBelow(Layer.groundUnit);
        this.units.drawUnder();        // unit shadows
        // W17-R3 (R9-27): legged-unit legs + mech legs pre-pass
        // (UnitType.java L1497-1515 draws them at z-0.02 inside each unit's
        // draw, under the body; this port draws them in one pass before ALL
        // ground-unit bodies — pixel-identical for every vanilla unit, see
        // W17-R3.md deviations. Unit shadows (z-1) stay under the legs.)
        drawGroundLegsPass();
        this.units.drawGround();       // ground units (Layer.groundUnit)
        flushStaticZ(Layer.darkness);  // queued tall-block draws (z<80: crystal/tree
                                       // shadows 69 + sprites 71) — over ground units
        // Java BlockRenderer.draw status pass (BlockRenderer.java L825-833):
        // `if(renderer.drawStatus && Lod.l2) for(build : tileWithConsumerView)
        // if(build.wasVisible) build.drawStatus();` — the small status square
        // on visible own-team consumer buildings ("blockstatus" setting,
        // default off — F6/Settings→Graphics). Building.drawStatus draws at
        // Draw.z(Layer.power+1 = 71): over ground units (60) and the
        // tall-block sprites (69/71, flushed above), under ventSteam (79) and
        // the darkness overlay (80) — the exact Java sorted-batch layer.
        if (this.drawStatus) {
          Lod.update();
          if (Lod.l2) this.blocks.drawStatusPass();
        }
        // FX 60..80 — ventSteam (Layer.darkness-1=79, Fx.java
        // `.layer(Layer.darkness - 1)`): UNDER the darkness overlay — the
        // mapArea/border black-out — and under the fog layer (Layer.fogOfWar
        // 155). W14-A8: was drawn in the single effect pass AFTER
        // drawDarkness(), so Erekir vent steam penetrated the black
        // unexplored map area; Java covers it with both the darkness(80) and
        // the fogOfWar(155) overlays.
        Effect.renderRange(Layer.groundUnit, Layer.darkness);
        this.blocks.drawDarkness();    // darkness overlay (Layer.darkness=80, Java
                                       // Renderer.java L356-358 — over ground units)
        this.drawOutOfBoundsDarkness(); // world-edge dark space (Layer.darkness)
        // W20-F2 (R9-09): flying-unit shadows. Java UnitType.draw L1485-1495:
        // a high flier (elevation > 0.5, or a falling dead flyer) has
        // z = flyingLayer (90/115) → its shadow draws at
        // min(Layer.darkness, z-1) = 80 — ON the darkness layer, above the
        // darkness quad by submission order (Renderer.java L356 registers it
        // before Groups.draw L419), covering ground units (60)/tall blocks
        // (69/71)/power lasers (70). Placed after the darkness passes and
        // before the 80..100 FX sub-pass (itemTransfer 85 stays above, Java
        // sorted order). The old z=59 shadow was painted under all of them.
        this.units.drawFlyingShadows();
        // W22-R6 (Java Renderer.java L391-397): per-frame bloom maintenance —
        // resize to the full graphics size, intensity from the
        // "bloomintensity" slider (default 6 → 6/4+1 = 2.5), blur passes from
        // "bloomblur" (registered default 2, Renderer fallback 1). Java
        // registers capture at Layer.bullet-0.02 (99.98) and the composite at
        // Layer.effect+0.02 (110.02) in the single z-sorted batch; the port
        // splits its pass boundaries at exactly those z values below.
        if (this.bloom !== null) {
          this.bloom.resize(graphicsWidth(), graphicsHeight());
          this.bloom.setBloomIntensity(settings.getInt('bloomintensity', 6) / 4 + 1);
          this.bloom.blurPasses = settings.getInt('bloomblur', 1);
        }
        // FX 80..99.98 — under the capture hook (Java z<99.98 → screen).
        // (flyingUnitLow-5=85 itemTransfer, airBubble=91, bullet-2/-1 muzzle
        // smoke) — over the darkness overlay, UNDER bullets and the z=100
        // tractor beams.
        Effect.renderRange(Layer.darkness, Layer.bullet - 0.02);
        // Java Renderer.java L395: Draw.draw(Layer.bullet - 0.02f,
        // bloom::capture) — everything from here to the render hook goes
        // into the full-res capture buffer instead of the screen.
        if (this.bloom !== null) this.bloom.capture();
        // FX 99.98..100 (bullet-0.01/-0.001 muzzle smoke + neoplasmHeal) —
        // captured, exactly like Java (z ≥ 99.98 inside the bracket).
        Effect.renderRange(Layer.bullet - 0.02, Layer.bullet);
        // queued z=100 draws (parallax tractor beam — Java TractorBeamTurret.java
        // L159 Draw.z(Layer.bullet), above ALL blocks/turrets/ground units/darkness);
        // +0.01 because flushStaticZ is strictly z < upTo (W13-A2 P1)
        flushStaticZ(Layer.bullet + 0.01);
        this.units.drawBullets();      // bullets (Layer.bullet)
        // FX 100..110.02 — most effects (Layer.effect=110) land INSIDE the
        // capture bracket (Java: 100 ≤ z < 110.02): over bullets, under the
        // composite.
        Effect.renderRange(Layer.bullet, Layer.effect + 0.02);
        // queued z<110.02 (launch effect 110.001) — captured as well.
        flushZUpTo(Layer.effect + 0.02);
        // Java Renderer.java L396: Draw.draw(Layer.effect + 0.02f,
        // bloom::render) — threshold → blur ping-pong → composite blit back
        // onto the screen (srcAlpha/oneMinusSrcAlpha); content below 99.98
        // stays on the screen underneath it.
        if (this.bloom !== null) this.bloom.render();
        // FX 110.02..115 — OVER the composite, under flying units (Java:
        // z > 110.02 sorts after the render hook; the pre-W14-A8
        // single-pass position when bloom is off).
        Effect.renderRange(Layer.effect + 0.02, Layer.flyingUnit);
        // W20-F2 (R9-11): flush the layer.ts z-queue below flyingUnit at the
        // exact Java boundary — Layer.effect(110) ability draws (the
        // SuppressionField orb — navanax/quell/disrupt) land between the
        // bullet pass and the flying bodies, under overlayUI(120). Before this
        // they stayed queued to the single late flushZUpTo(fogOfWar) and drew
        // above the overlays. The sub-60 entries (blockAdditive 31 glows,
        // blockOver 35, blockBuilding 40) flush even earlier since W22-R3 — at
        // the blockProp/groundUnit boundaries above, their exact Java slots —
        // and since W22-R6 the z<110.02 remainder (launch effect 110.001) is
        // captured into the bloom buffer by the flushZUpTo(effect+0.02) above,
        // so this boundary only releases [110.02, 115).
        flushZUpTo(Layer.flyingUnit);
        this.units.drawFlying();       // flying units (Layer.flyingUnit)
        // FX 115..120 — over flying units, under the overlayUI pass.
        Effect.renderRange(Layer.flyingUnit, Layer.overlayUI);

        Draw.z(Layer.overlayUI);
        for (let i = 0; i < this.drawOverlays.length; i++) {
          this.drawOverlays[i]();
        }
        Draw.reset();

        // Java Renderer.java L407-409: Draw.draw(Layer.space, () -> { if
        // (launchAnimator == null || landTime <= 0f) return;
        // launchAnimator.drawLaunch(); }) — the landing/launch core sprite +
        // clouds draw at Layer.space (160) over everything in the world pass.
        // (Java L410-414 also calls drawLaunchGlobalZ at Layer.space — the
        // LaunchAnimator default is empty and CoreBuild never overrides it.)
        drawZ(Layer.space, () => {
          if (this.launchAnimator === null || this.landTime <= 0) return;
          this.launchAnimator.drawLaunch();
        });

        // FX 120..122 (moveCommand/attackCommand = Layer.overlayUI,
        // unitAssemble = flyingUnit+5) — Java: same z as the overlayUI pass
        // but queued after it (Renderer.java L404 registers overlays before
        // Groups.draw L419) → OVER the overlays, UNDER build beams (122).
        Effect.renderRange(Layer.overlayUI, Layer.buildBeam);

        // W17-A6 (R9-6b): unit build beams — Java UnitType.draw L1473 calls
        // unit.drawBuilding() per builder unit; the beam (Layer.buildBeam=122)
        // sorts above overlayUI (120) and all flying units (115) in Java's
        // z-sorted batch, so the port draws the dedicated pass here, after the
        // overlay callbacks and before the z-queue flush.
        this.units.drawBuildBeams();

        // W14-FOG2 G3 (Java Renderer.java L405 `if(state.rules.fog)
        // Draw.draw(Layer.fogOfWar, fog::drawFog)`): everything queued below
        // the fog layer — build beams (122), shield domes (125), weather
        // (130) — flushes FIRST so the fog covers it, then the z≥122 effect
        // sub-pass runs UNDER the fog too. This also fixes W14-A8's residual
        // (the >=122 FX used to draw over the Layer.space launch sprite): the
        // space entry (160) stays queued and now flushes AFTER the fog.
        flushZUpTo(Layer.fogOfWar);

        // FX 122..155 (forceShrink = Layer.shields 125) — over the flushed
        // beams/shields (Java equal-z insertion order), UNDER the fog.
        // Residual: draws over weather(130) as well (Java sorts it under) —
        // two-queue equal-z limitation, documented (W14-A8).
        Effect.renderRange(Layer.buildBeam, Layer.fogOfWar);

        // Java Renderer.java L405: the fog composite (Layer.fogOfWar = 155).
        if (state.rules.fog) this.fog.drawFog();

        // remaining queued z-sorted draws — Layer.space (160): the launch/land
        // cutscene sprite now draws ABOVE the fog, exactly like Java's sorted
        // batch (was: flushed together with 122/125 before W14-FOG2).
        flushZ();

        // FX ≥155 — no known FX at/above fogOfWar (Java EnvRenderers' erekir
        // space env draws at fogOfWar+1, unported); kept for pass parity so
        // any future ≥155 effect still renders after the fog + space flush.
        Effect.renderRange(Layer.fogOfWar, Infinity);
      } finally {
        // W17-A5 (R9-7 anti-regression SAFETY NET): if any pass above threw,
        // queued z-draws — POWER LINK LASERS (Layer.power 70 via
        // blockrenderer's static z-queue), props, tall blocks, tractor beams —
        // would stay queued forever and NEVER render while block sprites
        // (drawn earlier in blocks.draw) stay visible: exactly the chronic
        // "power connection lines disappeared" failure mode (R9-7; see the
        // full history in powerblocks.ts PowerNodeBuild.drawLinks). Drain
        // both z-queues here so a mid-frame exception can never hide the
        // lasers, and stale entries can't accumulate across frames. On a
        // healthy frame both queues are empty at this point (no-op).
        // W22-R6: FIRST end a stuck bloom capture — a pass that threw between
        // bloom.capture()/bloom.render() would otherwise leave every later
        // draw (this net included) rendering into the dead capture FBO.
        // Must run BEFORE setWorldFlip(false) — the queued draws are
        // world-space.
        if (this.bloom !== null) {
          try {
            this.bloom.captureAbort();
          } catch {
            // the safety net itself must never break the frame
          }
        }
        if (Draw.batch !== null) {
          try {
            Draw.reset();
            flushStaticZ(Infinity);
            flushZ();
            Draw.reset();
          } catch {
            // the safety net itself must never break the frame
          }
        }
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

  /** Java Renderer.java L256-258 isCutscene(): launch/land cutscene playing. */
  isCutscene(): boolean {
    return this.landTime > 0;
  }

  /** Java Renderer.java L261-263 landScale(). */
  landScale(): number {
    return this.landTime > 0 ? this.camerascale : 1;
  }

  /** Java Renderer.java L538-540 isLaunching(). */
  isLaunching(): boolean {
    return this.launching;
  }

  /** Java Renderer.java L542-544 getLandTime(). */
  getLandTime(): number {
    return this.landTime;
  }

  /** Java Renderer.java L546-551 getLandTimeIn(): 0→1 progress of the
   * cutscene (landing counts up, launching counts down). */
  getLandTimeIn(): number {
    if (this.launchAnimator === null) return 0;
    let fin = this.landTime / this.launchAnimator.launchDuration();
    if (!this.launching) fin = 1 - fin;
    return fin;
  }

  /** Java Renderer.java L553-560 showLanding(LaunchAnimator). */
  showLanding(landCore: LaunchAnimator): void {
    this.launchAnimator = landCore;
    this.launching = false;
    this.landTime = landCore.launchDuration();

    landCore.beginLaunch(false);
    this.camerascale = landCore.zoomLaunch();
  }

  /** Java Renderer.java L562-572 showLaunch(LaunchAnimator) — the Java
   * version also hides the block-config/plan-config/inventory UI fragments
   * (control.input.config.hideConfig() etc.); the port has no floating
   * config fragments over the world (blockconfig dialogs close with the
   * planet dialog), so no equivalent call is needed. */
  showLaunch(landCore: LaunchAnimator): void {
    this.launchAnimator = landCore;
    this.launching = true;
    this.landTime = landCore.launchDuration();

    landCore.beginLaunch(true);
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
