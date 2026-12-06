/**
 * Port of arc.util.noise: Simplex, Ridged (+ VectorTable) and Noise (Perlin).
 *
 * Faithful notes:
 * - arc's Simplex is *stateless*: it hashes (seed, coordinate) with the integer
 *   hash `perm()` below, so there is no permutation table on the Java side.
 *   The static methods here (raw2d/noise2d/...) are exact ports used by the
 *   planet generators (e.g. SerpuloPlanetGenerator calls Simplex.noise3d).
 * - The `Simplex` class below is the web-port convenience wrapper: it fixes a
 *   seed (number | bigint | string) so callers get instance methods noise2D()
 *   etc. with deterministic per-seed behavior.
 * - The permutation-table-from-seed design lives in arc's Perlin `Noise` class
 *   (arc/util/noise/Noise.java), which shuffles its `p` table with
 *   java.util.Random — ported here using our Java-compatible `Rand` LCG.
 * - Integer hash arithmetic uses Math.imul/|0 for Java int overflow semantics.
 * - Java float arithmetic is reproduced where the sources use it: multi-octave
 *   results are (float) casts (Math.fround), arc Mathf.PI/PI2 are float
 *   constants, and Perlin Noise divides its float params before use. Verified
 *   BIT-EXACT against the arc Java sources run on a JVM (29 reference values).
 *   Call sites porting Java code that used float literals (e.g. 0.03f, 1f/55f)
 *   must pass Math.fround(...) to reproduce them exactly.
 */
import { Rand } from './math';
import { javaHash } from './struct';

const PI = Math.fround(3.1415927); // arc Mathf.PI (float)
const PI2 = PI * 2; // arc Mathf.PI2 (float; exact ×2)

/** Normalizes any seed form to a Java int (32-bit). */
function toIntSeed(seed: number | bigint | string): number {
  if (typeof seed === 'string') return javaHash(seed);
  if (typeof seed === 'bigint') {
    // fold the 64 bits into 32: low XOR high (BigInt() calls keep ES2017 target happy)
    const low = BigInt.asIntN(32, seed & BigInt(0xffffffff));
    const high = BigInt.asIntN(32, seed >> BigInt(32));
    return Number(BigInt.asIntN(32, low ^ high));
  }
  return Math.trunc(seed) | 0;
}

/** arc.util.noise.Simplex — 2D/3D/4D simplex noise, all statics (exact port). */
export class Simplex {
  static readonly grad3: readonly (readonly [number, number, number])[] = [
    [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
    [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
    [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
  ];

  static readonly grad4: readonly (readonly [number, number, number, number])[] = [
    [0, 1, 1, 1], [0, 1, 1, -1], [0, 1, -1, 1], [0, 1, -1, -1],
    [0, -1, 1, 1], [0, -1, 1, -1], [0, -1, -1, 1], [0, -1, -1, -1],
    [1, 0, 1, 1], [1, 0, 1, -1], [1, 0, -1, 1], [1, 0, -1, -1],
    [-1, 0, 1, 1], [-1, 0, 1, -1], [-1, 0, -1, 1], [-1, 0, -1, -1],
    [1, 1, 0, 1], [1, 1, 0, -1], [1, -1, 0, 1], [1, -1, 0, -1],
    [-1, 1, 0, 1], [-1, 1, 0, -1], [-1, -1, 0, 1], [-1, -1, 0, -1],
    [1, 1, 1, 0], [1, 1, -1, 0], [1, -1, 1, 0], [1, -1, -1, 0],
    [-1, 1, 1, 0], [-1, 1, -1, 0], [-1, -1, 1, 0], [-1, -1, -1, 0],
  ];

  static readonly simplex: readonly (readonly [number, number, number, number])[] = [
    [0, 1, 2, 3], [0, 1, 3, 2], [0, 0, 0, 0], [0, 2, 3, 1], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [1, 2, 3, 0],
    [0, 2, 1, 3], [0, 0, 0, 0], [0, 3, 1, 2], [0, 3, 2, 1], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [1, 3, 2, 0],
    [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0],
    [1, 2, 0, 3], [0, 0, 0, 0], [1, 3, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [2, 3, 0, 1], [2, 3, 1, 0],
    [1, 0, 2, 3], [1, 0, 3, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [2, 0, 3, 1], [0, 0, 0, 0], [2, 1, 3, 0],
    [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0],
    [2, 0, 1, 3], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [3, 0, 1, 2], [3, 0, 2, 1], [0, 0, 0, 0], [3, 1, 2, 0],
    [2, 1, 0, 3], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [3, 1, 0, 2], [0, 0, 0, 0], [3, 2, 0, 1], [3, 2, 1, 0],
  ];

  /** Seed fixed for this instance (Java int). */
  readonly seed: number;

  constructor(seed: number | bigint | string) {
    this.seed = toIntSeed(seed);
  }

  // ------------------------------------------------------------------
  // Instance API (seeded convenience wrapper)
  // ------------------------------------------------------------------

  /** Raw 2D simplex noise in [-1, 1]. */
  noise2D(x: number, y: number): number {
    return Simplex.raw2d(this.seed, x, y);
  }

  /** Raw 3D simplex noise in [-1, 1]. */
  noise3D(x: number, y: number, z: number): number {
    return Simplex.raw3d(this.seed, x, y, z);
  }

  /** Raw 4D simplex noise in [-1, 1] (4D raw noise is unseeded in arc, like Java). */
  noise4D(x: number, y: number, z: number, w: number): number {
    return Simplex.raw4d(x, y, z, w);
  }

  /** Multi-octave 2D noise, result in [0, 1]. */
  octave2D(octaves: number, persistence: number, scale: number, x: number, y: number): number {
    return Simplex.noise2d(this.seed, octaves, persistence, scale, x, y);
  }

  /** Multi-octave 3D noise, result in [0, 1]. */
  octave3D(octaves: number, persistence: number, scale: number, x: number, y: number, z: number): number {
    return Simplex.noise3d(this.seed, octaves, persistence, scale, x, y, z);
  }

  /** Ridged 2D noise (arc.util.noise.Ridged), result roughly in [-1, 1]. */
  ridged2D(x: number, y: number, octaves = 1, persistence = 0.5, frequency = 1): number {
    return Ridged.noise2d(this.seed, x, y, octaves, persistence, frequency);
  }

  /** Ridged 3D noise (arc.util.noise.Ridged), result roughly in [-1, 1]. */
  ridged3D(x: number, y: number, z: number, octaves = 1, persistence = 0.5, frequency = 1): number {
    return Ridged.noise3d(this.seed, x, y, z, octaves, frequency);
  }

  /** Tiled 4D-based 2D noise over a w×h region (unscaled by `scl`). */
  tiled(x: number, y: number, x1: number, y1: number, w: number, h: number, scl: number): number {
    return Simplex.rawTiled(x, y, x1, y1, w, h, scl);
  }

  // ------------------------------------------------------------------
  // Static port of arc.util.noise.Simplex (exact Java semantics)
  // ------------------------------------------------------------------

  /** 2D Multi-octave Simplex noise. Higher persistence adds more of each octave. Result in [0, 1]. */
  static noise2d(seed: number, octaves: number, persistence: number, scale: number, x: number, y: number): number {
    let total = 0;
    let frequency = scale;
    let amplitude = 1;
    let maxAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      total += ((Simplex.raw2d(seed, x * frequency, y * frequency) + 1) / 2) * amplitude;

      frequency *= 2;
      maxAmplitude += amplitude;
      amplitude *= persistence;
    }

    return Math.fround(total / maxAmplitude); // Java: (float) cast
  }

  /** 3D Multi-octave Simplex noise. Result in [0, 1]. */
  static noise3d(seed: number, octaves: number, persistence: number, scale: number, x: number, y: number, z: number): number {
    let total = 0;
    let frequency = scale;
    let amplitude = 1;
    let maxAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      total += ((Simplex.raw3d(seed, x * frequency, y * frequency, z * frequency) + 1) / 2) * amplitude;

      frequency *= 2;
      maxAmplitude += amplitude;
      amplitude *= persistence;
    }

    return Math.fround(total / maxAmplitude); // Java: (float) cast
  }

  /** 4D Multi-octave Simplex noise (unseeded in arc). Result in [-1, 1]. */
  static noise4d(octaves: number, persistence: number, scale: number, x: number, y: number, z: number, w: number): number {
    let total = 0;
    let frequency = scale;
    let amplitude = 1;
    let maxAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      total += Simplex.raw4d(x * frequency, y * frequency, z * frequency, w * frequency) * amplitude;

      frequency *= 2;
      maxAmplitude += amplitude;
      amplitude *= persistence;
    }

    return Math.fround(total / maxAmplitude); // Java: (float) cast
  }

  /** 2D raw Simplex noise, in [-1, 1]. */
  static raw2d(seed: number, x: number, y: number): number {
    // Noise contributions from the three corners
    let n0: number, n1: number, n2: number;

    // Skew the input space to determine which simplex cell we're in
    const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
    // Hairy factor for 2D
    const s = (x + y) * F2;
    const i = Simplex.fastfloor(x + s);
    const j = Simplex.fastfloor(y + s);

    const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
    const t = (i + j) * G2;
    // Unskew the cell origin back to (x,y) space
    const X0 = i - t;
    const Y0 = j - t;
    // The x,y distances from the cell origin
    const x0 = x - X0;
    const y0 = y - Y0;

    // For the 2D case, the simplex shape is an equilateral triangle.
    // Determine which simplex we are in.
    let i1: number, j1: number; // Offsets for second (middle) corner of simplex in (i,j) coords
    if (x0 > y0) {
      i1 = 1; j1 = 0;
    } else {
      i1 = 0; j1 = 1;
    }

    const x1 = x0 - i1 + G2; // Offsets for middle corner in (x,y) unskewed coords
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1.0 + 2.0 * G2; // Offsets for last corner in (x,y) unskewed coords
    const y2 = y0 - 1.0 + 2.0 * G2;

    // Work out the hashed gradient indices of the three simplex corners
    const ii = i & 255;
    const jj = j & 255;
    const gi0 = Simplex.perm(seed, ii + Simplex.perm(seed, jj)) % 12;
    const gi1 = Simplex.perm(seed, ii + i1 + Simplex.perm(seed, jj + j1)) % 12;
    const gi2 = Simplex.perm(seed, ii + 1 + Simplex.perm(seed, jj + 1)) % 12;

    // Calculate the contribution from the three corners
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 < 0) n0 = 0.0;
    else {
      t0 *= t0;
      n0 = t0 * t0 * Simplex.dot2(Simplex.grad3[gi0], x0, y0);
    }

    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 < 0) n1 = 0.0;
    else {
      t1 *= t1;
      n1 = t1 * t1 * Simplex.dot2(Simplex.grad3[gi1], x1, y1);
    }

    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 < 0) n2 = 0.0;
    else {
      t2 *= t2;
      n2 = t2 * t2 * Simplex.dot2(Simplex.grad3[gi2], x2, y2);
    }

    // Add contributions from each corner to get the final noise value, scaled to [-1,1].
    return 70.0 * (n0 + n1 + n2);
  }

  /** 3D raw Simplex noise, in [-1, 1]. */
  static raw3d(seed: number, x: number, y: number, z: number): number {
    let n0: number, n1: number, n2: number, n3: number; // Noise contributions from the four corners

    // Skew the input space to determine which simplex cell we're in
    const F3 = 1.0 / 3.0;
    const s = (x + y + z) * F3;
    const i = Simplex.fastfloor(x + s);
    const j = Simplex.fastfloor(y + s);
    const k = Simplex.fastfloor(z + s);

    const G3 = 1.0 / 6.0;
    const t = (i + j + k) * G3;
    const X0 = i - t; // Unskew the cell origin back to (x,y,z) space
    const Y0 = j - t;
    const Z0 = k - t;
    const x0 = x - X0; // The x,y,z distances from the cell origin
    const y0 = y - Y0;
    const z0 = z - Z0;

    // Determine which simplex we are in (six orderings).
    let i1: number, j1: number, k1: number; // Offsets for second corner
    let i2: number, j2: number, k2: number; // Offsets for third corner

    if (x0 >= y0) {
      if (y0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      } else if (x0 >= z0) {
        i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1;
      } else {
        i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1;
      }
    } else { // x0<y0
      if (y0 < z0) {
        i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1;
      } else if (x0 < z0) {
        i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1;
      } else {
        i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0;
      }
    }

    const x1 = x0 - i1 + G3; // Offsets for second corner in (x,y,z) coords
    const y1 = y0 - j1 + G3;
    const z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2.0 * G3; // Offsets for third corner in (x,y,z) coords
    const y2 = y0 - j2 + 2.0 * G3;
    const z2 = z0 - k2 + 2.0 * G3;
    const x3 = x0 - 1.0 + 3.0 * G3; // Offsets for last corner in (x,y,z) coords
    const y3 = y0 - 1.0 + 3.0 * G3;
    const z3 = z0 - 1.0 + 3.0 * G3;

    // Work out the hashed gradient indices of the four simplex corners
    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    const gi0 = Simplex.perm(seed, ii + Simplex.perm(seed, jj + Simplex.perm(seed, kk))) % 12;
    const gi1 = Simplex.perm(seed, ii + i1 + Simplex.perm(seed, jj + j1 + Simplex.perm(seed, kk + k1))) % 12;
    const gi2 = Simplex.perm(seed, ii + i2 + Simplex.perm(seed, jj + j2 + Simplex.perm(seed, kk + k2))) % 12;
    const gi3 = Simplex.perm(seed, ii + 1 + Simplex.perm(seed, jj + 1 + Simplex.perm(seed, kk + 1))) % 12;

    // Calculate the contribution from the four corners
    let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (t0 < 0) n0 = 0.0;
    else {
      t0 *= t0;
      n0 = t0 * t0 * Simplex.dot3(Simplex.grad3[gi0], x0, y0, z0);
    }

    let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (t1 < 0) n1 = 0.0;
    else {
      t1 *= t1;
      n1 = t1 * t1 * Simplex.dot3(Simplex.grad3[gi1], x1, y1, z1);
    }

    let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (t2 < 0) n2 = 0.0;
    else {
      t2 *= t2;
      n2 = t2 * t2 * Simplex.dot3(Simplex.grad3[gi2], x2, y2, z2);
    }

    let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (t3 < 0) n3 = 0.0;
    else {
      t3 *= t3;
      n3 = t3 * t3 * Simplex.dot3(Simplex.grad3[gi3], x3, y3, z3);
    }

    return 32.0 * (n0 + n1 + n2 + n3);
  }

  /** 4D raw Simplex noise, in [-1, 1]. */
  static raw4d(x: number, y: number, z: number, w: number): number {
    const F4 = (Math.sqrt(5.0) - 1.0) / 4.0;
    const G4 = (5.0 - Math.sqrt(5.0)) / 20.0;
    let n0: number, n1: number, n2: number, n3: number, n4: number;

    // Skew the (x,y,z,w) space to determine which cell of 24 simplices we're in
    const s = (x + y + z + w) * F4;
    const i = Simplex.fastfloor(x + s);
    const j = Simplex.fastfloor(y + s);
    const k = Simplex.fastfloor(z + s);
    const l = Simplex.fastfloor(w + s);
    const t = (i + j + k + l) * G4;
    const X0 = i - t;
    const Y0 = j - t;
    const Z0 = k - t;
    const W0 = l - t;

    const x0 = x - X0;
    const y0 = y - Y0;
    const z0 = z - Z0;
    const w0 = w - W0;

    // Six pair-wise comparisons between the coordinates pick the simplex.
    const c1 = x0 > y0 ? 32 : 0;
    const c2 = x0 > z0 ? 16 : 0;
    const c3 = y0 > z0 ? 8 : 0;
    const c4 = x0 > w0 ? 4 : 0;
    const c5 = y0 > w0 ? 2 : 0;
    const c6 = z0 > w0 ? 1 : 0;
    const c = c1 + c2 + c3 + c4 + c5 + c6;

    const sc = Simplex.simplex[c];

    // The number 3 is at the largest coordinate, 2 the second largest, 1 the second smallest.
    const i1 = sc[0] >= 3 ? 1 : 0, j1 = sc[1] >= 3 ? 1 : 0, k1 = sc[2] >= 3 ? 1 : 0, l1 = sc[3] >= 3 ? 1 : 0;
    const i2 = sc[0] >= 2 ? 1 : 0, j2 = sc[1] >= 2 ? 1 : 0, k2 = sc[2] >= 2 ? 1 : 0, l2 = sc[3] >= 2 ? 1 : 0;
    const i3 = sc[0] >= 1 ? 1 : 0, j3 = sc[1] >= 1 ? 1 : 0, k3 = sc[2] >= 1 ? 1 : 0, l3 = sc[3] >= 1 ? 1 : 0;

    const x1 = x0 - i1 + G4, y1 = y0 - j1 + G4, z1 = z0 - k1 + G4, w1 = w0 - l1 + G4;
    const x2 = x0 - i2 + 2.0 * G4, y2 = y0 - j2 + 2.0 * G4, z2 = z0 - k2 + 2.0 * G4, w2 = w0 - l2 + 2.0 * G4;
    const x3 = x0 - i3 + 3.0 * G4, y3 = y0 - j3 + 3.0 * G4, z3 = z0 - k3 + 3.0 * G4, w3 = w0 - l3 + 3.0 * G4;
    const x4 = x0 - 1.0 + 4.0 * G4, y4 = y0 - 1.0 + 4.0 * G4, z4 = z0 - 1.0 + 4.0 * G4, w4 = w0 - 1.0 + 4.0 * G4;

    // Work out the hashed gradient indices of the five simplex corners
    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    const ll = l & 255;
    const gi0 = (ii + (jj + (kk + ll))) % 32;
    const gi1 = (ii + i1 + (jj + j1 + (kk + k1 + (ll + l1)))) % 32;
    const gi2 = (ii + i2 + (jj + j2 + (kk + k2 + (ll + l2)))) % 32;
    const gi3 = (ii + i3 + (jj + j3 + (kk + k3 + (ll + l3)))) % 32;
    const gi4 = (ii + 1 + (jj + 1 + (kk + 1 + (ll + 1)))) % 32;

    let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0 - w0 * w0;
    if (t0 < 0) n0 = 0.0;
    else {
      t0 *= t0;
      n0 = t0 * t0 * Simplex.dot4(Simplex.grad4[gi0], x0, y0, z0, w0);
    }

    let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1 - w1 * w1;
    if (t1 < 0) n1 = 0.0;
    else {
      t1 *= t1;
      n1 = t1 * t1 * Simplex.dot4(Simplex.grad4[gi1], x1, y1, z1, w1);
    }

    let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2 - w2 * w2;
    if (t2 < 0) n2 = 0.0;
    else {
      t2 *= t2;
      n2 = t2 * t2 * Simplex.dot4(Simplex.grad4[gi2], x2, y2, z2, w2);
    }

    let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3 - w3 * w3;
    if (t3 < 0) n3 = 0.0;
    else {
      t3 *= t3;
      n3 = t3 * t3 * Simplex.dot4(Simplex.grad4[gi3], x3, y3, z3, w3);
    }

    let t4 = 0.6 - x4 * x4 - y4 * y4 - z4 * z4 - w4 * w4;
    if (t4 < 0) n4 = 0.0;
    else {
      t4 *= t4;
      n4 = t4 * t4 * Simplex.dot4(Simplex.grad4[gi4], x4, y4, z4, w4);
    }

    return 27.0 * (n0 + n1 + n2 + n3 + n4);
  }

  /** Tiled 2D noise over the rectangle (x1,y1)-(x1+w,y1+h), sampled at (x,y), scaled by scl. Uses raw 4D. */
  static rawTiled(x: number, y: number, x1: number, y1: number, w: number, h: number, scl: number): number {
    x /= scl;
    y /= scl;
    w /= scl;
    h /= scl;

    const x2 = x1 + w, y2 = y1 + h;

    const s = x / w, t = y / h;
    const dx = x2 - x1, dy = y2 - y1;

    const nx = x1 + Math.cos(s * 2 * PI) * dx / PI2;
    const ny = y1 + Math.cos(t * 2 * PI) * dy / PI2;
    const nz = x1 + Math.sin(s * 2 * PI) * dx / PI2;
    const nw = y1 + Math.sin(t * 2 * PI) * dy / PI2;

    return Simplex.raw4d(nx, ny, nz, nw);
  }

  /** Hash: seed (any) + x (masked to 0-255) → 0-255. Java int arithmetic. */
  static perm(seed: number, x: number): number {
    let h = Math.imul(x & 255, 0x45d9f3b) | 0;
    h = Math.imul((h >>> 16) ^ h, (0x45d9f3b + seed) | 0) | 0;
    h = ((h >>> 16) ^ h) | 0;
    return h & 0xff;
  }

  /** Java fastfloor: (int)x when positive, (int)x - 1 otherwise. */
  static fastfloor(x: number): number {
    return x > 0 ? Math.trunc(x) : Math.trunc(x) - 1;
  }

  private static dot2(g: readonly [number, number, number], x: number, y: number): number {
    return g[0] * x + g[1] * y;
  }

  private static dot3(g: readonly [number, number, number], x: number, y: number, z: number): number {
    return g[0] * x + g[1] * y + g[2] * z;
  }

  private static dot4(g: readonly [number, number, number, number], x: number, y: number, z: number, w: number): number {
    return g[0] * x + g[1] * y + g[2] * z + g[3] * w;
  }
}

/** arc.util.noise.VectorTable — 256 random unit-ish gradient vectors (x,y,z triples). */
const randomVectors: readonly number[] = [
  -0.763874, -0.596439, -0.246489,
  0.396055, 0.904518, -0.158073,
  -0.499004, -0.8665, -0.0131631,
  0.468724, -0.824756, 0.316346,
  0.829598, 0.43195, 0.353816,
  -0.454473, 0.629497, -0.630228,
  -0.162349, -0.869962, -0.465628,
  0.932805, 0.253451, 0.256198,
  -0.345419, 0.927299, -0.144227,
  -0.715026, -0.293698, -0.634413,
  -0.245997, 0.717467, -0.651711,
  -0.967409, -0.250435, -0.037451,
  0.901729, 0.397108, -0.170852,
  0.892657, -0.0720622, -0.444938,
  0.0260084, -0.0361701, 0.999007,
  0.949107, -0.19486, 0.247439,
  0.471803, -0.807064, -0.355036,
  0.879737, 0.141845, 0.453809,
  0.570747, 0.696415, 0.435033,
  -0.141751, -0.988233, -0.0574584,
  -0.58219, -0.0303005, 0.812488,
  -0.60922, 0.239482, -0.755975,
  0.299394, -0.197066, -0.933557,
  -0.851615, -0.220702, -0.47544,
  0.848886, 0.341829, -0.403169,
  -0.156129, -0.687241, 0.709453,
  -0.665651, 0.626724, 0.405124,
  0.595914, -0.674582, 0.43569,
  0.171025, -0.509292, 0.843428,
  0.78605, 0.536414, -0.307222,
  0.18905, -0.791613, 0.581042,
  -0.294916, 0.844994, 0.446105,
  0.342031, -0.58736, -0.7335,
  0.57155, 0.7869, 0.232635,
  0.885026, -0.408223, 0.223791,
  -0.789518, 0.571645, 0.223347,
  0.774571, 0.31566, 0.548087,
  -0.79695, -0.0433603, -0.602487,
  -0.142425, -0.473249, -0.869339,
  -0.0698838, 0.170442, 0.982886,
  0.687815, -0.484748, 0.540306,
  0.543703, -0.534446, -0.647112,
  0.97186, 0.184391, -0.146588,
  0.707084, 0.485713, -0.513921,
  0.942302, 0.331945, 0.043348,
  0.499084, 0.599922, 0.625307,
  -0.289203, 0.211107, 0.9337,
  0.412433, -0.71667, -0.56239,
  0.87721, -0.082816, 0.47291,
  -0.420685, -0.214278, 0.881538,
  0.752558, -0.0391579, 0.657361,
  0.0765725, -0.996789, 0.0234082,
  -0.544312, -0.309435, -0.779727,
  -0.455358, -0.415572, 0.787368,
  -0.874586, 0.483746, 0.0330131,
  0.245172, -0.0838623, 0.965846,
  0.382293, -0.432813, 0.81641,
  -0.287735, -0.905514, 0.311853,
  -0.667704, 0.704955, -0.239186,
  0.717885, -0.464002, -0.518983,
  0.976342, -0.214895, 0.0240053,
  -0.0733096, -0.921136, 0.382276,
  -0.986284, 0.151224, -0.0661379,
  -0.899319, -0.429671, 0.0812908,
  0.652102, -0.724625, 0.222893,
  0.203761, 0.458023, -0.865272,
  -0.030396, 0.698724, -0.714745,
  -0.460232, 0.839138, 0.289887,
  -0.0898602, 0.837894, 0.538386,
  -0.731595, 0.0793784, 0.677102,
  -0.447236, -0.788397, 0.422386,
  0.186481, 0.645855, -0.740335,
  -0.259006, 0.935463, 0.240467,
  0.445839, 0.819655, -0.359712,
  0.349962, 0.755022, -0.554499,
  -0.997078, -0.0359577, 0.0673977,
  -0.431163, -0.147516, -0.890133,
  0.299648, -0.63914, 0.708316,
  0.397043, 0.566526, -0.722084,
  -0.502489, 0.438308, -0.745246,
  0.0687235, 0.354097, 0.93268,
  -0.0476651, -0.462597, 0.885286,
  -0.221934, 0.900739, -0.373383,
  -0.956107, -0.225676, 0.186893,
  -0.187627, 0.391487, -0.900852,
  -0.224209, -0.315405, 0.92209,
  -0.730807, -0.537068, 0.421283,
  -0.0353135, -0.816748, 0.575913,
  -0.941391, 0.176991, -0.287153,
  -0.154174, 0.390458, 0.90762,
  -0.283847, 0.533842, 0.796519,
  -0.482737, -0.850448, 0.209052,
  -0.649175, 0.477748, 0.591886,
  0.885373, -0.405387, -0.227543,
  -0.147261, 0.181623, -0.972279,
  0.0959236, -0.115847, -0.988624,
  -0.89724, -0.191348, 0.397928,
  0.903553, -0.428461, -0.00350461,
  0.849072, -0.295807, -0.437693,
  0.65551, 0.741754, -0.141804,
  0.61598, -0.178669, 0.767232,
  0.0112967, 0.932256, -0.361623,
  -0.793031, 0.258012, 0.551845,
  0.421933, 0.454311, 0.784585,
  -0.319993, 0.0401618, -0.946568,
  -0.81571, 0.551307, -0.175151,
  -0.377644, 0.00322313, 0.925945,
  0.129759, -0.666581, -0.734052,
  0.601901, -0.654237, -0.457919,
  -0.927463, -0.0343576, -0.372334,
  -0.438663, -0.868301, -0.231578,
  -0.648845, -0.749138, -0.133387,
  0.507393, -0.588294, 0.629653,
  0.726958, 0.623665, 0.287358,
  0.411159, 0.367614, -0.834151,
  0.806333, 0.585117, -0.0864016,
  0.263935, -0.880876, 0.392932,
  0.421546, -0.201336, 0.884174,
  -0.683198, -0.569557, -0.456996,
  -0.117116, -0.0406654, -0.992285,
  -0.643679, -0.109196, -0.757465,
  -0.561559, -0.62989, 0.536554,
  0.0628422, 0.104677, -0.992519,
  0.480759, -0.2867, -0.828658,
  -0.228559, -0.228965, -0.946222,
  -0.10194, -0.65706, -0.746914,
  0.0689193, -0.678236, 0.731605,
  0.401019, -0.754026, 0.52022,
  -0.742141, 0.547083, -0.387203,
  -0.00210603, -0.796417, -0.604745,
  0.296725, -0.409909, -0.862513,
  -0.260932, -0.798201, 0.542945,
  -0.641628, 0.742379, 0.192838,
  -0.186009, -0.101514, 0.97729,
  0.106711, -0.962067, 0.251079,
  -0.743499, 0.30988, -0.592607,
  -0.795853, -0.605066, -0.0226607,
  -0.828661, -0.419471, -0.370628,
  0.0847218, -0.489815, -0.8677,
  -0.381405, 0.788019, -0.483276,
  0.282042, -0.953394, 0.107205,
  0.530774, 0.847413, 0.0130696,
  0.0515397, 0.922524, 0.382484,
  -0.631467, -0.709046, 0.313852,
  0.688248, 0.517273, 0.508668,
  0.646689, -0.333782, -0.685845,
  -0.932528, -0.247532, -0.262906,
  0.630609, 0.68757, -0.359973,
  0.577805, -0.394189, 0.714673,
  -0.887833, -0.437301, -0.14325,
  0.690982, 0.174003, 0.701617,
  -0.866701, 0.0118182, 0.498689,
  -0.482876, 0.727143, 0.487949,
  -0.577567, 0.682593, -0.447752,
  0.373768, 0.0982991, 0.922299,
  0.170744, 0.964243, -0.202687,
  0.993654, -0.035791, -0.106632,
  0.587065, 0.4143, -0.695493,
  -0.396509, 0.26509, -0.878924,
  -0.0866853, 0.83553, -0.542563,
  0.923193, 0.133398, -0.360443,
  0.00379108, -0.258618, 0.965972,
  0.239144, 0.245154, -0.939526,
  0.758731, -0.555871, 0.33961,
  0.295355, 0.309513, 0.903862,
  0.0531222, -0.91003, -0.411124,
  0.270452, 0.0229439, -0.96246,
  0.563634, 0.0324352, 0.825387,
  0.156326, 0.147392, 0.976646,
  -0.0410141, 0.981824, 0.185309,
  -0.385562, -0.576343, -0.720535,
  0.388281, 0.904441, 0.176702,
  0.945561, -0.192859, -0.262146,
  0.844504, 0.520193, 0.127325,
  0.0330893, 0.999121, -0.0257505,
  -0.592616, -0.482475, -0.644999,
  0.539471, 0.631024, -0.557476,
  0.655851, -0.027319, -0.754396,
  0.274465, 0.887659, 0.369772,
  -0.123419, 0.975177, -0.183842,
  -0.223429, 0.708045, 0.66989,
  -0.908654, 0.196302, 0.368528,
  -0.95759, -0.00863708, 0.288005,
  0.960535, 0.030592, 0.276472,
  -0.413146, 0.907537, 0.0754161,
  -0.847992, 0.350849, -0.397259,
  0.614736, 0.395841, 0.68221,
  -0.503504, -0.666128, -0.550234,
  -0.268833, -0.738524, -0.618314,
  0.792737, -0.60001, -0.107502,
  -0.637582, 0.508144, -0.579032,
  0.750105, 0.282165, -0.598101,
  -0.351199, -0.392294, -0.850155,
  0.250126, -0.960993, -0.118025,
  -0.732341, 0.680909, -0.0063274,
  -0.760674, -0.141009, 0.633634,
  0.222823, -0.304012, 0.926243,
  0.209178, 0.505671, 0.836984,
  0.757914, -0.56629, -0.323857,
  -0.782926, -0.339196, 0.52151,
  -0.462952, 0.585565, 0.665424,
  0.61879, 0.194119, -0.761194,
  0.741388, -0.276743, 0.611357,
  0.707571, 0.702621, 0.0752872,
  0.156562, 0.819977, 0.550569,
  -0.793606, 0.440216, 0.42,
  0.234547, 0.885309, -0.401517,
  0.132598, 0.80115, -0.58359,
  -0.377899, -0.639179, 0.669808,
  -0.865993, -0.396465, 0.304748,
  -0.624815, -0.44283, 0.643046,
  -0.485705, 0.825614, -0.287146,
  -0.971788, 0.175535, 0.157529,
  -0.456027, 0.392629, 0.798675,
  -0.0104443, 0.521623, -0.853112,
  -0.660575, -0.74519, 0.091282,
  -0.0157698, -0.307475, -0.951425,
  -0.603467, -0.250192, 0.757121,
  0.506876, 0.25006, 0.824952,
  0.255404, 0.966794, 0.00884498,
  0.466764, -0.874228, -0.133625,
  0.475077, -0.0682351, -0.877295,
  -0.224967, -0.938972, -0.260233,
  -0.377929, -0.814757, -0.439705,
  -0.305847, 0.542333, -0.782517,
  0.26658, -0.902905, -0.337191,
  0.0275773, 0.322158, -0.946284,
  0.0185422, 0.716349, 0.697496,
  -0.20483, 0.978416, 0.0273371,
  -0.898276, 0.373969, 0.230752,
  -0.00909378, 0.546594, 0.837349,
  0.6602, -0.751089, 0.000959236,
  0.855301, -0.303056, 0.420259,
  0.797138, 0.0623013, -0.600574,
  0.48947, -0.866813, 0.0951509,
  0.251142, 0.674531, 0.694216,
  -0.578422, -0.737373, -0.348867,
  -0.254689, -0.514807, 0.818601,
  0.374972, 0.761612, 0.528529,
  0.640303, -0.734271, -0.225517,
  -0.638076, 0.285527, 0.715075,
  0.772956, -0.15984, -0.613995,
  0.798217, -0.590628, 0.118356,
  -0.986276, -0.0578337, -0.154644,
  -0.312988, -0.94549, 0.0899272,
  -0.497338, 0.178325, 0.849032,
  -0.101136, -0.981014, 0.165477,
  -0.521688, 0.0553434, -0.851339,
  -0.786182, -0.583814, 0.202678,
  -0.565191, 0.821858, -0.0714658,
  0.437895, 0.152598, -0.885981,
  -0.92394, 0.353436, -0.14635,
  0.212189, -0.815162, -0.538969,
  -0.859262, 0.143405, -0.491024,
  0.991353, 0.112814, 0.0670273,
  0.0337884, -0.979891, -0.196654, 0.0,
];

/** arc.util.noise.Ridged — ridged multi-octave perlin noise. */
export const Ridged = {
  noise2d(seed: number, x: number, y: number, a: number, b?: number, c?: number): number {
    if (c !== undefined) return ridged2dImpl(seed, x, y, a, b ?? 0.5, c);
    if (b !== undefined) return ridged2dImpl(seed, x, y, a, 0.5, b);
    return ridged2dImpl(seed, x, y, 1, 0.5, a);
  },

  noise3d(seed: number, x: number, y: number, z: number, a: number, b?: number): number {
    if (b !== undefined) return ridged3dImpl(seed, x, y, z, a, b);
    return ridged3dImpl(seed, x, y, z, 1, a);
  },
};

function ridged2dImpl(seed: number, x: number, y: number, octaves: number, persistence: number, frequency: number): number {
  let x1 = x * frequency;
  let y1 = y * frequency;

  let signal: number;
  let value = 0.0;
  let weight = 1.0;

  const offset = 1.0;
  const gain = 2.0;
  let sweight = 1.0;

  for (let curOctave = 0; curOctave < octaves; curOctave++) {
    const nx = ridgedRange(x1);
    const ny = ridgedRange(y1);

    // Create a unit-length cube aligned along an integer boundary around the input point.
    const x0 = nx > 0.0 ? Math.trunc(nx) : Math.trunc(nx) - 1;
    const x11 = x0 + 1;
    const y0 = ny > 0.0 ? Math.trunc(ny) : Math.trunc(ny) - 1;
    const y11 = y0 + 1;

    // Map the difference between the input and cube-lower coordinates onto an S-curve (quality 2 = best).
    const xs = ridgedScurve5(nx - x0);
    const ys = ridgedScurve5(ny - y0);

    // Trilinear interpolation of gradient noise at the four vertices.
    const octSeed = (seed + curOctave) & 0x7fffffff;
    let n0 = ridgedGradientNoise(nx, ny, x0, y0, octSeed);
    let n1 = ridgedGradientNoise(nx, ny, x11, y0, octSeed);
    const ix0 = ridgedLerp(n0, n1, xs);
    n0 = ridgedGradientNoise(nx, ny, x0, y11, octSeed);
    n1 = ridgedGradientNoise(nx, ny, x11, y11, octSeed);
    const ix1 = ridgedLerp(n0, n1, xs);
    const iy0 = ridgedLerp(ix0, ix1, ys);

    signal = iy0;

    // Make the ridges: |signal|, offset, then square for sharpness.
    signal = Math.abs(signal);
    signal = offset - signal;
    signal *= signal;

    // Weight successive contributions by the previous signal.
    signal *= weight;
    weight = signal * gain;
    if (weight > 1.0) weight = 1.0;
    if (weight < 0.0) weight = 0.0;

    value += signal * sweight;
    sweight *= persistence;

    // Go to the next octave.
    x1 *= 2;
    y1 *= 2;
  }

  return Math.fround(value * 1.25 - 1.0); // Java: (float) cast
}

function ridged3dImpl(seed: number, x: number, y: number, z: number, octaves: number, frequency: number): number {
  let x1 = x * frequency;
  let y1 = y * frequency;
  let z1 = z * frequency;

  let signal: number;
  let value = 0.0;
  let weight = 1.0;

  const offset = 1.0;
  const gain = 2.0;
  const scaling = 0.5;
  let sweight = 1.0;

  for (let curOctave = 0; curOctave < octaves; curOctave++) {
    const nx = ridgedRange(x1);
    const ny = ridgedRange(y1);
    const nz = ridgedRange(z1);

    const x0 = nx > 0.0 ? Math.trunc(nx) : Math.trunc(nx) - 1;
    const x11 = x0 + 1;
    const y0 = ny > 0.0 ? Math.trunc(ny) : Math.trunc(ny) - 1;
    const y11 = y0 + 1;
    const z0 = nz > 0.0 ? Math.trunc(nz) : Math.trunc(nz) - 1;
    const z11 = z0 + 1;

    const xs = ridgedScurve5(nx - x0);
    const ys = ridgedScurve5(ny - y0);
    const zs = ridgedScurve5(nz - z0);

    const octSeed = (seed + curOctave) & 0x7fffffff;
    let n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y0, z0, octSeed);
    let n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y0, z0, octSeed);
    const ix0 = ridgedLerp(n0, n1, xs);
    n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y11, z0, octSeed);
    n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y11, z0, octSeed);
    const ix1 = ridgedLerp(n0, n1, xs);
    const iy0 = ridgedLerp(ix0, ix1, ys);
    n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y0, z11, octSeed);
    n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y0, z11, octSeed);
    const ix0b = ridgedLerp(n0, n1, xs);
    n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y11, z11, octSeed);
    n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y11, z11, octSeed);
    const ix1b = ridgedLerp(n0, n1, xs);
    const iy1 = ridgedLerp(ix0b, ix1b, ys);

    signal = ridgedLerp(iy0, iy1, zs);

    signal = Math.abs(signal);
    signal = offset - signal;
    signal *= signal;

    signal *= weight;
    weight = signal * gain;
    if (weight > 1.0) weight = 1.0;
    if (weight < 0.0) weight = 0.0;

    value += signal * sweight;
    sweight *= scaling;

    x1 *= 2;
    y1 *= 2;
    z1 *= 2;
  }

  return Math.fround(value * 1.25 - 1.0); // Java: (float) cast
}

function ridgedRange(n: number): number {
  if (n >= 1073741824.0) return 2.0 * (n % 1073741824.0) - 1073741824.0;
  if (n <= -1073741824.0) return 2.0 * (n % 1073741824.0) + 1073741824.0;
  return n;
}

function ridgedGradientNoise3D(fx: number, fy: number, fz: number, ix: number, iy: number, iz: number, seed: number): number {
  const X_NOISE_GEN = 1619, Y_NOISE_GEN = 31337, Z_NOISE_GEN = 6971, SEED_NOISE_GEN = 1013, SHIFT_NOISE_GEN = 8;

  let vectorIndex = (Math.imul(X_NOISE_GEN, ix) + Math.imul(Y_NOISE_GEN, iy) + Math.imul(Z_NOISE_GEN, iz) + Math.imul(SEED_NOISE_GEN, seed)) | 0;

  vectorIndex ^= vectorIndex >> SHIFT_NOISE_GEN;
  vectorIndex &= 0xff;

  vectorIndex *= 3;

  const xvGradient = randomVectors[vectorIndex];
  const yvGradient = randomVectors[vectorIndex + 1];
  const zvGradient = randomVectors[vectorIndex + 2];

  const xvPoint = fx - ix;
  const yvPoint = fy - iy;
  const zvPoint = fz - iz;

  return (xvGradient * xvPoint + yvGradient * yvPoint + zvGradient * zvPoint) * 2.12;
}

function ridgedGradientNoise(fx: number, fy: number, ix: number, iy: number, seed: number): number {
  const X_NOISE_GEN = 1619, Y_NOISE_GEN = 31337, SEED_NOISE_GEN = 1013, SHIFT_NOISE_GEN = 8;

  let vectorIndex = (Math.imul(X_NOISE_GEN, ix) + Math.imul(Y_NOISE_GEN, iy) + Math.imul(SEED_NOISE_GEN, seed)) | 0;

  vectorIndex ^= vectorIndex >> SHIFT_NOISE_GEN;
  vectorIndex &= 0xff;

  vectorIndex *= 3;

  const xvGradient = randomVectors[vectorIndex];
  const yvGradient = randomVectors[vectorIndex + 1];

  const xvPoint = fx - ix;
  const yvPoint = fy - iy;

  return (xvGradient * xvPoint + yvGradient * yvPoint) * 2.12;
}

function ridgedLerp(n0: number, n1: number, a: number): number {
  return (1.0 - a) * n0 + a * n1;
}

function ridgedScurve5(a: number): number {
  const a3 = a * a * a;
  const a4 = a3 * a;
  const a5 = a4 * a;
  return 6.0 * a5 - 15.0 * a4 + 10.0 * a3;
}

/**
 * arc.util.noise.Noise — Perlin noise with a permutation table initialized from
 * a seed with java.util.Random (ported with our Java-compatible `Rand` LCG).
 */
const NP = 8;
const P_BITS = 8;
const B = 1 << P_BITS;
const M = B - 1;
const N = 1 << NP;

const perlinState = {
  seed: 100,
  p: new Int32Array(B + B + 2),
  g2: Array.from({ length: B + B + 2 }, () => [0, 0]) as [number, number][],
  g1: new Float64Array(B + B + 2),
  points: Array.from({ length: 32 }, () => [0, 0, 0]) as [number, number, number][],
};

function perlinInit(): void {
  const r = new Rand(BigInt(perlinState.seed));
  const { p, g1, g2, points } = perlinState;
  let i: number, j: number, k: number;
  let u: number, v: number, w: number, U: number, V: number, W: number, Hi: number, Lo: number;
  for (i = 0; i < B; i++) {
    p[i] = i;
    g1[i] = 2 * r.nextDouble() - 1;

    do {
      u = 2 * r.nextDouble() - 1;
      v = 2 * r.nextDouble() - 1;
    } while (
      u * u + v * v > 1 ||
      Math.abs(u) > 2.5 * Math.abs(v) ||
      Math.abs(v) > 2.5 * Math.abs(u) ||
      Math.abs(Math.abs(u) - Math.abs(v)) < 0.4
    );
    g2[i][0] = u;
    g2[i][1] = v;
    perlinNormalize2(g2[i]);

    do {
      u = 2 * r.nextDouble() - 1;
      v = 2 * r.nextDouble() - 1;
      w = 2 * r.nextDouble() - 1;
      U = Math.abs(u);
      V = Math.abs(v);
      W = Math.abs(w);
      Lo = Math.min(U, Math.min(V, W));
      Hi = Math.max(U, Math.max(V, W));
    } while (
      u * u + v * v + w * w > 1 || Hi > 4 * Lo ||
      Math.min(Math.abs(U - V), Math.min(Math.abs(U - W), Math.abs(V - W))) < 0.2
    );
  }

  while (--i > 0) {
    k = p[i];
    j = Number(r.nextLong() & BigInt(M));
    p[i] = p[j];
    p[j] = k;
  }
  for (i = 0; i < B + 2; i++) {
    p[B + i] = p[i];
    g1[B + i] = g1[i];
    for (j = 0; j < 2; j++) {
      g2[B + i][j] = g2[i][j];
    }
  }

  points[3][0] = points[3][1] = points[3][2] = Math.sqrt(1 / 3);
  const r2 = Math.sqrt(1 / 2);
  const s = Math.sqrt(2 + r2 + r2);

  for (i = 0; i < 3; i++) {
    for (j = 0; j < 3; j++) {
      points[i][j] = (i === j ? 1 + r2 + r2 : r2) / s;
    }
  }
  for (i = 0; i <= 1; i++) {
    for (j = 0; j <= 1; j++) {
      for (k = 0; k <= 1; k++) {
        const n = i + j * 2 + k * 4;
        if (n > 0) {
          for (let m = 0; m < 4; m++) {
            points[4 * n + m][0] = (i === 0 ? 1 : -1) * points[m][0];
            points[4 * n + m][1] = (j === 0 ? 1 : -1) * points[m][1];
            points[4 * n + m][2] = (k === 0 ? 1 : -1) * points[m][2];
          }
        }
      }
    }
  }
}

function perlinNormalize2(v: [number, number]): void {
  const s = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
  v[0] = v[0] / s;
  v[1] = v[1] / s;
}

function perlinG(i: number): [number, number, number] {
  return perlinState.points[i % 32];
}

/** arc.util.noise.Noise (Perlin). Static, seedable via setSeed. */
export const Noise = {
  setSeed(seed: number): void {
    perlinState.seed = seed;
    perlinInit();
  },

  /** 1D raw perlin noise. */
  rawNoise1(x: number): number {
    const { p, g1 } = perlinState;
    const t = x + N;
    const bx0 = Math.trunc(t) & M;
    const bx1 = (bx0 + 1) & M;
    const rx0 = t - Math.trunc(t);
    const rx1 = rx0 - 1;

    const sx = perlinSCurve(rx0);
    const u = rx0 * g1[p[bx0]];
    const v = rx1 * g1[p[bx1]];

    return perlinLerp(sx, u, v);
  },

  /** 2D raw perlin noise. */
  rawNoise2(x: number, y: number): number {
    const { p, g2 } = perlinState;
    const t = x + N;
    const bx0 = Math.trunc(t) & M;
    const bx1 = (bx0 + 1) & M;
    const rx0 = t - Math.trunc(t);
    const rx1 = rx0 - 1;

    const t2 = y + N;
    const by0 = Math.trunc(t2) & M;
    const by1 = (by0 + 1) & M;
    const ry0 = t2 - Math.trunc(t2);
    const ry1 = ry0 - 1;

    const i = p[bx0];
    const j = p[bx1];

    const b00 = p[i + by0];
    const b10 = p[j + by0];
    const b01 = p[i + by1];
    const b11 = p[j + by1];

    const sx = perlinSCurve(rx0);
    const sy = perlinSCurve(ry0);

    let q = g2[b00];
    let u = rx0 * q[0] + ry0 * q[1];
    q = g2[b10];
    let v = rx1 * q[0] + ry0 * q[1];
    const a = perlinLerp(sx, u, v);

    q = g2[b01];
    u = rx0 * q[0] + ry1 * q[1];
    q = g2[b11];
    v = rx1 * q[0] + ry1 * q[1];
    const b = perlinLerp(sx, u, v);

    return perlinLerp(sy, a, b);
  },

  /** 3D raw perlin noise. */
  rawNoise3(x: number, y: number, z: number): number {
    const { p, points } = perlinState;

    let bx = Math.trunc(Math.floor(x) % B);
    if (bx < 0) bx += B;
    const rx0 = x - Math.floor(x);
    const rx1 = rx0 - 1;

    let by = Math.trunc(Math.floor(y) % B);
    if (by < 0) by += B;
    const ry0 = y - Math.floor(y);
    const ry1 = ry0 - 1;

    let bz = Math.trunc(Math.floor(z) % B);
    if (bz < 0) bz += B;
    const rz = z - Math.floor(z);

    const b0 = p[bx];

    bx++;

    const b1 = p[bx];

    const b00 = p[b0 + by];
    const b10 = p[b1 + by];

    by++;

    const b01 = p[b0 + by];
    const b11 = p[b1 + by];

    const sx = perlinSCurve(rx0);
    const sy = perlinSCurve(ry0);
    const sz = perlinSCurve(rz);

    // first z layer (4 vertices, trilinear — note q is reassigned between u and v in the Java source)
    let q = perlinG(b00 + bz);
    let u = rx0 * q[0] + ry0 * q[1] + rz * q[2];
    q = perlinG(b10 + bz);
    let v = rx1 * q[0] + ry0 * q[1] + rz * q[2];
    let a = perlinLerp(sx, u, v);
    q = perlinG(b01 + bz);
    u = rx0 * q[0] + ry1 * q[1] + rz * q[2];
    q = perlinG(b11 + bz);
    v = rx1 * q[0] + ry1 * q[1] + rz * q[2];
    const b = perlinLerp(sx, u, v);
    const c = perlinLerp(sy, a, b);
    bz++;
    const rz1 = rz - 1;
    // second z layer (bz + 1, rz - 1)
    q = perlinG(b00 + bz);
    u = rx0 * q[0] + ry0 * q[1] + rz1 * q[2];
    q = perlinG(b10 + bz);
    v = rx1 * q[0] + ry0 * q[1] + rz1 * q[2];
    a = perlinLerp(sx, u, v);
    q = perlinG(b01 + bz);
    u = rx0 * q[0] + ry1 * q[1] + rz1 * q[2];
    q = perlinG(b11 + bz);
    v = rx1 * q[0] + ry1 * q[1] + rz1 * q[2];
    const b2 = perlinLerp(sx, u, v);
    const d = perlinLerp(sy, a, b2);

    return perlinLerp(sz, c, d);
  },

  /** Java overload dispatch: rawNoise(x[, y][, z]). */
  rawNoise(x: number, y?: number, z?: number): number {
    if (z !== undefined) return Noise.rawNoise3(x, y as number, z);
    if (y !== undefined) return Noise.rawNoise2(x, y);
    return Noise.rawNoise1(x);
  },

  snoise(x: number, y: number, scale: number, mag: number, exp?: number): number {
    // Java float params: x/scale and y/scale round to f32 before entering rawNoise
    if (exp !== undefined) return Math.pow(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag, exp);
    return Math.fround(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag);
  },

  snoise3(x: number, y: number, z: number, scale: number, mag: number): number {
    return Math.fround(Noise.rawNoise3(Math.fround(x / scale), Math.fround(y / scale), Math.fround(z / scale)) * mag);
  },

  /** Normalized (0..mag) 2D noise. */
  nnoise(x: number, y: number, scale: number, mag: number): number {
    // Java: (float)((snoise(...) + mag) / 2.0) — float + float is an f32 add
    return Math.fround(Math.fround(Noise.snoise(x, y, scale, mag) + mag) / 2.0);
  },

  noise(x: number, y: number, scale: number, mag: number, exp?: number): number {
    if (exp !== undefined) return Math.fround(Noise.snoise(x, y, scale, mag, exp) / 2.0);
    return Math.fround(Noise.snoise(x, y, scale, mag) / 2.0);
  },

  fnoise(x: number, y: number, scale: number, mag: number): number {
    return Math.fround(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag);
  },
};

function perlinLerp(t: number, a: number, b: number): number {
  return a + t * (b - a);
}

function perlinSCurve(t: number): number {
  return t * t * (3 - t - t);
}

// initialize with the default seed (100), like the Java static initializer
perlinInit();
