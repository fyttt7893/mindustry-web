/** arc math / geometry port. Sources: arc/math/geom/*, arc/util/Mathf.java, arc/util/Scl.java */
import { Time } from './time';

export const Mathf = {
  PI: Math.PI,
  radiansDeg: Math.PI / 180,
  degRad: 180 / Math.PI,
  epsilon: 0.0001,
  rand: Math.random,
  clamp(v: number, min: number, max: number): number { return v > max ? max : v < min ? min : v; },
  clampAngle(a: number): number {
    a %= 360;
    if (a < 0) a += 360;
    return a;
  },
  lerp(from: number, to: number, alpha: number): number { return from + (to - from) * alpha; },
  /** arc Mathf.lerpDelta — lerp with progress multiplied by Time.delta(). */
  lerpDelta(from: number, to: number, progress: number): number {
    return Mathf.lerp(from, to, Mathf.clamp(progress * Time.delta, 0, 1));
  },
  approach(from: number, to: number, amount: number): number {
    return from < to ? Math.min(from + amount, to) : Math.max(from - amount, to);
  },
  // Java: arc Mathf.approachDelta(from, to, amount) — amount is per-frame and
  // multiplied by Time.delta internally (arc Mathf.java). All 8 call sites use
  // the 3-arg Java form; a required 4th alpha param made every call NaN.
  approachDelta(from: number, to: number, amount: number): number {
    return Mathf.approach(from, to, amount * Time.delta);
  },
  angleDeg(x: number, y: number): number {
    if (x === 0 && y === 0) return 0;
    return Mathf.clampAngle(Math.atan2(y, x) * Mathf.degRad);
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
  sinDeg(d: number): number { return Math.sin(d * Mathf.radiansDeg); },
  cosDeg(d: number): number { return Math.cos(d * Mathf.radiansDeg); },
  /** Java-style floor div/mod */
  floorDiv(x: number, y: number): number { return Math.floor(x / y); },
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
  random(minOrMax: number, max?: number): number {
    if (max === undefined) return Math.random() * minOrMax;
    return minOrMax + Math.random() * (max - minOrMax);
  },
  randomInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  },
  randomBoolean(): boolean { return Math.random() < 0.5; },
  /** arc Mathf.range(amount) — random value in [-amount, amount]. */
  range(amount: number): number { return -amount + Math.random() * (2 * amount); },
  randomRange(v: number, range: number): number { return v + Mathf.random(-range, range); },
  equal(a: number, b: number, eps = Mathf.epsilon): boolean { return Math.abs(a - b) <= eps; },
  zero(v: number, eps = Mathf.epsilon): boolean { return Math.abs(v) <= eps; },
  map(v: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
    return outMin + ((v - inMin) / (inMax - inMin)) * (outMax - outMin);
  },
  dst(x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  },
  dst2(x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1, dy = y2 - y1;
    return dx * dx + dy * dy;
  },
  len(x: number, y: number): number { return Math.sqrt(x * x + y * y); },
  len2(x: number, y: number): number { return x * x + y * y; },
  /** arc Mathf.curve */
  curve(v: number, min: number, max: number): number {
    if (v <= min) return 0;
    if (v >= max) return 1;
    return 1 - Math.cos((v - min) / (max - min) * Math.PI) / 2 - 0.5;
  },
  sqrt(v: number): number { return Math.sqrt(v); },
  absin(v: number, scl: number, mag: number): number { return Math.abs(Math.sin(v / scl * Math.PI * 2)) * mag; },
  sin(scl: number, mag: number, time: number): number { return Math.sin(time / scl * Math.PI * 2) * mag; },
  cos(scl: number, mag: number, time: number): number { return Math.cos(time / scl * Math.PI * 2) * mag; },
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
