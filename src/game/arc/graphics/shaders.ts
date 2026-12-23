/**
 * Shader — port of arc.graphics.gl.Shader (compile/link/uniform plumbing) for
 * WebGL2, plus:
 *
 * - preprocessShader / preprocessShaderEx: the arc Shader.preprocess GLSL 100 ->
 *   GLSL ES 300 conversion (attribute/varying/gl_FragColor/texture2D/textureCube,
 *   GL_ES precision header, optional defines). This lets the original Mindustry
 *   shader sources under /assets/shaders/ be used verbatim.
 *
 * - SpriteShader: the sprite batch default shader — port of arc
 *   SpriteBatch.createShader() + Mindustry default.frag mixing, adapted to our
 *   batch vertex layout:
 *     a_position  vec2            (x, y)
 *     a_texCoord0 vec2            (u, v)
 *     a_color     vec4, 4xUNSIGNED_BYTE normalized (packed RGBA)
 *   The per-vertex mix color attribute (arc a_mix_color / v_mix_color) is replaced
 *   by a uniform `u_color` vec4, because our batch stores only one packed color per
 *   vertex; Draw.mixcol() is per-batch state (see SpriteShader.mixColor). The
 *   fragment math is byte-identical to the original default.frag:
 *     color = v_color * mix(c, vec4(mix.rgb, c.a), mix.a)
 */
import { GL } from './gl';
import { Color } from './color';

interface Vec2Like { x: number; y: number; }
interface Vec3Like { x: number; y: number; z: number; }

/** detects the stage of an arc-style (GLSL 100) source by its contents */
function isFragmentSource(src: string): boolean {
  if (/\bgl_FragColor\b|\bgl_FragData\b/.test(src)) return true;
  if (/\battribute\b/.test(src)) return false;
  return /\bsampler(2D|Cube|3D|2DArray)\b/.test(src);
}

/**
 * Preprocesses an arc-style shader source for WebGL2: injects `#version 300 es`,
 * optional #define lines, the GL_ES precision header and performs the GLSL 100 ->
 * 300 conversions. The stage (vertex/fragment) is auto-detected; use
 * {@link preprocessShaderEx} to force it.
 */
export function preprocessShader(src: string, defines?: Record<string, string>): string {
  return preprocessShaderEx(src, isFragmentSource(src), defines);
}

/**
 * Preprocesses an arc-style shader source for WebGL2 with an explicit stage.
 * Mirrors arc.graphics.gl.Shader.preprocess:
 * - rejects sources containing `#version` or `#ifdef GL_ES` (the preprocessor owns those)
 * - fragment: adds `precision highp|mediump float;` (highp iff `#define HIGHP`
 *   is present uncommented), `precision mediump int;`
 * - GLSL 300 conversion: attribute -> in (vertex), varying -> out (vertex) / in
 *   (fragment), texture2D/textureCube -> texture, gl_FragColor -> fragColor with
 *   an `out vec4 fragColor;` declaration.
 */
export function preprocessShaderEx(src: string, fragment: boolean, defines?: Record<string, string>): string {
  if (src.includes('#ifdef GL_ES')) {
    throw new Error('Shader contains GL_ES specific code; this should be handled by the preprocessor.');
  }
  if (/#\s*version/.test(src)) {
    throw new Error('Shader contains explicit version requirement; this should be handled by the preprocessor.');
  }

  const highp = src.includes('#define HIGHP') && !src.includes('//#define HIGHP');

  if (fragment && /\battribute\b/.test(src)) {
    throw new Error('Fragment shader contains `attribute`; that is a vertex-stage qualifier.');
  }

  const converted = src
    .replace(/\battribute\b/g, fragment ? 'attribute' : 'in')
    .replace(/\bvarying\b/g, fragment ? 'in' : 'out')
    .replace(/\btexture2D\b(?=\s*\()/g, 'texture')
    .replace(/\btextureCube\b(?=\s*\()/g, 'texture')
    .replace(/\bgl_FragColor\b/g, 'fragColor');

  const lines: string[] = ['#version 300 es'];
  if (defines) {
    for (const key of Object.keys(defines)) {
      const value = defines[key];
      lines.push(value === undefined || value === '' ? `#define ${key}` : `#define ${key} ${value}`);
    }
  }
  if (fragment) {
    lines.push(
      '#ifdef GL_ES',
      `precision ${highp ? 'highp' : 'mediump'} float;`,
      'precision mediump int;',
      '#else',
      '#define lowp',
      '#define mediump',
      '#define highp',
      '#endif',
      'out vec4 fragColor;'
    );
  } else {
    lines.push(
      '#ifndef GL_ES',
      '#define lowp',
      '#define mediump',
      '#define highp',
      '#endif'
    );
  }
  lines.push(converted);
  return lines.join('\n');
}

/** Port of arc.graphics.gl.Shader. */
export abstract class Shader {
  /** default name for position attributes (arc Shader.positionAttribute) */
  static readonly positionAttribute = 'a_position';
  /** default name for normal attributes */
  static readonly normalAttribute = 'a_normal';
  /** default name for color attributes */
  static readonly colorAttribute = 'a_color';
  /** default name for mix color attributes */
  static readonly mixColorAttribute = 'a_mix_color';
  /** default name for texcoords attributes, append texture unit number */
  static readonly texcoordAttribute = 'a_texCoord';

  program: WebGLProgram | null = null;
  protected readonly gl: GL;

  private readonly attributeLocations = new Map<string, number>();
  private disposed = false;

  constructor(gl: GL, vertexSrc: string, fragmentSrc: string) {
    this.gl = gl;
    // arc preprocesses every source; sources that already declare a version are
    // used verbatim (e.g. hand-written GLSL ES 300).
    const vs = /#\s*version/.test(vertexSrc) ? vertexSrc : preprocessShaderEx(vertexSrc, false);
    const fs = /#\s*version/.test(fragmentSrc) ? fragmentSrc : preprocessShaderEx(fragmentSrc, true);
    this.program = gl.createProgram(vs, fs);
  }

  /** Binds this shader program (arc Shader.bind). */
  bind(): void {
    if (this.program) this.gl.raw.useProgram(this.program);
  }

  /**Applies all relevant uniforms, if applicable. Should be overridden.*/
  abstract apply(): void;

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.program) {
      this.gl.deleteProgram(this.program);
      this.program = null;
    }
  }

  /** Cached uniform location lookup (null if absent — arc caches "not found" too). */
  getUniformLocation(name: string): WebGLUniformLocation | null {
    if (!this.program) return null;
    return this.gl.getUniformLocationCached(this.program, name);
  }

  /** @return whether an active uniform with this name exists (arc fetchUniforms + hasUniform). */
  hasUniform(name: string): boolean {
    return this.getUniformLocation(name) !== null;
  }

  /** Cached attribute location lookup (-1 if absent). */
  getAttributeLocation(name: string): number {
    let loc = this.attributeLocations.get(name);
    if (loc === undefined) {
      loc = this.program ? this.gl.raw.getAttribLocation(this.program, name) : -1;
      this.attributeLocations.set(name, loc);
    }
    return loc;
  }

  /** @return whether an active attribute with this name exists. */
  hasAttribute(name: string): boolean {
    return this.getAttributeLocation(name) !== -1;
  }

  // region uniform setters (name-based, like arc Shader)

  setUniformi(name: string, value: number): void;
  setUniformi(name: string, v1: number, v2: number): void;
  setUniformi(name: string, v1: number, v2: number, v3: number): void;
  setUniformi(name: string, v1: number, v2: number, v3: number, v4: number): void;
  setUniformi(name: string, ...values: number[]): void {
    const gl = this.gl.raw;
    const loc = this.getUniformLocation(name);
    if (!loc) return;
    switch (values.length) {
      case 1: gl.uniform1i(loc, values[0]); break;
      case 2: gl.uniform2i(loc, values[0], values[1]); break;
      case 3: gl.uniform3i(loc, values[0], values[1], values[2]); break;
      default: gl.uniform4i(loc, values[0], values[1], values[2], values[3]); break;
    }
  }

  setUniformf(name: string, value: number): void;
  setUniformf(name: string, v1: number, v2: number): void;
  setUniformf(name: string, v1: number, v2: number, v3: number): void;
  setUniformf(name: string, v1: number, v2: number, v3: number, v4: number): void;
  setUniformf(name: string, v: Vec2Like): void;
  setUniformf(name: string, v: Vec3Like): void;
  setUniformf(name: string, c: Color): void;
  setUniformf(name: string, ...args: unknown[]): void {
    const gl = this.gl.raw;
    const loc = this.getUniformLocation(name);
    if (!loc) return;
    const first = args[0];
    if (typeof first === 'number') {
      switch (args.length) {
        case 1: gl.uniform1f(loc, first); break;
        case 2: gl.uniform2f(loc, first, args[1] as number); break;
        case 3: gl.uniform3f(loc, first, args[1] as number, args[2] as number); break;
        default: gl.uniform4f(loc, first, args[1] as number, args[2] as number, args[3] as number); break;
      }
      return;
    }
    const v = first as Vec2Like & Vec3Like & Color;
    if (typeof v.r === 'number') {
      gl.uniform4f(loc, v.r, v.g, v.b, v.a);
    } else if (typeof v.z === 'number') {
      gl.uniform3f(loc, v.x, v.y, v.z);
    } else {
      gl.uniform2f(loc, v.x, v.y);
    }
  }

  /** sets a vec4 array uniform (e.g. Mindustry ShockwaveShader u_shockwaves) */
  setUniform4fv(name: string, values: ArrayLike<number>): void {
    const loc = this.getUniformLocation(name);
    if (!loc) return;
    this.gl.raw.uniform4fv(loc, Array.from(values));
  }

  /** uploads a mat4 uniform (column-major Float32Array, no transpose — OpenGL layout) */
  setUniformMatrix4(name: string, matrix: Float32Array, transpose = false): void {
    const loc = this.getUniformLocation(name);
    if (!loc) return;
    this.gl.raw.uniformMatrix4fv(loc, transpose, matrix);
  }

  /** uploads a mat3 uniform (column-major) */
  setUniformMatrix3(name: string, matrix: Float32Array, transpose = false): void {
    const loc = this.getUniformLocation(name);
    if (!loc) return;
    this.gl.raw.uniformMatrix3fv(loc, transpose, matrix);
  }

  // endregion
}

/**
 * The sprite batch default shader. Uniforms (exactly the names arc/Mindustry use):
 *   u_projTrans : mat4  — combined camera matrix
 *   u_texture   : sampler2D (unit 0)
 *   u_color     : vec4  — mix color (arc Draw.mixcol / Mindustry tint);
 *                         alpha 0 disables mixing, alpha 1 replaces rgb.
 * Attributes (our batch vertex layout):
 *   a_position vec2, a_texCoord0 vec2, a_color vec4 (4xUNSIGNED_BYTE normalized).
 */
export class SpriteShader extends Shader {
  /** arc GLSL-100 style source; converted to GLSL ES 300 by the Shader base class */
  static readonly vertexShaderSource =
    'attribute vec2 a_position;\n' +
    'attribute vec4 a_color;\n' +
    'attribute vec2 a_texCoord0;\n' +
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

  // W18-B1: `highp` for v_texCoords + u_texture = exact Java parity (arc
  // SpriteBatch.createShader L472-476: `varying highp vec2 v_texCoords;
  // uniform highp sampler2D u_texture;`). mediump UVs quantize to ~11 mantissa
  // bits on mobile GPUs (fp16) — up to ±2 texels of sampling error on the
  // 4096px atlas pages → sprite-edge bleed/tearing. u_color keeps lowp (Java's
  // v_mix_color varying is lowp); its alpha is premultiplied by 255/254 by the
  // batch at upload (Java does it in the vertex shader: v_mix_color.a *= 255/254).
  static readonly fragmentShaderSource =
    'varying lowp vec4 v_color;\n' +
    'varying highp vec2 v_texCoords;\n' +
    'uniform highp sampler2D u_texture;\n' +
    'uniform lowp vec4 u_color;\n' +
    '\n' +
    'void main(){\n' +
    '    vec4 c = texture2D(u_texture, v_texCoords);\n' +
    '    gl_FragColor = v_color * mix(c, vec4(u_color.rgb, c.a), u_color.a);\n' +
    '}\n';

  /** current mix color (arc Draw.mixcol); defaults to clear = no mixing */
  readonly mixColor = new Color(0, 0, 0, 0);

  private projectionMatrix: Float32Array | null = null;

  constructor(gl: GL) {
    super(gl, SpriteShader.vertexShaderSource, SpriteShader.fragmentShaderSource);
  }

  /** sets the combined projection*view matrix uploaded on the next apply() */
  setProjectionMatrix(matrix: Float32Array): void {
    this.projectionMatrix = matrix;
  }

  /** sets the mix color from a Color (alpha controls the mix amount) */
  setMixColor(color: Color): void;
  /** sets the mix color from components; a = mix amount (0 = off, 1 = full) */
  setMixColor(r: number, g: number, b: number, a: number): void;
  setMixColor(r: number | Color, g?: number, b?: number, a?: number): void {
    if (typeof r === 'number') {
      this.mixColor.set(r, g ?? 0, b ?? 0, a ?? 0);
    } else {
      this.mixColor.setc(r);
    }
  }

  apply(): void {
    if (this.projectionMatrix) {
      this.setUniformMatrix4('u_projTrans', this.projectionMatrix);
    }
    this.setUniformi('u_texture', 0);
    this.setUniformf('u_color', this.mixColor.r, this.mixColor.g, this.mixColor.b, this.mixColor.a);
  }
}
