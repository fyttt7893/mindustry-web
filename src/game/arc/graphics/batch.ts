/**
 * batch.ts — port of arc.graphics.g2d {Batch, SpriteBatch, Draw, Fill, Lines, ScissorStack}
 * (arc v159.7 @ c9686eb5, sources: arc/arc-core/src/arc/graphics/g2d/*.java)
 *
 * ─── Vertex format ────────────────────────────────────────────────────────────
 * Single interleaved buffer, stride 24 bytes / 6 float slots per vertex:
 *   [0..8)   position.xy  float32 x2          → a_position  (vec2 float)
 *   [8..16)  uv.xy        float32 x2          → a_texcoord0 (vec2 float)
 *   [16..20) color        uint32 (r,g,b,a LE) → a_color     (vec4, UNSIGNED_BYTE normalized)
 *   [20..24) pad          uint32 (unused)
 * Quad vertex order (exact arc SpriteBatch.constructVertices port):
 *   v1=(x,y)      uv=(u, v2r)      v2=(x,y+h)   uv=(u, vr)
 *   v3=(x+w,y+h)  uv=(u2r, vr)     v4=(x+w,y)   uv=(u2r, v2r)
 * Indices per quad: (0,1,2),(2,3,0); fixed capacity of `maxSprites` (4096) quads.
 *
 * ─── Packed colors ────────────────────────────────────────────────────────────
 * arc stores colors as float-with-int-bits (Color.toFloatBits). Our port stores
 * the SAME ABGR uint32 layout as a plain JS number: (a<<24)|(b<<16)|(g<<8)|r.
 * getPackedColor()/setPackedColor()/Fill.quadC/Draw.quad colors use this format.
 * (No 0xfeffffff bit-hack / 254 alpha correction — uint32 needs none.)
 *
 * ─── Mix color ────────────────────────────────────────────────────────────────
 * arc sends a per-vertex mix color. Per the sibling shader contract
 * (src/game/arc/graphics/shaders.ts) our SpriteShader carries the mix color as a
 * *uniform* named `u_color` (vec4 rgba 0..1; Mindustry default.frag semantics:
 * final = v_color * mix(tex, vec4(u_color.rgb, tex.a), u_color.a)). Because it
 * is a uniform, the batch flushes whenever the mix color changes between
 * submissions so buffered quads keep the mix they were drawn with.
 *
 * ─── Coordinate system ────────────────────────────────────────────────────────
 * The vertex math is an exact port and is axis-agnostic; orientation is decided
 * by the projection matrix. This port's cameras use y-down ortho (see camera.ts
 * setToOrtho(yDown=true) and Draw.proj below), matching region.ts UVs (which
 * assume UNPACK_FLIP_Y_WEBGL uploads; the batch constructor enables that global
 * flag) and browser-native top-left coordinates.
 *
 * ─── Sibling contracts (structural types) ─────────────────────────────────────
 * `GLWrapper` mirrors src/game/arc/graphics/gl.ts (`class GL`), `SpriteShaderLike`
 * mirrors src/game/arc/graphics/shaders.ts (`class SpriteShader`). The real
 * classes satisfy these interfaces structurally.
 */
import { Color } from './color';
import { TextureRegion } from './region';
import { Texture } from './texture';
import { Mathf, Vec2, Rect } from '../util/math';
import { Core } from '../../core';

// ─────────────────────────────────────────────────────────────────────────────
// Sibling module contracts
// ─────────────────────────────────────────────────────────────────────────────

/** Structural contract of src/game/arc/graphics/gl.ts `class GL`. */
export interface GLWrapper {
  readonly raw: WebGL2RenderingContext;
  enable(cap: number): void;
  disable(cap: number): void;
  blendFunc(sf: number, df: number): void;
  viewport(x: number, y: number, w: number, h: number): void;
  scissor(x: number, y: number, w: number, h: number): void;
  getError(): string;
}

/** Structural contract of src/game/arc/graphics/shaders.ts `class SpriteShader`. */
export interface SpriteShaderLike {
  readonly program: WebGLProgram | null;
  /** mix color the shader uploads as u_color (present on SpriteShader) */
  readonly mixColor?: Color;
  /** called at flush after u_projTrans/u_texture/mix uniforms are set */
  apply(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Packed color helpers (uint32 ABGR — arc Color.toFloatBits equivalent)
// ─────────────────────────────────────────────────────────────────────────────

/** arc Color.toFloatBits(r,g,b,a) → uint32 ABGR (no clamping, faithful). */
export function packColor(r: number, g: number, b: number, a: number): number {
  return (((255 * a) << 24) | ((255 * b) << 16) | ((255 * g) << 8) | (255 * r)) >>> 0;
}

/** Pack a Color object (incl. alpha). */
export function colorPackedOf(c: Color): number {
  return packColor(c.r, c.g, c.b, c.a);
}

/** Red channel byte of a packed ABGR color. */
export function packedR(p: number): number { return p & 0xff; }
/** Green channel byte of a packed ABGR color. */
export function packedG(p: number): number { return (p >>> 8) & 0xff; }
/** Blue channel byte of a packed ABGR color. */
export function packedB(p: number): number { return (p >>> 16) & 0xff; }
/** Alpha channel byte of a packed ABGR color. */
export function packedA(p: number): number { return (p >>> 24) & 0xff; }

/** Convert 0xRRGGBBAA int (arc Draw.color(int) / Color.rgba8888) to packed ABGR. */
export function rgba8888ToPacked(v: number): number {
  const r = (v >>> 24) & 0xff, g = (v >>> 16) & 0xff, b = (v >>> 8) & 0xff, a = v & 0xff;
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

const WHITE_PACKED = 0xffffffff;
const PI2 = Math.PI * 2;

/**
 * Writes a 4x4 column-major orthographic projection into `out`.
 * yDown=true → (x,y) top-left, y grows downward (this port's convention);
 * yDown=false → arc Mat.setOrtho semantics ((x,y) bottom-left, y-up).
 */
export function makeOrtho(out: Float32Array, x: number, y: number, w: number, h: number, yDown: boolean): Float32Array {
  const right = x + w, top = y + h;
  const xr = 2 / (right - x);
  const yr = 2 / (top - y);
  const tx = -(right + x) / (right - x);
  const ty = -(top + y) / (top - y);
  out.fill(0);
  out[0] = xr;
  out[5] = yDown ? -yr : yr;
  out[10] = 1;
  out[12] = tx;
  out[13] = yDown ? -ty : ty;
  out[15] = 1;
  return out;
}

/** Decomposed transform snapshot (translation / scale / rotation). */
export interface BatchTransform { cx: number; cy: number; sx: number; sy: number; rot: number; }

/** arc Angles.trnsx / trnsy (degrees). */
function trnsx(angle: number, len: number): number { return len * Mathf.cosDeg(angle); }
function trnsy(angle: number, len: number): number { return len * Mathf.sinDeg(angle); }

/** arc Vec2.setLength. */
function setLength(v: Vec2, len: number): void {
  const l = v.len();
  if (l > 0) v.scl(len / l);
}

// ─────────────────────────────────────────────────────────────────────────────
// SpriteBatch — port of arc.graphics.g2d.Batch + SpriteBatch (no sort mode;
// z() is a tracked no-op like arc's base Batch)
// ─────────────────────────────────────────────────────────────────────────────

const VERT_STRIDE = 24; // bytes per vertex
const FLOATS_PER_VERTEX = 6;

export class SpriteBatch {
  /** Max quads buffered before an automatic flush (fixed, like arc's ctor size). */
  maxSprites = 4096;
  /** Counts up for every draw call. Only ever reset by the user. */
  static totalDrawCalls = 0;

  readonly gl: GLWrapper;
  readonly shader: SpriteShaderLike;
  /** Current projection (4x4 column-major). Mutate via setProjection() (flushes). */
  projection = new Float32Array(16);

  private vertexData!: ArrayBuffer;
  private vertsF!: Float32Array;
  private vertsU!: Uint32Array;
  private vertsU8!: Uint8Array;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;

  private quadCount = 0;
  private lastTexture: Texture | null = null;
  private drawing = false;

  private colorPacked = WHITE_PACKED;
  private mixColorPacked = 0;
  /** mix color the currently buffered quads were submitted with (uniform state). */
  private bufferMix = 0;

  private blending = true;
  private blendSrc = 0x0302;        // SRC_ALPHA
  private blendDst = 0x0303;        // ONE_MINUS_SRC_ALPHA
  private blendSrcAlpha = 0x0001;   // ONE
  private blendDstAlpha = 0x0303;   // ONE_MINUS_SRC_ALPHA

  private lastZ = 0;

  /** current affine [m00, m01, m02, m10, m11, m12]; world = M * local */
  private transform = new Float32Array([1, 0, 0, 0, 1, 0]);
  private transformStack: Float32Array[] = [];
  private transformDepth = 0;
  private transformIsIdentity = true;

  private retColor = new Color(); // reused (arc Draw.retColor semantics)

  private aPos = -1;
  private aUV = -1;
  private aColor = -1;
  private uProj: WebGLUniformLocation | null = null;
  private uTexture: WebGLUniformLocation | null = null;
  private uMix: WebGLUniformLocation | null = null;

  constructor(gl: GLWrapper, shader: SpriteShaderLike) {
    this.gl = gl;
    this.shader = shader;
    // Global flag so Texture.fromImage uploads flip rows: region.ts UVs are
    // computed for flipped (GL-style, v=0 at image bottom) uploads.
    gl.raw.pixelStorei(gl.raw.UNPACK_FLIP_Y_WEBGL, true);
    // Neutral 1x1 y-down ortho until a camera sets the real projection.
    makeOrtho(this.projection, 0, 0, 1, 1, true);
    this.cacheLocations();
    this.setupMesh();
  }

  private cacheLocations(): void {
    const raw = this.gl.raw;
    const prog = this.shader.program;
    if (!prog) return;
    const attr = (names: string[]): number => {
      for (const n of names) { const l = raw.getAttribLocation(prog, n); if (l >= 0) return l; }
      return -1;
    };
    this.aPos = attr(['a_position', 'a_Position']);
    this.aUV = attr(['a_texcoord0', 'a_texCoord0', 'a_texCoord']);
    this.aColor = attr(['a_color', 'a_Color']);
    const uni = (names: string[]): WebGLUniformLocation | null => {
      for (const n of names) { const l = raw.getUniformLocation(prog, n); if (l) return l; }
      return null;
    };
    this.uProj = uni(['u_projTrans', 'u_proj']);
    this.uTexture = uni(['u_texture', 'u_sampler']);
    // SpriteShader (shaders.ts) carries the mix color as `u_color`; probe the
    // alternate names for custom shaders built against the older contract.
    this.uMix = uni(['u_color', 'u_mix_color', 'u_mixColor', 'u_mixcol']);
    if (this.aPos < 0) throw new Error('SpriteBatch: shader has no a_position attribute');
  }

  private setupMesh(): void {
    const raw = this.gl.raw;
    const bytes = this.maxSprites * 4 * VERT_STRIDE;
    this.vertexData = new ArrayBuffer(bytes);
    this.vertsF = new Float32Array(this.vertexData);
    this.vertsU = new Uint32Array(this.vertexData);
    this.vertsU8 = new Uint8Array(this.vertexData);

    const indices = new Uint16Array(this.maxSprites * 6);
    for (let i = 0, j = 0; i < indices.length; i += 6, j += 4) {
      indices[i] = j;
      indices[i + 1] = j + 1;
      indices[i + 2] = j + 2;
      indices[i + 3] = j + 2;
      indices[i + 4] = j + 3;
      indices[i + 5] = j;
    }

    this.vao = raw.createVertexArray();
    raw.bindVertexArray(this.vao);
    this.vbo = raw.createBuffer();
    raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
    raw.bufferData(raw.ARRAY_BUFFER, bytes, raw.DYNAMIC_DRAW);
    if (this.aPos >= 0) {
      raw.enableVertexAttribArray(this.aPos);
      raw.vertexAttribPointer(this.aPos, 2, raw.FLOAT, false, VERT_STRIDE, 0);
    }
    if (this.aUV >= 0) {
      raw.enableVertexAttribArray(this.aUV);
      raw.vertexAttribPointer(this.aUV, 2, raw.FLOAT, false, VERT_STRIDE, 8);
    }
    if (this.aColor >= 0) {
      raw.enableVertexAttribArray(this.aColor);
      raw.vertexAttribPointer(this.aColor, 4, raw.UNSIGNED_BYTE, true, VERT_STRIDE, 16);
    }
    this.ibo = raw.createBuffer();
    raw.bindBuffer(raw.ELEMENT_ARRAY_BUFFER, this.ibo);
    raw.bufferData(raw.ELEMENT_ARRAY_BUFFER, indices, raw.STATIC_DRAW);
    raw.bindVertexArray(null);
  }

  dispose(): void {
    const raw = this.gl.raw;
    if (this.vao) raw.deleteVertexArray(this.vao);
    if (this.vbo) raw.deleteBuffer(this.vbo);
    if (this.ibo) raw.deleteBuffer(this.ibo);
    this.vao = this.vbo = this.ibo = null;
    this.quadCount = 0;
  }

  // ── projection ─────────────────────────────────────────────────────────────

  /** Sets the projection matrix. Flushes first (arc Batch.setProjection). */
  setProjection(mat: Float32Array): void {
    this.flush();
    this.projection.set(mat);
  }

  // ── color state ────────────────────────────────────────────────────────────

  getPackedColor(): number { return this.colorPacked; }
  setPackedColor(packed: number): void { this.colorPacked = packed >>> 0; }

  getPackedMixColor(): number { return this.mixColorPacked; }
  setPackedMixColor(packed: number): void { this.mixColorPacked = packed >>> 0; }

  setColor(color: Color): void {
    this.colorPacked = packColor(color.r, color.g, color.b, color.a);
  }

  setColorf(r: number, g: number, b: number, a = 1): void {
    this.colorPacked = packColor(r, g, b, a);
  }

  /** Returns a REUSED Color instance (arc semantics — copy it if you keep it). */
  getColor(): Color {
    const p = this.colorPacked;
    this.retColor.r = (p & 0xff) / 255;
    this.retColor.g = ((p >>> 8) & 0xff) / 255;
    this.retColor.b = ((p >>> 16) & 0xff) / 255;
    this.retColor.a = ((p >>> 24) & 0xff) / 255;
    return this.retColor;
  }

  /** Sets the shader mix color (arc setPackedMixColor, via uniform). null → clear. */
  setMixCol(color: Color | null, alpha: number): void {
    this.mixColorPacked = color === null ? 0 : packColor(color.r, color.g, color.b, Mathf.clamp(alpha, 0, 1));
  }

  setAlpha(a: number): void {
    const alpha = (Mathf.clamp(a, 0, 1) * 255) | 0;
    this.colorPacked = ((this.colorPacked & 0x00ffffff) | (alpha << 24)) >>> 0;
  }

  getAlpha(): number { return ((this.colorPacked >>> 24) & 0xff) / 255; }

  // ── transform stack (applied at vertex construction time) ──────────────────

  pushTransform(): void {
    let s = this.transformStack[this.transformDepth];
    if (!s) { s = new Float32Array(6); this.transformStack[this.transformDepth] = s; }
    s.set(this.transform);
    this.transformDepth++;
  }

  popTransform(): void {
    if (this.transformDepth === 0) return;
    this.transformDepth--;
    this.transform.set(this.transformStack[this.transformDepth]);
    this.checkTransformIdentity();
  }

  /** Post-multiplies a translation (arc Mat.translate semantics). */
  translate(x: number, y: number): void {
    const t = this.transform;
    t[2] += t[0] * x + t[1] * y;
    t[5] += t[3] * x + t[4] * y;
    this.checkTransformIdentity();
  }

  /** Post-multiplies a CCW rotation in degrees (arc Mat.setToRotation; appears
   *  clockwise on screen in a y-down projection). */
  rotate(deg: number): void {
    const t = this.transform;
    const cos = Mathf.cosDeg(deg), sin = Mathf.sinDeg(deg);
    const m00 = t[0], m01 = t[1], m10 = t[3], m11 = t[4];
    t[0] = m00 * cos + m01 * sin;
    t[3] = m10 * cos + m11 * sin;
    t[1] = m01 * cos - m00 * sin;
    t[4] = m11 * cos - m10 * sin;
    this.checkTransformIdentity();
  }

  /** Post-multiplies a scale (arc Mat.scale semantics). */
  scale(x: number, y: number): void {
    const t = this.transform;
    t[0] *= x; t[3] *= x;
    t[1] *= y; t[4] *= y;
    this.checkTransformIdentity();
  }

  /** Current affine [m00, m01, m02, m10, m11, m12] (do not mutate while drawing). */
  getTransform(): Float32Array { return this.transform; }

  /** Rough TRS decomposition of the current transform (lossy if sheared). */
  decomposeTransform(out: BatchTransform): BatchTransform {
    const t = this.transform;
    out.sx = Mathf.len(t[0], t[3]);
    out.sy = Mathf.len(t[1], t[4]);
    out.rot = Mathf.clampAngle(Math.atan2(t[3], t[0]) * Mathf.degRad);
    out.cx = t[2];
    out.cy = t[5];
    return out;
  }

  private checkTransformIdentity(): void {
    const t = this.transform;
    this.transformIsIdentity = t[0] === 1 && t[1] === 0 && t[2] === 0 && t[3] === 0 && t[4] === 1 && t[5] === 0;
  }

  // ── flush control ──────────────────────────────────────────────────────────

  isDrawing(): boolean { return this.drawing; }

  begin(): void {
    if (this.drawing) throw new Error('SpriteBatch.begin: already drawing');
    this.drawing = true;
  }

  end(): void {
    if (!this.drawing) throw new Error('SpriteBatch.end: not drawing');
    this.drawing = false;
    this.flush();
  }

  /** Discards any pending sprites (arc Batch.discard). */
  discard(): void { this.quadCount = 0; }

  /** Number of vertices currently buffered (test hook). */
  vertexCount(): number { return this.quadCount * 4; }

  /** Tracked no-op layer hint (arc Batch.z) — sorting is the caller's job. */
  z(z: number): void { this.lastZ = z; }
  getZ(): number { return this.lastZ; }

  // ── blending ───────────────────────────────────────────────────────────────

  /** Enables normal alpha blending (arc Blending.normal); flushes on change. */
  blend(): void {
    if (!this.blending || this.blendSrc !== 0x0302 || this.blendDst !== 0x0303
      || this.blendSrcAlpha !== 0x0001 || this.blendDstAlpha !== 0x0303) this.flush();
    this.blending = true;
    this.blendSrc = 0x0302; this.blendDst = 0x0303;      // SRC_ALPHA, ONE_MINUS_SRC_ALPHA
    this.blendSrcAlpha = 0x0001; this.blendDstAlpha = 0x0303; // ONE, ONE_MINUS_SRC_ALPHA
  }

  /** Disables blending; flushes on change (arc Blending.disabled). */
  disableBlend(): void {
    if (this.blending) this.flush();
    this.blending = false;
  }

  /** Raw blend mode control with GL enums; flushes on change (arc setBlending). */
  setBlendFunc(src: number, dst: number, srcAlpha = src, dstAlpha = dst): void {
    if (this.blendSrc !== src || this.blendDst !== dst || this.blendSrcAlpha !== srcAlpha || this.blendDstAlpha !== dstAlpha) {
      this.flush();
      this.blendSrc = src; this.blendDst = dst;
      this.blendSrcAlpha = srcAlpha; this.blendDstAlpha = dstAlpha;
    }
    this.blending = true;
  }

  // ── submission internals ───────────────────────────────────────────────────

  /** State guard before appending a quad: texture / mix / capacity (arc drawSuper). */
  private prep(tex: Texture): void {
    if (this.quadCount > 0) {
      if (tex !== this.lastTexture || this.mixColorPacked !== this.bufferMix) this.flush();
      else if (this.quadCount >= this.maxSprites) this.flush();
    }
    this.lastTexture = tex;
    this.bufferMix = this.mixColorPacked;
  }

  /**
   * Raw 4-vertex emit: applies the current transform to positions and writes
   * per-vertex uv + packed color. The port of arc's raw float-vertex path.
   * Per-vertex colors get arc's float-bits alpha mask (0xfe) — Java packs
   * colors via Color.toFloatBits (arc Color.java L345-347 intToFloatColor
   * `& 0xfeffffff`) so the a_color attribute's alpha byte is ALWAYS even, and
   * SpriteBatch's vertex shader expands it back with *255/254 (createShader
   * L481). Net effective alpha = (byte & 0xfe)/254 — masked here to match.
   */
  private emit(
    x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number,
    u1: number, v1: number, u2: number, v2: number, u3: number, v3: number, u4: number, v4: number,
    c1: number, c2: number, c3: number, c4: number,
  ): void {
    if (this.quadCount >= this.maxSprites) this.flush();
    const f = this.vertsF, u = this.vertsU;
    // Java: a_color attribute bytes come from masked float bits (see above).
    c1 = (c1 & 0xfeffffff) >>> 0;
    c2 = (c2 & 0xfeffffff) >>> 0;
    c3 = (c3 & 0xfeffffff) >>> 0;
    c4 = (c4 & 0xfeffffff) >>> 0;
    let o = this.quadCount * 4 * FLOATS_PER_VERTEX;
    if (this.transformIsIdentity) {
      f[o] = x1; f[o + 1] = y1; f[o + 2] = u1; f[o + 3] = v1; u[o + 4] = c1;
      o += FLOATS_PER_VERTEX;
      f[o] = x2; f[o + 1] = y2; f[o + 2] = u2; f[o + 3] = v2; u[o + 4] = c2;
      o += FLOATS_PER_VERTEX;
      f[o] = x3; f[o + 1] = y3; f[o + 2] = u3; f[o + 3] = v3; u[o + 4] = c3;
      o += FLOATS_PER_VERTEX;
      f[o] = x4; f[o + 1] = y4; f[o + 2] = u4; f[o + 3] = v4; u[o + 4] = c4;
    } else {
      const t = this.transform;
      const m00 = t[0], m01 = t[1], m02 = t[2], m10 = t[3], m11 = t[4], m12 = t[5];
      let tx = m00 * x1 + m01 * y1 + m02, ty = m10 * x1 + m11 * y1 + m12;
      f[o] = tx; f[o + 1] = ty; f[o + 2] = u1; f[o + 3] = v1; u[o + 4] = c1;
      o += FLOATS_PER_VERTEX;
      tx = m00 * x2 + m01 * y2 + m02; ty = m10 * x2 + m11 * y2 + m12;
      f[o] = tx; f[o + 1] = ty; f[o + 2] = u2; f[o + 3] = v2; u[o + 4] = c2;
      o += FLOATS_PER_VERTEX;
      tx = m00 * x3 + m01 * y3 + m02; ty = m10 * x3 + m11 * y3 + m12;
      f[o] = tx; f[o + 1] = ty; f[o + 2] = u3; f[o + 3] = v3; u[o + 4] = c3;
      o += FLOATS_PER_VERTEX;
      tx = m00 * x4 + m01 * y4 + m02; ty = m10 * x4 + m11 * y4 + m12;
      f[o] = tx; f[o + 1] = ty; f[o + 2] = u4; f[o + 3] = v4; u[o + 4] = c4;
    }
    this.quadCount++;
  }

  /**
   * Exact port of SpriteBatch.draw(region, x, y, originX, originY, w, h, rot):
   * (x, y) is the quad's first corner (top-left in a y-down projection), w/h
   * extend toward +x/+y, rotation is about (originX, originY) relative to (x, y)
   * in the CCW-math direction (clockwise on screen when y points down).
   */
  draw(region: TextureRegion, x: number, y: number, w?: number, h?: number, originX = 0, originY = 0, rotation = 0): void {
    const tex = region.texture;
    if (!tex || !tex.glTexture) return;
    const width = w ?? region.width;
    const height = h ?? region.height;
    this.prep(tex);

    const ru = region.u, rv = region.v, ru2 = region.u2, rv2 = region.v2;
    let x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number;
    if (!Mathf.zero(rotation)) {
      // bottom left and top right corner points relative to origin (arc)
      const worldOriginX = x + originX, worldOriginY = y + originY;
      const fx = -originX, fy = -originY, fx2 = width - originX, fy2 = height - originY;
      const cos = Mathf.cosDeg(rotation), sin = Mathf.sinDeg(rotation);
      x1 = cos * fx - sin * fy + worldOriginX;
      y1 = sin * fx + cos * fy + worldOriginY;
      x2 = cos * fx - sin * fy2 + worldOriginX;
      y2 = sin * fx + cos * fy2 + worldOriginY;
      x3 = cos * fx2 - sin * fy2 + worldOriginX;
      y3 = sin * fx2 + cos * fy2 + worldOriginY;
      x4 = x1 + (x3 - x2);
      y4 = y3 - (y2 - y1);
    } else {
      const fx2 = x + width, fy2 = y + height;
      x1 = x; y1 = y;
      x2 = x; y2 = fy2;
      x3 = fx2; y3 = fy2;
      x4 = fx2; y4 = y;
    }
    const c = this.colorPacked;
    this.emit(x1, y1, x2, y2, x3, y3, x4, y4, ru, rv2, ru, rv, ru2, rv, ru2, rv2, c, c, c, c);
  }

  /** Full-texture quad with explicit UVs and current color (Draw.fbo-style path). */
  drawUV(texture: Texture, x: number, y: number, w: number, h: number, u: number, v: number, u2: number, v2: number): void {
    if (!texture.glTexture) return;
    this.prep(texture);
    const c = this.colorPacked;
    this.emit(x, y, x, y + h, x + w, y + h, x + w, y, u, v2, u, v, u2, v, u2, v2, c, c, c, c);
  }

  /** Fast path: full-texture rect with an explicit packed color, without
   *  disturbing the batch color state (static block caches use this). */
  drawRect(texture: Texture, x: number, y: number, w: number, h: number, colorPacked: number): void {
    if (!texture.glTexture) return;
    this.prep(texture);
    const c = colorPacked >>> 0;
    this.emit(x, y, x, y + h, x + w, y + h, x + w, y, 0, 1, 0, 0, 1, 0, 1, 1, c, c, c, c);
  }

  /**
   * Raw textured quad with per-vertex UVs and packed colors — the port of arc's
   * Draw.vert float-array path. Corners in arc quad order 1..4.
   */
  quadTex(
    texture: Texture,
    x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number,
    u1: number, v1: number, u2: number, v2: number, u3: number, v3: number, u4: number, v4: number,
    c1?: number, c2?: number, c3?: number, c4?: number,
  ): void {
    if (!texture.glTexture) return;
    this.prep(texture);
    const c = this.colorPacked;
    this.emit(x1, y1, x2, y2, x3, y3, x4, y4,
      u1, v1, u2, v2, u3, v3, u4, v4,
      c1 ?? c, c2 ?? c, c3 ?? c, c4 ?? c);
  }

  /**
   * Convenience quad on the white texture with the Fill.quad(region, ...) UV
   * mapping: corner1→(u,v), corner2→(u,v2), corner3→(u2,v2), corner4→(u2,v).
   */
  quad(
    x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number,
    u: number, v: number, u2: number, v2: number,
    c1?: number, c2?: number, c3?: number, c4?: number,
  ): void {
    const region = whiteRegion(this.gl);
    this.quadTex(region.texture!, x1, y1, x2, y2, x3, y3, x4, y4,
      u, v, u, v2, u2, v2, u2, v, c1, c2, c3, c4);
  }

  /** Region quad with Fill.quad(region, x1..y4) UV mapping and per-vertex colors. */
  quadRegion(
    region: TextureRegion,
    x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number,
    c1?: number, c2?: number, c3?: number, c4?: number,
  ): void {
    this.quadTex(region.texture!, x1, y1, x2, y2, x3, y3, x4, y4,
      region.u, region.v, region.u, region.v2, region.u2, region.v2, region.u2, region.v,
      c1, c2, c3, c4);
  }

  // ── flush ──────────────────────────────────────────────────────────────────

  flush(): void {
    if (this.quadCount === 0) return;
    const gl = this.gl, raw = gl.raw;
    const prog = this.shader.program;
    if (!prog) { this.quadCount = 0; return; }

    raw.useProgram(prog);
    // sibling hook (binds program / misc uniforms); batch uniforms are set
    // afterwards so batch state always wins.
    const shaderMix = this.shader.mixColor;
    if (shaderMix) {
      const bm = this.bufferMix;
      // Java: Color.toFloatBits masks the alpha byte with 0xfe (arc Color.java
      // L718 & 0xfeffffff) and the vertex shader multiplies by 255/254
      // (SpriteBatch.createShader L481) → effective mix alpha = (byte & 0xfe)/254,
      // never exceeding 1.0. We keep the raw byte in uint32, so mask here.
      shaderMix.set((bm & 0xff) / 255, ((bm >>> 8) & 0xff) / 255, ((bm >>> 16) & 0xff) / 255, ((bm >>> 24) & 0xfe) / 254);
    }
    this.shader.apply();

    if (this.uProj) raw.uniformMatrix4fv(this.uProj, false, this.projection);
    if (this.uTexture) raw.uniform1i(this.uTexture, 0);
    if (this.uMix) {
      const m = this.bufferMix;
      raw.uniform4f(this.uMix,
        (m & 0xff) / 255, ((m >>> 8) & 0xff) / 255, ((m >>> 16) & 0xff) / 255, ((m >>> 24) & 0xfe) / 254);
    }

    raw.depthMask(false);
    if (this.blending) {
      gl.enable(raw.BLEND);
      raw.blendFuncSeparate(this.blendSrc, this.blendDst, this.blendSrcAlpha, this.blendDstAlpha);
    } else {
      gl.disable(raw.BLEND);
    }

    if (this.lastTexture) this.lastTexture.bind(0);

    raw.bindVertexArray(this.vao);
    // explicit bind: bufferSubData targets the global ARRAY_BUFFER binding
    raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
    // (srcOffset/length are in elements of the view — bytes for Uint8Array)
    raw.bufferSubData(raw.ARRAY_BUFFER, 0, this.vertsU8, 0, this.quadCount * 4 * VERT_STRIDE);
    raw.drawElements(raw.TRIANGLES, this.quadCount * 6, raw.UNSIGNED_SHORT, 0);
    raw.bindVertexArray(null);

    SpriteBatch.totalDrawCalls++;
    this.quadCount = 0;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// White texture resolution (arc Core.atlas.white())
// ─────────────────────────────────────────────────────────────────────────────

let fallbackWhite: TextureRegion | null = null;

/**
 * The 1×1 white region used by Fill/Lines. Prefers the real atlas region
 * ('white' — same texture page as sprites → no extra flushes), and lazily
 * creates a dedicated 1×1 white texture as fallback.
 */
export function whiteRegion(gl?: GLWrapper): TextureRegion {
  const atlas = Core.atlas;
  if (atlas) {
    const r = atlas.opt('white');
    if (r && r.texture) return r;
  }
  if (fallbackWhite) return fallbackWhite;
  if (!gl) throw new Error('whiteRegion: no atlas and no GL to create the white texture');
  const raw = gl.raw;
  const tex = Texture.empty(raw, 1, 1);
  tex.uploadSub(0, 0, 1, 1, new Uint8Array([255, 255, 255, 255]));
  fallbackWhite = new TextureRegion(tex, 0, 0, 1, 1);
  return fallbackWhite;
}

// ─────────────────────────────────────────────────────────────────────────────
// Draw — port of arc.graphics.g2d.Draw
// ─────────────────────────────────────────────────────────────────────────────

const drawRetColor = new Color();
const drawRetMixColor = new Color();
const tmpColor = new Color();
const wrapRegion = new TextureRegion();

function activeBatch(): SpriteBatch {
  const b = Draw.batch;
  if (!b) throw new Error('Draw: no batch set (call Draw.setBatch first)');
  return b;
}

/** Packs r,g,b,a floats with alpha clamped (arc callers clamp alpha). */
function packedRGBA(r: number, g: number, b: number, a: number): number {
  return packColor(r, g, b, Mathf.clamp(a, 0, 1));
}

export const Draw = {
  /** The active batch (arc Core.batch). Set via Draw.setBatch(). */
  batch: null as SpriteBatch | null,

  setBatch(batch: SpriteBatch | null): void {
    if (Draw.batch) Draw.batch.flush();
    Draw.batch = batch;
  },

  /** arc Draw.scl — region draw scale (arc TextureRegion.scl() == scale * Draw.scl). */
  scl: 1,
  /** arc Draw.xscl / yscl. */
  xscl: 1,
  yscl: 1,

  privateActualZ: 0,
  /** arc Draw.zTransformer (Draw.java L18) — null = passthrough. */
  privateZTransformer: null as ((z: number) => number) | null,

  /** Applies a runnable as one unit at a specific z (arc Draw.draw; no sort → runs inline). */
  draw(z: number, run: () => void): void {
    Draw.z(z);
    run();
  },
  /**
   * Applies begin/end runnables around a z value (arc Draw.drawRange):
   *  drawRange(z, begin, end)          range = 0.001
   *  drawRange(z, range, begin, end)   explicit range
   */
  drawRange(z: number, a: number | (() => void), b?: () => void, c?: () => void): void {
    if (typeof a === 'number') {
      Draw.draw(z - a, b ?? (() => {}));
      Draw.draw(z + a, c ?? (() => {}));
    } else {
      Draw.draw(z - 0.001, a);
      Draw.draw(z + 0.001, b ?? (() => {}));
    }
  },

  /**
   * Layer hint (arc Draw.z): z(v) sets it, z() reads it. No-op on this batch;
   * callers sort by it themselves.
   * Arc Draw.z(float) L155-157: `batch.z(zTransformer == null ? actualZ = z :
   * zTransformer.get(actualZ = z))` — actualZ keeps the RAW value (Draw.z()
   * getter returns it), while the batch-visible z is the transformed one.
   */
  z: ((z?: number) => {
    if (z !== undefined) {
      Draw.privateActualZ = z;
      activeBatch().z(Draw.privateZTransformer ? Draw.privateZTransformer(z) : z);
    }
    return Draw.privateActualZ;
  }) as {
    (z: number): void;
    (): number;
  },

  /** arc Draw.zTransform — sets/clears the Draw.z transformer (Draw.java L141-148). */
  zTransform(f: ((z: number) => number) | null): void {
    Draw.privateZTransformer = f;
  },

  getColorAlpha(): number { return activeBatch().getAlpha(); },
  getColorPacked(): number { return activeBatch().getPackedColor(); },
  getMixColorPacked(): number { return activeBatch().getPackedMixColor(); },

  /** Reused instance (arc semantics). */
  getColor(): Color {
    const p = activeBatch().getPackedColor();
    drawRetColor.r = (p & 0xff) / 255;
    drawRetColor.g = ((p >>> 8) & 0xff) / 255;
    drawRetColor.b = ((p >>> 16) & 0xff) / 255;
    drawRetColor.a = ((p >>> 24) & 0xff) / 255;
    return drawRetColor;
  },

  /** Reused instance (arc semantics). */
  getMixColor(): Color {
    const p = activeBatch().getPackedMixColor();
    drawRetMixColor.r = (p & 0xff) / 255;
    drawRetMixColor.g = ((p >>> 8) & 0xff) / 255;
    drawRetMixColor.b = ((p >>> 16) & 0xff) / 255;
    drawRetMixColor.a = ((p >>> 24) & 0xff) / 255;
    return drawRetMixColor;
  },

  /** Shader mix color: mixcol(color, a) or mixcol(null) to clear (arc mixcol). */
  mixcol(color: Color | null, alpha?: number): void {
    activeBatch().setMixCol(color, alpha ?? 0);
  },

  /** Mix color from a packed rgba8888 int, alpha included (arc mixcol(float)). */
  mixcolPacked(color: number): void {
    activeBatch().setPackedMixColor(rgba8888ToPacked(color));
  },

  /** Mix color lerp between two colors (arc mixcol(a, b, prog)). */
  mixcolLerp(a: Color, b: Color, prog: number): void {
    activeBatch().setPackedMixColor(colorPackedOf(tmpColor.setc(a).lerp(b, prog)));
  },

  /** Tints toward `color`, keeping current alpha (arc tint). */
  tint(color: Color): void {
    const b = activeBatch();
    b.setPackedColor(packedRGBA(color.r, color.g, color.b, b.getAlpha()));
  },

  /** Tint between two colors (arc tint(a, b, s)). */
  tintLerp(a: Color, b: Color, s: number): void {
    activeBatch().setPackedColor(colorPackedOf(tmpColor.setc(a).lerp(b, s)));
  },

  /** Multiplied color (arc colorMul). */
  colorMul(color: Color, mul: number): void {
    Draw.color(color.r * mul, color.g * mul, color.b * mul, 1);
  },

  /**
   * Color state, arc overloads:
   *  color()               → white
   *  color(Color)          → full color (incl. alpha)
   *  color(Color, alpha)   → color with overridden alpha
   *  color(r, g, b[, a])   → floats 0..1
   *  color(int)            → 0xRRGGBBAA (arc Draw.color(int))
   *  color('#rrggbb[aa]')  → hex string convenience
   */
  color(a?: Color | number | string, b?: number, c?: number, d?: number): void {
    const batch = activeBatch();
    if (a === undefined) { batch.setPackedColor(WHITE_PACKED); return; }
    if (a instanceof Color) {
      if (b !== undefined) batch.setPackedColor(packedRGBA(a.r, a.g, a.b, b));
      else batch.setPackedColor(colorPackedOf(a));
      return;
    }
    if (typeof a === 'string') {
      batch.setPackedColor(colorPackedOf(tmpColor.setHex(a)));
      return;
    }
    if (b !== undefined && c !== undefined) {
      batch.setPackedColor(packedRGBA(a, b, c, d === undefined ? 1 : d));
    } else {
      batch.setPackedColor(rgba8888ToPacked(a));
    }
  },

  /** Color lerp between two colors (arc color(a, b, s)). */
  colorLerp(a: Color, b: Color, s: number): void {
    activeBatch().setPackedColor(colorPackedOf(tmpColor.setc(a).lerp(b, s)));
  },

  /** Color lerp between two colors keeping alpha (arc Draw.color(a,b,c,progress) approximated). */
  colorLerp3(a: Color, b: Color, c: Color, progress: number): void {
    if (progress < 0.5) Draw.colorLerp(a, b, progress * 2);
    else Draw.colorLerp(b, c, (progress - 0.5) * 2);
  },

  /** Lightness color (arc colorl). */
  colorl(l: number): void { Draw.color(l, l, l, 1); },

  /** Lightness color with alpha (arc colorl). */
  colorla(l: number, a: number): void { Draw.color(l, l, l, a); },

  /** Sets the alpha byte of the current color (arc Draw.alpha). */
  alpha(alpha: number): void { activeBatch().setAlpha(alpha); },

  /** Resets all draw state (arc Draw.reset). */
  reset(): void {
    Draw.color();
    Draw.mixcol(null);
    Draw.xscl = 1;
    Draw.yscl = 1;
    Lines.stroke(1);
  },

  /**
   * Draws a region, arc overloads (all CENTERED at x, y):
   *  rect(r, x, y)                     region size
   *  rect(r, x, y, rotation)           region size, rotated about its center
   *  rect(r, x, y, w, h)               explicit size
   *  rect(r, x, y, w, h, rotation)     explicit size, rotated about center
   *  rect(r, x, y, w, h, ox, oy, rot)  origin relative to the quad's first corner
   * `r` may be a region name string (atlas lookup).
   */
  rect(
    region: TextureRegion | string,
    x: number, y: number,
    w?: number, h?: number,
    rotOrOriginX?: number, originY?: number, rotation?: number,
  ): void {
    let r: TextureRegion;
    if (typeof region === 'string') {
      if (!Core.atlas) return;
      r = Core.atlas.find(region);
    } else {
      r = region;
    }
    const batch = activeBatch();
    if (h === undefined) {
      if (w === undefined) {
        // rect(r, x, y)
        const w0 = r.width * Draw.scl * Draw.xscl, h0 = r.height * Draw.scl * Draw.yscl;
        batch.draw(r, x - w0 / 2, y - h0 / 2, w0, h0, 0, 0, 0);
      } else {
        // rect(r, x, y, rotation)
        const w0 = r.width * Draw.scl * Draw.xscl, h0 = r.height * Draw.scl * Draw.yscl;
        Draw.rect(r, x, y, w0, h0, w);
      }
      return;
    }
    if (rotOrOriginX === undefined) {
      // rect(r, x, y, w, h)
      batch.draw(r, x - w! / 2, y - h / 2, w!, h, 0, 0, 0);
      return;
    }
    if (originY === undefined) {
      // rect(r, x, y, w, h, rotation) → origin = center
      Draw.rect(r, x, y, w!, h, w! / 2, h / 2, rotOrOriginX);
      return;
    }
    // rect(r, x, y, w, h, originX, originY, rotation)
    batch.draw(r, x - w! / 2, y - h / 2, w!, h, rotOrOriginX, originY, rotation ?? 0);
  },

  /** Region quad with per-vertex packed colors (arc Draw.quad; inverted-V mapping). */
  quad(
    region: TextureRegion,
    x1: number, y1: number, c1: number,
    x2: number, y2: number, c2: number,
    x3: number, y3: number, c3: number,
    x4: number, y4: number, c4: number,
  ): void {
    activeBatch().quadTex(region.texture!, x1, y1, x2, y2, x3, y3, x4, y4,
      region.u, region.v2, region.u, region.v, region.u2, region.v, region.u2, region.v2,
      c1, c2, c3, c4);
  },

  flush(): void { Draw.batch?.flush(); },

  /** Discards any pending batched sprites (arc Draw.discard). */
  discard(): void { Draw.batch?.discard(); },

  /**
   * Sets a screen-space ortho projection. This port's convention is y-down with
   * (x, y) at the top-left (see module header). Use projMat() to install an
   * arbitrary camera matrix (e.g. y-up world cameras).
   */
  proj(x: number, y: number, w: number, h: number): void {
    const batch = activeBatch();
    batch.flush();
    makeOrtho(batch.projection, x, y, w, h, true);
  },

  /** Sets the projection from a 4x4 column-major matrix (arc Draw.proj(Mat)). */
  projMat(mat: Float32Array): void {
    activeBatch().setProjection(mat);
  },

  /** Current projection (do not mutate without flushing). */
  projNow(): Float32Array { return activeBatch().projection; },

  /** Wraps a whole texture in a temp region (arc Draw.wrap) — reused instance. */
  wrap(texture: Texture): TextureRegion {
    wrapRegion.texture = texture;
    wrapRegion.u = 0; wrapRegion.v = 0;
    wrapRegion.u2 = 1; wrapRegion.v2 = 1;
    wrapRegion.width = texture.width;
    wrapRegion.height = texture.height;
    return wrapRegion;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Fill — port of arc.graphics.g2d.Fill
// ─────────────────────────────────────────────────────────────────────────────

let circleRegion: TextureRegion | null = null;
let polyFloats: number[] = [];

export const Fill = {
  /** Quad with the current color (arc Fill.quad 8-arg). */
  quad(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): void {
    const color = activeBatch().getPackedColor();
    Fill.quadC(x1, y1, color, x2, y2, color, x3, y3, color, x4, y4, color);
  },

  /** Quad with per-vertex packed colors (arc Fill.quad 12-arg). */
  quadC(
    x1: number, y1: number, c1: number,
    x2: number, y2: number, c2: number,
    x3: number, y3: number, c3: number,
    x4: number, y4: number, c4: number,
  ): void {
    const batch = activeBatch();
    const region = whiteRegion(batch.gl);
    batch.quadRegion(region, x1, y1, x2, y2, x3, y3, x4, y4, c1, c2, c3, c4);
  },

  /** Textured quad with the current color (arc Fill.quad region overload). */
  quadRegion(
    region: TextureRegion,
    x1: number, y1: number, x2: number, y2: number,
    x3: number, y3: number, x4: number, y4: number,
  ): void {
    const color = activeBatch().getPackedColor();
    activeBatch().quadRegion(region, x1, y1, x2, y2, x3, y3, x4, y4, color, color, color, color);
  },

  /** Filled triangle (arc Fill.tri). */
  tri(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
    Fill.quad(x1, y1, x2, y2, x3, y3, x3, y3);
  },

  /** Uncentered drop shadow (arc Fill.dropShadowRect). */
  dropShadowRect(x: number, y: number, width: number, height: number, blur: number, opacity: number): void {
    Fill.dropShadow(x + width / 2, y + height / 2, width, height, blur, opacity);
  },

  /** Centered drop shadow (arc Fill.dropShadow). */
  dropShadow(x: number, y: number, width: number, height: number, blur: number, opacity: number): void {
    const edge = 0; // Color.clearFloatBits equivalent (a = 0)
    const center = packColor(0, 0, 0, opacity);
    const inside = blur / 2, outside = blur;

    const x1 = x - Math.max(width / 2 - inside, 0), y1 = y - Math.max(height / 2 - inside, 0);
    const x2 = x + Math.max(width / 2 - inside, 0), y2 = y + Math.max(height / 2 - inside, 0);
    const bx1 = x1 - outside, by1 = y1 - outside, bx2 = x2 + outside, by2 = y2 + outside;

    // center
    Fill.quadC(x1, y1, center, x2, y1, center, x2, y2, center, x1, y2, center);
    // bottom
    Fill.quadC(x1, y1, center, bx1, by1, edge, bx2, by1, edge, x2, y1, center);
    // right
    Fill.quadC(x2, y1, center, bx2, by1, edge, bx2, by2, edge, x2, y2, center);
    // top
    Fill.quadC(x1, y2, center, bx1, by2, edge, bx2, by2, edge, x2, y2, center);
    // left
    Fill.quadC(x1, y1, center, bx1, by1, edge, bx1, by2, edge, x1, y2, center);
  },

  /** Radial light gradient (arc Fill.light 6-arg). */
  light(x: number, y: number, sides: number, radius: number, center: Color, edge: Color): void {
    Fill.lightRot(x, y, sides, radius, 0, center, edge);
  },

  /** Radial light gradient with rotation (arc Fill.light 7-arg). */
  lightRot(x: number, y: number, sides: number, radius: number, rotation: number, center: Color, edge: Color): void {
    const centerf = colorPackedOf(center), edgef = colorPackedOf(edge);
    sides = Mathf.ceil(sides / 2) * 2;
    const space = 360 / sides;
    for (let i = 0; i < sides; i += 2) {
      const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
      const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
      const px3 = trnsx(space * (i + 2) + rotation, radius), py3 = trnsy(space * (i + 2) + rotation, radius);
      Fill.quadC(x, y, centerf, x + px, y + py, edgef, x + px2, y + py2, edgef, x + px3, y + py3, edgef);
    }
  },

  /** Light ring with inner radius (arc Fill.lightInner). */
  lightInner(x: number, y: number, sides: number, innerRadius: number, radius: number, rotation: number, center: Color, edge: Color): void {
    const centerf = colorPackedOf(center), edgef = colorPackedOf(edge);
    const space = 360 / sides;
    for (let i = 0; i < sides; i++) {
      const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
      const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
      Fill.quadC(
        x + trnsx(space * i + rotation, innerRadius), y + trnsy(space * i + rotation, innerRadius), centerf,
        x + px, y + py, edgef,
        x + px2, y + py2, edgef,
        x + trnsx(space * (i + 1) + rotation, innerRadius), y + trnsy(space * (i + 1) + rotation, innerRadius), centerf,
      );
    }
  },

  polyBegin(): void { polyFloats.length = 0; },

  polyPoint(x: number, y: number): void { polyFloats.push(x, y); },

  polyEnd(): void { Fill.polyArr(polyFloats, polyFloats.length); },

  /** Polygon fan from a flat [x,y,...] array (arc Fill.poly float[] overload). */
  polyArr(vertices: number[], length = vertices.length): void {
    if (length < 2 * 3) return;
    for (let i = 2; i < length - 4; i += 4) {
      Fill.quad(
        vertices[0], vertices[1],
        vertices[i], vertices[i + 1],
        vertices[i + 2], vertices[i + 3],
        vertices[i + 4], vertices[i + 5],
      );
    }
  },

  /** Regular polygon (arc Fill.poly(x, y, sides, radius[, rotation])). */
  poly(x: number, y: number, sides: number, radius: number, rotation = 0): void {
    if (sides === 3) {
      Fill.tri(
        x + trnsx(rotation, radius), y + trnsy(rotation, radius),
        x + trnsx(120 + rotation, radius), y + trnsy(120 + rotation, radius),
        x + trnsx(240 + rotation, radius), y + trnsy(240 + rotation, radius),
      );
    } else if (sides === 4) {
      Fill.quad(
        x + trnsx(rotation, radius), y + trnsy(rotation, radius),
        x + trnsx(90 + rotation, radius), y + trnsy(90 + rotation, radius),
        x + trnsx(180 + rotation, radius), y + trnsy(180 + rotation, radius),
        x + trnsx(270 + rotation, radius), y + trnsy(270 + rotation, radius),
      );
    } else {
      const space = 360 / sides;
      for (let i = 0; i < sides - 1; i += 2) {
        const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
        const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
        const px3 = trnsx(space * (i + 2) + rotation, radius), py3 = trnsy(space * (i + 2) + rotation, radius);
        Fill.quad(x, y, x + px, y + py, x + px2, y + py2, x + px3, y + py3);
      }
      if (sides % 2 === 0) return;
      const i = sides - 1;
      const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
      const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
      Fill.tri(x, y, x + px, y + py, x + px2, y + py2);
    }
  },

  /** Pie/arc fill (arc Fill.arc). */
  arc(x: number, y: number, radius: number, fraction: number, rotation = 0, sides = 50): void {
    const max = Mathf.ceil(sides * fraction);
    Fill.polyBegin();
    Fill.polyPoint(x, y);
    for (let i = 0; i <= max; i++) {
      const a = (i / max) * fraction * 360 + rotation;
      Fill.polyPoint(x + trnsx(a, radius), y + trnsy(a, radius));
    }
    Fill.polyPoint(x, y);
    Fill.polyEnd();
  },

  /** Filled circle via the atlas 'circle' region (arc Fill.circle). */
  circle(x: number, y: number, radius: number): void {
    if (!circleRegion || !circleRegion.texture) {
      const atlas = Core.atlas;
      circleRegion = (atlas && atlas.opt('circle')) || null;
    }
    if (circleRegion) {
      Draw.rect(circleRegion, x, y, radius * 2, radius * 2);
    } else {
      // no atlas circle region yet — approximate with a polygon fan
      Fill.poly(x, y, 25, radius);
    }
  },

  /** Centered rect: (x, y) is the CENTER (arc Fill.rect — use crect for corner-based). */
  rect(x: number, y: number, w: number, h: number): void {
    Draw.rect(whiteRegion(activeBatch().gl), x, y, w, h);
  },

  /** Centered rect with rotation (arc Fill.rect 5-arg). */
  rectRot(x: number, y: number, w: number, h: number, rot: number): void {
    Draw.rect(whiteRegion(activeBatch().gl), x, y, w, h, rot);
  },

  /** Corner rect: (x, y) is the first corner, extends to (x+w, y+h) (arc Fill.crect). */
  crect(x: number, y: number, w: number, h: number): void {
    Draw.rect(whiteRegion(activeBatch().gl), x + w / 2, y + h / 2, w, h);
  },

  /** Skewed quad (arc Fill.rects). */
  rects(x: number, y: number, w: number, h: number, skew: number): void {
    Fill.quad(x, y, x + w, y, x + w + skew, y + h, x + skew, y + h);
  },

  /** Centered square of half-size `radius` (arc Fill.square). */
  square(x: number, y: number, radius: number): void {
    Fill.rect(x, y, radius * 2, radius * 2);
  },

  /** Centered rotated square (arc Fill.square 4-arg). */
  squareRot(x: number, y: number, radius: number, rotation: number): void {
    Draw.rect(whiteRegion(activeBatch().gl), x, y, radius * 2, radius * 2, rotation);
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Lines — port of arc.graphics.g2d.Lines
// ─────────────────────────────────────────────────────────────────────────────

let lineStroke = 1;
let circlePrecision = 0.4;
let building = false;
let floatBuilder: number[] = [];
/** W18-B1 GC parity: Java Lines.arc reuses a static FloatSeq — one shared buffer. */
let arcFloats: number[] = [];

// polyline scratch vectors (arc Lines.java statics)
const AB = new Vec2(), BC = new Vec2();
const A = new Vec2(), B = new Vec2(), C = new Vec2();
const D = new Vec2(), E = new Vec2(), vec1 = new Vec2();
const D0 = new Vec2(), E0 = new Vec2();
const q1 = new Vec2(), q2 = new Vec2(), q3 = new Vec2(), q4 = new Vec2();
const ellV = new Vec2();

export const Lines = {
  /** arc Lines.useLegacyLine — kept for API parity, default false. */
  useLegacyLine: false,

  /** Sets line thickness in pixels; optionally also sets the draw color
   *  (arc Lines.stroke(thick) / stroke(thick, color)). */
  stroke(thick: number, color?: Color): void {
    lineStroke = thick;
    if (color) Draw.color(color);
  },

  getStroke(): number { return lineStroke; },

  /** current line width in pixels (alias of getStroke — W1 contract). */
  get lineWidth(): number { return lineStroke; },

  setCirclePrecision(amount: number): void { circlePrecision = amount; },

  /** Vertex count used for line circles (arc Lines.circleVertices). */
  circleVertices(rad: number): number { return 11 + Math.trunc(rad * circlePrecision); },

  /** Line from (x,y) toward `angle` degrees with `length` (arc Lines.lineAngle). */
  lineAngle(x: number, y: number, angle: number, length: number): void {
    Lines.line(x, y, x + trnsx(angle, length), y + trnsy(angle, length));
  },

  /** Capped variant (arc Lines.lineAngle 5-arg). */
  lineAngleCap(x: number, y: number, angle: number, length: number, cap: boolean): void {
    Lines.lineCap(x, y, x + trnsx(angle, length), y + trnsy(angle, length), cap);
  },

  /** Line with an offset from the start (arc Lines.lineAngle offset overload). */
  lineAngleOffset(x: number, y: number, angle: number, length: number, offset: number): void {
    const vx = Mathf.cosDeg(angle), vy = Mathf.sinDeg(angle);
    Lines.line(x + vx * offset, y + vy * offset, x + vx * (length + offset), y + vy * (length + offset));
  },

  /** Centered line toward `angle` (arc Lines.lineAngleCenter). */
  lineAngleCenter(x: number, y: number, angle: number, length: number): void {
    Lines.line(
      x - trnsx(angle, length) / 2, y - trnsy(angle, length) / 2,
      x + trnsx(angle, length) / 2, y + trnsy(angle, length) / 2,
    );
  },

  lineAngleCenterCap(x: number, y: number, angle: number, length: number, cap: boolean): void {
    Lines.lineCap(
      x - trnsx(angle, length) / 2, y - trnsy(angle, length) / 2,
      x + trnsx(angle, length) / 2, y + trnsy(angle, length) / 2,
      cap,
    );
  },

  /** Line with current color, capped (arc Lines.line 4-arg). */
  line(x1: number, y1: number, x2: number, y2: number): void {
    Lines.lineCap(x1, y1, x2, y2, true);
  },

  /** Line with per-end colors (arc Lines.line color overload). */
  lineColors(x1: number, y1: number, c1: Color, x2: number, y2: number, c2: Color): void {
    Lines.lineRegionColors(whiteRegion(activeBatch().gl), x1, y1, colorPackedOf(c1), x2, y2, colorPackedOf(c2), true);
  },

  /** Line with cap control (arc Lines.line 5-arg). */
  lineCap(x1: number, y1: number, x2: number, y2: number, cap: boolean): void {
    const color = activeBatch().getPackedColor();
    Lines.lineRegionColors(whiteRegion(activeBatch().gl), x1, y1, color, x2, y2, color, cap);
  },

  /** Line using a region's texture (arc Lines.line region overloads). */
  lineRegion(region: TextureRegion, x1: number, y1: number, x2: number, y2: number, cap = true): void {
    const color = activeBatch().getPackedColor();
    Lines.lineRegionColors(region, x1, y1, color, x2, y2, color, cap);
  },

  /** The actual line implementation (arc Lines.line region+colors+cap). */
  lineRegionColors(
    region: TextureRegion,
    x1: number, y1: number, c1: number,
    x2: number, y2: number, c2: number,
    cap: boolean,
  ): void {
    if (Lines.useLegacyLine) {
      const length = Mathf.dst(x1, y1, x2, y2) + (cap ? lineStroke : 0);
      // arc Mathf.atan2(x, y) == Math.atan2(y, x)
      const angle = Math.atan2(y2 - y1, x2 - x1) * Mathf.degRad;
      if (cap) {
        Draw.rect(region, x1 - lineStroke / 2 + length / 2, y1, length, lineStroke, lineStroke / 2, lineStroke / 2, angle);
      } else {
        Draw.rect(region, x1 + length / 2, y1, length, lineStroke, 0, lineStroke / 2, angle);
      }
    } else {
      const hstroke = lineStroke / 2;
      const len = Mathf.len(x2 - x1, y2 - y1);
      const diffx = (x2 - x1) / len * hstroke, diffy = (y2 - y1) / len * hstroke;
      if (cap) {
        activeBatch().quadRegion(region,
          x1 - diffx - diffy, y1 - diffy + diffx,
          x1 - diffx + diffy, y1 - diffy - diffx,
          x2 + diffx + diffy, y2 + diffy - diffx,
          x2 + diffx - diffy, y2 + diffy + diffx,
          c1, c1, c2, c2,
        );
      } else {
        activeBatch().quadRegion(region,
          x1 - diffy, y1 + diffx,
          x1 + diffy, y1 - diffx,
          x2 + diffy, y2 - diffx,
          x2 - diffy, y2 + diffx,
        );
      }
    }
  },

  linePoint(x: number, y: number): void {
    if (!building) throw new Error('Lines.linePoint: not building');
    floatBuilder.push(x, y);
  },

  beginLine(): void {
    if (building) throw new Error('Lines.beginLine: already building');
    floatBuilder.length = 0;
    building = true;
  },

  endLine(): void { Lines.endLineWrap(false); },

  /** arc Lines.endLine(wrap) — Java Lines.java L153-157: throws when not
   *  building, then RESETS the building flag after drawing. (W18-B1 dropped
   *  the check+reset, leaving `building` true forever → the NEXT beginLine()
   *  anywhere — Fx sparkles, shield domes, drawer polylines — threw
   *  "already building" for the rest of the session. Restored.)
   *  Java has no flatEnd mode (W18-B1: removed the non-Java bevel/flatEnd
   *  machinery; v159.7 Lines.java always miters). */
  endLineWrap(wrap: boolean): void {
    if (!building) throw new Error('Lines.endLine: not building');
    Lines.polyline(floatBuilder, floatBuilder.length, wrap);
    building = false;
  },

  /** Polyline with miter joins (arc Lines.polyline — Java Lines.java L169-227;
   *  W18-B1: exact simple-miter version — no MITER_LIMIT/bevel, always miter
   *  except the exact 0/2π straight case, like v159.7). */
  polyline(points: number[], length = points.length, wrap = false): void {
    if (length < 4) return;
    const halfWidth = 0.5 * lineStroke;

    for (let i = 2; i < length - 2; i += 2) {
      A.set(points[i - 2], points[i - 1]);
      B.set(points[i], points[i + 1]);
      C.set(points[i + 2], points[i + 3]);

      preparePointyJoin(A, B, C, D, E, halfWidth);

      const x3 = D.x, y3 = D.y;
      const x4 = E.x, y4 = E.y;

      q3.setv(D);
      q4.setv(E);

      if (i === 2) {
        if (!wrap) {
          prepareFlatEndpointXY(points[2], points[3], points[0], points[1], D, E, halfWidth);
          q1.setv(E);
          q2.setv(D);
        } else {
          vec1.set(points[length - 2], points[length - 1]);
          preparePointyJoin(vec1, A, B, D0, E0, halfWidth);
          q1.setv(E0);
          q2.setv(D0);
        }
      }

      pushLineQuad();

      q1.set(x4, y4);
      q2.set(x3, y3);
    }

    if (!wrap) {
      // draw last link on path
      prepareFlatEndpoint(B, C, D, E, halfWidth);
      q3.setv(E);
      q4.setv(D);
      pushLineQuad();
    } else {
      // draw last link on path
      A.set(points[0], points[1]);
      preparePointyJoin(B, C, A, D, E, halfWidth);
      q3.setv(D);
      q4.setv(E);
      pushLineQuad();

      // draw connection back to first vertex (Java L218-221: q1/q2 = the
      // wrap-end join's D/E, q3/q4 = the wrap-start joint's E0/D0)
      q1.setv(D);
      q2.setv(E);
      q3.setv(E0);
      q4.setv(D0);
      pushLineQuad();
    }
  },

  /** Dashed line (arc Lines.dashLine). */
  dashLine(x1: number, y1: number, x2: number, y2: number, divisions: number): void {
    const dx = x2 - x1, dy = y2 - y1;
    for (let i = 0; i < divisions; i += 2) {
      Lines.line(
        x1 + (i / divisions) * dx, y1 + (i / divisions) * dy,
        x1 + ((i + 1) / divisions) * dx, y1 + ((i + 1) / divisions) * dy,
      );
    }
  },

  /** Stroked circle (arc Lines.circle). */
  circle(x: number, y: number, rad: number): void {
    Lines.poly(x, y, Lines.circleVertices(rad), rad);
  },

  /** Stroked ellipse (arc Lines.ellipse — faithful, including its double-draw). */
  ellipse(x: number, y: number, rad: number, width: number, height: number, rot: number): void {
    Lines.ellipseSides(Lines.circleVertices(rad), x, y, width * rad, height * rad, rot);

    Lines.beginLine();
    const sides = Lines.circleVertices(rad);
    const space = 360 / sides;
    for (let i = 0; i < sides; i++) {
      const a = space * i;
      ellV.set(rad * width * Mathf.cosDeg(a), rad * height * Mathf.sinDeg(a)).rotate(rot);
      Lines.linePoint(x + ellV.x, y + ellV.y);
    }
    Lines.endLineWrap(true);
  },

  /** Stroked ellipse with explicit side count (arc Lines.ellipse int overload). */
  ellipseSides(sides: number, x: number, y: number, width: number, height: number, rot: number): void {
    Lines.beginLine();
    const space = 360 / sides;
    for (let i = 0; i < sides; i++) {
      const a = space * i;
      ellV.set(width * Mathf.cosDeg(a), height * Mathf.sinDeg(a)).rotate(rot);
      Lines.linePoint(x + ellV.x, y + ellV.y);
    }
    Lines.endLineWrap(true);
  },

  /** Dashed circle (arc Lines.dashCircle). */
  dashCircle(x: number, y: number, radius: number): void {
    const scaleFactor = 0.6;
    let sides = 10 + Math.trunc(radius * scaleFactor);
    if (sides % 2 === 1) sides++;

    for (let i = 0; i < sides; i += 2) {
      const x1 = trnsx(360 / sides * i + 90, radius), y1 = trnsy(360 / sides * i + 90, radius);
      const x2 = trnsx(360 / sides * (i + 1) + 90, radius), y2 = trnsy(360 / sides * (i + 1) + 90, radius);
      Lines.line(x1 + x, y1 + y, x2 + x, y2 + y);
    }
  },

  /** Radiating spikes (arc Lines.spikes). */
  spikes(x: number, y: number, radius: number, length: number, spikes: number, rot = 0): void {
    const step = 360 / spikes;
    for (let i = 0; i < spikes; i++) {
      const x1 = trnsx(i * step + rot, radius), y1 = trnsy(i * step + rot, radius);
      const x2 = trnsx(i * step + rot, radius + length), y2 = trnsy(i * step + rot, radius + length);
      Lines.line(x + x1, y + y1, x + x2, y + y2);
    }
  },

  /** Stroked quad outline (arc Lines.quad). */
  quad(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): void {
    floatBuilder.length = 0;
    floatBuilder.push(x1, y1, x2, y2, x3, y3, x4, y4);
    Lines.polyline(floatBuilder, floatBuilder.length, true);
  },

  /** Stroked polygon outline (arc Lines.poly; 5-arg = start angle only). */
  poly(x: number, y: number, sides: number, radius: number, angle = 0, endAngle?: number): void {
    const end = endAngle === undefined ? angle + 360 : endAngle;
    const space = (end - angle) / sides;
    const hstep = lineStroke / 2 / Mathf.cosDeg(space / 2);
    const r1 = radius - hstep, r2 = radius + hstep;
    for (let i = 0; i < sides; i++) {
      const a = space * i + angle;
      const cos = Mathf.cosDeg(a), sin = Mathf.sinDeg(a);
      const cos2 = Mathf.cosDeg(a + space), sin2 = Mathf.sinDeg(a + space);
      Fill.quad(
        x + r1 * cos, y + r1 * sin,
        x + r1 * cos2, y + r1 * sin2,
        x + r2 * cos2, y + r2 * sin2,
        x + r2 * cos, y + r2 * sin,
      );
    }
  },

  /** Stroked arc (arc Lines.arc — Java L447-461 reuses a static FloatSeq). */
  arc(x: number, y: number, radius: number, fraction: number, rotation = 0, sides = 50): void {
    const max = Mathf.ceil(sides * fraction);
    const floats = arcFloats;
    floats.length = 0;
    for (let i = 0; i <= max; i++) {
      const a = (i / max) * fraction * 360 + rotation;
      floats.push(
        x + trnsx(a, radius),
        y + trnsy(a, radius),
      );
    }
    Lines.polyline(floats, floats.length, false);
  },

  /** Cubic bezier curve (arc Lines.curve). */
  curve(x1: number, y1: number, cx1: number, cy1: number, cx2: number, cy2: number, x2: number, y2: number, segments: number): void {
    const subdivStep = 1 / segments;
    const subdivStep2 = subdivStep * subdivStep;
    const subdivStep3 = subdivStep2 * subdivStep;

    const pre1 = 3 * subdivStep;
    const pre2 = 3 * subdivStep2;
    const pre4 = 6 * subdivStep2;
    const pre5 = 6 * subdivStep3;

    const tmp1x = x1 - cx1 * 2 + cx2;
    const tmp1y = y1 - cy1 * 2 + cy2;
    const tmp2x = (cx1 - cx2) * 3 - x1 + x2;
    const tmp2y = (cy1 - cy2) * 3 - y1 + y2;

    let fx = x1, fy = y1;
    let dfx = (cx1 - x1) * pre1 + tmp1x * pre2 + tmp2x * subdivStep3;
    let dfy = (cy1 - y1) * pre1 + tmp1y * pre2 + tmp2y * subdivStep3;
    let ddfx = tmp1x * pre4 + tmp2x * pre5;
    let ddfy = tmp1y * pre4 + tmp2y * pre5;
    const dddfx = tmp2x * pre5;
    const dddfy = tmp2y * pre5;

    Lines.beginLine();
    let seg = segments;
    while (seg-- > 0) {
      Lines.linePoint(fx, fy);
      fx += dfx; fy += dfy;
      dfx += ddfx; dfy += ddfy;
      ddfx += dddfx; ddfy += dddfy;
    }
    Lines.linePoint(x2, y2);
    Lines.endLine();
  },

  /** Centered square outline (arc Lines.square). */
  square(x: number, y: number, rad: number): void {
    Lines.rect(x - rad, y - rad, rad * 2, rad * 2);
  },

  /** Centered rotated square outline (arc Lines.square 4-arg). */
  squareRot(x: number, y: number, rad: number, rot: number): void {
    Lines.poly(x, y, 4, rad, rot - 45);
  },

  /** Rect outline with optional outward expansion (arc Lines.rect). */
  rect(x: number, y: number, width: number, height: number, xspace = 0, yspace = xspace): void {
    const rx = x - xspace;
    const ry = y - yspace;
    const w = width + xspace * 2;
    const h = height + yspace * 2;
    Fill.crect(rx, ry, w, lineStroke);
    Fill.crect(rx, ry + h, w, -lineStroke);
    Fill.crect(rx + w, ry, -lineStroke, h);
    Fill.crect(rx, ry, lineStroke, h);
  },

  /** Corner-rect outline: (x, y) is the top-left corner, no spacing (W1 contract). */
  crect(x: number, y: number, width: number, height: number): void {
    Lines.rect(x, y, width, height);
  },

  /** Rect outline expanded outward by `space` on all sides (W1 contract). */
  borderRect(x: number, y: number, width: number, height: number, space: number): void {
    Lines.rect(x, y, width, height, space);
  },

  /** Catmull-Rom spline through a flat [x,y,...] control list (W1 contract). */
  spline(points: number[], segmentsPerPair = 10): void {
    const n = points.length / 2;
    if (n < 2) return;
    Lines.beginLine();
    const at = (i: number): [number, number] => {
      const c = Math.max(0, Math.min(n - 1, i));
      return [points[c * 2], points[c * 2 + 1]];
    };
    for (let i = 0; i < n - 1; i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      for (let s = 0; s < segmentsPerPair; s++) {
        const t = s / segmentsPerPair, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        Lines.linePoint(x, y);
      }
    }
    Lines.linePoint(points[(n - 1) * 2], points[(n - 1) * 2 + 1]);
    Lines.endLine();
  },
};

function pushLineQuad(): void {
  Fill.quad(q1.x, q1.y, q2.x, q2.y, q3.x, q3.y, q4.x, q4.y);
}

function prepareFlatEndpointXY(
  pathPointX: number, pathPointY: number,
  endPointX: number, endPointY: number,
  D: Vec2, E: Vec2, halfLineWidth: number,
): void {
  // v = end - path, setLength(halfWidth); D = (v.y, -v.x)+end; E = (-v.y, v.x)+end
  let vx = endPointX - pathPointX, vy = endPointY - pathPointY;
  const len = Math.sqrt(vx * vx + vy * vy);
  if (len > 0) { vx = vx / len * halfLineWidth; vy = vy / len * halfLineWidth; }
  D.set(vy, -vx).add(endPointX, endPointY);
  E.set(-vy, vx).add(endPointX, endPointY);
}

function prepareFlatEndpoint(pathPoint: Vec2, endPoint: Vec2, D: Vec2, E: Vec2, halfLineWidth: number): void {
  prepareFlatEndpointXY(pathPoint.x, pathPoint.y, endPoint.x, endPoint.y, D, E, halfLineWidth);
}

function angleRadBetween(v: Vec2, reference: Vec2): number {
  return Math.atan2(reference.x * v.y - reference.y * v.x, v.x * reference.x + v.y * reference.y);
}

function prepareStraightJoin(B: Vec2, D: Vec2, E: Vec2, halfLineWidth: number): void {
  setLength(AB, halfLineWidth);
  D.set(-AB.y, AB.x).add(B.x, B.y);
  E.set(AB.y, -AB.x).add(B.x, B.y);
}

/**
 * arc Lines.preparePointyJoin (Lines.java L240-256) — v159.7's SIMPLE version:
 * always the miter join; only the exact 0/2π case falls back to the straight
 * join. (W18-B1: the shapedrawer MITER_LIMIT/bevel variant was a non-Java
 * addition and changed hairpin joins from spikes to blunt cuts.)
 */
function preparePointyJoin(
  A: Vec2, B: Vec2, C: Vec2,
  D: Vec2, E: Vec2,
  halfLineWidth: number,
): void {
  AB.setv(B).subv(A);
  BC.setv(C).subv(B);
  const angle = angleRadBetween(AB, BC);

  if (Mathf.equal(angle, 0) || Mathf.equal(angle, PI2)) {
    prepareStraightJoin(B, D, E, halfLineWidth);
    return;
  }

  const len = halfLineWidth / Math.sin(angle);
  const bendsLeft = angle < 0;

  setLength(AB, len);
  setLength(BC, len);

  const insidePoint = bendsLeft ? D : E;
  const outsidePoint = bendsLeft ? E : D;
  insidePoint.setv(B).subv(AB).addv(BC);
  outsidePoint.setv(B).addv(AB).subv(BC);
}

// ─────────────────────────────────────────────────────────────────────────────
// ScissorStack — port of arc.graphics.g2d.ScissorStack
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Scissor rectangle stack.
 *
 * There are two coordinate conventions, matching the two kinds of callers:
 *
 *  - `push(x, y, w, h)` takes a rect in the CURRENT DRAW/PROJECTION space —
 *    the same coordinates you would pass to Draw.rect/Fill.crect. For this
 *    port's UI that space is y-down CSS pixels (Scene/Element.clipBegin,
 *    ScrollPane, Mindustry's Bar/MapView). The rect is converted to GL window
 *    coordinates through the batch's current projection matrix and viewport,
 *    so it stays correct for any camera (including world-space cameras).
 *
 *  - `pushWindow(x, y, w, h)` takes raw GL WINDOW coordinates (origin at the
 *    bottom-left, y up) exactly like upstream arc — use with
 *    `calculateScissors()` (camera.project output).
 *
 * Do not mix the two forms on one stack. Pending drawing is flushed before
 * each push/pop. `clipX/Y/Width/Height` report the top rect in the space it
 * was pushed in.
 */
export class ScissorStack {
  private static scissors: Rect[] = [];
  private static windowSpace: boolean[] = [];
  /** W18-B1 GC: recycled Rects for push (Java passes caller-owned rects; we
   *  pool instead of allocating one per clip — UI pushes/pops every frame). */
  private static rectPool: Rect[] = [];

  private static acquireRect(x: number, y: number, w: number, h: number): Rect {
    const r = ScissorStack.rectPool.pop() ?? new Rect();
    r.set(x, y, w, h);
    return r;
  }

  /** Current clip bounds (in the space of the top rect; all 0 when none). */
  static clipX = 0;
  static clipY = 0;
  static clipWidth = 0;
  static clipHeight = 0;
  static get width(): number { return ScissorStack.clipWidth; }
  static get height(): number { return ScissorStack.clipHeight; }

  private static viewportRect = new Rect();
  private static tmpv = { x: 0, y: 0 };

  /**
   * Pushes a scissor rectangle in current draw/projection space (see class
   * docs), merging with the current top of stack (arc ScissorStack.push).
   * Flushes pending drawing first.
   * @returns true if pushed; false if the clipped area was zero (nothing pushed).
   */
  static push(x: number, y: number, w: number, h: number): boolean {
    return ScissorStack.pushImpl(x, y, w, h, false);
  }

  /** arc-faithful push in raw GL window coordinates (bottom-left, y up). */
  static pushWindow(x: number, y: number, w: number, h: number): boolean {
    return ScissorStack.pushImpl(x, y, w, h, true);
  }

  private static pushImpl(x: number, y: number, w: number, h: number, window: boolean): boolean {
    // fix(): round + normalize negative extents
    x = Math.round(x); y = Math.round(y);
    w = Math.round(w); h = Math.round(h);
    if (w < 0) { w = -w; x -= w; }
    if (h < 0) { h = -h; y -= h; }

    const stack = ScissorStack.scissors;
    const gl = Draw.batch?.gl;

    if (stack.length === 0) {
      if (w < 1 || h < 1) return false;
      Draw.flush();
      if (gl) gl.enable(gl.raw.SCISSOR_TEST);
    } else {
      const parent = stack[stack.length - 1];
      const minX = Math.max(parent.x, x);
      const maxX = Math.min(parent.x + parent.width, x + w);
      if (maxX - minX < 1) return false;
      const minY = Math.max(parent.y, y);
      const maxY = Math.min(parent.y + parent.height, y + h);
      if (maxY - minY < 1) return false;
      Draw.flush();
      x = minX; y = minY;
      w = maxX - minX;
      h = Math.max(1, maxY - minY);
    }

    const rect = ScissorStack.acquireRect(x, y, w, h);
    stack.push(rect);
    ScissorStack.windowSpace.push(window);
    ScissorStack.clipX = x; ScissorStack.clipY = y;
    ScissorStack.clipWidth = w; ScissorStack.clipHeight = h;
    if (gl) ScissorStack.applyScissor(rect, window);
    return true;
  }

  /** Pops the current scissor and restores the previous one (arc ScissorStack.pop). */
  static pop(): Rect | null {
    const stack = ScissorStack.scissors;
    if (stack.length === 0) return null;
    Draw.flush();
    const old = stack.pop()!;
    const window = ScissorStack.windowSpace.pop() ?? false;
    const gl = Draw.batch?.gl;
    if (stack.length === 0) {
      if (gl) gl.disable(gl.raw.SCISSOR_TEST);
      ScissorStack.clipX = 0; ScissorStack.clipY = 0;
      ScissorStack.clipWidth = 0; ScissorStack.clipHeight = 0;
    } else {
      const scissor = stack[stack.length - 1];
      if (gl) ScissorStack.applyScissor(scissor, ScissorStack.windowSpace[stack.length - 1] ?? window);
      ScissorStack.clipX = scissor.x; ScissorStack.clipY = scissor.y;
      ScissorStack.clipWidth = scissor.width; ScissorStack.clipHeight = scissor.height;
    }
    // W18-B1 GC: recycle for the next push. (Java has the same aliasing hazard
    // — pop() returns a rect the stack may later reuse; no caller in this tree
    // keeps pop() results.)
    if (ScissorStack.rectPool.length < 16) ScissorStack.rectPool.push(old);
    return old;
  }

  static peek(): Rect | null {
    const stack = ScissorStack.scissors;
    return stack.length === 0 ? null : stack[stack.length - 1];
  }

  /** Clears the whole stack and disables the scissor test. */
  static reset(): void {
    const stack = ScissorStack.scissors;
    if (stack.length > 0) {
      Draw.flush();
      stack.length = 0;
      ScissorStack.windowSpace.length = 0;
      const gl = Draw.batch?.gl;
      if (gl) gl.disable(gl.raw.SCISSOR_TEST);
    }
    ScissorStack.clipX = 0; ScissorStack.clipY = 0;
    ScissorStack.clipWidth = 0; ScissorStack.clipHeight = 0;
  }

  /**
   * Applies a stack rect to the GL scissor. For window-space rects this is a
   * passthrough; for projection-space rects the two corners are transformed by
   * the batch's current projection matrix and mapped into the GL viewport
   * (exactly the transform the GPU applies to vertices, so a y-down UI
   * projection produces a correctly flipped scissor).
   */
  private static applyScissor(rect: Rect, window: boolean): void {
    const batch = Draw.batch;
    const gl = batch?.gl;
    if (!gl) return;
    const raw = gl.raw;
    if (window || !batch) {
      gl.scissor(rect.x | 0, rect.y | 0, rect.width | 0, rect.height | 0);
      return;
    }
    const proj = batch.projection;
    const x2 = rect.x + rect.width, y2 = rect.y + rect.height;
    const ndcX1 = proj[0] * rect.x + proj[4] * rect.y + proj[12];
    const ndcY1 = proj[1] * rect.x + proj[5] * rect.y + proj[13];
    const ndcX2 = proj[0] * x2 + proj[4] * y2 + proj[12];
    const ndcY2 = proj[1] * x2 + proj[5] * y2 + proj[13];
    const vp = raw.getParameter(raw.VIEWPORT) as ArrayLike<number> & { [i: number]: number };
    const vx = vp[0], vy = vp[1], vw = vp[2], vh = vp[3];
    if (!vw || !vh) return;
    const wx1 = vx + (ndcX1 + 1) / 2 * vw;
    const wx2 = vx + (ndcX2 + 1) / 2 * vw;
    const wy1 = vy + (ndcY1 + 1) / 2 * vh;
    const wy2 = vy + (ndcY2 + 1) / 2 * vh;
    const sx = Math.min(wx1, wx2), sy = Math.min(wy1, wy2);
    const sw = Math.abs(wx2 - wx1), sh = Math.abs(wy2 - wy1);
    gl.scissor(Math.round(sx), Math.round(sy), Math.max(0, Math.round(sw)), Math.max(0, Math.round(sh)));
  }

  /**
   * Calculates a scissor rectangle in GL window coordinates from a camera and a
   * world-space rect (arc ScissorStack.calculateScissors). `camera` only needs
   * a project({x,y}) mapping world → GL window coords (bottom-left origin).
   * Push the result with {@link #pushWindow}.
   */
  static calculateScissors(
    camera: { project(v: { x: number; y: number }): { x: number; y: number } },
    area: Rect,
    out = new Rect(),
  ): Rect {
    const viewportW = Core.graphics?.width ?? 0;
    const viewportH = Core.graphics?.height ?? 0;
    return ScissorStack.calculateScissorsViewport(camera, 0, 0, viewportW, viewportH, area, out);
  }

  static calculateScissorsViewport(
    camera: { project(v: { x: number; y: number }): { x: number; y: number } },
    viewportX: number, viewportY: number, viewportWidth: number, viewportHeight: number,
    area: Rect,
    out = new Rect(),
  ): Rect {
    void viewportHeight;
    const tmp = ScissorStack.tmpv;
    tmp.x = area.x; tmp.y = area.y;
    camera.project(tmp);
    // arc camera.project(v, vx, vy, vw, vh) offsets by the viewport origin
    tmp.x += viewportX; tmp.y += viewportY;
    out.x = tmp.x;
    out.y = tmp.y;

    tmp.x = area.x + area.width; tmp.y = area.y + area.height;
    camera.project(tmp);
    tmp.x += viewportX; tmp.y += viewportY;
    out.width = tmp.x - out.x;
    out.height = tmp.y - out.y;
    return out;
  }

  /** Current viewport: the scissor rect if active, else the screen size. */
  static getViewport(out = ScissorStack.viewportRect): Rect {
    const stack = ScissorStack.scissors;
    if (stack.length === 0) {
      out.set(0, 0, Core.graphics?.width ?? 0, Core.graphics?.height ?? 0);
    } else {
      const scissor = stack[stack.length - 1];
      out.set(scissor.x, scissor.y, scissor.width, scissor.height);
    }
    return out;
  }
}
