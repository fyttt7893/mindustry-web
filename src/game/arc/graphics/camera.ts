/**
 * Camera — port of arc.graphics.Camera (2D orthographic camera) using 4x4 matrices.
 *
 * arc reference (arc/arc-core/src/arc/graphics/Camera.java):
 * - `position` is the CENTER of the view rectangle.
 * - update(): mat = ortho(position.x - width/2, position.y - height/2, width, height)
 *   (arc uses a 3x3 Mat; here the same matrix is composed as mat4 projection * view).
 * - project/unproject: screen coordinates in PIXELS with origin at the BOTTOM-LEFT
 *   corner, y pointing up — exactly like arc (arc's input backends flip mouse y so
 *   Core.input.mouseY() is already in this convention).
 * - `width`/`height` are the visible size in WORLD units (Mindustry:
 *   `camera.width = graphics.getWidth() / camerascale`); the pixel viewport used by
 *   project/unproject comes from Core.graphics (like arc), with local fallbacks.
 *
 * `setToOrtho(yDown, w, h)` follows libGDX OrthographicCamera semantics (arc has no
 * such method; Mindustry never calls it on the game camera): sets the pixel viewport,
 * centers the camera at (w/2, h/2) and calls update(). With yDown = true the world
 * y axis points DOWN on screen (origin world (0,0) at the top-left), which is what
 * UI/pixel-space cameras want.
 *
 * Matrix layout: column-major, OpenGL convention (same as arc Mat / Mat3D and
 * gl-matrix). All mat4 helpers are exported for reuse (batch, shaders, g3d later).
 */
import { Vec2, Rect } from '../util/math';
import Core from '../../core';

/** mutable 2d vector accepted by project/unproject (Vec2 satisfies this) */
export interface Vec2Like {
  x: number;
  y: number;
}

/** out = identity */
export function mat4Identity(out: Float32Array): Float32Array {
  out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

/**
 * Sets out to an OpenGL orthographic projection (column-major).
 * Matches arc Mat.setOrtho / Mat3D.setToOrtho: x' = 2x/(r-l) - (r+l)/(r-l) etc.
 */
export function mat4Ortho(out: Float32Array, left: number, right: number, bottom: number, top: number, near: number, far: number): Float32Array {
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out[0] = -2 * lr;
  out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0;
  out[5] = -2 * bt;
  out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0;
  out[10] = 2 * nf;
  out[11] = 0;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1;
  return out;
}

/** out = a * b (column-major; out may alias a or b) */
export function mat4Mul(out: Float32Array, a: Float32Array, b: Float32Array): Float32Array {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
  out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
  out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
  out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
  out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  return out;
}

/** out = inverse(m); throws on singular matrix (like arc Mat.inv). out may alias m. */
export function mat4Invert(out: Float32Array, m: Float32Array): Float32Array {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) throw new Error("Can't invert a singular matrix");
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

export class Camera {
  /** the position (center) of the camera in world units */
  readonly position = new Vec2();
  /** visible size in WORLD units (arc names); aliased as viewportWidth/Height below */
  width = 0;
  height = 0;
  /** pixel viewport fallback for project/unproject when Core.graphics is absent */
  screenWidth = 0;
  screenHeight = 0;
  /** whether world y increases downward on screen (see file docs) */
  yDown = false;
  near = 0;
  far = 1;

  projection = new Float32Array(16);
  view = new Float32Array(16);
  combined = new Float32Array(16);
  invProjectionView = new Float32Array(16);

  constructor() {
    mat4Identity(this.projection);
    mat4Identity(this.view);
    mat4Identity(this.combined);
    mat4Identity(this.invProjectionView);
  }

  /** libGDX-style alias for width */
  get viewportWidth(): number { return this.width; }
  set viewportWidth(v: number) { this.width = v; }
  /** libGDX-style alias for height */
  get viewportHeight(): number { return this.height; }
  set viewportHeight(v: number) { this.height = v; }

  /**
   * Recomputes projection, view, combined and invProjectionView.
   * Mirrors arc Camera.update(): the projection is an ortho box of `width x height`
   * centered on the origin; the view translates by -position. With yDown = true the
   * projection flips the y axis so world y grows downward.
   */
  update(): void {
    // headless/no-viewport guard: skip singular matrix computation
    if (this.width === 0 || this.height === 0) {
      mat4Identity(this.combined);
      mat4Identity(this.invProjectionView);
      mat4Identity(this.projection);
      mat4Identity(this.view);
      return;
    }
    const hw = this.width / 2, hh = this.height / 2;
    if (this.yDown) {
      mat4Ortho(this.projection, -hw, hw, hh, -hh, this.near, this.far);
    } else {
      mat4Ortho(this.projection, -hw, hw, -hh, hh, this.near, this.far);
    }
    mat4Identity(this.view);
    this.view[12] = -this.position.x;
    this.view[13] = -this.position.y;
    mat4Mul(this.combined, this.projection, this.view);
    mat4Invert(this.invProjectionView, this.combined);
  }

  /** moves the camera center; call update() afterwards (arc semantics) */
  translate(x: number, y: number): void {
    this.position.x += x;
    this.position.y += y;
  }

  setPosition(x: number, y: number): void {
    this.position.set(x, y);
  }

  /** arc Camera.resize: sets the world-visible size and updates */
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.update();
  }

  /**
   * Sets up a pixel-perfect ortho camera covering [0, w] x [0, h] with the camera
   * centered at (w/2, h/2). yDown = true makes world (0,0) the top-left corner.
   * Also records w/h as the pixel viewport fallback.
   */
  setToOrtho(yDown: boolean, w: number, h: number): void {
    this.yDown = yDown;
    this.width = w;
    this.height = h;
    this.screenWidth = w;
    this.screenHeight = h;
    this.position.set(w / 2, h / 2);
    this.update();
  }

  /** pixel viewport resolution: explicit args > Core.graphics > screenWidth > world size */
  private pixelViewport(w: number | undefined, h: number | undefined): { w: number; h: number } {
    if (w !== undefined && h !== undefined && w > 0 && h > 0) return { w, h };
    if (Core.graphics) return { w: Core.graphics.width, h: Core.graphics.height };
    if (this.screenWidth > 0 && this.screenHeight > 0) return { w: this.screenWidth, h: this.screenHeight };
    return { w: this.width, h: this.height };
  }

  /**
   * World -> screen pixels. Screen origin is the BOTTOM-LEFT corner, y up (arc
   * convention — matches GL viewport/scissor coordinates).
   */
  project(vec: Vec2Like, viewportX = 0, viewportY = 0, viewportWidth?: number, viewportHeight?: number): Vec2Like {
    const vp = this.pixelViewport(viewportWidth, viewportHeight);
    const m = this.combined;
    const x = m[0] * vec.x + m[4] * vec.y + m[12];
    const y = m[1] * vec.x + m[5] * vec.y + m[13];
    vec.x = vp.w * (x + 1) / 2 + viewportX;
    vec.y = vp.h * (y + 1) / 2 + viewportY;
    return vec;
  }

  /** Screen pixels (bottom-left origin) -> world. Inverse of project. */
  unproject(vec: Vec2Like, viewportX = 0, viewportY = 0, viewportWidth?: number, viewportHeight?: number): Vec2Like {
    const vp = this.pixelViewport(viewportWidth, viewportHeight);
    const x = (2 * (vec.x - viewportX)) / vp.w - 1;
    const y = (2 * (vec.y - viewportY)) / vp.h - 1;
    const m = this.invProjectionView;
    // affine ortho 2D: w row is 1, no perspective divide needed
    vec.x = m[0] * x + m[4] * y + m[12];
    vec.y = m[1] * x + m[5] * y + m[13];
    return vec;
  }

  /** Sets the specified rectangle to this camera's bounds (arc Camera.bounds). */
  bounds(out: Rect): Rect {
    return out.set(
      this.position.x - this.width / 2,
      this.position.y - this.height / 2,
      this.width,
      this.height
    );
  }
}
