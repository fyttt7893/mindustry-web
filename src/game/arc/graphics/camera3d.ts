/**
 * camera3d.ts — port of arc.graphics.g3d.Camera3D + the arc.math.geom pieces
 * it needs (Vec3 subset, Mat3D subset) for the 3D planet renderer.
 *
 * Java reference (v159 tag — byte-identical to this port's asset set):
 *   - Arc/extensions/g3d/src/arc/graphics/g3d/Camera3D.java (whole file)
 *   - Arc/arc-core/src/arc/math/geom/Vec3.java (subset used here)
 *   - Arc/extensions/g3d/src/arc/math/geom/Mat3D.java (subset used here)
 *
 * ─── Convention notes (verified against the Java source) ────────────────────
 * - `Vec3.rotate(axis, deg)` replicates arc EXACTLY: arc's Vec3.rotate mul-
 *   tiplies by arc.math.Mat.setToRotation(axis, deg) via Vec3.mul, which reads
 *   the column-major array transposed (Vec3.mul: x' = x·val[M00] + y·val[M01]
 *   + z·val[M02] = Aᵀ·v). With Mat.setToRotation's entries (Mat.java L225-243:
 *   val[M10] = oc·xy − z·sin …) the applied rotation is the standard
 *   right-handed Rodrigues rotation by **−deg**. This port implements exactly
 *   that (angle negated), so Java call-sites translate 1:1.
 * - `Mat3D` matrices are stored column-major and consumed by GLSL as
 *   `u_proj * u_trans * a_position` (standard M·v). `Mat3D.rotate(axis, deg)`
 *   (quaternion path in Java) therefore applies the standard right-handed
 *   rotation by **+deg** as a GLSL matrix — the transpose-pair of Vec3.rotate,
 *   which is exactly how Java uses them (planet.getTransform vs lookAt).
 * - Camera3D.project/unproject have NO y flip (Camera3D.java L104-160): they
 *   map between GL NDC and a screen space whose origin is bottom-left with Y
 *   up. (arc input is y-up — SdlInput.java L51 flips the backend's y-down
 *   cursor. This port's scene is y-DOWN, so callers flip at the boundary:
 *   yArc = H − yPort / yPort = H − yArc.)
 */

/** arc.math.geom.Vec3 — subset used by the 3D pipeline, arc-exact semantics. */
export class Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}

  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  setv(o: Vec3): this { return this.set(o.x, o.y, o.z); }
  cpy(): Vec3 { return new Vec3(this.x, this.y, this.z); }
  add(o: Vec3 | number, v?: number, w?: number): this {
    if (typeof o === 'number') { this.x += o; this.y += v ?? 0; this.z += w ?? 0; }
    else { this.x += o.x; this.y += o.y; this.z += o.z; }
    return this;
  }
  sub(o: Vec3): this { this.x -= o.x; this.y -= o.y; this.z -= o.z; return this; }
  scl(s: number): this { this.x *= s; this.y *= s; this.z *= s; return this; }
  scl3(x: number, y: number, z: number): this { this.x *= x; this.y *= y; this.z *= z; return this; }
  /** arc Vec3.scl + add pair used as add(vec, scalar) — this += o * s. */
  addScaled(o: Vec3, s: number): this {
    this.x += o.x * s; this.y += o.y * s; this.z += o.z * s;
    return this;
  }
  /** arc Vec3.sub(Vec3, float) — this -= o * s. */
  subScaled(o: Vec3, s: number): this {
    this.x -= o.x * s; this.y -= o.y * s; this.z -= o.z * s;
    return this;
  }
  len(): number { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  len2(): number { return this.x * this.x + this.y * this.y + this.z * this.z; }
  nor(): this { const l = this.len(); if (l !== 0) { this.x /= l; this.y /= l; this.z /= l; } return this; }
  dst(o: Vec3): number { return Math.sqrt(this.dst2(o)); }
  dst2(o: Vec3): number {
    const a = this.x - o.x, b = this.y - o.y, c = this.z - o.z;
    return a * a + b * b + c * c;
  }
  dot(o: Vec3): number { return this.x * o.x + this.y * o.y + this.z * o.z; }
  /** arc Vec3.crs — right-handed cross product. */
  crs(o: Vec3): this { return this.crs3(o.x, o.y, o.z); }
  crs3(x: number, y: number, z: number): this {
    const nx = this.y * z - this.z * y;
    const ny = this.z * x - this.x * z;
    const nz = this.x * y - this.y * x;
    return this.set(nx, ny, nz);
  }
  isZero(margin = 0): boolean { return this.len2() < margin; }
  setLength(len: number): this {
    const l = this.len();
    return l === 0 ? this : this.scl(len / l);
  }
  /** arc Vec3.lerp. */
  lerp(target: Vec3, alpha: number): this {
    this.x += (target.x - this.x) * alpha;
    this.y += (target.y - this.y) * alpha;
    this.z += (target.z - this.z) * alpha;
    return this;
  }
  /** arc Vec3.slerp (geometric spherical interpolation; falls back to lerp
   *  when nearly collinear — Java Vec3.java L467-495 same behavior). */
  slerp(target: Vec3, alpha: number): this {
    if (alpha === 0) return this;
    const dot = Mathf_clamp(this.dot(target) / (this.len() * target.len()), -1, 1);
    if (dot > 0.999_999) return this.lerp(target, alpha);
    const theta = Math.acos(dot) * alpha;
    const w = new Vec3().setv(this).add(new Vec3().setv(target).scl(-dot)).nor();
    return this.setv(new Vec3().setv(this).scl(Math.cos(theta)).add(w.scl(Math.sin(theta))));
  }
  /** arc Vec3.angle(Vec3 other) — degrees between the two vectors (0..180). */
  angleTo(o: Vec3): number {
    return Math.acos(Mathf_clamp(this.dot(o) / (this.len() * o.len()), -1, 1)) * Mathf_degRad;
  }

  /**
   * arc Vec3.rotate(axis, degrees) — Rodrigues rotation by **−degrees**
   * (see file header). Axis must be unit length.
   * Java: Vec3.java L437-441 → Mat.java L221-243 + Vec3.java L414-418.
   */
  rotate(axis: Vec3, degrees: number): this {
    const rad = -degrees * (Math.PI / 180); // negated: arc transpose-multiply
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const kx = axis.x, ky = axis.y, kz = axis.z;
    const cx = ky * this.z - kz * this.y;
    const cy = kz * this.x - kx * this.z;
    const cz = kx * this.y - ky * this.x;
    const dot = kx * this.x + ky * this.y + kz * this.z;
    return this.set(
      this.x * cos + cx * sin + kx * dot * (1 - cos),
      this.y * cos + cy * sin + ky * dot * (1 - cos),
      this.z * cos + cz * sin + kz * dot * (1 - cos),
    );
  }
}

/** arc Vec3.Y. */
export const V3_Y = new Vec3(0, 1, 0);
/** arc Vec3.Zero. */
export const V3_ZERO = new Vec3(0, 0, 0);

function Mathf_clamp(v: number, min: number, max: number): number { return v < min ? min : v > max ? max : v; }
const Mathf_degRad = 180 / Math.PI;

/** 4×4 column-major matrix (GLSL layout) — arc.math.geom.Mat3D subset. */
export class Mat3D {
  /** column-major values (M_ij = column i, row j — GLSL layout). */
  readonly val = new Float32Array(16);

  idt(): this {
    this.val.fill(0);
    this.val[0] = this.val[5] = this.val[10] = this.val[15] = 1;
    return this;
  }

  set(o: Mat3D): this {
    this.val.set(o.val);
    return this;
  }

  /** this = this · matrix (Mat3D.java L341-344 → static mul L1234-1252). */
  mul(matrix: Mat3D): this {
    const a = this.val, b = matrix.val, t = MUL_SCRATCH;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        t[c * 4 + r] =
          a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    this.val.set(t);
    return this;
  }

  /** General 4×4 inverse (Mat3D.java L414+ cofactor expansion). Returns this;
   *  throws on singular matrices like Java. */
  inv(): this {
    const v = this.val;
    // cofactor-based inverse (same expansion as Mat3D.inv)
    const a2323 = v[10] * v[15] - v[11] * v[14];
    const a1323 = v[9] * v[15] - v[11] * v[13];
    const a1223 = v[9] * v[14] - v[10] * v[13];
    const a0323 = v[8] * v[15] - v[11] * v[12];
    const a0223 = v[8] * v[14] - v[10] * v[12];
    const a0123 = v[8] * v[13] - v[9] * v[12];
    const a2313 = v[6] * v[15] - v[7] * v[14];
    const a1313 = v[5] * v[15] - v[7] * v[13];
    const a1213 = v[5] * v[14] - v[6] * v[13];
    const a0313 = v[4] * v[15] - v[7] * v[12];
    const a0213 = v[4] * v[14] - v[6] * v[12];
    const a0113 = v[4] * v[13] - v[5] * v[12];
    const a2312 = v[6] * v[11] - v[7] * v[10];
    const a1312 = v[5] * v[11] - v[7] * v[9];
    const a1212 = v[5] * v[10] - v[6] * v[9];
    const a0312 = v[4] * v[11] - v[7] * v[8];
    const a0212 = v[4] * v[10] - v[6] * v[8];
    const a0112 = v[4] * v[9] - v[5] * v[8];
    const det =
      v[0] * (v[5] * a2323 - v[6] * a1323 + v[7] * a1223) -
      v[1] * (v[4] * a2323 - v[6] * a0323 + v[7] * a0223) +
      v[2] * (v[4] * a1323 - v[5] * a0323 + v[7] * a0123) -
      v[3] * (v[4] * a1223 - v[5] * a0223 + v[6] * a0123);
    if (det === 0) throw new Error('Mat3D.inv: non-invertible matrix');
    const invDet = 1 / det;
    const o = INV_SCRATCH;
    o[0] = invDet * (v[5] * a2323 - v[6] * a1323 + v[7] * a1223);
    o[1] = invDet * -(v[1] * a2323 - v[2] * a1323 + v[3] * a1223);
    o[2] = invDet * (v[1] * a2313 - v[2] * a1313 + v[3] * a1213);
    o[3] = invDet * -(v[1] * a2312 - v[2] * a1312 + v[3] * a1212);
    o[4] = invDet * -(v[4] * a2323 - v[6] * a0323 + v[7] * a0223);
    o[5] = invDet * (v[0] * a2323 - v[2] * a0323 + v[3] * a0223);
    o[6] = invDet * -(v[0] * a2313 - v[2] * a0313 + v[3] * a0213);
    o[7] = invDet * (v[0] * a2312 - v[2] * a0312 + v[3] * a0212);
    o[8] = invDet * (v[4] * a1323 - v[5] * a0323 + v[7] * a0123);
    o[9] = invDet * -(v[0] * a1323 - v[1] * a0323 + v[3] * a0123);
    o[10] = invDet * (v[0] * a1313 - v[1] * a0313 + v[3] * a0113);
    o[11] = invDet * -(v[0] * a1312 - v[1] * a0312 + v[3] * a0112);
    o[12] = invDet * -(v[4] * a1223 - v[5] * a0223 + v[6] * a0123);
    o[13] = invDet * (v[0] * a1223 - v[1] * a0223 + v[2] * a0123);
    o[14] = invDet * -(v[0] * a1213 - v[1] * a0213 + v[2] * a0113);
    o[15] = invDet * (v[0] * a1212 - v[1] * a0212 + v[2] * a0112);
    this.val.set(o);
    return this;
  }

  /** Mat3D.setToProjection(near, far, fovy, aspectRatio) (L506-529).
   *  (M_ij = row i / column j: M22→idx10, M32→idx11 = −1, M23→idx14.) */
  setToProjection(near: number, far: number, fovy: number, aspectRatio: number): this {
    this.idt();
    const fd = 1 / Math.tan((fovy * (Math.PI / 180)) / 2);
    const a1 = (far + near) / (near - far);
    const a2 = (2 * far * near) / (near - far);
    const v = this.val;
    v[0] = fd / aspectRatio; // M00
    v[5] = fd; // M11
    v[10] = a1; // M22
    v[11] = -1; // M32 (w row)
    v[14] = a2; // M23 (z translation)
    v[15] = 0; // M33
    return this;
  }

  /** Mat3D.setToTranslation(x, y, z) (L686-692). */
  setToTranslation(x: number, y: number, z: number): this {
    this.idt();
    this.val[12] = x; this.val[13] = y; this.val[14] = z;
    return this;
  }

  /**
   * Mat3D.rotate(axis, degrees) — post-multiplies an axis rotation. Java goes
   * through a Quat (L744-750 → set(quat) L184-211: val[M01] = xy − wz, the
   * standard right-handed quaternion matrix), so as a GLSL matrix this is the
   * standard rotation by +degrees (see file header).
   */
  rotate(axis: Vec3, degrees: number): this {
    const rad = degrees * (Math.PI / 180);
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const { x, y, z } = axis;
    const oc = 1 - cos;
    const r = ROT_SCRATCH;
    // Java Mat3D.rotate (L1456-1461) → quat.set(axis,deg) → rotate(quat):
    // a full 4x4 matrix multiply. The scratch must re-base to identity each
    // call — Mat3D's zero-arg constructor leaves val all-zero (unlike Java
    // Mat3D() which is identity, Mat3D.java L79-84), so without idt() the
    // translation column AND val[15] (M33) stay 0 → degenerate matrix →
    // every .rotate() product clips to nothing (W12-R2 R1, critical).
    r.idt();
    const v = r.val;
    v[0] = oc * x * x + cos;         // M00
    v[4] = oc * x * y - z * sin;     // M01
    v[8] = oc * z * x + y * sin;     // M02
    v[1] = oc * x * y + z * sin;     // M10
    v[5] = oc * y * y + cos;         // M11
    v[9] = oc * y * z - x * sin;     // M12
    v[2] = oc * z * x - y * sin;     // M20
    v[6] = oc * y * z + x * sin;     // M21
    v[10] = oc * z * z + cos;        // M22
    return this.mul(r);
  }

  /** Mat3D.setToLookAt(direction, up) (L885-902) — rotation-only view basis.
   *  Writes the basis as matrix ROWS (val[M00..M02] = vex row etc.). */
  private setToLookAtBasis(direction: Vec3, up: Vec3): this {
    const vez = LOOK_VEZ.setv(direction).nor();
    const vex = LOOK_VEX.setv(direction).nor().crs(up).nor();
    const vey = LOOK_VEY.setv(vex).crs(vez).nor();
    this.idt();
    const v = this.val;
    v[0] = vex.x; v[4] = vex.y; v[8] = vex.z;   // row 0 = vex
    v[1] = vey.x; v[5] = vey.y; v[9] = vey.z;   // row 1 = vey
    v[2] = -vez.x; v[6] = -vez.y; v[10] = -vez.z; // row 2 = -vez
    return this;
  }

  /** Mat3D.setToLookAt(position, target, up) (L914-918). */
  setToLookAt(position: Vec3, target: Vec3, up: Vec3): this {
    const tmp = LOOK_DIR.setv(target).sub(position);
    this.setToLookAtBasis(tmp, up);
    return this.mul(TRANS_SCRATCH.setToTranslation(-position.x, -position.y, -position.z));
  }

  /** Mat3D.prj(mat, vec) — transform + w-divide (L1279-1287), GLSL layout. */
  static prj(mat: Mat3D, vec: Vec3): Vec3 {
    const m = mat.val;
    const invw = 1 / (vec.x * m[3] + vec.y * m[7] + vec.z * m[11] + m[15]);
    const x = (vec.x * m[0] + vec.y * m[4] + vec.z * m[8] + m[12]) * invw;
    const y = (vec.x * m[1] + vec.y * m[5] + vec.z * m[9] + m[13]) * invw;
    const z = (vec.x * m[2] + vec.y * m[6] + vec.z * m[10] + m[14]) * invw;
    return vec.set(x, y, z);
  }
}

// Scratch objects for the per-frame matrix path (Java: arc mutates in place /
// Tmp statics — Camera3D.update runs every rendered frame, so mul/inv/rotate/
// setToLookAt must stay allocation-free; W11-R6 D10). Each scratch is used by
// exactly one non-reentrant method.
const MUL_SCRATCH = new Float32Array(16);
const INV_SCRATCH = new Float32Array(16);
const ROT_SCRATCH = new Mat3D();
const TRANS_SCRATCH = new Mat3D();
const LOOK_DIR = new Vec3();
const LOOK_VEX = new Vec3();
const LOOK_VEY = new Vec3();
const LOOK_VEZ = new Vec3();

/** Ray for picking (arc.math.geom.Ray subset). */
export class Ray {
  constructor(public origin = new Vec3(), public direction = new Vec3()) {}
  set(origin: Vec3, direction: Vec3): this {
    this.origin.setv(origin);
    this.direction.setv(direction);
    return this;
  }
  cpy(): Ray { return new Ray(this.origin.cpy(), this.direction.cpy()); }
}

/**
 * Camera3D — 1:1 port (Arc/extensions/g3d/.../Camera3D.java).
 * Screen coordinates for project()/unproject()/getPickRay() are y-UP
 * (origin bottom-left) — see the file header for the port-space conversion.
 */
export class Camera3D {
  /** field of view (PlanetRenderer ctor sets 60). */
  fov = 67;
  /** near clipping plane (PlanetRenderer ctor sets far = 150; near stays 1). */
  near = 1;
  far = 100;
  /** viewport size */
  width = 0;
  height = 0;
  readonly position = new Vec3();
  readonly direction = new Vec3(0, 0, -1);
  readonly up = new Vec3(0, 1, 0);

  readonly combined = new Mat3D();
  readonly projection = new Mat3D();
  readonly view = new Mat3D();
  readonly invProjectionView = new Mat3D();

  /** frustum planes (left/right/bottom/top/near/far) extracted from combined. */
  private readonly planes: Float32Array[] = Array.from({ length: 6 }, () => new Float32Array(4));
  /** Gribb-Hartmann rows (hoisted — updateFrustum runs every frame; R6-D10). */
  private static readonly FRUSTUM_ROWS: ReadonlyArray<Float32Array> = Array.from(
    { length: 6 }, () => new Float32Array(4),
  );

  private readonly tmpVec = new Vec3();
  private readonly ray = new Ray(new Vec3(), new Vec3());

  /** Camera3D.update() (L39-50). */
  update(): void {
    this.projection.setToProjection(Math.abs(this.near), Math.abs(this.far), this.fov, this.width / this.height);
    this.view.setToLookAt(this.position, this.tmpVec.setv(this.position).add(this.direction), this.up);
    this.combined.set(this.projection).mul(this.view);
    this.invProjectionView.set(this.combined).inv();
    this.updateFrustum();
  }

  /** Camera3D.resize (L52-55). */
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Camera3D.lookAt(x,y,z) (L57-71). */
  lookAt(x: number, y: number, z: number): void {
    this.tmpVec.set(x, y, z).sub(this.position).nor();
    if (!this.tmpVec.isZero()) {
      const dot = this.tmpVec.dot(this.up); // up and direction must ALWAYS be orthonormal vectors
      if (Math.abs(dot - 1) < 1e-9) {
        // Collinear
        this.up.setv(this.direction).scl(-1);
      } else if (Math.abs(dot + 1) < 1e-9) {
        // Collinear opposite
        this.up.setv(this.direction);
      }
      this.direction.setv(this.tmpVec);
      this.normalizeUp();
    }
  }

  /** Camera3D.normalizeUp() (L85-88). */
  normalizeUp(): void {
    this.tmpVec.setv(this.direction).crs(this.up);
    this.up.setv(this.tmpVec).crs(this.direction).nor();
  }

  /**
   * Camera3D.unproject (L104-113) — screen (bottom-left origin, y-up) → world.
   * z=0 → near plane, z=1 → far plane. Writes through to `screenCoords`.
   */
  unproject(screenCoords: Vec3, viewportX: number, viewportY: number, viewportWidth: number, viewportHeight: number): Vec3 {
    let x = screenCoords.x, y = screenCoords.y;
    x -= viewportX;
    y -= viewportY;
    screenCoords.x = (2 * x) / viewportWidth - 1;
    screenCoords.y = (2 * y) / viewportHeight - 1;
    screenCoords.z = 2 * screenCoords.z - 1;
    Mat3D.prj(this.invProjectionView, screenCoords);
    return screenCoords;
  }

  /** Camera3D.project (L154-160) — world → screen (bottom-left origin, y-up). */
  project(worldCoords: Vec3, viewportX: number, viewportY: number, viewportWidth: number, viewportHeight: number): Vec3 {
    Mat3D.prj(this.combined, worldCoords);
    worldCoords.x = (viewportWidth * (worldCoords.x + 1)) / 2 + viewportX;
    worldCoords.y = (viewportHeight * (worldCoords.y + 1)) / 2 + viewportY;
    worldCoords.z = (worldCoords.z + 1) / 2;
    return worldCoords;
  }

  /** Camera3D.getPickRay(screenX, screenY, …) (L176-181). */
  getPickRay(screenX: number, screenY: number, viewportX = 0, viewportY = 0, viewportWidth = this.width, viewportHeight = this.height): Ray {
    this.unproject(this.ray.origin.set(screenX, screenY, 0), viewportX, viewportY, viewportWidth, viewportHeight);
    this.unproject(this.ray.direction.set(screenX, screenY, 1), viewportX, viewportY, viewportWidth, viewportHeight);
    this.ray.direction.sub(this.ray.origin).nor();
    return this.ray;
  }

  /**
   * Frustum culling (arc Frustum.containsSphere equivalent). Deviation: planes
   * are extracted from `combined` (Gribb-Hartmann) instead of Java's
   * invProjectionView bookkeeping — same visible result.
   */
  containsSphere(x: number, y: number, z: number, radius: number): boolean {
    for (const p of this.planes) {
      if (p[0] * x + p[1] * y + p[2] * z + p[3] < -radius) return false;
    }
    return true;
  }

  private updateFrustum(): void {
    const m = this.combined.val;
    // rows of the standard clip-space test for each plane (column-major m)
    const rows = Camera3D.FRUSTUM_ROWS;
    rows[0]![0] = m[3] + m[0]; rows[0]![1] = m[7] + m[4]; rows[0]![2] = m[11] + m[8]; rows[0]![3] = m[15] + m[12]; // left
    rows[1]![0] = m[3] - m[0]; rows[1]![1] = m[7] - m[4]; rows[1]![2] = m[11] - m[8]; rows[1]![3] = m[15] - m[12]; // right
    rows[2]![0] = m[3] + m[1]; rows[2]![1] = m[7] + m[5]; rows[2]![2] = m[11] + m[9]; rows[2]![3] = m[15] + m[13]; // bottom
    rows[3]![0] = m[3] - m[1]; rows[3]![1] = m[7] - m[5]; rows[3]![2] = m[11] - m[9]; rows[3]![3] = m[15] - m[13]; // top
    rows[4]![0] = m[3] + m[2]; rows[4]![1] = m[7] + m[6]; rows[4]![2] = m[11] + m[10]; rows[4]![3] = m[15] + m[14]; // near
    rows[5]![0] = m[3] - m[2]; rows[5]![1] = m[7] - m[6]; rows[5]![2] = m[11] - m[10]; rows[5]![3] = m[15] - m[14]; // far
    for (let i = 0; i < 6; i++) {
      const row = rows[i]!;
      const len = Math.hypot(row[0]!, row[1]!, row[2]!) || 1;
      const p = this.planes[i]!;
      p[0] = row[0]! / len; p[1] = row[1]! / len; p[2] = row[2]! / len; p[3] = row[3]! / len;
    }
  }
}

/**
 * Intersector3D.intersectRaySphere (arc.math.geom.Intersector3D) — used by
 * Planet.intersect for sector picking. Returns the intersection point or null.
 */
export function intersectRaySphere(ray: Ray, sphereCenter: Vec3, sphereRadius: number, out: Vec3): Vec3 | null {
  const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
  const ox = ray.origin.x - sphereCenter.x, oy = ray.origin.y - sphereCenter.y, oz = ray.origin.z - sphereCenter.z;
  const b = 2 * (ox * dx + oy * dy + oz * dz);
  const c = ox * ox + oy * oy + oz * oz - sphereRadius * sphereRadius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const distSqrt = Math.sqrt(disc);
  const t0 = (-b - distSqrt) / 2;
  const t1 = (-b + distSqrt) / 2;
  let t: number;
  if (t0 >= 0) t = t0;
  else if (t1 >= 0) t = t1;
  else return null;
  return out.set(ray.origin.x + dx * t, ray.origin.y + dy * t, ray.origin.z + dz * t);
}
