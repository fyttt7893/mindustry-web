/**
 * fogrenderer.ts — port of mindustry.graphics.FogRenderer (v159.7).
 *
 * Java reference (AUTHORITATIVE):
 *   mindustry/core/src/mindustry/graphics/FogRenderer.java   (whole file, 165 LOC)
 *   mindustry/core/assets/shaders/fog.frag                  (verbatim — shipped at public/assets/shaders/fog.frag, byte-identical)
 *   arc/arc-core/src/arc/graphics/g2d/Draw.java L292-309     (Draw.fbo — the composite quad UV math)
 *   arc/arc-core/src/arc/graphics/gl/GLFrameBuffer.java      (begin/end/resize/resizeCheck semantics)
 *   arc/arc-core/src/arc/graphics/g2d/SpriteBatch.java       (createShader vertex — the 255/254 alpha quirk)
 *   mindustry/core/src/mindustry/game/FogControl.java        (the DATA layer this renders — see the FOG1 seam below)
 *
 * ── What this renders (Java FogRenderer.drawFog) ───────────────────────────
 *  1. TWO world-size FrameBuffers, 1 px per tile: `staticFog` (discovered,
 *     ever) + `dynamicFog` (currently visible). staticFog updates only on
 *     events/clear; dynamicFog is re-rendered EVERY frame (smooth circles)
 *     while the CPU dynamic bits update at 25 FPS with radius+1 — both are
 *     needed, do not merge (FogControl.java dynamicUpdateInterval L23).
 *  2. Composite: `Draw.shader(Shaders.fog)` + `Draw.fbo(...)` — a camera-
 *     viewport quad through the fog quantize shader (fog.frag: alpha
 *     `(1 - floor(r/0.3)*0.3) * step(r, 0.99)` — fully-revealed texels are
 *     transparent, fogged texels quantize to 3 alpha steps), dynamic quad in
 *     rules.dynamicColor with alpha floor max(0.5, a) (NaN→0.5), static quad
 *     in rules.staticColor alpha 1 with the half-tile UV offset quirk
 *     (Java TODO FogRenderer.java L117 — "why does this require a half-tile
 *     offset while dynamic does not" — replicated verbatim).
 *  3. Drawn at Layer.fogOfWar = 155, after the shields/effects sub-passes and
 *     before Layer.space (160) — renderer.ts draw() tail (Renderer.java L405).
 *
 * ── Coordinate system ──────────────────────────────────────────────────────
 * The fog FBOs are rendered with an arc `Mat.setOrtho` Y-UP projection
 * (`Draw.proj(0, 0, w*tilesize, h*tilesize)` — dynamic pass, world units — and
 * `Draw.proj(0, 0, w, h)` — static pass, 1 unit = 1 texel). GL FBO row 0 is
 * the bottom of that projection, so texture v = 0 ↔ world y = 0 (south) — the
 * same convention as the port's darkness/shadow world textures
 * (blockrenderer.ts "the world textures are uploaded unflipped, so GL v =
 * worldY/wh"). The composite quad therefore uses exactly the drawDarkness UV
 * mapping (blockrenderer.ts L2333-2353).
 *
 * NOTE: the port's `Draw.proj(x, y, w, h)` is Y-DOWN (this port's UI
 * convention — see batch.ts) and can NOT be used for the FBO passes; arc's
 * `Draw.proj` is `Mat.setOrtho` (y-UP). setFboProj() below writes the y-up
 * form directly (makeOrtho(..., yDown=false) == arc Mat.setOrtho).
 *
 * ── The composite draw path (FogBlit) ──────────────────────────────────────
 * Java draws the fog quads THROUGH the sprite batch with the fog shader
 * swapped in (`Draw.shader(Shaders.fog)`). This port's SpriteBatch has no
 * shader-swap, so the composite is a direct GL quad: a program with the
 * SpriteShader vertex layout (a_position vec2 + a_texCoord0 vec2 + a_color
 * 4×UNSIGNED_BYTE, incl. the `v_color.a *= 255/254` arc quirk) + fog.frag
 * (preprocessShader, GLSL 100 → 300 es). u_projTrans receives the SAME matrix
 * the batch would use (camera.combined in the world pass / the scene ortho in
 * the UI pass). The batch is flushed first and re-binds its own program on its
 * next flush, so no GL state is leaked.
 *
 * ── FOG1 data-layer integration (game/fogcontrol.ts — LANDED) ────────────
 * Java wires FogControl (data) and FogRenderer (this) through Vars:
 *   - `fogControl.getDiscovered(player.team())` — drawFog early-out + copyFromCpu
 *   - `FogControl.pushEvent` → `renderer.fog.handleEvent(event)` (player-team
 *     static events; FogControl.java L168-175) — routed through
 *     `FogRenderHooks.handleEvent`, wired by renderer.initGL (this module
 *     stays import-cycle-free of graphics/renderer).
 *   - `SaveVersion.addCustomChunk("static-fog-data", fogControl)` (G6 — the
 *     RLE payload codec is FogControl.write/read; the saveio chunk registry
 *     + registration live in io/saveio.ts + renderer.initGL).
 * The FogEvent bit layout is owned by fogcontrol.ts (x16|y16|team8|rad13,
 * 2^53-safe — see its header) and imported here for renderEvent decoding.
 */
import { Draw, Fill, ScissorStack, packColor, makeOrtho } from '@/game/arc/graphics/batch';
import { preprocessShaderEx } from '@/game/arc/graphics/shaders';
import type { GL } from '@/game/arc/graphics/gl';
import { Events, WorldLoadEvent } from '../core/events';
import { state } from '../core/state';
import { Team } from '../core/teams';
import { Vars } from '../core/vars';
import { world } from '../world/world';
import type { Tile } from '../world/tile';
import { BlockFlag } from '../world/block';
import type { Building } from '../world/building';
import type { Unit } from '../entities/unit';
import { fogControl, FogEvent } from '../game/fogcontrol';
import type { CameraLike } from './blockrenderer';

// ---------------------------------------------------------------------------
// FogBuffer — arc FrameBuffer (GLFrameBuffer.java) subset
// ---------------------------------------------------------------------------

/**
 * World-size FBO, 1 px per tile (Java `new FrameBuffer()` + resize).
 * Java FrameBuffer textures are LINEAR + CLAMP_TO_EDGE (FrameBuffer.java
 * createTexture L135-141); NEAREST is set per-draw by the minimap
 * (MinimapRenderer.java L215/L227) and LINEAR re-set every drawFog
 * (FogRenderer.java L107-110), exactly like Java.
 */
class FogBuffer {
  private fb: WebGLFramebuffer | null = null;
  tex: WebGLTexture | null = null;
  w = 0;
  h = 0;

  constructor(private readonly gl: GL) {}

  /**
   * Java GLFrameBuffer.resize: (re)create on size change, min 2×2 ("prevent
   * incomplete attachment issues").
   */
  resize(width: number, height: number): void {
    width = Math.max(width, 2);
    height = Math.max(height, 2);
    if (this.fb !== null && this.w === width && this.h === height) return;
    const raw = this.gl.raw;
    this.dispose();
    this.tex = raw.createTexture();
    raw.bindTexture(raw.TEXTURE_2D, this.tex);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, width, height, 0, raw.RGBA, raw.UNSIGNED_BYTE, null);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_S, raw.CLAMP_TO_EDGE);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_T, raw.CLAMP_TO_EDGE);
    this.fb = raw.createFramebuffer();
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.framebufferTexture2D(raw.FRAMEBUFFER, raw.COLOR_ATTACHMENT0, raw.TEXTURE_2D, this.tex, 0);
    raw.bindFramebuffer(raw.FRAMEBUFFER, null);
    this.w = width;
    this.h = height;
  }

  /** Java FrameBuffer.resizeCheck: true when the size changed (→ content is garbage). */
  resizeCheck(width: number, height: number): boolean {
    const lastW = this.w, lastH = this.h;
    this.resize(width, height);
    return lastW !== this.w || lastH !== this.h;
  }

  /**
   * Java GLFrameBuffer.begin / begin(Color): flush the batch, bind, viewport.
   * `clear !== null` also clears to that color (begin(clearColor)).
   */
  begin(clear: [number, number, number, number] | null): void {
    const raw = this.gl.raw;
    Draw.flush();
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.viewport(0, 0, this.w, this.h);
    if (clear !== null) {
      raw.clearColor(clear[0], clear[1], clear[2], clear[3]);
      raw.clear(raw.COLOR_BUFFER_BIT);
    }
  }

  /**
   * Java GLFrameBuffer.end: `Draw.flush()` FIRST (pending quads land in the
   * FBO), then unbind + restore the canvas viewport. (The port's
   * blockrenderer EffectBuffer.end unbinds before flushing — correct only
   * because its layer range pre-flushes; this class follows Java's order.)
   */
  end(): void {
    const raw = this.gl.raw;
    Draw.flush();
    raw.bindFramebuffer(raw.FRAMEBUFFER, null);
    raw.viewport(0, 0, raw.drawingBufferWidth, raw.drawingBufferHeight);
  }

  /** TextureFilter.linear on both axes (Java setFilter(TextureFilter.linear)). */
  setFilterLinear(): void {
    if (this.tex === null) return;
    const raw = this.gl.raw;
    raw.bindTexture(raw.TEXTURE_2D, this.tex);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.LINEAR);
  }

  /** TextureFilter.nearest (minimap "crisp pixels", MinimapRenderer.java L215/L227). */
  setFilterNearest(): void {
    if (this.tex === null) return;
    const raw = this.gl.raw;
    raw.bindTexture(raw.TEXTURE_2D, this.tex);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.NEAREST);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.NEAREST);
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

// ---------------------------------------------------------------------------
// FogBlit — Draw.shader(Shaders.fog) + Draw.fbo composite quad
// ---------------------------------------------------------------------------

/** assets/shaders/fog.frag — VERBATIM (byte-identical to public/assets/shaders/fog.frag). */
const FOG_FRAG =
  '#define HIGHP\n' +
  '#define QUANT 0.3\n' +
  '\n' +
  'uniform sampler2D u_texture;\n' +
  '\n' +
  'varying vec4 v_color;\n' +
  'varying vec2 v_texCoords;\n' +
  '\n' +
  'void main(){\n' +
  '    vec4 color = texture2D(u_texture, v_texCoords.xy);\n' +
  '    gl_FragColor = vec4(1.0, 1.0, 1.0, (1.0 - floor(color.r / QUANT) * QUANT) * (step(color.r, 0.99))) * v_color;\n' +
  '}\n';

/**
 * Vertex stage: the arc SpriteBatch shader (SpriteBatch.createShader /
 * shaders.ts SpriteShader.vertexShaderSource) reduced to this port's 2-float
 * position layout, keeping the `v_color.a * (255.0/254.0)` quirk so the
 * composite alpha matches a Java batch-drawn quad byte for byte.
 */
const FOG_VERT =
  'attribute vec2 a_position;\n' +
  'attribute vec2 a_texCoord0;\n' +
  'attribute vec4 a_color;\n' +
  'uniform mat4 u_projTrans;\n' +
  'varying vec4 v_color;\n' +
  'varying vec2 v_texCoords;\n' +
  '\n' +
  'void main(){\n' +
  '    v_color = a_color;\n' +
  '    v_color.a = v_color.a * (255.0/254.0);\n' +
  '    v_texCoords = a_texCoord0;\n' +
  '    gl_Position = u_projTrans * vec4(a_position, 0.0, 1.0);\n' +
  '}\n';

/**
 * One 4-vertex TRIANGLE_STRIP through the fog shader. Corner/UV convention is
 * the port batch's own (batch.ts SpriteBatch.draw → emit): the quad's
 * SMALLER-y edge samples `v2`, the LARGER-y edge samples `v` (arc's
 * constructVertices has the identical relation — see module header).
 */
class FogBlit {
  private readonly prog: WebGLProgram;
  private readonly uProj: WebGLUniformLocation | null;
  private readonly uTexture: WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly vbo: WebGLBuffer;
  /** 4 verts × 24 B (x,y f32 + u,v f32 + rgba u8). */
  private readonly verts = new Float32Array(16);
  private readonly vertsU8 = new Uint8Array(this.verts.buffer);
  private ok = false;

  constructor(private readonly gl: GL) {
    this.prog = gl.createProgram(FOG_VERT, preprocessShaderEx(FOG_FRAG, true));
    this.uProj = gl.getUniformLocationCached(this.prog, 'u_projTrans');
    this.uTexture = gl.getUniformLocationCached(this.prog, 'u_texture');
    const raw = gl.raw;
    const aPos = raw.getAttribLocation(this.prog, 'a_position');
    const aUV = raw.getAttribLocation(this.prog, 'a_texCoord0');
    const aColor = raw.getAttribLocation(this.prog, 'a_color');
    if (aPos < 0 || aUV < 0 || aColor < 0) {
      this.vbo = gl.createBuffer();
      this.vao = null;
      return;
    }
    const vao = raw.createVertexArray();
    this.vbo = gl.createBuffer();
    raw.bindVertexArray(vao);
    raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
    raw.bufferData(raw.ARRAY_BUFFER, 4 * 24, raw.DYNAMIC_DRAW);
    raw.enableVertexAttribArray(aPos);
    raw.vertexAttribPointer(aPos, 2, raw.FLOAT, false, 24, 0);
    raw.enableVertexAttribArray(aUV);
    raw.vertexAttribPointer(aUV, 2, raw.FLOAT, false, 24, 8);
    raw.enableVertexAttribArray(aColor);
    raw.vertexAttribPointer(aColor, 4, raw.UNSIGNED_BYTE, true, 24, 16);
    raw.bindVertexArray(null);
    raw.bindBuffer(raw.ARRAY_BUFFER, null);
    this.vao = vao;
    this.ok = true;
  }

  get usable(): boolean {
    return this.ok;
  }

  /**
   * Draws the fog quad. (x0, y0) = smaller corner, (x1, y1) = larger corner,
   * in the space of `proj`. UVs follow the region convention: the smaller-y
   * edge samples v2, larger-y samples v (batch.ts emit).
   */
  draw(
    proj: Float32Array,
    tex: WebGLTexture,
    x0: number, y0: number, x1: number, y1: number,
    u: number, v: number, u2: number, v2: number,
    colorPacked: number,
  ): void {
    if (!this.ok || this.vao === null) return;
    const raw = this.gl.raw;
    Draw.flush(); // pending batch quads flush with the batch's own program

    const c = colorPacked >>> 0;
    const cr = c & 0xff, cg = (c >>> 8) & 0xff, cb = (c >>> 16) & 0xff, ca = (c >>> 24) & 0xff;
    // corner order matches SpriteBatch.draw's emit: (x0,y0) (x0,y1) (x1,y1) (x1,y0)
    const f = this.verts, b = this.vertsU8;
    const put = (i: number, x: number, y: number, uu: number, vv: number): void => {
      const o = i * 4;
      f[o] = x; f[o + 1] = y; f[o + 2] = uu; f[o + 3] = vv;
      b[o * 4 + 4] = cr; b[o * 4 + 5] = cg; b[o * 4 + 6] = cb; b[o * 4 + 7] = ca;
    };
    put(0, x0, y0, u, v2);
    put(1, x0, y1, u, v);
    put(2, x1, y1, u2, v);
    put(3, x1, y0, u2, v2);

    raw.useProgram(this.prog);
    raw.uniformMatrix4fv(this.uProj, false, proj);
    if (this.uTexture !== null) raw.uniform1i(this.uTexture, 0);
    raw.activeTexture(raw.TEXTURE0);
    raw.bindTexture(raw.TEXTURE_2D, tex);
    // blend state mirrors SpriteBatch.flush (arc Blending.normal)
    raw.depthMask(false);
    raw.enable(raw.BLEND);
    raw.blendFuncSeparate(raw.SRC_ALPHA, raw.ONE_MINUS_SRC_ALPHA, raw.ONE, raw.ONE_MINUS_SRC_ALPHA);
    raw.bindVertexArray(this.vao);
    raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
    raw.bufferSubData(raw.ARRAY_BUFFER, 0, this.vertsU8, 0, 4 * 24);
    raw.drawArrays(raw.TRIANGLE_STRIP, 0, 4);
    raw.bindVertexArray(null);
    // the batch re-binds its program/VAO/blend at its next flush
  }

  /**
   * Java arc Draw.fbo (Draw.java L297-309) — a camera-viewport quad with
   * ABSOLUTE UVs: x/y = camera center + offset, u = (x - cam.width/2)/ww etc,
   * then TextureRegion.set(u, v2, u2, v) (region.v = v2-param = the larger-y
   * edge's texcoord — this port's draw() takes them as plain v/v2).
   */
  drawFbo(
    cam: CameraLike,
    tex: WebGLTexture,
    worldWidth: number, worldHeight: number, tilesize: number, offset: number,
    colorPacked: number,
  ): void {
    const ww = worldWidth * tilesize, wh = worldHeight * tilesize;
    const x = cam.position.x + offset, y = cam.position.y + offset;
    const u = (x - cam.width / 2) / ww;
    const v = (y - cam.height / 2) / wh;
    const u2 = (x + cam.width / 2) / ww;
    const v2 = (y + cam.height / 2) / wh;
    this.draw(
      cam.combined, tex,
      cam.position.x - cam.width / 2, cam.position.y - cam.height / 2,
      cam.position.x + cam.width / 2, cam.position.y + cam.height / 2,
      // Java Draw.fbo (Draw.java L307): set(u, v2, u2, v) — region.v receives
      // the NORTH fraction (v2), so the larger-y corner samples NORTH texels.
      // Passing (v, v2) unswapped mirrored the composite N↔S (W14-R7-02).
      u, v2, u2, v, colorPacked,
    );
  }
}

// ---------------------------------------------------------------------------
// FogRenderer
// ---------------------------------------------------------------------------

/** Java Color.black (FrameBuffer.clearColor). */
const BLACK: [number, number, number, number] = [0, 0, 0, 1];

// (Java indexer.getFlagged(team, BlockFlag.hasFogRadius) returns the per-team
// CACHED Seq — zero per-frame allocation. The port's BlockIndexer has no
// per-flag cache, so the caller fills a REUSED scratch array instead; the
// W18-A13 GC sweep removed the old per-frame `new Building[]` here.)

class FogRendererImpl {
  /** Java private FrameBuffer staticFog / dynamicFog (created lazily — needs a GL). */
  private staticFog: FogBuffer | null = null;
  private dynamicFog: FogBuffer | null = null;
  private blit: FogBlit | null = null;
  /** Java LongSeq events — packed FogEvent numbers (static pass input). */
  private readonly events: number[] = [];
  /** Java @Nullable Team lastTeam (copyFromCpu on player-team change). */
  private lastTeam: Team | null = null;
  /**
   * GC scratch (W18-A13): Java stores no per-frame state here — `Draw.proj`
   * restores come from `Core.camera`, and arc allocates nothing in drawFog.
   * The port snapshots the projection instead; these persistent buffers keep
   * that snapshot ALLOCATION-FREE (was `new Float32Array(16)` ×2 per frame).
   * drawFog → copyFromCpu nests, so they need separate buffers.
   */
  private readonly projScratch = new Float32Array(16);
  private readonly copyProjScratch = new Float32Array(16);
  /** GC scratch: player-team hasFogRadius buildings (fills per frame, reused). */
  private readonly flaggedScratch: Building[] = [];

  /** renderer.camera accessor (set by renderer.initGL; breaks import cycles). */
  cameraProvider: (() => CameraLike | null) | null = null;

  private gl: GL | null = null;
  private inited = false;

  constructor() {
    // Java FogRenderer ctor: Events.on(WorldLoadEvent, e -> { lastTeam = null; events.clear(); })
    Events.on(WorldLoadEvent, () => {
      this.lastTeam = null;
      this.events.length = 0;
    });
  }

  /**
   * Graphics bootstrap (renderer.initGL calls this with the GL context; null
   * = headless — everything stays dormant, like Java's headless FogRenderer).
   */
  init(gl: GL | null): void {
    if (gl === null) return;
    this.gl = gl;
    if (this.inited) return;
    this.inited = true;
    this.staticFog = new FogBuffer(gl);
    this.dynamicFog = new FogBuffer(gl);
    try {
      this.blit = new FogBlit(gl);
    } catch {
      this.blit = null; // shader compile failure — fog stays off (documented)
    }
  }

  /** Java handleEvent — pushed by the data layer for the player team. */
  handleEvent(event: number): void {
    this.events.push(event);
  }

  /** Java getStaticTexture (minimap G5). */
  getStaticTexture(): WebGLTexture | null {
    return this.staticFog !== null ? this.staticFog.tex : null;
  }

  /** Java getDynamicTexture (minimap G5). */
  getDynamicTexture(): WebGLTexture | null {
    return this.dynamicFog !== null ? this.dynamicFog.tex : null;
  }

  /** Minimap G5 hook: TextureFilter.nearest on both buffers. */
  setNearestFilters(): void {
    this.staticFog?.setFilterNearest();
    this.dynamicFog?.setFilterNearest();
  }

  /**
   * G5 minimap fog overlay (Java MinimapRenderer.java L211-236): one full-map
   * quad through the fog shader in UI space. The caller passes the quad in
   * ELEMENT coordinates (y-down; smaller-y corner first — the port's draw()
   * convention) and the fog texture's plain full UVs apply, because the fog
   * FBO's v=0 is world SOUTH (y-up FBO projection) = the quad's larger-y
   * (bottom) edge, exactly the batch's region mapping. Java uses
   * `Tmp.tr1.set(0f, 1f, 1f, 0f)` — the same NET orientation expressed in
   * arc's flipped-pixmap texture convention (see the minimap.ts module
   * header). The projection is the CURRENT batch projection (the UI ortho).
   */
  drawMinimapFogQuad(
    x0: number, y0: number, x1: number, y1: number,
    r: number, g: number, b: number, a: number,
  ): void {
    if (this.blit === null || !this.blit.usable) return;
    const proj = Draw.projNow();
    const dyn = this.dynamicFog;
    if (dyn === null || dyn.tex === null) return;
    this.blit.draw(proj, dyn.tex, x0, y0, x1, y1, 0, 0, 1, 1, packColor(r, g, b, a));
  }

  /**
   * G5 minimap static-fog overlay (Java MinimapRenderer.java L226-233) — the
   * static texture in BLACK ("must be black to fit with borders").
   */
  drawMinimapStaticQuad(
    x0: number, y0: number, x1: number, y1: number,
  ): void {
    if (this.blit === null || !this.blit.usable) return;
    const proj = Draw.projNow();
    const stat = this.staticFog;
    if (stat === null || stat.tex === null) return;
    this.blit.draw(proj, stat.tex, x0, y0, x1, y1, 0, 0, 1, 1, packColor(0, 0, 0, 1));
  }

  /**
   * Java FogRenderer.drawFog (L44-122) — called every frame at Layer.fogOfWar.
   */
  drawFog(): void {
    const gl = this.gl;
    if (gl === null || this.blit === null || !this.blit.usable) return;
    const blit = this.blit;
    const staticFog = this.staticFog;
    const dynamicFog = this.dynamicFog;
    if (staticFog === null || dynamicFog === null) return;
    const team = Vars.player.team;

    // Java L46: there is no fog (no data for this team).
    if (fogControl.getDiscovered(team) === null) return;

    const cam = this.cameraProvider !== null ? this.cameraProvider() : null;
    if (cam === null) return;

    // Java L77/L104/L162: Draw.proj(Core.camera) — snapshot the world-pass
    // projection (camera.combined during the world pass) and restore it after
    // each FBO pass, exactly like the three Java restore sites.
    // (GC: reused buffer — Java allocates nothing per frame here.)
    const savedProj = this.projScratch;
    savedProj.set(Draw.projNow());

    // Java L49-51: resize if world size changes. resizeCheck → the buffer was
    // recreated, its content is garbage → clearStatic.
    let clearStatic = staticFog.resizeCheck(world.width(), world.height());
    dynamicFog.resize(world.width(), world.height());

    // Java L53-57: player team changed → re-copy the CPU static bits; the
    // copy consumes the garbage buffer so clearStatic is forced false.
    if (state.rules.staticFog && team !== this.lastTeam) {
      this.copyFromCpu();
      this.lastTeam = team;
      // Java L56: clearStatic = false;
      clearStatic = false;
    }

    // Java L59-78: draw dynamic fog every frame.
    {
      // Java L61: Draw.proj(0, 0, staticFog.getWidth() * tilesize,
      // staticFog.getHeight() * tilesize) — WORLD units over the whole map
      // (arc setOrtho, y-UP — NOT this port's y-down Draw.proj; see header).
      this.setFboProj(staticFog.w * Vars.tilesize, staticFog.h * Vars.tilesize);
      dynamicFog.begin(BLACK);
      // Java L63: ScissorStack.push(rect.set(1, 1, w-2, h-2)) — FBO-pixel
      // space (window coords) so a 1-px border stays black.
      ScissorStack.pushWindow(1, 1, staticFog.w - 2, staticFog.h - 2);

      // Java L67-69: every fog-radius building of the player team.
      for (const build of this.flaggedFogBuildings(team)) {
        this.poly(build.x, build.y, build.fogRadius() * Vars.tilesize);
      }

      // Java L71-73: every unit of the player team.
      const units = state.teams.get(team).units;
      for (let i = 0; i < units.length; i++) {
        const unit = units[i] as Unit | null;
        if (unit == null || unit.type == null) continue;
        this.poly(unit.x, unit.y, unit.type.fogRadius * Vars.tilesize);
      }

      dynamicFog.end();
      ScissorStack.pop();
      this.restoreProj(savedProj);
    }

    // Java L81-105: grab static events (only on resize-garbage or new events).
    if (state.rules.staticFog && (clearStatic || this.events.length > 0)) {
      this.renderStaticPass(clearStatic, savedProj);
    }

    // Java L107-110: LINEAR filtering for the composite.
    if (state.rules.staticFog) staticFog.setFilterLinear();
    dynamicFog.setFilterLinear();

    // Java L112-114: Draw.shader(Shaders.fog); Draw.color(dynamicColor, NaN ?
    // 0.5 : max(0.5, a)); Draw.fbo(dynamicFog, w, h, tilesize).
    const dyn = state.rules.dynamicColor;
    const dynA = Number.isNaN(dyn.a) ? 0.5 : Math.max(0.5, dyn.a);
    if (dynamicFog.tex !== null) {
      blit.drawFbo(cam, dynamicFog.tex, world.width(), world.height(), Vars.tilesize, 0,
        packColor(dyn.r, dyn.g, dyn.b, dynA));
    }

    // Java L116-120: static fog quad — NOTE the half-tile offset quirk (Java
    // TODO L117: "why does this require a half-tile offset while dynamic does
    // not") — ported verbatim.
    if (state.rules.staticFog) {
      const st = state.rules.staticColor;
      if (staticFog.tex !== null) {
        blit.drawFbo(cam, staticFog.tex, world.width(), world.height(), Vars.tilesize, Vars.tilesize / 2,
          packColor(st.r, st.g, st.b, 1));
      }
    }
    // Java L121: Draw.shader() — nothing to restore; the batch re-binds its
    // own program at the next flush.
  }

  /**
   * Java L81-105 (the static-events block, factored): pixel-space projection,
   * optional black clear, white 20-gon per queued event inside the 1-px
   * scissor border. Only runs when `clearStatic || events.length > 0` (the
   * caller checks, like Java L81).
   */
  private renderStaticPass(clearStatic: boolean, savedProj: Float32Array): void {
    const buf = this.staticFog;
    if (buf === null) return;
    // Java L83: Draw.proj(0, 0, staticFog.getWidth(), staticFog.getHeight()) — 1 unit = 1 texel.
    this.setFboProj(buf.w, buf.h);
    // Java L86-90: if the buffer resized it contains garbage → clear black.
    if (clearStatic) buf.begin(BLACK);
    else buf.begin(null);

    ScissorStack.pushWindow(1, 1, buf.w - 2, buf.h - 2);

    // Java L94: Draw.color(Color.white).
    Draw.color();

    // Java L97-99: process new static fog events.
    for (let i = 0; i < this.events.length; i++) {
      this.renderEvent(this.events[i]!);
    }
    this.events.length = 0;

    buf.end();
    ScissorStack.pop();
    this.restoreProj(savedProj);
  }

  /** Java poly (L124-126): Fill.poly(x, y, 20, rad). */
  private poly(x: number, y: number, rad: number): void {
    Fill.poly(x, y, 20, rad);
  }

  /**
   * Java indexer.getFlagged(team, BlockFlag.hasFogRadius) (BlockIndexer.java
   * L315 — returns the cached per-team Seq, no allocation). The port's teams
   * data has one flat buildings array, so filter into the reused scratch.
   */
  private flaggedFogBuildings(team: Team): Building[] {
    const out = this.flaggedScratch;
    out.length = 0;
    const buildings = state.teams.get(team).buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as Building | null;
      if (b != null && b.block != null && b.block.flags.has(BlockFlag.hasFogRadius)) out.push(b);
    }
    return out;
  }

  /** Java renderEvent (L128-136). */
  private renderEvent(e: number): void {
    const tile: Tile | null = world.tile(FogEvent.x(e), FogEvent.y(e));
    let o = 0;
    // Java L132: visual offset for uneven blocks; not reflected on the CPU.
    if (tile !== null && tile.block.size % 2 === 0 && tile.isCenter()) {
      o = 0.5;
    }
    Fill.poly(FogEvent.x(e) + 0.5 + o, FogEvent.y(e) + 0.5 + o, 20, FogEvent.radius(e) + 0.3);
  }

  /**
   * Java copyFromCpu (L138-163): redraw the whole static FBO from the CPU
   * discovered bits (world load / player-team change). 1×1 white rects with a
   * 1-px clipped border (Java TODO L150 "slow, could do scanlines").
   */
  copyFromCpu(): void {
    const buf = this.staticFog;
    if (buf === null) return;
    // GC: reused buffer (drawFog's own snapshot stays live — nested call).
    const savedProj = this.copyProjScratch;
    savedProj.set(Draw.projNow());
    const team = Vars.player.team;

    buf.resize(world.width(), world.height());
    buf.begin(BLACK);
    // Java L141: Draw.proj(0, 0, staticFog.getWidth(), staticFog.getHeight()) — pixel space.
    this.setFboProj(buf.w, buf.h);
    // Java L142: Draw.color() — white.
    Draw.color();
    const ww = world.width(), wh = world.height();

    const discovered = fogControl.getDiscovered(team);
    const len = ww * wh;
    if (discovered !== null) {
      for (let i = 0; i < len; i++) {
        if (discovered.get(i)) {
          const x = i % ww, y = Math.trunc(i / ww);
          // Java L154: manually clip with 1 pixel of padding so the borders
          // are never fully revealed.
          if (x > 0 && y > 0 && x < ww - 1 && y < wh - 1) {
            Fill.rect(x + 0.5, y + 0.5, 1, 1);
          }
        }
      }
    }

    buf.end();
    this.restoreProj(savedProj);
  }

  /** arc Draw.proj(x, y, w, h) == Mat.setOrtho (y-UP) — see module header. */
  private setFboProj(w: number, h: number): void {
    const batch = Draw.batch;
    if (batch === null) return;
    batch.flush();
    makeOrtho(batch.projection, 0, 0, w, h, false);
  }

  /** Draw.proj(Core.camera) restore. */
  private restoreProj(saved: Float32Array): void {
    const batch = Draw.batch;
    if (batch === null) return;
    batch.flush();
    batch.projection.set(saved);
  }
}

/** The FogRenderer singleton (Java renderer.fog). */
export const fogRenderer: FogRendererImpl = new FogRendererImpl();
