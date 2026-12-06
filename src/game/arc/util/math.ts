/** arc math / geometry port. Sources: arc/math/Mathf.java, arc/math/geom/*, arc/util/Angles.java, arc/util/Scl.java
 *
 * TYPING FIX (W10-M1): the previous `export const Mathf = {…}` object literal was
 * self-referential (methods called `Mathf.*` inside their own initializer) → circular
 * type inference → the exported object was implicitly `any` (masked by
 * noImplicitAny:false), so tsc checked NONE of the ~720 `Mathf.*` call sites in the
 * project. Hidden bugs found because of it: absin ~25× too fast (period scl/2 instead
 * of arc's 4π·scl), sin/cos with swapped (scl, mag, time) arg order instead of arc's
 * (x, scl, mag), no 2-arg curve overload (produced NaN), 1-arg clamp returning its
 * input unclamped, 2-arg absin / slope missing entirely. The object now carries an
 * explicit interface (MathfApi) backed by module-level primitives — the circular
 * inference is gone and every call site is type-checked. */
import { Time } from './time';

// module-level primitives — keep the Mathf initializer free of self-references.
// Java: arc/math/Mathf.java L397-404 (clamp), L415-417 (approach), L425-427 (lerp)
const EPS = 0.000001; // Java: Mathf.FLOAT_ROUNDING_ERROR (L10) — default equal/zero tolerance
const DEG_RAD = Math.PI / 180; // π/180 (arc degreesToRadians, L20)
const RAD_DEG = 180 / Math.PI; // 180/π (arc radiansToDegrees, L17)

function clamp3(value: number, min: number, max: number): number { return value > max ? max : value < min ? min : value; }
function clamp01(value: number): number { return value > 1 ? 1 : value < 0 ? 0 : value; } // Java: Mathf.clamp(value) L402-404
function lerpn(from: number, to: number, progress: number): number { return from + (to - from) * progress; } // L425-427
function approachn(from: number, to: number, speed: number): number { return from + clamp3(to - from, -speed, speed); } // L415-417

/** Public shape of the Mathf table. Overloads mirror arc/math/Mathf.java exactly. */
export interface MathfApi {
  // constants — Java: arc/math/Mathf.java L10-23
  PI: number;              // L11
  PI2: number;             // L12
  /** π/180 — arc `degreesToRadians` (L20). Legacy port name (arc's `degRad`), kept so existing call sites don't flip. */
  radiansDeg: number;
  /** 180/π — arc `radiansToDegrees` (L17). Legacy port name (arc's `radDeg`), kept so existing call sites don't flip. */
  degRad: number;
  /** Java: FLOAT_ROUNDING_ERROR (L10) — default tolerance for equal/zero. Was 1e-4 (not arc-exact). */
  epsilon: number;
  /** Uniform [0,1) — arc exposes a Rand instance here; the port uses Math.random. */
  rand: () => number;

  // clamping / interpolation — Java: arc/math/Mathf.java L389-432
  clamp(value: number): number; // L402-404 — clamps to [0, 1]
  clamp(value: number, min: number, max: number): number; // L397-399
  lerp(from: number, to: number, progress: number): number; // L425-427
  /** lerp with progress·Time.delta clamped to [0,1] — L430-432. */
  lerpDelta(from: number, to: number, progress: number): number;
  /** Approaches `to` at linear speed — L415-417. */
  approach(from: number, to: number, speed: number): number;
  /** approach with speed·Time.delta — L420-422. */
  approachDelta(from: number, to: number, speed: number): number;

  // angles (degrees; port helpers built on arc angle semantics)
  clampAngle(a: number): number;
  /** == arc Mathf.angle(x, y) (L98-102): degrees in [0, 360). */
  angleDeg(x: number, y: number): number;
  angleDist(a: number, b: number): number;
  angleDiff(a: number, b: number): number;
  rotateToward(from: number, to: number, amount: number): number;
  /** arc Mathf.sinDeg (L65-67). */
  sinDeg(d: number): number;
  /** arc Mathf.cosDeg (L70-72). */
  cosDeg(d: number): number;

  // oscillators — Java: arc/math/Mathf.java L54-96.
  // ARG ORDER IS ARC'S (x, scl, mag) — NOT the old port order (scl, mag, time)!
  /** sin(radians) — L55-57. */
  sin(radians: number): number;
  /** sin(Time.time/scl)·mag — L86-88 (Time-based 2-arg form). */
  sin(scl: number, mag: number): number;
  /** sin(radians/scl)·mag — L90-92. */
  sin(radians: number, scl: number, mag: number): number;
  /** cos(radians) — L60-62. */
  cos(radians: number): number;
  /** cos(radians/scl)·mag — L94-96. */
  cos(radians: number, scl: number, mag: number): number;
  /** absin(Time.time, scl, mag) — L74-76 (Time-based 2-arg form). */
  absin(scl: number, mag: number): number;
  /** (sin(in/(2·scl))·mag + mag)/2 — L78-80. Period is 4π·scl ticks. */
  absin(in_: number, scl: number, mag: number): number;

  // ramps — Java: arc/math/Mathf.java L594-616. LINEAR (the old port curve was a cosine smoothstep — not arc).
  /** 0 below `offset`, then (f-offset)/(1-offset) — L599-605. */
  curve(f: number, offset: number): number;
  /** 0 below `from`, 1 above `to`, linear in between — L608-616. */
  curve(f: number, from: number, to: number): number;
  /** 0-1 value → 0-1-0 triangle around 0.5 — L594-596. */
  slope(fin: number): number;

  // rounding / misc
  /** Java-style floor div. */
  floorDiv(x: number, y: number): number;
  /** arc Mathf.mod (L574-581) — result has the sign of y. */
  mod(x: number, y: number): number;
  floor(v: number): number;
  ceil(v: number): number;
  signum(v: number): number;
  snap(v: number, step: number): number;
  pow2(v: number): number;
  nextPow2(v: number): number;

  // random — Java: arc/math/Mathf.java L220-292 (arc's Rand → Math.random here)
  /** random() in [0,1) — L275-277. */
  random(): number;
  /** random(range) in [0,range) — L280-282. */
  random(minOrMax: number, max?: number): number;
  randomInt(min: number, max: number): number;
  randomBoolean(): boolean;
  /** random in [-amount, amount] — L220-222. */
  range(amount: number): number;
  randomRange(v: number, range: number): number;

  // comparisons — Java: arc/math/Mathf.java L522-556
  /** Default tolerance FLOAT_ROUNDING_ERROR (1e-6) — L544-546. */
  equal(a: number, b: number): boolean;
  equal(a: number, b: number, tolerance: number): boolean; // L554-556
  /** |value| <= 1e-6 — L522-524. */
  zero(value: number): boolean;
  zero(value: number, tolerance: number): boolean; // L535-537

  // mapping / geometry — Java: arc/math/Mathf.java L188-195, L630-691
  map(v: number, inMin: number, inMax: number, outMin: number, outMax: number): number;
  /** Distance from origin — L642-644. */
  dst(x1: number, y1: number): number;
  /** Distance between two points — L650-654. */
  dst(x1: number, y1: number, x2: number, y2: number): number;
  /** Squared distance from origin — L646-648. */
  dst2(x1: number, y1: number): number;
  /** Squared distance between two points — L656-660. */
  dst2(x1: number, y1: number, x2: number, y2: number): number;
  /** Manhattan distance — L663-665. */
  dstm(x1: number, y1: number, x2: number, y2: number): number;
  /** dst(x,y,0,0) < dst (STRICT <) — L689-691. */
  within(x1: number, y1: number, dst: number): boolean;
  /** dst(x1,y1,x2,y2) < dst (STRICT <) — L684-686. */
  within(x1: number, y1: number, x2: number, y2: number, dst: number): boolean;
  len(x: number, y: number): number; // L630-632
  len2(x: number, y: number): number; // L634-636
  sqrt(v: number): number; // L180-182
}

export const Mathf: MathfApi = {
  // constants — Java: arc/math/Mathf.java L10-23
  PI: Math.PI,
  PI2: Math.PI * 2,
  radiansDeg: DEG_RAD,
  degRad: RAD_DEG,
  epsilon: EPS,
  rand: Math.random,

  // Java: arc/math/Mathf.java L397-404 — clamp(value) → [0,1]; clamp(value, min, max)
  clamp(value: number, min?: number, max?: number): number {
    if (min === undefined || max === undefined) return clamp01(value);
    return clamp3(value, min, max);
  },
  clampAngle(a: number): number {
    a %= 360;
    if (a < 0) a += 360;
    return a;
  },
  // Java: arc/math/Mathf.java L425-427
  lerp(from: number, to: number, progress: number): number { return lerpn(from, to, progress); },
  /** Java: arc/math/Mathf.java L430-432 — lerp with progress multiplied by Time.delta, clamped to [0, 1]. */
  lerpDelta(from: number, to: number, progress: number): number {
    return lerpn(from, to, clamp01(progress * Time.delta));
  },
  // Java: arc/math/Mathf.java L415-417 — approach a value at linear speed
  approach(from: number, to: number, speed: number): number { return approachn(from, to, speed); },
  // Java: arc/math/Mathf.java L420-422 — approach, speed multiplied by Time.delta
  approachDelta(from: number, to: number, speed: number): number {
    return approachn(from, to, Time.delta * speed);
  },
  angleDeg(x: number, y: number): number {
    // Java: arc/math/Mathf.java L98-102 angle(x, y) — degrees in [0, 360)
    if (x === 0 && y === 0) return 0;
    return Mathf.clampAngle(Math.atan2(y, x) * RAD_DEG);
  },
  angleDist(a: number, b: number): number {
    a = Mathf.clampAngle(a); b = Mathf.clampAngle(b);
    let d = Math.abs(a - b);
    if (d > 180) d = 360 - d;
    return d;
  },
  angleDiff(a: number, b: number): number {
    a = Mathf.clampAngle(a); b = Mathf.clampAngle(b);
    let d = b - a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  },
  rotateToward(from: number, to: number, amount: number): number {
    let diff = Mathf.angleDiff(from, to);
    let abs = Math.abs(diff);
    if (abs < amount) return to;
    return Mathf.clampAngle(from + Math.sign(diff) * amount);
  },
  // Java: arc/math/Mathf.java L65-67 / L70-72 (degree sin/cos lookup)
  sinDeg(d: number): number { return Math.sin(d * DEG_RAD); },
  cosDeg(d: number): number { return Math.cos(d * DEG_RAD); },

  // Java: arc/math/Mathf.java L55-92 — ARG ORDER IS ARC'S (x, scl, mag):
  // sin(radians) = table lookup; sin(scl, mag) = sin(Time.time/scl)·mag (L86-88);
  // sin(radians, scl, mag) = sin(radians/scl)·mag (L90-92).
  sin(x: number, scl?: number, mag?: number): number {
    if (scl === undefined) return Math.sin(x); // L55-57
    if (mag === undefined) return Math.sin(Time.time / x) * scl; // 2-arg sin(scl, mag) — L86-88
    return Math.sin(x / scl) * mag; // L90-92
  },
  // Java: arc/math/Mathf.java L60-62 (radians), L94-96 (radians, scl, mag)
  cos(x: number, scl?: number, mag?: number): number {
    if (scl === undefined || mag === undefined) return Math.cos(x); // L60-62
    return Math.cos(x / scl) * mag; // L94-96
  },
  // Java: arc/math/Mathf.java L74-80 — (sin(in/(2·scl))·mag + mag)/2, period 4π·scl ticks.
  // (The old port form |sin(2π·v/scl)|·mag had period scl/2 — ~25× faster than arc.)
  absin(v: number, b: number, mag?: number): number {
    return mag === undefined
      ? (Math.sin(Time.time / (2 * v)) * b + b) / 2 // 2-arg absin(scl, mag) — L74-76
      : (Math.sin(v / (2 * b)) * mag + mag) / 2; // 3-arg absin(in, scl, mag) — L78-80
  },

  // Java: arc/math/Mathf.java L599-616 — LINEAR ramps (not smoothstep!)
  curve(f: number, from: number, to?: number): number {
    if (to === undefined) return f < from ? 0 : (f - from) / (1 - from); // 2-arg — L599-605
    if (f < from) return 0; // 3-arg — L608-616
    if (f > to) return 1;
    return (f - from) / (to - from);
  },
  // Java: arc/math/Mathf.java L594-596 — 0-1 value scaled to 0-1-0
  slope(fin: number): number { return 1 - Math.abs(fin - 0.5) * 2; },

  /** Java-style floor div/mod */
  floorDiv(x: number, y: number): number { return Math.floor(x / y); },
  // Java: arc/math/Mathf.java L574-581 — mod with the sign of y
  mod(x: number, y: number): number { return ((x % y) + y) % y; },
  floor(v: number): number { return Math.floor(v); },
  ceil(v: number): number { return Math.ceil(v); },
  signum(v: number): number { return v > 0 ? 1 : v < 0 ? -1 : 0; },
  snap(v: number, step: number): number {
    const m = v % step;
    return m < step / 2 ? v - m : v - m + step;
  },
  pow2(v: number): number { return v <= 0 ? 0 : 1 << Math.ceil(Math.log2(v)); },
  nextPow2(v: number): number { return Mathf.pow2(v); },

  // Java: arc/math/Mathf.java L275-287 — random(), random(range), random(start, end)
  random(minOrMax?: number, max?: number): number {
    if (minOrMax === undefined) return Math.random();
    if (max === undefined) return Math.random() * minOrMax;
    return minOrMax + Math.random() * (max - minOrMax);
  },
  randomInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  },
  randomBoolean(): boolean { return Math.random() < 0.5; },
  /** arc Mathf.range(amount) (L220-222) — random value in [-amount, amount]. */
  range(amount: number): number { return -amount + Math.random() * (2 * amount); },
  randomRange(v: number, range: number): number { return v + Mathf.random(-range, range); },

  // Java: arc/math/Mathf.java L544-556 — default tolerance FLOAT_ROUNDING_ERROR (1e-6)
  equal(a: number, b: number, tolerance?: number): boolean { return Math.abs(a - b) <= (tolerance ?? EPS); },
  // Java: arc/math/Mathf.java L522-537
  zero(v: number, tolerance?: number): boolean { return Math.abs(v) <= (tolerance ?? EPS); },

  // Java: arc/math/Mathf.java L188-190
  map(v: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
    return outMin + ((v - inMin) / (inMax - inMin)) * (outMax - outMin);
  },
  // Java: arc/math/Mathf.java L642-654 — dst(x, y) is distance from ORIGIN
  dst(x1: number, y1: number, x2?: number, y2?: number): number {
    if (x2 === undefined || y2 === undefined) return Math.sqrt(x1 * x1 + y1 * y1); // L642-644
    const dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy); // L650-654
  },
  // Java: arc/math/Mathf.java L646-660
  dst2(x1: number, y1: number, x2?: number, y2?: number): number {
    if (x2 === undefined || y2 === undefined) return x1 * x1 + y1 * y1; // L646-648
    const dx = x2 - x1, dy = y2 - y1;
    return dx * dx + dy * dy; // L656-660
  },
  // Java: arc/math/Mathf.java L663-665 — Manhattan distance
  dstm(x1: number, y1: number, x2: number, y2: number): number {
    return Math.abs(x1 - x2) + Math.abs(y1 - y2);
  },
  // Java: arc/math/Mathf.java L684-691 — STRICT less-than
  within(x1: number, y1: number, x2: number, y2?: number, dst?: number): boolean {
    if (y2 === undefined || dst === undefined) return x1 * x1 + y1 * y1 < x2 * x2; // L689-691
    const dx = x2 - x1, dy = y2 - y1;
    return dx * dx + dy * dy < dst * dst; // L684-686
  },
  len(x: number, y: number): number { return Math.sqrt(x * x + y * y); },
  len2(x: number, y: number): number { return x * x + y * y; },
  // Java: arc/math/Mathf.java L180-182
  sqrt(v: number): number { return Math.sqrt(v); },
};

export class Vec2 {
  constructor(public x = 0, public y = 0) {}
  set(x: number, y: number): this { this.x = x; this.y = y; return this; }
  setv(o: Vec2): this { return this.set(o.x, o.y); }
  cpy(): Vec2 { return new Vec2(this.x, this.y); }
  add(x: number, y: number): this { this.x += x; this.y += y; return this; }
  addv(o: Vec2): this { return this.add(o.x, o.y); }
  sub(x: number, y: number): this { this.x -= x; this.y -= y; return this; }
  subv(o: Vec2): this { return this.sub(o.x, o.y); }
  scl(s: number): this { this.x *= s; this.y *= s; return this; }
  len(): number { return Mathf.len(this.x, this.y); }
  len2(): number { return Mathf.len2(this.x, this.y); }
  nor(): this { const l = this.len(); if (l !== 0) { this.x /= l; this.y /= l; } return this; }
  dst(o: Vec2): number { return Mathf.dst(this.x, this.y, o.x, o.y); }
  dst2(o: Vec2): number { return Mathf.dst2(this.x, this.y, o.x, o.y); }
  angle(): number { return Mathf.angleDeg(this.x, this.y); }
  rotate(deg: number): this {
    const cos = Math.cos(deg * Mathf.radiansDeg), sin = Math.sin(deg * Mathf.radiansDeg);
    const nx = this.x * cos - this.y * sin, ny = this.x * sin + this.y * cos;
    this.x = nx; this.y = ny;
    return this;
  }
  zero(): this { this.x = 0; this.y = 0; return this; }
  isZero(): boolean { return this.x === 0 && this.y === 0; }
}

export class Rect {
  constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
  set(x: number, y: number, w: number, h: number): this { this.x = x; this.y = y; this.width = w; this.height = h; return this; }
  setSize(w: number, h: number): this { this.width = w; this.height = h; return this; }
  setPosition(x: number, y: number): this { this.x = x; this.y = y; return this; }
  contains(x: number, y: number): boolean {
    return this.x <= x && this.x + this.width >= x && this.y <= y && this.y + this.height >= y;
  }
  overlaps(o: Rect): boolean {
    return this.x < o.x + o.width && this.x + this.width > o.x && this.y < o.y + o.height && this.y + this.height > o.y;
  }
  merge(o: Rect): this {
    const minX = Math.min(this.x, o.x), minY = Math.min(this.y, o.y);
    const maxX = Math.max(this.x + this.width, o.x + o.width), maxY = Math.max(this.y + this.height, o.y + o.height);
    return this.set(minX, minY, maxX - minX, maxY - minY);
  }
  cpy(): Rect { return new Rect(this.x, this.y, this.width, this.height); }
}

export class Circle {
  constructor(public x = 0, public y = 0, public radius = 0) {}
  contains(px: number, py: number): boolean { return Mathf.dst2(this.x, this.y, px, py) <= this.radius * this.radius; }
}

/** arc.util.Angles */
export const Angles = {
  forwardDistance(a: number, b: number): number { return Mathf.angleDist(a, b); },
  backwardDifference(a: number, b: number): number { return 360 - Angles.forwardDistance(a, b); },
  rotateToward(from: number, to: number, speed: number): number { return Mathf.rotateToward(from, to, speed); },
};

/** arc.util.Scl — display scale. Mindustry default: 1 on desktop-like. */
export const Scl = {
  scl: 1,
  maxScl: 1,
  apply(): void {
    // desktop-style fixed scale of 1; can be adjusted by UI scale setting
  },
  sclx(v: number): number { return v * Scl.scl; },
  scly(v: number): number { return v * Scl.scl; },
  inv(v: number): number { return v / Scl.scl; },
  set(v: number): void { Scl.scl = v; },
};

/** Java Random port (LCG, Java-compatible) for deterministic generation paths. */
export class Rand {
  private seed: bigint;
  constructor(seed = 0n) { this.seed = (seed ^ 0x5deece66dn) & ((1n << 48n) - 1n); }
  setSeed(seed: bigint): void { this.seed = (seed ^ 0x5deece66dn) & ((1n << 48n) - 1n); }
  next(bits: number): number {
    this.seed = (this.seed * 0x5deece66dn + 0xbn) & ((1n << 48n) - 1n);
    return Number(BigInt.asIntN(32, this.seed >> BigInt(48 - bits)));
  }
  nextInt(): number { return this.next(32); }
  nextIntBound(bound: number): number { // Java: nextInt(bound)
    if (bound <= 0) throw new Error('bound must be positive');
    // power of two fast path
    if ((bound & -bound) === bound) return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
    let bits = 0, val = 0;
    do { bits = this.next(31); val = bits % bound; } while (bits - val + (bound - 1) < 0);
    return val;
  }
  nextLong(): bigint { return (BigInt(this.next(32)) << 32n) + BigInt(this.next(32)); }
  nextBoolean(): boolean { return this.next(1) !== 0; }
  nextFloat(): number { return this.next(24) / (1 << 24); }
  nextDouble(): number { return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992; }
  range(min: number, max: number): number { return min + this.nextFloat() * (max - min); }
  random(minOrMax: number, max?: number): number {
    return max === undefined ? this.nextFloat() * minOrMax : minOrMax + this.nextFloat() * (max - minOrMax);
  }
}
