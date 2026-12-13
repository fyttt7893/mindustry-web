/**
 * bloom.ts — port of arc.graphics.g2d.Bloom.
 *
 * Java reference (v146/v160 shared — unchanged since v104):
 *   arc/arc-core/src/arc/graphics/g2d/Bloom.java (L13-226)
 *   arc/arc-core/src/arc/graphics/gl/GLFrameBuffer.java (begin/end stack L287-346)
 *   arc/arc-core/src/arc/graphics/g2d/Draw.java (blit L40-51)
 *   arc/arc-core/src/arc/graphics/g2d/ScreenQuad.java (fullscreen quad)
 *   assets: mindustry/core/assets/bloomshaders/* (verbatim below; the web
 *   copies live in public/assets/bloomshaders/, kept 1:1 for reference)
 *
 * Mindustry caller (Renderer.java):
 *   L103-105   init:      `if(settings.getBool("bloom", true)) setupBloom()`
 *   L277-299   setupBloom()/toggleBloom() — new Bloom(true) (useBlending)
 *   L391-397   draw():    bloom.resize(graphics w/h); setBloomIntensity(
 *                         getInt("bloomintensity",6)/4f+1f); blurPasses =
 *                         getInt("bloomblur",1); Draw.draw(Layer.bullet-0.02f,
 *                         bloom::capture); Draw.draw(Layer.effect+0.02f,
 *                         bloom::render)
 *
 * Pipeline (Bloom.java render() L128-168): full-res capture buffer →
 * threshold cut (alpha variant: keep texel iff r+g+b > 1.5, else 0) →
 * ping-pong ¼-res gaussian blur (5-tap linear-sampling weights .227/.316/.07)
 * × blurPasses → composite `original*(1-bloom) + bloom` alpha-blended onto
 * the screen (srcAlpha/oneMinusSrcAlpha). `Bloom(true)` selects the alpha_*
 * shader variants, which write `alpha = max-channel` so the composite is
 * background-neutral for ordinary sprite content.
 *
 * Sizing 1:1: capture buffer = graphics logical px; ping-pongs = ⌊w/4⌋×⌊h/4⌋
 * (Java int division, FrameBuffer.resize clamps to ≥2 — FrameBuffer.java
 * L100-127). FBO textures LINEAR + CLAMP_TO_EDGE (GLFrameBuffer's
 * createTexture, FrameBuffer.java L143-148). The composite quad is
 * clip-space (ScreenQuad) so the logical-res buffer stretches over the
 * physical backbuffer exactly like desktop Mindustry (HdpiMode.logical —
 * W22-R5 audit).
 *
 * GLSL notes: sources are verbatim ES-1.00-style; the port prepends
 * `precision highp float;` to fragment sources (desktop Java preprocesses
 * lowp/mediump/highp away — arc Shader.preprocess, Shader.java L134-172 —
 * so highp IS the desktop semantics; WebGL2 accepts ES 1.00 shaders).
 */
import { Draw } from '@/game/arc/graphics/batch';
import type { GL } from '@/game/arc/graphics/gl';
import { Core } from '@/game/core';

// ─── shader sources (verbatim from bloomshaders/, + precision line) ───────

/** bloomshaders/screenspace.vert (verbatim). */
const SCREENSPACE_VERT = `precision highp float;
attribute vec4 a_position;
attribute vec2 a_texCoord0;
varying vec2 v_texCoords;

void main(){
  v_texCoords = a_texCoord0;
  gl_Position = a_position;
}`;

/** bloomshaders/blurspace.vert (verbatim). */
const BLURSPACE_VERT = `precision highp float;
attribute vec4 a_position;
attribute vec2 a_texCoord0;
uniform vec2 dir;
uniform vec2 size;
varying vec2 v_texCoords0;
varying vec2 v_texCoords1;
varying vec2 v_texCoords2;
varying vec2 v_texCoords3;
varying vec2 v_texCoords4;
const vec2 futher = vec2(3.2307692308, 3.2307692308);
const vec2 closer = vec2(1.3846153846, 1.3846153846);

void main(){
  vec2 sizeAndDir = dir / size;
  vec2 f = futher*sizeAndDir;
  vec2 c = closer*sizeAndDir;

  v_texCoords0 = a_texCoord0 - f;
  v_texCoords1 = a_texCoord0 - c;
  v_texCoords2 = a_texCoord0;
  v_texCoords3 = a_texCoord0 + c;
  v_texCoords4 = a_texCoord0 + f;

  gl_Position = a_position;
}`;

/** bloomshaders/alpha_threshold.frag (verbatim; the threshold uniform is set
 * but unused by this variant — the alpha path hardcodes the 1.5 cut — kept
 * for the 1:1 uniform set, Bloom.java setThreshold L194-198). */
const ALPHA_THRESHOLD_FRAG = `precision highp float;
uniform lowp sampler2D u_texture0;
uniform lowp vec2 threshold;
varying vec2 v_texCoords;

void main(){
  vec4 color = texture2D(u_texture0, v_texCoords);
  if(color.r + color.g + color.b > 0.5 * 3.0){
    gl_FragColor = color;
  }else{
    gl_FragColor = vec4(0.0);
  }
}`;

/** bloomshaders/alpha_gaussian.frag (verbatim). */
const ALPHA_GAUSSIAN_FRAG = `precision highp float;
uniform lowp sampler2D u_texture;
varying vec2 v_texCoords0;
varying vec2 v_texCoords1;
varying vec2 v_texCoords2;
varying vec2 v_texCoords3;
varying vec2 v_texCoords4;
const float center = 0.2270270270;
const float close = 0.3162162162;
const float far = 0.0702702703;

void main(){
  gl_FragColor = far * texture2D(u_texture, v_texCoords0)
        + close * texture2D(u_texture, v_texCoords1)
        + center * texture2D(u_texture, v_texCoords2)
        + close * texture2D(u_texture, v_texCoords3)
        + far * texture2D(u_texture, v_texCoords4);
}`;

/** bloomshaders/alpha_bloom.frag (verbatim). */
const ALPHA_BLOOM_FRAG = `precision highp float;
uniform lowp sampler2D u_texture0;
uniform lowp sampler2D u_texture1;
uniform lowp float BloomIntensity;
uniform lowp float OriginalIntensity;
varying vec2 v_texCoords;

void main(){
  vec4 original = texture2D(u_texture0, v_texCoords) * OriginalIntensity;
  vec4 bloom = texture2D(u_texture1, v_texCoords) * BloomIntensity;
  original = original *  (vec4(1.0) - bloom);
  vec4 combined =  original + bloom;
  float mx = min(max(combined.r, max(combined.g, combined.b)), 1.0);
  gl_FragColor = vec4(combined.rgb / max(mx, 0.0001), mx);
}`;

// ─── fullscreen quad program (arc ScreenQuad: clip-space, uv bottom-left) ──

/**
 * One bloom shader program + its quad VAO (a_position vec4 + a_texCoord0
 * vec2, TRIANGLE_STRIP — the port's established ScreenQuad equivalent, same
 * coverage as arc's TRIANGLE_FAN quad, ScreenQuad.java L12-16).
 */
class BloomProgram {
  readonly prog: WebGLProgram;
  readonly vao: WebGLVertexArrayObject;

  constructor(private readonly gl: GL, vertSrc: string, fragSrc: string) {
    this.prog = gl.createProgram(vertSrc, fragSrc);
    const raw = gl.raw;
    const aPos = raw.getAttribLocation(this.prog, 'a_position');
    const aUV = raw.getAttribLocation(this.prog, 'a_texCoord0');
    // arc Shader.fetchAttributes — a broken attribute set means the shader
    // is unusable; mirrors Java's compile failure (setupBloom catch).
    if (aPos < 0 || aUV < 0) {
      throw new Error('Bloom shader: missing a_position/a_texCoord0 attributes');
    }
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
    this.vao = vao;
  }

  /** Draw.blit quad render (Draw.java L40-45: bind, apply, render). */
  draw(): void {
    const raw = this.gl.raw;
    raw.useProgram(this.prog);
    raw.bindVertexArray(this.vao);
    raw.drawArrays(raw.TRIANGLE_STRIP, 0, 4);
    raw.bindVertexArray(null);
  }

  loc(name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocationCached(this.prog, name);
  }

  dispose(): void {
    this.gl.deleteProgram(this.prog);
    this.gl.raw.deleteVertexArray(this.vao);
  }
}

// ─── frame buffer (arc FrameBuffer subset) ───────────────────────────────────

/**
 * RGBA8 framebuffer with LINEAR/CLAMP texture — arc FrameBuffer for
 * format=rgba8888, hasDepth=false (GLFrameBuffer.build L95-243 +
 * FrameBuffer.createTexture L143-148: linear + clampToEdge).
 *
 * begin()/end() mirror GLFrameBuffer L304-346: Draw.flush() at both, a
 * one-deep last-bound stack, viewport saved on begin and restored on end.
 * Sizing: FrameBuffer.resize clamps to ≥2 (FrameBuffer.java L100-127).
 */
class BloomFbo {
  private fb: WebGLFramebuffer | null = null;
  tex: WebGLTexture | null = null;
  private w = 0;
  private h = 0;
  private lastFb: WebGLFramebuffer | null = null;
  private lastViewport: [number, number, number, number] = [0, 0, 0, 0];

  constructor(private readonly gl: GL) {}

  get width(): number {
    return this.w;
  }

  get height(): number {
    return this.h;
  }

  /** Build/resize to (w,h) (clamped ≥ 2 like FrameBuffer.resize). */
  resize(w: number, h: number): void {
    w = Math.max(w, 2);
    h = Math.max(h, 2);
    if (this.fb !== null && this.w === w && this.h === h) return;
    this.dispose();
    const raw = this.gl.raw;
    this.tex = raw.createTexture();
    raw.bindTexture(raw.TEXTURE_2D, this.tex);
    raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, w, h, 0, raw.RGBA, raw.UNSIGNED_BYTE, null);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MIN_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_MAG_FILTER, raw.LINEAR);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_S, raw.CLAMP_TO_EDGE);
    raw.texParameteri(raw.TEXTURE_2D, raw.TEXTURE_WRAP_T, raw.CLAMP_TO_EDGE);
    this.fb = this.gl.createFramebuffer();
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.framebufferTexture2D(raw.FRAMEBUFFER, raw.COLOR_ATTACHMENT0, raw.TEXTURE_2D, this.tex, 0);
    raw.bindFramebuffer(raw.FRAMEBUFFER, null);
    if (!this.gl.checkFramebufferStatus()) {
      throw new Error(`Bloom framebuffer incomplete (${w}x${h})`);
    }
    this.w = w;
    this.h = h;
  }

  /** GLFrameBuffer.begin() (L304-309): flush, save last binding, bind, viewport. */
  begin(): void {
    Draw.flush();
    const raw = this.gl.raw;
    this.lastFb = raw.getParameter(raw.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const vp = raw.getParameter(raw.VIEWPORT) as Int32Array | number[];
    this.lastViewport = [vp[0], vp[1], vp[2], vp[3]];
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.fb);
    raw.viewport(0, 0, this.w, this.h);
  }

  /** GLFrameBuffer.end() (L327-346): flush, rebind last buffer + its viewport. */
  end(): void {
    Draw.flush();
    const raw = this.gl.raw;
    raw.bindFramebuffer(raw.FRAMEBUFFER, this.lastFb);
    const [x, y, w, h] = this.lastViewport;
    raw.viewport(x, y, w, h);
    this.lastFb = null;
  }

  dispose(): void {
    const raw = this.gl.raw;
    if (this.fb !== null) raw.deleteFramebuffer(this.fb);
    if (this.tex !== null) raw.deleteTexture(this.tex);
    this.fb = null;
    this.tex = null;
    this.w = 0;
    this.h = 0;
    this.lastFb = null;
  }
}

// ─── Bloom (Bloom.java 1:1) ─────────────────────────────────────────────────

/** Port of arc.graphics.g2d.Bloom. */
export class Bloom {
  /** Bloom.java L14: blur passes (Renderer.draw sets it per frame from
   * "bloomblur" — registered default 2, Renderer fallback 1). */
  blurPasses = 1;
  /** Bloom.java L15: alpha compositing on (`new Bloom(true)`). */
  blending = false;

  private thresholdShader!: BloomProgram;
  private bloomShader!: BloomProgram;
  private blurShader!: BloomProgram;
  private buffer!: BloomFbo;
  private pingPong1!: BloomFbo;
  private pingPong2!: BloomFbo;

  private bloomIntensity = 0;
  private originalIntensity = 0;
  private threshold = 0;
  private capturing = false;
  /** Bloom.java L22: capture clear color — never set by Mindustry (0,0,0,0). */
  private r = 0;
  private g = 0;
  private b = 0;
  private a = 0;

  /** Java Bloom(useBlending) — init(w/4, h/4, false, useBlending) (L40-42). */
  constructor(private readonly gl: GL, useBlending: boolean) {
    this.blending = useBlending;
    this.init(
      Math.floor(graphicsWidth() / 4),
      Math.floor(graphicsHeight() / 4),
      useBlending,
    );
  }

  /** Bloom.java init (L68-91) — width/height = the ping-pong (quarter) size. */
  private init(width: number, height: number, _useBlending: boolean): void {
    this.buffer = new BloomFbo(this.gl);
    this.pingPong1 = new BloomFbo(this.gl);
    this.pingPong2 = new BloomFbo(this.gl);
    this.buffer.resize(graphicsWidth(), graphicsHeight());
    this.pingPong1.resize(width, height);
    this.pingPong2.resize(width, height);

    this.thresholdShader = new BloomProgram(this.gl, SCREENSPACE_VERT, ALPHA_THRESHOLD_FRAG);
    this.bloomShader = new BloomProgram(this.gl, SCREENSPACE_VERT, ALPHA_BLOOM_FRAG);
    this.blurShader = new BloomProgram(this.gl, BLURSPACE_VERT, ALPHA_GAUSSIAN_FRAG);

    this.setSize(width, height);
    this.setBloomIntensity(2.5);
    this.setOriginalIntensity(1);
    this.setThreshold(0.5);

    // Bloom.java L89-90: bind the blurred texture to sampler unit 1 (the
    // u_texture0 → unit 0 assignment relies on the GL default, kept explicit
    // here for WebGL parity).
    const raw = this.gl.raw;
    raw.useProgram(this.bloomShader.prog);
    const uTex1 = this.bloomShader.loc('u_texture1');
    if (uTex1 !== null) raw.uniform1i(uTex1, 1);
    const uTex0 = this.bloomShader.loc('u_texture0');
    if (uTex0 !== null) raw.uniform1i(uTex0, 0);
  }

  /** Bloom.java resize(w,h) → resize(w,h,4) (L53-66). */
  resize(width: number, height: number): void {
    const scaling = 4;
    const changed =
      this.pingPong1.width !== Math.floor(width / scaling) ||
      this.pingPong1.height !== Math.floor(height / scaling);
    if (changed) {
      this.pingPong1.resize(Math.floor(width / scaling), Math.floor(height / scaling));
      this.pingPong2.resize(Math.floor(width / scaling), Math.floor(height / scaling));
      this.buffer.resize(width, height);
      this.setSize(Math.floor(width / scaling), Math.floor(height / scaling));
    }
  }

  /** Bloom.java capture (L101-109): begin the buffer + clear. */
  capture(): void {
    if (!this.capturing) {
      this.capturing = true;
      this.buffer.begin();
      const raw = this.gl.raw;
      raw.clearColor(this.r, this.g, this.b, this.a);
      raw.clear(raw.COLOR_BUFFER_BIT | raw.DEPTH_BUFFER_BIT);
    }
  }

  /** Whether capture() started and render() has not ended it yet. */
  get isCapturing(): boolean {
    return this.capturing;
  }

  /**
   * Port-only safety (renderer.ts R9-7 finally net): if a pass between
   * capture and render threw, end the buffer so the net flush + UI pass
   * land on the screen instead of the stale capture FBO. Java has no
   * equivalent (its batch simply wedges on exception; the port's net is
   * deliberately stricter).
   */
  captureAbort(): void {
    if (this.capturing) {
      this.capturing = false;
      this.buffer.end();
    }
  }

  /**
   * Bloom.java render (L128-168): threshold → blur ping-pong → composite.
   * Pairs with capture() in the same frame.
   */
  render(): void {
    if (this.capturing) {
      this.capturing = false;
      this.buffer.end();
    }
    const raw = this.gl.raw;

    raw.disable(raw.BLEND);
    raw.disable(raw.DEPTH_TEST);
    raw.depthMask(false);

    // cut bright areas of the picture and blit to the smaller fbo (L140-142)
    this.pingPong1.begin();
    this.blit(this.buffer, this.thresholdShader);
    this.pingPong1.end();

    // blur (L145-159)
    for (let i = 0; i < this.blurPasses; i++) {
      // horizontal
      this.pingPong2.begin();
      this.useBlurShader(1, 0);
      this.blit(this.pingPong1, this.blurShader);
      this.pingPong2.end();

      // vertical
      this.pingPong1.begin();
      this.useBlurShader(0, 1);
      this.blit(this.pingPong2, this.blurShader);
      this.pingPong1.end();
    }

    if (this.blending) {
      raw.enable(raw.BLEND);
      raw.blendFunc(raw.SRC_ALPHA, raw.ONE_MINUS_SRC_ALPHA);
    }

    // blurred texture → unit 1 (L166), composite buffer → screen (L167)
    this.gl.activeTexture(1);
    raw.bindTexture(raw.TEXTURE_2D, this.pingPong1.tex);
    this.blit(this.buffer, this.bloomShader);
  }

  /** Bloom.java setBloomIntensity (L174-178). */
  setBloomIntensity(intensity: number): void {
    this.bloomIntensity = intensity;
    const raw = this.gl.raw;
    raw.useProgram(this.bloomShader.prog);
    const loc = this.bloomShader.loc('BloomIntensity');
    if (loc !== null) raw.uniform1f(loc, intensity);
  }

  /** Bloom.java setOriginalIntensity (L184-188). */
  setOriginalIntensity(intensity: number): void {
    this.originalIntensity = intensity;
    const raw = this.gl.raw;
    raw.useProgram(this.bloomShader.prog);
    const loc = this.bloomShader.loc('OriginalIntensity');
    if (loc !== null) raw.uniform1f(loc, intensity);
  }

  /** Bloom.java setThreshold (L194-198) — (threshold, 1/(1-threshold)). */
  setThreshold(threshold: number): void {
    this.threshold = threshold;
    const raw = this.gl.raw;
    raw.useProgram(this.thresholdShader.prog);
    const loc = this.thresholdShader.loc('threshold');
    if (loc !== null) raw.uniform2f(loc, threshold, 1 / (1 - threshold));
  }

  /** Bloom.java setSize (L200-203) — blur texel size uniform. */
  private setSize(width: number, height: number): void {
    const raw = this.gl.raw;
    raw.useProgram(this.blurShader.prog);
    const loc = this.blurShader.loc('size');
    if (loc !== null) raw.uniform2f(loc, width, height);
  }

  /** Bloom.java L149/L156: dir uniform for one blur blit. */
  private useBlurShader(dirX: number, dirY: number): void {
    const raw = this.gl.raw;
    raw.useProgram(this.blurShader.prog);
    const loc = this.blurShader.loc('dir');
    if (loc !== null) raw.uniform2f(loc, dirX, dirY);
  }

  /**
   * Draw.blit (Draw.java L40-45): source texture → unit 0, program bind,
   * fullscreen quad — into whatever framebuffer is currently bound.
   */
  private blit(source: BloomFbo, prog: BloomProgram): void {
    const raw = this.gl.raw;
    this.gl.activeTexture(0);
    raw.bindTexture(raw.TEXTURE_2D, source.tex);
    prog.draw();
  }

  /** Bloom.java dispose (L211-221). */
  dispose(): void {
    this.buffer.dispose();
    this.pingPong1.dispose();
    this.pingPong2.dispose();
    this.thresholdShader.dispose();
    this.bloomShader.dispose();
    this.blurShader.dispose();
  }
}

/** Core.graphics logical CSS px — Java graphics.getWidth() under
 * HdpiMode.logical (W22-R5 audit). */
function graphicsWidth(): number {
  return Core.graphics !== null ? Core.graphics.width : 0;
}

function graphicsHeight(): number {
  return Core.graphics !== null ? Core.graphics.height : 0;
}
