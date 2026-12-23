/**
 * MLOG logic processor — foundation module.
 * Semantic port of Mindustry v159.7 sources:
 *   - mindustry/logic/LogicOp.java (all operators)
 *   - mindustry/logic/ConditionOp.java
 *   - mindustry/logic/LVar.java
 *   - mindustry/logic/LAccess.java
 *   - mindustry/logic/{RadarTarget,RadarSort,LLocate,LUnitControl,FetchType,QueryType,QueryShape,
 *     MessageType,LogicRule,LMarkerControl,CutsceneAction,TileLayer}.java
 *   - mindustry/logic/GlobalVars.java (+ logicids.dat loading)
 *   - mindustry/logic/{Senseable,Controllable,Settable,LReadable,LWritable,Ranged}.java
 *   - mindustry/world/meta/BlockFlag.java
 *   - mindustry/world/blocks/logic/LogicDisplay.java (GraphicsType, DisplayCmd packing, command ids)
 *   - arc/graphics/Color.java (toDoubleBits/fromDouble/rgba8888 subset), arc/graphics/Colors.java (named colors)
 *   - arc/math/Rand.java (xorshift128+), arc/util/noise/Simplex.java (raw2d), arc/util/Align.java
 *   - arc/util/Strings.java (parseLong/parseDouble/canParseInt — exact port, used by LAssembler)
 *
 * DEVIATIONS from the task brief (source of truth is the v159.7 Java code):
 *   - `DataType.java` does not exist in v159.7 (it is a v8 concept); sensor keys are `LAccess`.
 *   - `LogicStatus` does not exist in v159.7; a small status enum is provided as an addition for the
 *     future processor UI wave (marked below).
 * Self-contained: only imports arc/util/{io,struct,math}.ts.
 */
import { Mathf } from '@/game/arc/util/math';
import { Log } from '@/game/arc/util/struct';

//region ------------------------------------------------------------------ misc helpers

/** Java `Object.equals`-like equality used by Structs.eq (identity for game objects). */
export function eq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  const ae = a as { equals?(o: unknown): boolean } | null | undefined;
  if (ae != null && typeof ae.equals === 'function') return ae.equals(b);
  return false;
}

/** Java `(long)double` cast semantics: NaN→0, ±Inf/out-of-range→clamped Long, else truncation. */
export function javaLong(d: number): bigint {
  if (Number.isNaN(d)) return 0n;
  if (d >= 9223372036854775807) return 9223372036854775807n;
  if (d <= -9223372036854775808) return -9223372036854775808n;
  return BigInt(Math.trunc(d));
}

//endregion

//region ------------------------------------------------------------------ arc.util.Align

/** arc.util.Align bit flags. */
export const Align = {
  center: 1,
  top: 1 << 1,
  bottom: 1 << 2,
  left: 1 << 3,
  right: 1 << 4,
  get topLeft(): number { return Align.top | Align.left; },
  get topRight(): number { return Align.top | Align.right; },
  get bottomLeft(): number { return Align.bottom | Align.left; },
  get bottomRight(): number { return Align.bottom | Align.right; },
  isLeft(a: number): boolean { return (a & Align.left) !== 0; },
  isRight(a: number): boolean { return (a & Align.right) !== 0; },
  isTop(a: number): boolean { return (a & Align.top) !== 0; },
  isBottom(a: number): boolean { return (a & Align.bottom) !== 0; },
  isCenterVertical(a: number): boolean { return (a & Align.top) === 0 && (a & Align.bottom) === 0; },
  isCenterHorizontal(a: number): boolean { return (a & Align.left) === 0 && (a & Align.right) === 0; },
};

/** LStatement.nameToAlign — order matters (used for `@align` constants). */
export const alignNames: readonly string[] = [
  'topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight',
];
export const nameToAlign: Map<string, number> = new Map(alignNames.map((n) => {
  switch (n) {
    case 'center': return [n, Align.center];
    case 'top': return [n, Align.top];
    case 'bottom': return [n, Align.bottom];
    case 'left': return [n, Align.left];
    case 'right': return [n, Align.right];
    case 'topLeft': return [n, Align.topLeft];
    case 'topRight': return [n, Align.topRight];
    case 'bottomLeft': return [n, Align.bottomLeft];
    case 'bottomRight': return [n, Align.bottomRight];
    default: return [n, Align.center];
  }
}));
export const alignToName: Map<number, string> = new Map([...nameToAlign].map(([k, v]) => [v, k]));

//endregion

//region ------------------------------------------------------------------ Color helpers (arc.graphics.Color subset)

const scratchDV = new DataView(new ArrayBuffer(8));

/** Java `Double.longBitsToDouble(bits & 0xffffffffL)` — low 32 bits of a double's bit pattern. */
export function doubleFromBitsLo(lo: number): number {
  scratchDV.setUint32(0, 0);
  scratchDV.setUint32(4, lo >>> 0);
  return scratchDV.getFloat64(0);
}

/** Low 32 bits (as unsigned) of `Double.doubleToRawLongBits(d)`. */
export function doubleBitsLo(d: number): number {
  scratchDV.setFloat64(0, d);
  return scratchDV.getUint32(4);
}

/** High 32 bits (as signed int32) of `Double.doubleToRawLongBits(d)`. */
export function doubleBitsHi(d: number): number {
  scratchDV.setFloat64(0, d);
  return scratchDV.getInt32(0);
}

/** Java `(int)(f * 255f)` with float32 arithmetic — used by rgba8888 packing. */
function f255(f: number): number {
  return Math.trunc(Math.fround(Math.fround(f) * 255));
}

/** arc Color.rgba8888(r,g,b,a) with float components (0-1). */
export function rgba8888f(r: number, g: number, b: number, a: number): number {
  return ((f255(r) << 24) | (f255(g) << 16) | (f255(b) << 8) | f255(a)) | 0;
}

/** arc Color.toFloatBits(r,g,b,a) — rgba packed into a float's bit pattern, returned as number. */
export function toFloatBits(r: number, g: number, b: number, a: number): number {
  const color = rgba8888f(r, g, b, a);
  scratchDV.setInt32(0, color);
  return scratchDV.getFloat32(0);
}

/** arc Color.toDoubleBits(int r,g,b,a in 0-255). */
export function toDoubleBits(r: number, g: number, b: number, a: number): number {
  // toDoubleBits(r/255f, g/255f, b/255f, a/255f)
  const bits = rgba8888f(
    Math.fround(r / 255), Math.fround(g / 255), Math.fround(b / 255), Math.fround(a / 255),
  );
  return doubleFromBitsLo(bits);
}

/** arc Color.toDoubleBits(float r,g,b,a) — components already 0-1 floats. */
export function toDoubleBitsf(r: number, g: number, b: number, a: number): number {
  return doubleFromBitsLo(rgba8888f(r, g, b, a));
}

/** arc Color.fromDouble(value) → {r,g,b,a} float components. */
export function colorFromDouble(value: number): { r: number; g: number; b: number; a: number } {
  const c = doubleBitsLo(value) | 0;
  return {
    r: ((c & 0xff000000) >>> 24) / 255,
    g: ((c & 0x00ff0000) >>> 16) / 255,
    b: ((c & 0x0000ff00) >>> 8) / 255,
    a: (c & 0x000000ff) / 255,
  };
}

//endregion

//region ------------------------------------------------------------------ named colors (arc Colors + Mindustry UI additions)

/** Uppercase entries of arc Colors.reset() (hex RRGGBB; alpha 255 unless noted). */
const arcColorsUpper: Record<string, number> = {
  CLEAR: 0x00000000, BLACK: 0x000000ff, WHITE: 0xffffffff,
  LIGHT_GRAY: 0xbfbfbfff, GRAY: 0x7f7f7fff, DARK_GRAY: 0x3f3f3fff,
  LIGHT_GREY: 0xbfbfbfff, GREY: 0x7f7f7fff, DARK_GREY: 0x3f3f3fff,
  BLUE: 0x4169e1ff, NAVY: 0x000080ff, ROYAL: 0x4169e1ff, SLATE: 0x708090ff, SKY: 0x87ceebff,
  CYAN: 0x00ffffff, TEAL: 0x008080ff,
  GREEN: 0x38d667ff, ACID: 0x7fff00ff, LIME: 0x32cd32ff, FOREST: 0x228b22ff, OLIVE: 0x6b8e23ff,
  YELLOW: 0xffff00ff, GOLD: 0xffd700ff, GOLDENROD: 0xdaa520ff, ORANGE: 0xffa500ff,
  BROWN: 0x8b4513ff, TAN: 0xd2b48cff, BRICK: 0xb22222ff,
  RED: 0xe55454ff, SCARLET: 0xff341cff, CRIMSON: 0xdc143cff, CORAL: 0xff7f50ff,
  SALMON: 0xfa8072ff, PINK: 0xff69b4ff, MAGENTA: 0xff00ffff,
  PURPLE: 0xa020f0ff, VIOLET: 0xee82eeff, MAROON: 0xb03060ff,
};

/** Mindustry UI.java additions (lowercase names). */
const mindustryColors: Record<string, number> = {
  accent: 0xffd37fff,
  unlaunched: 0x8982edff,
  // accent.lerp(white, 0.3) computed with float math
  highlight: 0xffe0a5ff,
  stat: 0xffd37fff,
  negstat: 0xe55454ff,
};

/** Full named color map: uppercase arc entries + their lowercase duplicates + Mindustry additions. */
export const ColorsMap: Map<string, number> = (() => {
  const map = new Map<string, number>();
  for (const [k, v] of Object.entries(arcColorsUpper)) map.set(k, v);
  // lowercase copies (key.toLowerCase().replace("_",""))
  for (const [k, v] of Object.entries(arcColorsUpper)) map.set(k.toLowerCase().replace(/_/g, ''), v);
  for (const [k, v] of Object.entries(mindustryColors)) map.set(k, v);
  return map;
})();

/** arc Colors.get(name) — returns packed rgba8888 int or null. */
export function colorsGet(name: string): number | null {
  return ColorsMap.has(name) ? (ColorsMap.get(name) as number) : null;
}

/** Mindustry Colors.get(...).toDoubleBits() for `%[name]` mlog literals; NaN if unknown. */
export function namedColorDoubleBits(name: string): number {
  const packed = colorsGet(name);
  return packed == null ? NaN : doubleFromBitsLo(packed);
}

export function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

//endregion

//region ------------------------------------------------------------------ arc.math.Rand (xorshift128+)

/** Port of arc.math.Rand (xorshift128+; extends java.util.Random but overrides all sampling). */
export class ArcRand {
  private s0 = 0n;
  private s1 = 0n;
  private static readonly NORM_DOUBLE = 2 ** -53; // JS << is 32-bit: 1<<53 = 2^21 (F5 fix)
  private static readonly NORM_FLOAT = 1.0 / (1 << 24);

  constructor(seed?: bigint) {
    if (seed === undefined) {
      // new Random().nextLong() equivalent — time-based
      this.setSeed(BigInt(Date.now() ^ (Math.random() * 0xffffffff)) & 0xffffffffffffffffn);
    } else {
      this.setSeed(seed);
    }
  }

  private static murmurHash3(x: bigint): bigint {
    const mask = 0xffffffffffffffffn;
    x ^= x >> 33n;
    x = (x * 0xff51afd7ed558ccdn) & mask;
    x ^= x >> 33n;
    x = (x * 0xc4ceb9fe1a85ec53n) & mask;
    x ^= x >> 33n;
    return x & mask;
  }

  setSeed(seed: bigint): void {
    const m = 0xffffffffffffffffn;
    const s0 = ArcRand.murmurHash3(seed === 0n ? -9223372036854775808n : seed);
    this.s0 = s0;
    this.s1 = ArcRand.murmurHash3(s0);
  }

  setState(seed0: bigint, seed1: bigint): void {
    this.s0 = seed0;
    this.s1 = seed1;
  }

  nextLong(): bigint {
    const m = 0xffffffffffffffffn;
    let s1 = this.s0;
    const s0 = this.s1;
    this.s0 = s0;
    s1 = (s1 ^ (s1 << 23n)) & m;
    this.s1 = (s1 ^ s0 ^ (s1 >> 17n) ^ (s0 >> 26n)) & m;
    return BigInt.asIntN(64, (this.s1 + s0) & m);
  }

  nextInt(): number {
    return Number(BigInt.asIntN(32, this.nextLong()));
  }

  nextDouble(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 11n) * ArcRand.NORM_DOUBLE;
  }

  nextFloat(): number {
    return Math.fround(Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * ArcRand.NORM_FLOAT);
  }

  nextBoolean(): boolean {
    return (this.nextLong() & 1n) !== 0n;
  }

  chance(chance: number): boolean {
    return this.nextDouble() < chance;
  }
}

/** GlobalVars.rand — global random state for `op rand`. */
export const logicRand = new ArcRand();

//endregion

//region ------------------------------------------------------------------ Simplex.raw2d (arc.util.noise.Simplex, seed 0 path)

const grad3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function simplexPerm(seed: number, x: number): number {
  let v = (x & 255) * 0x45d9f3b;
  v = Math.imul((v >>> 16) ^ v, 0x45d9f3b + seed);
  v = (v >>> 16) ^ v;
  return v & 0xff;
}

function fastfloor(x: number): number {
  return x > 0 ? Math.trunc(x) : Math.trunc(x) - 1;
}

/** arc.util.noise.Simplex.raw2d — used by `op noise`. */
export function simplexRaw2d(seed: number, x: number, y: number): number {
  let n0 = 0, n1 = 0, n2 = 0;
  const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
  const s = (x + y) * F2;
  const i = fastfloor(x + s);
  const j = fastfloor(y + s);
  const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
  const t = (i + j) * G2;
  const X0 = i - t, Y0 = j - t;
  const x0 = x - X0, y0 = y - Y0;

  let i1: number, j1: number;
  if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1.0 + 2.0 * G2;
  const y2 = y0 - 1.0 + 2.0 * G2;

  const ii = i & 255;
  const jj = j & 255;
  const gi0 = simplexPerm(seed, ii + simplexPerm(seed, jj)) % 12;
  const gi1 = simplexPerm(seed, ii + i1 + simplexPerm(seed, jj + j1)) % 12;
  const gi2 = simplexPerm(seed, ii + 1 + simplexPerm(seed, jj + 1)) % 12;

  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    t0 *= t0;
    n0 = t0 * t0 * (grad3[gi0][0] * x0 + grad3[gi0][1] * y0);
  }
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    t1 *= t1;
    n1 = t1 * t1 * (grad3[gi1][0] * x1 + grad3[gi1][1] * y1);
  }
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    t2 *= t2;
    n2 = t2 * t2 * (grad3[gi2][0] * x2 + grad3[gi2][1] * y2);
  }
  return 70.0 * (n0 + n1 + n2);
}

//endregion

//region ------------------------------------------------------------------ arc.util.Strings (exact port of the parts LAssembler needs)

const LONG_MIN = -9223372036854775808n;
const LONG_MAX = 9223372036854775807n;

function charDigit(c: string, radix: number): number {
  const code = c.charCodeAt(0);
  let d = -1;
  if (code >= 48 && code <= 57) d = code - 48; // 0-9
  else if (code >= 97 && code <= 122) d = code - 97 + 10; // a-z
  else if (code >= 65 && code <= 90) d = code - 65 + 10; // A-Z
  return d < radix ? d : -1;
}

/** Strings.parseLong(s, radix, start, end, defaultValue) — exact port (negative accumulation). */
export function parseLongRadix(s: string, radix: number, start: number, end: number, defaultValue: bigint): bigint {
  let i = start;
  const len = end - start;
  if (len <= 0) return defaultValue;
  let negative = false;
  const firstChar = s.charAt(i);
  if (firstChar < '0') {
    if (firstChar === '-') negative = true;
    else if (firstChar !== '+') return defaultValue;
    if (len === 1) return defaultValue;
    ++i;
  }
  // accumulate as negative (Java pattern)
  let result = 0n;
  const limit = negative ? LONG_MIN : -LONG_MAX;
  const multmin = limit / BigInt(radix);
  for (; i < end;) {
    const digit = charDigit(s.charAt(i++), radix);
    if (digit < 0) return defaultValue;
    if (result < multmin) return defaultValue;
    result *= BigInt(radix);
    if (result < limit + BigInt(digit)) return defaultValue;
    result -= BigInt(digit);
  }
  return negative ? result : -result;
}

/** Strings.parseInt(s, radix, start, end, defaultValue) → number (int), defaultValue on failure. */
export function parseIntRadix(s: string, radix: number, start: number, end: number, defaultValue: number): number {
  const out = parseLongRadix(s, radix, start, end, LONG_MIN);
  if (out === LONG_MIN || out > BigInt(0x7fffffff) || out < BigInt(-0x80000000)) return defaultValue;
  return Number(out);
}

/** Strings.parseInt(s) — Integer.MIN_VALUE on failure. */
export function parseIntOrMin(s: string): number {
  return parseIntRadix(s, 10, 0, s.length, -2147483648);
}

/** Strings.canParseInt(s). */
export function canParseInt(s: string): boolean {
  return parseIntOrMin(s) !== -2147483648;
}

/** Strings.parseDouble(value, defaultValue) — exact port including `f/F/.` suffix, exponents. */
export function parseDoubleDefault(value: string, defaultValue: number): number {
  const len = value.length;
  if (len === 0) return defaultValue;

  let sign = 1;
  let start = 0, end = len;
  const last = value.charAt(len - 1), first = value.charAt(0);
  if (last === 'F' || last === 'f' || last === '.') end--;
  if (first === '+') start = 1;
  if (first === '-') { start = 1; sign = -1; }
  if (start >= end) return defaultValue;

  let dot = -1, e = -1;
  let dotCount = 0, eCount = 0;
  for (let i = start; i < end; i++) {
    const c = value.charAt(i);
    if (c === '.') { dot = i; dotCount++; }
    if (c === 'e' || c === 'E') { e = i; eCount++; }
  }
  if (dotCount > 1 || eCount > 1) return defaultValue;
  if (dot !== -1 && e !== -1 && dot > e) return defaultValue;

  const mantissaEnd = e !== -1 ? e : end;

  let exponent = 0n;
  if (e !== -1) {
    if (e + 1 >= end) return defaultValue;
    exponent = parseLongRadix(value, 10, e + 1, end, LONG_MIN);
    if (exponent === LONG_MIN) return defaultValue;
  }

  if (dot !== -1 && dot < end) {
    const whole = start === dot ? 0n : parseLongRadix(value, 10, start, dot, LONG_MIN);
    if (whole === LONG_MIN || whole < 0n) return defaultValue;

    const decDigits = mantissaEnd - (dot + 1);
    if (decDigits === 0) return Number(whole) * Math.pow(10, Number(exponent)) * sign;

    const used = Math.min(decDigits, 18);
    const dec = parseLongRadix(value, 10, dot + 1, dot + 1 + used, LONG_MIN);
    if (dec < 0n) return defaultValue;

    for (let i = dot + 1 + used; i < mantissaEnd; i++) {
      const c = value.charAt(i);
      if (c < '0' || c > '9') return defaultValue;
    }

    const pow = Math.pow(10, used);
    const p = BigInt(Math.trunc(pow));
    let mantissa: number;
    if (whole <= (LONG_MAX - dec) / p) {
      mantissa = Number(whole * p + dec) / pow;
    } else {
      mantissa = Number(whole) + Number(dec) / pow;
    }
    return mantissa * Math.pow(10, Number(exponent)) * sign;
  }

  if (e !== -1) {
    const whole = parseLongRadix(value, 10, start, e, LONG_MIN);
    if (whole === LONG_MIN) return defaultValue;
    return Number(whole) * Math.pow(10, Number(exponent)) * sign;
  }

  const out = parseLongRadix(value, 10, start, end, LONG_MIN);
  return out === LONG_MIN ? defaultValue : Number(out) * sign;
}

//endregion

//region ------------------------------------------------------------------ LVar (exact port)

/** mindustry.logic.LVar. */
export class LVar {
  id = -1;
  isobj = false;
  constant = false;
  objval: unknown = null;
  numval = 0;
  /** ms timestamp for the `sync` instruction. */
  syncTime = 0;

  constructor(public name: string) {}

  building(): BuildingLike | null {
    return this.isobj && isBuilding(this.objval) ? this.objval : null;
  }

  obj(): unknown {
    return this.isobj ? this.objval : null;
  }

  team(): TeamLike | null {
    if (this.isobj) {
      return isTeam(this.objval) ? this.objval : null;
    } else {
      const t = Math.trunc(this.numval);
      if (t < 0 || t >= 256) return null;
      return teamById(t);
    }
  }

  bool(): boolean {
    return this.isobj ? this.objval != null : Math.abs(this.numval) >= 0.00001;
  }

  num(): number {
    if (this.isobj) return this.objval != null ? 1 : 0;
    return LVar.invalid(this.numval) ? 0 : this.numval;
  }

  /** null → NaN (used by some instructions). */
  numOrNan(): number {
    if (this.isobj) return this.objval != null ? 1 : NaN;
    return LVar.invalid(this.numval) ? 0 : this.numval;
  }

  numf(): number {
    if (this.isobj) return this.objval != null ? 1 : 0;
    return LVar.invalid(this.numval) ? 0 : this.numval;
  }

  numi(): number {
    return Math.trunc(this.num());
  }

  setbool(value: boolean): void {
    this.setnum(value ? 1 : 0);
  }

  setnum(value: number): void {
    if (this.constant) return;
    if (LVar.invalid(value)) {
      this.objval = null;
      this.isobj = true;
    } else {
      this.numval = value;
      this.objval = null;
      this.isobj = false;
    }
  }

  setobj(value: unknown): void {
    if (this.constant) return;
    this.objval = value;
    this.isobj = true;
  }

  /** Sets even if constant (used for @unit etc). */
  setconst(value: unknown): void {
    this.objval = value;
    this.isobj = true;
  }

  set(other: LVar): void {
    this.isobj = other.isobj;
    if (this.isobj) {
      this.objval = other.objval;
    } else {
      this.numval = LVar.invalid(other.numval) ? 0 : other.numval;
    }
  }

  static invalid(d: number): boolean {
    return Number.isNaN(d) || !Number.isFinite(d);
  }

  toString(): string {
    return `${this.name}: ${this.isobj ? String(this.objval) : this.numval}${this.constant ? ' [const]' : ''}`;
  }
}

//endregion

//region ------------------------------------------------------------------ LogicOp (all operators, exact semantics)

export interface OpLambda1 { (a: number): number }
export interface OpLambda2 { (a: number, b: number): number }
export interface OpObjLambda2 { (a: unknown, b: unknown): number }

export class LogicOp {
  readonly symbol: string;
  /** Java enum constant name (populated below; used for mlog serialization). */
  name = '';
  readonly unary: boolean;
  readonly func: boolean;
  readonly function2: OpLambda2 | null;
  readonly function1: OpLambda1 | null;
  readonly objFunction2: OpObjLambda2 | null;

  constructor(symbol: string, opts: {
    unary?: boolean; func?: boolean;
    fn2?: OpLambda2; fn1?: OpLambda1; objFn2?: OpObjLambda2;
  }) {
    this.symbol = symbol;
    this.unary = opts.unary ?? false;
    this.func = opts.func ?? false;
    this.function2 = opts.fn2 ?? null;
    this.function1 = opts.fn1 ?? null;
    this.objFunction2 = opts.objFn2 ?? null;
  }

  toString(): string {
    return this.symbol;
  }

  // --- instances (order = Java enum order; ids matter for logicids-adjacent tooling) ---
  static add = new LogicOp('+', { fn2: (a, b) => a + b });
  static sub = new LogicOp('-', { fn2: (a, b) => a - b });
  static mul = new LogicOp('*', { fn2: (a, b) => a * b });
  static div = new LogicOp('/', { fn2: (a, b) => a / b });
  static idiv = new LogicOp('//', { fn2: (a, b) => Math.floor(a / b) });
  static mod = new LogicOp('%', { fn2: (a, b) => a % b });
  static emod = new LogicOp('%%', { fn2: (a, b) => ((a % b) + b) % b });
  static pow = new LogicOp('^', { fn2: (a, b) => Math.pow(a, b) });

  static equal = new LogicOp('==', {
    fn2: (a, b) => (Math.abs(a - b) < 0.000001 ? 1 : 0),
    objFn2: (a, b) => (eq(a, b) ? 1 : 0),
  });
  static notEqual = new LogicOp('not', {
    fn2: (a, b) => (Math.abs(a - b) < 0.000001 ? 0 : 1),
    objFn2: (a, b) => (!eq(a, b) ? 1 : 0),
  });
  static land = new LogicOp('and', { fn2: (a, b) => (a !== 0 && b !== 0 ? 1 : 0) });
  static lessThan = new LogicOp('<', { fn2: (a, b) => (a < b ? 1 : 0) });
  static lessThanEq = new LogicOp('<=', { fn2: (a, b) => (a <= b ? 1 : 0) });
  static greaterThan = new LogicOp('>', { fn2: (a, b) => (a > b ? 1 : 0) });
  static greaterThanEq = new LogicOp('>=', { fn2: (a, b) => (a >= b ? 1 : 0) });
  static strictEqual = new LogicOp('===', { fn2: () => 0 }); // not actually used

  static shl = new LogicOp('<<', {
    fn2: (a, b) => Number(javaLong(a) << (javaLong(b) & 63n)),
  });
  static shr = new LogicOp('>>', {
    fn2: (a, b) => Number(javaLong(a) >> (javaLong(b) & 63n)),
  });
  static ushr = new LogicOp('>>>', {
    fn2: (a, b) => Number(BigInt.asIntN(64, BigInt.asUintN(64, javaLong(a)) >> (javaLong(b) & 63n))),
  });
  static or = new LogicOp('or', { fn2: (a, b) => Number(javaLong(a) | javaLong(b)) });
  static and = new LogicOp('b-and', { fn2: (a, b) => Number(javaLong(a) & javaLong(b)) });
  static xor = new LogicOp('xor', { fn2: (a, b) => Number(javaLong(a) ^ javaLong(b)) });
  static not = new LogicOp('flip', {
    unary: true,
    fn1: (a) => Number(~javaLong(a)),
  });

  static max = new LogicOp('max', { func: true, fn2: (a, b) => Math.max(a, b) });
  static min = new LogicOp('min', { func: true, fn2: (a, b) => Math.min(a, b) });
  static angle = new LogicOp('angle', {
    func: true,
    fn2: (x, y) => arcAngle(Math.fround(x), Math.fround(y)),
  });
  static angleDiff = new LogicOp('anglediff', {
    func: true,
    fn2: (x, y) => arcAngleDist(Math.fround(x), Math.fround(y)),
  });
  static len = new LogicOp('len', {
    func: true,
    fn2: (x, y) => Math.sqrt(Math.fround(x) * Math.fround(x) + Math.fround(y) * Math.fround(y)),
  });
  static noise = new LogicOp('noise', { func: true, fn2: (x, y) => simplexRaw2d(0, x, y) });
  static abs = new LogicOp('abs', { unary: true, fn1: (a) => Math.abs(a) });
  static sign = new LogicOp('sign', { unary: true, fn1: (a) => Math.sign(a) });
  static log = new LogicOp('log', { unary: true, fn1: (a) => Math.log(a) });
  static logn = new LogicOp('logn', { fn2: (x, y) => Math.log(x) / Math.log(y) });
  static log10 = new LogicOp('log10', { unary: true, fn1: (a) => Math.log10(a) });
  static floor = new LogicOp('floor', { unary: true, fn1: (a) => Math.floor(a) });
  static ceil = new LogicOp('ceil', { unary: true, fn1: (a) => Math.ceil(a) });
  static round = new LogicOp('round', { unary: true, fn1: (a) => Math.round(a) });
  static sqrt = new LogicOp('sqrt', { unary: true, fn1: (a) => Math.sqrt(a) });
  static rand = new LogicOp('rand', { unary: true, fn1: (d) => logicRand.nextDouble() * d });

  static sin = new LogicOp('sin', { unary: true, fn1: (d) => Math.sin(d * 0.017453292519943295) });
  static cos = new LogicOp('cos', { unary: true, fn1: (d) => Math.cos(d * 0.017453292519943295) });
  static tan = new LogicOp('tan', { unary: true, fn1: (d) => Math.tan(d * 0.017453292519943295) });

  static asin = new LogicOp('asin', { unary: true, fn1: (d) => Math.asin(d) * 57.29577951308232 });
  static acos = new LogicOp('acos', { unary: true, fn1: (d) => Math.acos(d) * 57.29577951308232 });
  static atan = new LogicOp('atan', { unary: true, fn1: (d) => Math.atan(d) * 57.29577951308232 });
}

/** arc.math.Angles.angle(x, y) — degrees, 0..360, float math. */
function arcAngle(x: number, y: number): number {
  let ang = Math.fround(Math.fround(Math.atan2(y, x)) * Math.fround(180 / Math.PI));
  if (ang < 0) ang += 360;
  return ang;
}

/** arc.math.Angles.angleDist(a, b). */
function arcAngleDist(a: number, b: number): number {
  a = Mathf.mod(a, 360);
  b = Mathf.mod(b, 360);
  const d1 = a - b < 0 ? a - b + 360 : a - b;
  const d2 = b - a < 0 ? b - a + 360 : b - a;
  return Math.min(d1, d2);
}

/** LogicOp.all — Java `values()` order. */
export const LogicOpAll: LogicOp[] = [
  LogicOp.add, LogicOp.sub, LogicOp.mul, LogicOp.div, LogicOp.idiv, LogicOp.mod, LogicOp.emod, LogicOp.pow,
  LogicOp.equal, LogicOp.notEqual, LogicOp.land, LogicOp.lessThan, LogicOp.lessThanEq, LogicOp.greaterThan,
  LogicOp.greaterThanEq, LogicOp.strictEqual,
  LogicOp.shl, LogicOp.shr, LogicOp.ushr, LogicOp.or, LogicOp.and, LogicOp.xor, LogicOp.not,
  LogicOp.max, LogicOp.min, LogicOp.angle, LogicOp.angleDiff, LogicOp.len, LogicOp.noise,
  LogicOp.abs, LogicOp.sign, LogicOp.log, LogicOp.logn, LogicOp.log10, LogicOp.floor, LogicOp.ceil,
  LogicOp.round, LogicOp.sqrt, LogicOp.rand,
  LogicOp.sin, LogicOp.cos, LogicOp.tan, LogicOp.asin, LogicOp.acos, LogicOp.atan,
];

/** LogicOp "valueOf" by NAME or symbol (mlog accepts the name, e.g. `op add`; legacy names are
 * remapped by LParser.checkRead). */
const logicOpByName = new Map<string, LogicOp>();
for (const op of LogicOpAll) {
  if (!logicOpByName.has(op.symbol)) logicOpByName.set(op.symbol, op);
}
// canonical mlog names are the Java identifiers
for (const [name, op] of Object.entries(LogicOp)) {
  if (op instanceof LogicOp) {
    op.name = name;
    if (!logicOpByName.has(name)) logicOpByName.set(name, op);
  }
}
export function logicOpValueOf(name: string): LogicOp | null {
  return logicOpByName.get(name) ?? null;
}

//endregion

//region ------------------------------------------------------------------ ConditionOp (exact port)

export type CondNumFn = (a: number, b: number) => boolean;
export type CondObjFn = (a: unknown, b: unknown) => boolean;

export class ConditionOp {
  readonly symbol: string;
  /** Java enum constant name (populated below; used for mlog serialization). */
  name = '';
  readonly function: CondNumFn;
  readonly objFunction: CondObjFn | null;

  constructor(symbol: string, fn: CondNumFn, objFn: CondObjFn | null = null) {
    this.symbol = symbol;
    this.function = fn;
    this.objFunction = objFn;
  }

  toString(): string {
    return this.symbol;
  }

  static equal = new ConditionOp('==',
    (a, b) => Math.abs(a - b) < 0.000001,
    (a, b) => eq(a, b));
  static notEqual = new ConditionOp('not',
    (a, b) => Math.abs(a - b) >= 0.000001,
    (a, b) => !eq(a, b));
  static lessThan = new ConditionOp('<', (a, b) => a < b);
  static lessThanEq = new ConditionOp('<=', (a, b) => a <= b);
  static greaterThan = new ConditionOp('>', (a, b) => a > b);
  static greaterThanEq = new ConditionOp('>=', (a, b) => a >= b);
  static strictEqual = new ConditionOp('===', () => false);
  static always = new ConditionOp('always', () => true);

  /** ConditionOp.test(LVar, LVar). */
  test(va: LVar, vb: LVar): boolean {
    if (this === ConditionOp.strictEqual) {
      return va.isobj === vb.isobj &&
        ((va.isobj && eq(va.objval, vb.objval)) || (!va.isobj && va.numval === vb.numval));
    }
    if (this.objFunction != null && va.isobj && vb.isobj) {
      return this.objFunction(va.obj(), vb.obj());
    }
    return this.function(va.num(), vb.num());
  }
}

export const ConditionOpAll: ConditionOp[] = [
  ConditionOp.equal, ConditionOp.notEqual, ConditionOp.lessThan, ConditionOp.lessThanEq,
  ConditionOp.greaterThan, ConditionOp.greaterThanEq, ConditionOp.strictEqual, ConditionOp.always,
];

const conditionOpsByName = new Map<string, ConditionOp>();
for (const op of ConditionOpAll) if (!conditionOpsByName.has(op.symbol)) conditionOpsByName.set(op.symbol, op);
for (const [name, op] of Object.entries(ConditionOp)) {
  if (op instanceof ConditionOp) {
    op.name = name;
    if (!conditionOpsByName.has(name)) conditionOpsByName.set(name, op);
  }
}
export function conditionOpValueOf(name: string): ConditionOp | null {
  return conditionOpsByName.get(name) ?? null;
}

//endregion

//region ------------------------------------------------------------------ content type ids (ordinals = mindustry.ctype.ContentType)

/** Ordinals must match mindustry.ctype.ContentType / core/content.ts ContentType. */
export const ContentType = {
  item: 0, block: 1, mech_UNUSED: 2, bullet: 3, liquid: 4, status: 5, unit: 6, weather: 7,
  effect_UNUSED: 8, sector: 9, loadout_UNUSED: 10, typeid_UNUSED: 11, error: 12, planet: 13,
  ammo_UNUSED: 14, team: 15, unitCommand: 16, unitStance: 17,
} as const;
export type ContentTypeOrdinal = number;

export const contentTypeNames: string[] = Object.keys(ContentType);
export function contentTypeFromName(name: string): number | null {
  const v = (ContentType as Record<string, number | undefined>)[name];
  return v === undefined ? null : v;
}
export function contentTypeToName(ord: number): string {
  return contentTypeNames[ord] ?? 'error';
}

/** GlobalVars.lookableContent. */
export const lookableContent: number[] = [
  ContentType.block, ContentType.unit, ContentType.item, ContentType.liquid, ContentType.team,
];
/** GlobalVars.writableLookableContent. */
export const writableLookableContent: number[] = [
  ContentType.block, ContentType.unit, ContentType.item, ContentType.liquid,
];

//endregion

//region ------------------------------------------------------------------ world-facing structural interfaces

/** Structural stand-in for mindustry.game.Team (satisfied by core/teams.ts Team). */
export interface TeamLike {
  readonly id: number;
  readonly name?: string;
  isAI?(): boolean;
}

/** Structural stand-in for UnlockableContent (name + contentType ordinal). */
export interface ContentLike {
  readonly name: string;
  readonly contentType: number;
  readonly id: number;
  /** UnlockableContent.emojiChar — icon codepoint for printchar. */
  emojiChar?(): number;
}

export interface BlockLike extends ContentLike {
  readonly privileged?: boolean;
  readonly size: number;
  readonly buildVisibility?: number;
  isFloor?(): boolean;
  isAir?(): boolean;
  isOverlay?(): boolean;
  canBeBuilt?(): boolean;
  unlockedNow?(): boolean;
  /** BuildVisibility == hidden (payload take check). */
  buildHidden?(): boolean;
  /** Block.offset — build position offset in world units. */
  offset?: number;
  /** MessageBlock.maxTextLength. */
  maxTextLength?: number;
}

/** Structural stand-in for mindustry.gen.Building as seen by the logic VM. */
export interface BuildingLike extends Senseable, Controllable, Settable {
  readonly id: number;
  team: TeamLike;
  x: number;
  y: number;
  enabled: boolean;
  readonly block: BlockLike;
  isValid(): boolean;
  /** tile coordinate getters (our Building exposes these as property getters). */
  readonly tileX: number;
  readonly tileY: number;
  /** control-`enabled` support */
  noSleep(): void;
  lastDisabler: BuildingLike | null;
  tile?: TileLike | null;
  rotation?: number;
  getPayload?(): unknown;
  canPickup?(): boolean;
  canControlSelect?(unit: UnitLike): boolean;
  acceptStack?(item: ItemLike, amount: number, source: UnitLike): number;
  allowDeposit?(): boolean;
  items?: { get(item: ItemLike): number } | null;
}

/** Structural stand-in for mindustry.gen.Unit as seen by the logic VM. */
export interface UnitLike {
  readonly id: number;
  x: number;
  y: number;
  team: TeamLike;
  type: UnitTypeLike;
  health: number;
  flag: number;
  hitSize: number;
  elevation: number;
  isValid(): boolean;
  isPlayer(): boolean;
  canShoot(): boolean;
  isFlying(): boolean;
  isGrounded(): boolean;
  isBoss(): boolean;
  isAI(): boolean;
  canMine(): boolean;
  canBuild(): boolean;
  range(): number;
  within(x: number, y: number, r: number): boolean;
  dst2(x: number, y: number): number;
  controller(controller?: ControllerLike): ControllerLike;
  resetController(): void;
  mineTile: TileLike | null;
  validMine(tile: TileLike | null): boolean;
  clearItem(): void;
  targetable(team: TeamLike): boolean;
  apply(status: StatusEffectLike, duration: number): void;
  unapply(status: StatusEffectLike): void;
  plans: BuildPlanLike[];
  updateBuilding: boolean;
  addBuild(plan: BuildPlanLike): void;
  clearBuilding(): void;
  stack: { amount: number; item?: ItemLike };
  item(): ItemLike | null;
  maxAccepted(item: ItemLike): number;
  readonly items: { get(item: ItemLike): number } | null;
  shield(): number;
  armor(): number;
  maxHealth(): number;
}

export interface UnitTypeLike extends ContentLike {
  logicControllable: boolean;
  internal: boolean;
  flying: boolean;
  hitSize: number;
  buildRange: number;
  weapons: { bullet: BulletTypeLike }[];
  canBoost: boolean;
  riseSpeed: number;
  descentSpeed: number;
  omniMovement: boolean;
  spawn?(team: TeamLike, x: number, y: number, rotation: number): UnitLike;
}

/** StatusEffect as used by the `status` instruction. */
export interface StatusEffectLike extends ContentLike {
  permanent: boolean;
}

// ItemLike and LiquidLike are type aliases of ContentLike (empty-interface lint)
export type ItemLike = ContentLike;
export type LiquidLike = ContentLike;
export interface WeatherLike extends ContentLike {
  isActive(): boolean;
  instance(): { life: number; setLife(v: number): void };
}

export interface TileLike {
  x: number;
  y: number;
  worldx(): number;
  worldy(): number;
  build: BuildingLike | null;
  block(): BlockLike;
  floor(): BlockLike;
  overlay(): BlockLike;
  team?(): TeamLike;
  setNet?(block: BlockLike, team: TeamLike, rotation: number): void;
  setFloorNet?(floor: BlockLike): void;
  setOverlayNet?(overlay: BlockLike): void;
}

/** Position + team (arc Teamc) — used by `ucontrol targetp`. */
export interface TeamcLike {
  x: number;
  y: number;
  team: TeamLike;
}

export function isTeamc(o: unknown): o is TeamcLike {
  const t = o as TeamcLike | null | undefined;
  return t != null && typeof t.x === 'number' && typeof t.y === 'number' && t.team != null;
}

export interface BuildPlanLike {
  x: number;
  y: number;
  breaking: boolean;
  rotation: number;
  block: BlockLike | null;
  config: unknown;
  progress: number;
  initialized: boolean;
  stuck: boolean;
  tile(): TileLike | null;
  set(x: number, y: number, rotation: number, block: BlockLike): void;
}

export interface ControllerLike {
  isLogicControllable(): boolean;
}

/** Payload-capable unit marker (Java `unit instanceof Payloadc`). */
export interface PayloadcLike {
  hasPayload(): boolean;
  canPickup(u: UnitLike): boolean;
  canPickupPayload(p: unknown): boolean;
}

export interface BulletTypeLike {
  create(owner: unknown, team: TeamLike, x: number, y: number, angle: number, damage: number,
    velocityScl: number, lifeScl: number, a: unknown, b: unknown, aimX: number, aimY: number): unknown;
}

export interface SoundLike {
  at(x: number, y: number, pitch?: number, volume?: number, limit?: boolean): void;
  play(volume?: number, pitch?: number, pan?: number, global?: boolean, limit?: boolean): void;
}
export const noneSound: SoundLike = {
  at() { /* none */ },
  play() { /* none */ },
};
export interface MusicLike {
  readonly name?: string;
}

//endregion

//region ------------------------------------------------------------------ LAccess / enums

/** LAccess entry. */
export interface LAccessE {
  readonly name: string;
  readonly params: readonly string[];
  readonly isObj: boolean;
}

function la(name: string, params: readonly string[] = [], isObj = false): LAccessE {
  return { name, params, isObj };
}

/** mindustry.logic.LAccess — order = Java enum order. */
export const LAccess = {
  totalItems: la('totalItems'),
  firstItem: la('firstItem'),
  totalLiquids: la('totalLiquids'),
  totalPower: la('totalPower'),
  itemCapacity: la('itemCapacity'),
  liquidCapacity: la('liquidCapacity'),
  powerCapacity: la('powerCapacity'),
  powerNetStored: la('powerNetStored'),
  powerNetCapacity: la('powerNetCapacity'),
  powerNetIn: la('powerNetIn'),
  powerNetOut: la('powerNetOut'),
  ammo: la('ammo'),
  ammoCapacity: la('ammoCapacity'),
  currentAmmoType: la('currentAmmoType'),
  memoryCapacity: la('memoryCapacity'),
  health: la('health'),
  maxHealth: la('maxHealth'),
  heat: la('heat'),
  shield: la('shield'),
  armor: la('armor'),
  efficiency: la('efficiency'),
  progress: la('progress'),
  timescale: la('timescale'),
  rotation: la('rotation'),
  x: la('x'),
  y: la('y'),
  velocityX: la('velocityX'),
  velocityY: la('velocityY'),
  shootX: la('shootX'),
  shootY: la('shootY'),
  cameraX: la('cameraX'),
  cameraY: la('cameraY'),
  cameraWidth: la('cameraWidth'),
  cameraHeight: la('cameraHeight'),
  displayWidth: la('displayWidth'),
  displayHeight: la('displayHeight'),
  bufferSize: la('bufferSize'),
  operations: la('operations'),
  size: la('size'),
  solid: la('solid'),
  dead: la('dead'),
  range: la('range'),
  shooting: la('shooting'),
  boosting: la('boosting'),
  mineX: la('mineX'),
  mineY: la('mineY'),
  mining: la('mining'),
  buildX: la('buildX'),
  buildY: la('buildY'),
  pingX: la('pingX'),
  pingY: la('pingY'),
  pingText: la('pingText'),
  building: la('building'),
  breaking: la('breaking'),
  speed: la('speed'),
  team: la('team'),
  type: la('type'),
  flag: la('flag'),
  flying: la('flying'),
  controlled: la('controlled'),
  controller: la('controller'),
  name: la('name'),
  payloadCount: la('payloadCount'),
  payloadType: la('payloadType'),
  totalPayload: la('totalPayload'),
  payloadCapacity: la('payloadCapacity'),
  maxUnits: la('maxUnits'),
  id: la('id'),
  selectedBlock: la('selectedBlock'),
  selectedRotation: la('selectedRotation'),
  bulletLifetime: la('bulletLifetime'),
  bulletTime: la('bulletTime'),

  // values with parameters are considered controllable
  enabled: la('enabled', ['to']),
  shoot: la('shoot', ['x', 'y', 'shoot']),
  shootp: la('shootp', ['unit', 'shoot'], true),
  config: la('config', ['to'], true),
  color: la('color', ['to']),
};
export type LAccessName = keyof typeof LAccess;

export const LAccessAll: LAccessE[] = Object.values(LAccess);
/** params.length <= 1 */
export const LAccessSenseable: LAccessE[] = LAccessAll.filter((t) => t.params.length <= 1);
/** params.length > 0 */
export const LAccessControls: LAccessE[] = LAccessAll.filter((t) => t.params.length > 0);
/** LAccess.settable */
export const LAccessSettable: LAccessE[] = [
  LAccess.x, LAccess.y, LAccess.velocityX, LAccess.velocityY, LAccess.rotation, LAccess.speed,
  LAccess.armor, LAccess.health, LAccess.shield, LAccess.team, LAccess.flag, LAccess.totalPower,
  LAccess.payloadType, LAccess.bulletTime, LAccess.bulletLifetime,
];

const lAccessByName = new Map<string, LAccessE>(LAccessAll.map((a) => [a.name, a]));
export function lAccessValueOf(name: string): LAccessE | null {
  return lAccessByName.get(name) ?? null;
}

// --- simple name enums -----------------------------------------------------------------

export interface Named { readonly name: string }

function defEnum<T extends Record<string, Named>>(
  entries: T,
): T & { all: Named[] } {
  return Object.assign(entries, { all: Object.values(entries) as Named[] });
}

/** mindustry.logic.LLocate. */
export const LLocate = defEnum({
  ore: { name: 'ore' },
  building: { name: 'building' },
  spawn: { name: 'spawn' },
  damaged: { name: 'damaged' },
});

/** mindustry.logic.FetchType. */
export const FetchType = defEnum({
  unit: { name: 'unit' },
  unitCount: { name: 'unitCount' },
  player: { name: 'player' },
  playerCount: { name: 'playerCount' },
  core: { name: 'core' },
  coreCount: { name: 'coreCount' },
  build: { name: 'build' },
  buildCount: { name: 'buildCount' },
});

/** mindustry.logic.QueryType — bullets not queryable (upstream TODO). */
export const QueryType = defEnum({
  unit: { name: 'unit' },
  building: { name: 'building' },
  bullet: { name: 'bullet' },
});
export const QueryTypeQueryable = [QueryType.unit, QueryType.building];

/** mindustry.logic.QueryShape. */
export const QueryShape = defEnum({
  circle: { name: 'circle' },
  rect: { name: 'rect' },
});

/** mindustry.logic.MessageType. */
export const MessageType = defEnum({
  notify: { name: 'notify' },
  announce: { name: 'announce' },
  toast: { name: 'toast' },
  mission: { name: 'mission' },
});

/** mindustry.logic.CutsceneAction. */
export const CutsceneAction = defEnum({
  pan: { name: 'pan' },
  zoom: { name: 'zoom' },
  stop: { name: 'stop' },
});

/** mindustry.logic.TileLayer. */
export const TileLayer = defEnum({
  floor: { name: 'floor' },
  ore: { name: 'ore' },
  block: { name: 'block' },
  building: { name: 'building' },
});
export const TileLayerSettable = [TileLayer.floor, TileLayer.ore, TileLayer.block];

/** mindustry.world.meta.BlockFlag. */
export const BlockFlag = defEnum({
  core: { name: 'core' },
  storage: { name: 'storage' },
  generator: { name: 'generator' },
  turret: { name: 'turret' },
  factory: { name: 'factory' },
  repair: { name: 'repair' },
  battery: { name: 'battery' },
  reactor: { name: 'reactor' },
  extinguisher: { name: 'extinguisher' },
  drill: { name: 'drill' },
  shield: { name: 'shield' },
  launchPad: { name: 'launchPad' },
  unitCargoUnloadPoint: { name: 'unitCargoUnloadPoint' },
  unitAssembler: { name: 'unitAssembler' },
  hasFogRadius: { name: 'hasFogRadius' },
  steamVent: { name: 'steamVent' },
  blockRepair: { name: 'blockRepair' },
  synced: { name: 'synced' },
});
export const BlockFlagAllLogic = [
  BlockFlag.core, BlockFlag.storage, BlockFlag.generator, BlockFlag.turret, BlockFlag.factory,
  BlockFlag.repair, BlockFlag.battery, BlockFlag.reactor, BlockFlag.drill, BlockFlag.shield,
];

/** mindustry.logic.LogicRule. */
export const LogicRule = defEnum({
  currentWaveTime: { name: 'currentWaveTime' },
  waveTimer: { name: 'waveTimer' },
  waves: { name: 'waves' },
  wave: { name: 'wave' },
  waveSpacing: { name: 'waveSpacing' },
  waveSending: { name: 'waveSending' },
  attackMode: { name: 'attackMode' },
  enemyCoreBuildRadius: { name: 'enemyCoreBuildRadius' },
  dropZoneRadius: { name: 'dropZoneRadius' },
  unitCap: { name: 'unitCap' },
  mapArea: { name: 'mapArea' },
  lighting: { name: 'lighting' },
  canGameOver: { name: 'canGameOver' },
  ambientLight: { name: 'ambientLight' },
  solarMultiplier: { name: 'solarMultiplier' },
  dragMultiplier: { name: 'dragMultiplier' },
  ban: { name: 'ban' },
  unban: { name: 'unban' },
  pauseDisabled: { name: 'pauseDisabled' },
  musicVolume: { name: 'musicVolume' },
  buildSpeed: { name: 'buildSpeed' },
  unitHealth: { name: 'unitHealth' },
  unitBuildSpeed: { name: 'unitBuildSpeed' },
  unitMineSpeed: { name: 'unitMineSpeed' },
  unitCost: { name: 'unitCost' },
  unitDamage: { name: 'unitDamage' },
  blockHealth: { name: 'blockHealth' },
  blockDamage: { name: 'blockDamage' },
  rtsMinWeight: { name: 'rtsMinWeight' },
  rtsMinSquad: { name: 'rtsMinSquad' },
});

/** mindustry.logic.LUnitControl — order = Java enum order. */
export interface LUnitControlE { readonly name: string; readonly params: readonly string[] }
function luc(name: string, params: readonly string[] = []): LUnitControlE { return { name, params }; }
export const LUnitControl = {
  idle: luc('idle'),
  stop: luc('stop'),
  move: luc('move', ['x', 'y']),
  approach: luc('approach', ['x', 'y', 'radius']),
  pathfind: luc('pathfind', ['x', 'y']),
  autoPathfind: luc('autoPathfind'),
  boost: luc('boost', ['enable']),
  target: luc('target', ['x', 'y', 'shoot']),
  targetp: luc('targetp', ['unit', 'shoot']),
  itemDrop: luc('itemDrop', ['to', 'amount']),
  itemTake: luc('itemTake', ['from', 'item', 'amount']),
  payDrop: luc('payDrop'),
  payTake: luc('payTake', ['takeUnits']),
  payEnter: luc('payEnter'),
  mine: luc('mine', ['x', 'y']),
  flag: luc('flag', ['value']),
  build: luc('build', ['x', 'y', 'block', 'rotation', 'config']),
  deconstruct: luc('deconstruct', ['x', 'y']),
  getBlock: luc('getBlock', ['x', 'y', 'type', 'building', 'floor']),
  within: luc('within', ['x', 'y', 'radius', 'result']),
  unbind: luc('unbind'),
};
export const LUnitControlAll: LUnitControlE[] = Object.values(LUnitControl);
const lUnitControlByName = new Map(LUnitControlAll.map((t) => [t.name, t]));
export function lUnitControlValueOf(name: string): LUnitControlE | null {
  return lUnitControlByName.get(name) ?? null;
}

/** mindustry.logic.RadarTarget. */
export interface RadarTargetE {
  readonly name: string;
  func: (team: TeamLike, other: UnitLike) => boolean;
}
export const RadarTarget = {
  any: { name: 'any', func: () => true } as RadarTargetE,
  enemy: {
    name: 'enemy',
    // Java RadarTarget.java L8: `team != other.team && other.team != Team.derelict`.
    // Team.derelict is id 0 (Team.java L26-27), but TWO singleton objects exist
    // at runtime (logic.ts headless stub `derelictTeam` and the live core/teams
    // `Team.derelict`) — pure identity let live derelict units pass the enemy
    // filter, so the check is identity OR id (ids are unique; only derelict is 0).
    func: (team: TeamLike, other: UnitLike) => team !== other.team && !isDerelictTeam(other.team),
  } as RadarTargetE,
  ally: { name: 'ally', func: (team: TeamLike, other: UnitLike) => team === other.team } as RadarTargetE,
  player: { name: 'player', func: (_t: TeamLike, other: UnitLike) => other.isPlayer() } as RadarTargetE,
  attacker: { name: 'attacker', func: (_t: TeamLike, other: UnitLike) => other.canShoot() } as RadarTargetE,
  flying: { name: 'flying', func: (_t: TeamLike, other: UnitLike) => other.isFlying() } as RadarTargetE,
  boss: { name: 'boss', func: (_t: TeamLike, other: UnitLike) => other.isBoss() } as RadarTargetE,
  ground: { name: 'ground', func: (_t: TeamLike, other: UnitLike) => other.isGrounded() } as RadarTargetE,
};
export const RadarTargetAll: RadarTargetE[] = Object.values(RadarTarget);
const radarTargetByName = new Map(RadarTargetAll.map((t) => [t.name, t]));
export function radarTargetValueOf(name: string): RadarTargetE | null {
  return radarTargetByName.get(name) ?? null;
}

/** mindustry.logic.RadarSort. */
export interface RadarSortE {
  readonly name: string;
  func: (pos: { x: number; y: number }, other: UnitLike) => number;
}
export const RadarSort = {
  distance: { name: 'distance', func: (pos, other) => -other.dst2(pos.x, pos.y) } as RadarSortE,
  health: { name: 'health', func: (_p, other) => other.health } as RadarSortE,
  // Units expose shield/armor/maxHealth as FIELDS (unit.ts) while some radar
  // call paths hand method-style accessors — resolve either (W10-F4-R2 note).
  shield: { name: 'shield', func: (_p, other) => numFieldOrCall(other, 'shield') } as RadarSortE,
  armor: { name: 'armor', func: (_p, other) => numFieldOrCall(other, 'armor') } as RadarSortE,
  maxHealth: { name: 'maxHealth', func: (_p, other) => numFieldOrCall(other, 'maxHealth') } as RadarSortE,
};
/** Reads `other[name]` as number when it is a field, else calls it. */
function numFieldOrCall(other: unknown, name: string): number {
  const v = (other as Record<string, unknown>)[name];
  if (typeof v === 'number') return v;
  if (typeof v === 'function') return (v as () => number).call(other);
  return 0;
}
export const RadarSortAll: RadarSortE[] = Object.values(RadarSort);
const radarSortByName = new Map(RadarSortAll.map((t) => [t.name, t]));
export function radarSortValueOf(name: string): RadarSortE | null {
  return radarSortByName.get(name) ?? null;
}

/** mindustry.logic.LMarkerControl. */
export interface LMarkerControlE { readonly name: string; readonly params: readonly string[] }
function lmc(name: string, params: readonly string[] = []): LMarkerControlE { return { name, params }; }
export const LMarkerControl = {
  remove: lmc('remove'),
  world: lmc('world', ['true/false']),
  minimap: lmc('minimap', ['true/false']),
  autoscale: lmc('autoscale', ['true/false']),
  pos: lmc('pos', ['x', 'y']),
  endPos: lmc('endPos', ['x', 'y']),
  drawLayer: lmc('drawLayer', ['layer']),
  color: lmc('color', ['color']),
  radius: lmc('radius', ['radius']),
  stroke: lmc('stroke', ['stroke']),
  outline: lmc('outline', ['outline']),
  rotation: lmc('rotation', ['rotation']),
  shape: lmc('shape', ['sides', 'fill', 'outline']),
  arc: lmc('arc', ['start', 'end']),
  flushText: lmc('flushText', ['fetch']),
  fontSize: lmc('fontSize', ['size']),
  textHeight: lmc('textHeight', ['height']),
  textAlign: lmc('textAlign', ['align']),
  lineAlign: lmc('lineAlign', ['align']),
  labelFlags: lmc('labelFlags', ['background', 'outline']),
  texture: lmc('texture', ['printFlush', 'name']),
  textureSize: lmc('textureSize', ['width', 'height']),
  posi: lmc('posi', ['index', 'x', 'y']),
  uvi: lmc('uvi', ['index', 'x', 'y']),
  colori: lmc('colori', ['index', 'color']),
};
export const LMarkerControlAll: LMarkerControlE[] = Object.values(LMarkerControl);
const lMarkerControlByName = new Map(LMarkerControlAll.map((t) => [t.name, t]));
export function lMarkerControlValueOf(name: string): LMarkerControlE | null {
  return lMarkerControlByName.get(name) ?? null;
}

// generic name lookup for the simple enums
function enumValueOf<T extends Named>(values: T[], name: string): T | null {
  return values.find((e) => e.name === name) ?? null;
}
export function lLocateValueOf(n: string): Named | null { return enumValueOf(LLocate.all as Named[], n); }
export function fetchTypeValueOf(n: string): Named | null { return enumValueOf(FetchType.all as Named[], n); }
export function queryTypeValueOf(n: string): Named | null { return enumValueOf(QueryType.all as Named[], n); }
export function queryShapeValueOf(n: string): Named | null { return enumValueOf(QueryShape.all as Named[], n); }
export function messageTypeValueOf(n: string): Named | null { return enumValueOf(MessageType.all as Named[], n); }
export function cutsceneActionValueOf(n: string): Named | null { return enumValueOf(CutsceneAction.all as Named[], n); }
export function tileLayerValueOf(n: string): Named | null { return enumValueOf(TileLayer.all as Named[], n); }
export function blockFlagValueOf(n: string): Named | null { return enumValueOf(BlockFlag.all as Named[], n); }
export function logicRuleValueOf(n: string): Named | null { return enumValueOf(LogicRule.all as Named[], n); }

//endregion

//region ------------------------------------------------------------------ Senseable / Controllable / Settable / LReadable / LWritable / Ranged

/** Sentinel for "numeric output" from senseObject. */
export const noSensed = { toString() { return 'noSensed'; } };

export interface Senseable {
  sense(sensor: LAccessE): number;
  senseContent?(content: ContentLike): number;
  senseObject?(sensor: LAccessE): unknown;
}

export interface Controllable {
  control(type: LAccessE, p1: number | unknown, p2: number, p3: number, p4: number): void;
  team: TeamLike;
}

export interface Settable {
  setProp(prop: LAccessE, value: number | unknown): void;
  setProp(content: ContentLike, value: number): void;
}

export interface LReadable {
  readable(exec: unknown): boolean;
  read(position: LVar, output: LVar): void;
}

export interface LWritable {
  writable(exec: unknown): boolean;
  write(position: LVar, value: LVar): void;
}

export interface Ranged {
  range(): number;
  x: number;
  y: number;
  team: TeamLike;
}

// --- duck-typing helpers ----------------------------------------------------------------

export function isBuilding(o: unknown): o is BuildingLike {
  const b = o as BuildingLike | null | undefined;
  return b != null && typeof (b as BuildingLike).isValid === 'function' && b.block != null;
}
export function isTeam(o: unknown): o is TeamLike {
  const t = o as TeamLike | null | undefined;
  return t != null && typeof t.id === 'number' && (t as { team?: unknown }).team === undefined;
}
export function isUnit(o: unknown): o is UnitLike {
  const u = o as UnitLike | null | undefined;
  return u != null && typeof u.isValid === 'function' && u.type != null && u.controller != null;
}
export function isSenseable(o: unknown): o is Senseable {
  const s = o as Senseable | null | undefined;
  return s != null && typeof s.sense === 'function';
}
export function isLReadable(o: unknown): o is LReadable {
  const s = o as LReadable | null | undefined;
  return s != null && typeof s.readable === 'function' && typeof s.read === 'function';
}
export function isLWritable(o: unknown): o is LWritable {
  const s = o as LWritable | null | undefined;
  return s != null && typeof s.writable === 'function' && typeof s.write === 'function';
}
export function isContent(o: unknown): o is ContentLike {
  const c = o as ContentLike | null | undefined;
  return c != null && typeof c.name === 'string' && typeof c.contentType === 'number';
}
export function isRanged(o: unknown): o is Ranged {
  return rangeOf(o) !== null && typeof (o as Ranged).x === 'number';
}

/**
 * Ranged.range() value — Java builds implement `range()` as a method; our turret/projector
 * builds expose `range` as a property getter. Both forms are accepted here; callers use this
 * helper instead of invoking `.range()` directly.
 */
export function rangeOf(o: unknown): number | null {
  if (o == null) return null;
  const r = o as { range?: unknown };
  if (typeof r.range === 'function') return (r.range as () => number).call(o);
  if (typeof r.range === 'number') return r.range;
  return null;
}
export function isWeather(o: unknown): o is WeatherLike {
  const w = o as WeatherLike | null | undefined;
  return w != null && typeof w.isActive === 'function';
}

/** Default derelict team stand-in (Team.derelict has id 0). */
export const derelictTeam: TeamLike = { id: 0, name: 'derelict' };

/** Java `team == Team.derelict` — accepts either singleton (stub or live) by id. */
export function isDerelictTeam(t: TeamLike | null | undefined): boolean {
  return t === derelictTeam || (t != null && t.id === 0);
}

/** Team.all[id] provider — set by the world wave; default: null for everything but 0. */
export let teamProvider: (id: number) => TeamLike | null = (id) => (id === 0 ? derelictTeam : null);
export function setTeamProvider(p: (id: number) => TeamLike | null): void {
  teamProvider = p;
}
export function teamById(id: number): TeamLike | null {
  return teamProvider(id);
}

//endregion

//region ------------------------------------------------------------------ LogicStatus (v8-style UI helper — NOT in v159.7)

/**
 * Processor execution status for the processor UI (added for the future UI wave; the actual v159.7
 * has no such enum — status is derived from executor state).
 */
export enum LogicStatus {
  idle = 'idle',
  running = 'running',
  awaiting = 'awaiting',
  stopped = 'stopped',
}

//endregion

//region ------------------------------------------------------------------ LogicDisplay: GraphicsType, commands, DisplayCmd, LongSeq

/** LogicDisplay command byte ids. */
export const DCommand = {
  commandClear: 0,
  commandColor: 1,
  commandColorPack: 2,
  commandStroke: 3,
  commandLine: 4,
  commandRect: 5,
  commandLineRect: 6,
  commandPoly: 7,
  commandLinePoly: 8,
  commandTriangle: 9,
  commandImage: 10,
  commandPrint: 11,
  commandTranslate: 12,
  commandScale: 13,
  commandRotate: 14,
  commandResetTransform: 15,
} as const;

/** When the content type of a draw command is this number, it counts as a display. */
export const displayDrawType = 30;
export const displayScaleStep = 0.05;

/** LogicDisplay.GraphicsType — order = Java enum order (serialized by name). */
export interface GraphicsTypeE { readonly name: string }
export const GraphicsType = {
  clear: { name: 'clear' },
  color: { name: 'color' },
  col: { name: 'col' },
  stroke: { name: 'stroke' },
  line: { name: 'line' },
  rect: { name: 'rect' },
  lineRect: { name: 'lineRect' },
  poly: { name: 'poly' },
  linePoly: { name: 'linePoly' },
  triangle: { name: 'triangle' },
  image: { name: 'image' },
  print: { name: 'print' },
  translate: { name: 'translate' },
  scale: { name: 'scale' },
  rotate: { name: 'rotate' },
  reset: { name: 'reset' },
};
export const GraphicsTypeAll: GraphicsTypeE[] = Object.values(GraphicsType);
export const graphicsTypeOrdinal: Map<string, number> = new Map(GraphicsTypeAll.map((t, i) => [t.name, i]));
export function graphicsTypeValueOf(name: string): GraphicsTypeE | null {
  const ord = graphicsTypeOrdinal.get(name);
  return ord === undefined ? null : GraphicsTypeAll[ord];
}

/**
 * Growable sequence of packed 64-bit display commands, stored as interleaved 32-bit halves
 * (even index = low 32 bits, odd index = high 32 bits) — no BigInt in the hot path.
 * Layout per command (LSB first): type:4 | x:10 | y:10 | p1:10 | p2:10 | p3:10 | p4:10.
 */
export class LongSeq {
  private items: Uint32Array;
  size = 0;

  constructor(initial = 256) {
    this.items = new Uint32Array(initial * 2);
  }

  private ensure(): void {
    if (this.size * 2 + 2 <= this.items.length) return;
    let cap = this.items.length;
    while (cap < this.size * 2 + 2) cap *= 2;
    const next = new Uint32Array(cap);
    next.set(this.items);
    this.items = next;
  }

  /** Adds a command from raw parts. */
  addParts(lo: number, hi: number): void {
    this.ensure();
    this.items[this.size * 2] = lo >>> 0;
    this.items[this.size * 2 + 1] = hi >>> 0;
    this.size++;
  }

  /** Adds a command from a bigint (Java long). */
  addLong(v: bigint): void {
    this.addParts(Number(BigInt.asUintN(32, v)), Number(BigInt.asUintN(32, v >> 32n)));
  }

  getLong(i: number): bigint {
    const lo = BigInt(this.items[i * 2]);
    const hi = BigInt(this.items[i * 2 + 1]);
    return BigInt.asIntN(64, (hi << 32n) | lo);
  }

  lo(i: number): number { return this.items[i * 2]; }
  hi(i: number): number { return this.items[i * 2 + 1]; }

  clear(): void {
    this.size = 0;
  }

  /** Copies the first `n` commands' raw parts into a plain array [lo0, hi0, lo1, hi1, ...]. */
  copyInto(out: number[], n: number): number[] {
    for (let i = 0; i < n; i++) {
      out.push(this.items[i * 2], this.items[i * 2 + 1]);
    }
    return out;
  }
}

/** DisplayCmd struct accessors. */
export const DisplayCmd = {
  /** DisplayCmd.get(type, x, y, p1, p2, p3, p4) → bigint. */
  get(type: number, x: number, y: number, p1: number, p2: number, p3: number, p4: number): bigint {
    let v = BigInt(type & 0xf)
      | (BigInt(x & 0x3ff) << 4n)
      | (BigInt(y & 0x3ff) << 14n)
      | (BigInt(p1 & 0x3ff) << 24n)
      | (BigInt(p2 & 0x3ff) << 34n)
      | (BigInt(p3 & 0x3ff) << 44n)
      | (BigInt(p4 & 0x3ff) << 54n);
    v = BigInt.asIntN(64, v);
    return v;
  },
  /** Adds a command to a LongSeq from raw parts (fast path). */
  add(seq: LongSeq, type: number, x: number, y: number, p1: number, p2: number, p3: number, p4: number): void {
    const lo = ((type & 0xf)
      | ((x & 0x3ff) << 4)
      | ((y & 0x3ff) << 14)
      | ((p1 & 0x3ff) << 24)) >>> 0;
    const hi = (((p1 & 0x3ff) >>> 8)
      | ((p2 & 0x3ff) << 2)
      | ((p3 & 0x3ff) << 12)
      | ((p4 & 0x3ff) << 22)) >>> 0;
    seq.addParts(lo, hi);
  },
  type(c: bigint): number { return Number(BigInt.asUintN(4, c)); },
  x(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 4n) & 0x3ffn); },
  y(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 14n) & 0x3ffn); },
  p1(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 24n) & 0x3ffn); },
  p2(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 34n) & 0x3ffn); },
  p3(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 44n) & 0x3ffn); },
  p4(c: bigint): number { return Number((BigInt.asUintN(64, c) >> 54n) & 0x3ffn); },
};

/** DrawI.pack — unsigned 9-bit. */
export function packDraw(value: number): number {
  return value & 0b0111111111;
}
/** DrawI.packSign — 9-bit magnitude + sign bit. */
export function packSignDraw(value: number): number {
  return (Math.abs(value) & 0b0111111111) | (value < 0 ? 0b1000000000 : 0);
}
/** LogicDisplayBuild.unpackSign. */
export function unpackSignDraw(value: number): number {
  return (value & 0b0111111111) * ((value & 0b1000000000) !== 0 ? -1 : 1);
}

//endregion

//region ------------------------------------------------------------------ StringBuilder (java.lang.StringBuilder subset)

/** Minimal StringBuilder with the exact Java semantics the executor relies on. */
export class StringBuilder {
  private s = '';

  get length(): number { return this.s.length; }

  charAt(i: number): string { return this.s.charAt(i); }

  append(str: string | number, from = 0, to = -1): this {
    if (typeof str === 'number') {
      this.s += javaAppendNumber(str);
    } else {
      this.s += to < 0 ? str : str.substring(from, to);
    }
    return this;
  }

  /** Java StringBuilder.replace(start, end, str). */
  replace(start: number, end: number, str: string): this {
    this.s = this.s.substring(0, start) + str + this.s.substring(end);
    return this;
  }

  setLength(n: number): void {
    if (n < this.s.length) this.s = this.s.substring(0, n);
    else if (n > this.s.length) this.s += '\0'.repeat(n - this.s.length);
  }

  toString(): string { return this.s; }
}

/** Java double→String (shortest repr that round-trips; integer values without trailing .0). */
export function javaAppendNumber(v: number): string {
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  return String(v);
}

//endregion

//region ------------------------------------------------------------------ PrintI.toString(obj) port

/** PrintI.toString(Object) — mlog object→text conversion. */
export function printObj(obj: unknown): string {
  if (obj == null) return 'null';
  if (typeof obj === 'string') return obj;
  if (typeof obj === 'number') return javaAppendNumber(obj);
  if (isBuilding(obj)) return obj.block.name;
  if (isUnit(obj)) return obj.type.name;
  if (isContent(obj)) return obj.name; // MappableContent → name; non-mappable → "[content]"
  if (typeof (obj as { name?: unknown }).name === 'string') {
    // Enum-like / Team
    return (obj as { name: string }).name;
  }
  return '[object]';
}

//endregion

//region ------------------------------------------------------------------ GlobalVars

/** GlobalVars.VarEntry (UI documentation list). */
export class VarEntry {
  constructor(
    public name: string,
    public description = '',
    public icon = '',
    public privileged = false,
  ) {}
}

/** Content source used to resolve logicids.dat names. */
export interface LogicContentSource {
  /** content.getByName(ctype, name) equivalent. */
  getByName(ctype: number, name: string): ContentLike | null;
  /** content.getBy(ctype).size equivalent (for contentIdToLogicId sizing); optional. */
  countBy?(ctype: number): number;
}

/**
 * GlobalVars — stores global logic variables for logic processors.
 * Content-dependent constants (@copper, @sharded, @sfx-*, ...) are registered by the world wave
 * via put(); init() registers everything content-independent.
 */
export class GlobalVars {
  static readonly ctrlProcessor = 1;
  static readonly ctrlPlayer = 2;
  static readonly ctrlCommand = 3;

  static readonly lookableContent = lookableContent;
  static readonly writableLookableContent = writableLookableContent;
  /** Global random state. */
  static readonly rand = logicRand;

  private vars = new Map<string, LVar>();
  private varEntries: VarEntry[] = [];
  private privilegedNames = new Set<string>();
  private logicIdToContent: (ContentLike | null)[][] = [];
  private contentIdToLogicId: number[][] = [];

  // non-constants that depend on state
  private varTime!: LVar;
  private varTick!: LVar;
  private varSecond!: LVar;
  private varMinute!: LVar;
  private varWave!: LVar;
  private varWaveTime!: LVar;
  private varMapW!: LVar;
  private varMapH!: LVar;
  private varWait!: LVar;
  private varServer!: LVar;
  private varClient!: LVar;
  private varClientLocale!: LVar;
  private varClientUnit!: LVar;
  private varClientName!: LVar;
  private varClientTeam!: LVar;
  private varClientMobile!: LVar;
  private varClientMusicPlaying!: LVar;
  private varClientCurrentMusic!: LVar;

  private initialized = false;

  /** Registers base (content-independent) constants; idempotent. */
  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.putEntryOnly('sectionProcessor');

    this.putEntryOnly('@this');
    this.putEntryOnly('@thisx');
    this.putEntryOnly('@thisy');
    this.putEntryOnly('@links');
    this.putEntryOnly('@ipt');

    this.putEntryOnly('sectionGeneral');

    this.put('the end', null, false, true);
    this.putEntry('false', 0);
    this.putEntry('true', 1);
    this.put('null', null, false, true);

    // math
    this.putEntry('@pi', Math.PI);
    this.put('π', Math.PI, false, true); // for the "cool" kids
    this.putEntry('@e', Math.E);
    this.putEntry('@degToRad', Math.PI / 180);
    this.putEntry('@radToDeg', 180 / Math.PI);

    this.putEntryOnly('sectionMap');

    // time
    this.varTime = this.putEntry('@time', 0);
    this.varTick = this.putEntry('@tick', 0);
    this.varSecond = this.putEntry('@second', 0);
    this.varMinute = this.putEntry('@minute', 0);
    this.varWave = this.putEntry('@waveNumber', 0);
    this.varWaveTime = this.putEntry('@waveTime', 0);

    this.varMapW = this.putEntry('@mapw', 0);
    this.varMapH = this.putEntry('@maph', 0);
    this.varWait = this.put('@wait', null, true, true);

    this.putEntryOnly('sectionNetwork');

    this.varServer = this.putEntry('@server', 0, true);
    this.varClient = this.putEntry('@client', 0, true);

    // privileged desynced client variables
    this.varClientLocale = this.putEntry('@clientLocale', null, true);
    this.varClientUnit = this.putEntry('@clientUnit', null, true);
    this.varClientName = this.putEntry('@clientName', null, true);
    this.varClientTeam = this.putEntry('@clientTeam', 0, true);
    this.varClientMobile = this.putEntry('@clientMobile', 0, true);
    this.varClientMusicPlaying = this.putEntry('@clientMusicPlaying', 0, true);
    this.varClientCurrentMusic = this.putEntry('@clientCurrentMusic', null, true);

    // special enums
    this.put('@ctrlProcessor', GlobalVars.ctrlProcessor);
    this.put('@ctrlPlayer', GlobalVars.ctrlPlayer);
    this.put('@ctrlCommand', GlobalVars.ctrlCommand);

    // named colors → @color<Name> (skip uppercase duplicates)
    for (const [key, packed] of ColorsMap.entries()) {
      const c0 = key.charAt(0);
      if (c0 >= 'A' && c0 <= 'Z') continue; // Character.isUpperCase skip
      this.put('@color' + capitalize(key), doubleFromBitsLo(packed));
    }

    // store sensor constants
    for (const sensor of LAccessAll) {
      this.put('@' + sensor.name, sensor);
    }

    for (const [name, align] of nameToAlign) {
      this.put('@' + name, align);
    }
  }

  /** Registers content constants for a single content entry (`@name`). */
  registerContent(name: string, content: ContentLike): void {
    this.put('@' + name, content);
  }

  /** Registers a sound constant `@sfx-<name>` → sound id. */
  registerSound(name: string, id: number): void {
    this.put('@sfx-' + name, id);
  }

  /** Registers a team constant `@name`. */
  registerTeam(name: string, team: TeamLike): void {
    this.put('@' + name, team);
  }

  /**
   * Reads logicids.dat (format: per writable-lookable content type: short amount,
   * then `amount` modified-UTF8 names) and builds the logic-id mapping.
   */
  loadLogicIds(bytes: Uint8Array, source: LogicContentSource): void {
    this.init();
    // minimal reader over the raw bytes with Java DataInput semantics
    let pos = 0;
    const readUShort = (): number => {
      const v = (bytes[pos] << 8) | bytes[pos + 1];
      pos += 2;
      return v;
    };
    const readUTF = (): string => {
      const len = readUShort();
      const bytesSlice = bytes.subarray(pos, pos + len);
      pos += len;
      // decode modified UTF-8 (ASCII-only names expected)
      let out = '';
      let i = 0;
      while (i < len) {
        const b = bytesSlice[i++];
        if (b < 0x80) out += String.fromCharCode(b);
        else if ((b >> 5) === 6 && i < len) out += String.fromCharCode(((b & 0x1f) << 6) | (bytesSlice[i++] & 0x3f));
        else if ((b >> 4) === 14 && i + 1 < len) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytesSlice[i++] & 0x3f) << 6) | (bytesSlice[i++] & 0x3f));
        else out += '\ufffd';
      }
      return out;
    };

    try {
      for (const ctype of writableLookableContent) {
        const amount = readUShort();
        this.logicIdToContent[ctype] = new Array(amount).fill(null);
        const count = source.countBy ? source.countBy(ctype) : amount;
        this.contentIdToLogicId[ctype] = new Array(count).fill(-1);

        // store count constants
        this.putEntry('@' + contentTypeToName(ctype) + 'Count', amount);

        for (let i = 0; i < amount; i++) {
          const name = readUTF();
          const fetched = source.getByName(ctype, name);
          if (fetched != null) {
            this.logicIdToContent[ctype][i] = fetched;
            if (fetched.id >= 0 && fetched.id < this.contentIdToLogicId[ctype].length) {
              this.contentIdToLogicId[ctype][fetched.id] = i;
            }
          }
        }
      }
    } catch (e) {
      // "don't crash?" — mirrors Java behavior on IOException
      Log.err('Logic', 'Error reading logic ID mapping: ' + String(e));
    }
  }

  /** Updates global time and other state variables (called once per tick by the world). */
  update(state: LogicStateView, net: { client(): boolean; server(): boolean; active(): boolean },
    player: PlayerView | null, mobile = false, audio?: { isPlaying(): boolean; getCurrent(): MusicLike | null }): void {
    this.init();
    // @time is directly based off @tick
    this.varTime.numval = state.tick / 60.0 * 1000.0;
    this.varTick.numval = state.tick;

    this.varSecond.numval = state.tick / 60;
    this.varMinute.numval = state.tick / 60 / 60;

    this.varWave.numval = state.wave;
    this.varWaveTime.numval = state.wavetime / 60;

    this.varMapW.numval = state.mapWidth;
    this.varMapH.numval = state.mapHeight;

    this.varServer.numval = (net.server() || !net.active()) ? 1 : 0;
    this.varClient.numval = net.client() ? 1 : 0;

    if (player != null) {
      this.varClientLocale.objval = player.locale();
      this.varClientUnit.objval = player.unit();
      this.varClientName.objval = player.name();
      this.varClientTeam.numval = player.team().id;
      this.varClientMobile.numval = mobile ? 1 : 0;
      this.varClientMusicPlaying.numval = audio && audio.isPlaying() ? 1 : 0;

      const music = audio ? audio.getCurrent() : null;
      this.varClientCurrentMusic.objval = music == null ? null : (music.name ?? null);
    }
  }

  waitVar(): LVar {
    return this.varWait;
  }

  getEntries(): VarEntry[] {
    return this.varEntries;
  }

  /** lookup by logic ID (teams special-cased). */
  lookupContent(type: number, id: number): unknown {
    if (type === ContentType.team) {
      return id >= 0 && id < 256 ? teamById(id) : null;
    }
    const arr = this.logicIdToContent[type];
    return arr != null && id >= 0 && id < arr.length ? arr[id] : null;
  }

  /** logic ID of content, or -1 if invalid. */
  lookupLogicId(content: ContentLike): number {
    const arr = this.contentIdToLogicId[content.contentType];
    return arr != null && content.id >= 0 && content.id < arr.length ? arr[content.id] : -1;
  }

  /** Constant variable by name, or null. */
  get(name: string, privileged?: boolean): LVar | null {
    this.init();
    if (privileged !== undefined && !privileged && this.privilegedNames.has(name)) {
      return this.vars.get('null') ?? null;
    }
    return this.vars.get(name) ?? null;
  }

  /** Sets a global variable by name. */
  set(name: string, value: number): void {
    const v = this.get(name, true);
    if (v) v.numval = value;
  }

  /** Adds a constant value by name (does not overwrite existing — see #6910). */
  put(name: string, value: unknown, privileged = false, hidden = false): LVar {
    this.init();
    const existing = this.vars.get(name);
    if (existing != null) {
      Log.debug('Logic', `Failed to add global logic variable '${name}', as it already exists.`);
      return existing;
    }

    const v = new LVar(name);
    v.constant = true;
    if (typeof value === 'number') {
      v.isobj = false;
      v.numval = value;
    } else {
      v.isobj = true;
      v.objval = value;
    }

    this.vars.set(name, v);
    if (privileged) this.privilegedNames.add(name);

    if (!hidden) {
      this.varEntries.push(new VarEntry(name, '', '', privileged));
    }
    return v;
  }

  putEntry(name: string, value: unknown, privileged = false): LVar {
    return this.put(name, value, privileged, false);
  }

  putEntryOnly(name: string): void {
    this.varEntries.push(new VarEntry(name, '', '', false));
  }

  /** Removes a global variable (data patch reset). */
  remove(nameOrVar: string | LVar): void {
    if (typeof nameOrVar === 'string') {
      this.vars.delete(nameOrVar);
    } else {
      const match = this.vars.get(nameOrVar.name);
      if (match === nameOrVar) this.vars.delete(nameOrVar.name);
    }
  }
}

/** Vars.logicVars singleton. */
export const logicVars = new GlobalVars();

//endregion

//region ------------------------------------------------------------------ world/state views (env)

/** GameState fields the logic system reads. */
export interface LogicStateView {
  tick: number;
  wave: number;
  wavetime: number;
  mapWidth: number;
  mapHeight: number;
  rules: LogicRules;
  teams: { present: TeamDataLike[] };
  markers: MarkersView;
  mapLocales: { getProperty(name: string): string | null; containsProperty(name: string): boolean };
  data: { getAudioName?(file: { name: string }): string | null };
}

/** Player fields the logic system reads. */
export interface PlayerView {
  locale(): string;
  unit(): UnitLike | null;
  name(): string;
  team(): TeamLike;
}

/** TeamData as seen by radar/fetch. */
export interface TeamDataLike {
  team: TeamLike;
  units: UnitLike[];
  players: { unit(): UnitLike | null }[];
  cores: BuildingLike[];
  buildings: BuildingLike[];
  unitCache(type: UnitTypeLike): UnitLike[] | null;
  getBuildings(block: BlockLike): BuildingLike[];
  tree?(): { intersect(x: number, y: number, w: number, h: number, out: unknown[]): void };
  buildingTree?: { intersect(x: number, y: number, w: number, h: number, out: unknown[]): void } | null;
  rules(): TeamRuleView;
}

/** Team rules fields SetRuleI mutates. */
export interface TeamRuleView {
  buildSpeedMultiplier: number;
  unitHealthMultiplier: number;
  unitBuildSpeedMultiplier: number;
  unitMineSpeedMultiplier: number;
  unitCostMultiplier: number;
  unitDamageMultiplier: number;
  blockHealthMultiplier: number;
  blockDamageMultiplier: number;
  rtsMinWeight: number;
  rtsMinSquad: number;
}

/** Rules fields SetRuleI touches (superset view of GameRules). */
export interface LogicRules {
  waveTimer: boolean;
  waves: boolean;
  waveSending: boolean;
  attackMode: boolean;
  waveSpacing: number;
  enemyCoreBuildRadius: number;
  dropZoneRadius: number;
  unitCap: number;
  lighting: boolean;
  canGameOver: boolean;
  pauseDisabled: boolean;
  musicVolume: number;
  ambientLight: number;
  solarMultiplier: number;
  dragMultiplier: number;
  limitMapArea: boolean;
  limitX: number;
  limitY: number;
  limitWidth: number;
  limitHeight: number;
  bannedBlocks: Set<BlockLike>;
  bannedUnits: Set<UnitTypeLike>;
  objectiveFlags: Set<string>;
  mission?: string;
  logicUnitControl: boolean;
  logicUnitBuild: boolean;
  logicUnitDeconstruct: boolean;
  allowLogicData: boolean;
  disableWorldProcessors: boolean;
  allowEditWorldProcessors: boolean;
  spawns?: unknown[];
  defaultTeam?: TeamLike;
}

export function defaultRules(): LogicRules {
  return {
    waveTimer: true,
    waves: true,
    waveSending: false,
    attackMode: false,
    waveSpacing: 60 * 60,
    enemyCoreBuildRadius: 600,
    dropZoneRadius: 240,
    unitCap: 0,
    lighting: false,
    canGameOver: true,
    pauseDisabled: false,
    musicVolume: 1,
    ambientLight: 0,
    solarMultiplier: 1,
    dragMultiplier: 1,
    limitMapArea: false,
    limitX: 0,
    limitY: 0,
    limitWidth: 0,
    limitHeight: 0,
    bannedBlocks: new Set(),
    bannedUnits: new Set(),
    objectiveFlags: new Set(),
    logicUnitControl: true,
    logicUnitBuild: true,
    logicUnitDeconstruct: true,
    allowLogicData: true,
    disableWorldProcessors: false,
    allowEditWorldProcessors: false,
  };
}

/** ObjectiveMarker view (setmarker/makemarker). */
export interface ObjectiveMarkerLike {
  control(type: LMarkerControlE, p1: number, p2: number, p3: number): void;
  setText(text: string, fetch: boolean): void;
  setTexture(texture: unknown): void;
}

export interface MarkersView {
  size: number;
  has(id: number): boolean;
  get(id: number): ObjectiveMarkerLike | null;
  remove(id: number): void;
  add(id: number, marker: ObjectiveMarkerLike): void;
}

/** LogicFx.EffectEntry view. */
export interface EffectEntryLike {
  name: string;
  color: boolean;
  size: boolean;
  rotate: boolean;
  data: string | null;
  effect: { at(x: number, y: number, rotation: number, color: number, data: unknown): void };
}

/** Message block building view (printflush). */
export interface MessageBuildLike extends BuildingLike {
  message: StringBuilder;
}

/** Logic display building view (drawflush). */
export interface DisplayBuildLike extends BuildingLike {
  rootDisplay: { index: number };
  flushCommands(buffer: LongSeq): void;
}

/** Font metrics of `Fonts.logic` (draw print). */
export interface LogicFontMetrics {
  spaceXadvance: number;
  lineHeight: number;
  capHeight: number;
  ascent: number;
  hasGlyph(c: string): boolean;
}

export function defaultFontMetrics(): LogicFontMetrics {
  // logic.ttf rendered at 16px — placeholder metrics; the font wave supplies real values.
  return { spaceXadvance: 8, lineHeight: 16, capHeight: 12, ascent: 2, hasGlyph: (c) => c.charCodeAt(0) < 128 };
}

/**
 * LogicEnv — world/audio/UI access injected into the executor. The world wave implements this
 * fully; `defaultLogicEnv()` provides no-op defaults so the VM runs standalone.
 */
export interface LogicEnv {
  /** Vars.headless — draw instructions are skipped when headless. */
  headless: boolean;
  /** arc.util.Time. */
  time: { delta: number; time: number; millis(): number; timeSinceMillis(m: number): number };
  /** GameState view. */
  state: LogicStateView;
  /** World access. */
  world: LogicWorldView;
  /** Network state. */
  net: { client(): boolean; server(): boolean; active(): boolean };
  /** Global vars. */
  logicVars: GlobalVars;
  /** Font metrics for draw print. */
  font: LogicFontMetrics;
  /** Blocks.air reference (ucontrol itemDrop to @air clears the item). */
  airBlock: BlockLike;
  /** Sounds registry: id → Sound (playsound). */
  sounds: { getSound(id: number): SoundLike | null };
  /** LogicFx registry (effect statement). */
  effects: { get(name: string): EffectEntryLike | null };
  /** Status effect registry by name (status statement). */
  statusEffects: { get(name: string): StatusEffectLike | null };
  /** audio / music (playmusic). */
  audio: {
    sfxVolume: number;
    isPlaying(): boolean;
    getCurrent(): MusicLike | null;
    playMusic(music: MusicLike | null, interrupt: boolean): void;
    findMusic(name: string): MusicLike | null;
  };
  /** UI hooks (message statement). */
  ui: {
    hasAnnouncement(): boolean;
    hasToast(): boolean;
    announce(text: string, duration: number): void;
    showToast(text: string): void;
    showInfoToast(text: string, duration: number): void;
    formatIcons(text: string): string;
  };
  /** bundle (mission/@keys). */
  bundle: { has(key: string): boolean; get(key: string): string };
  /** Cutscene input state. */
  input: {
    logicCutscene: boolean;
    logicCamPan: { x: number; y: number };
    logicCamSpeed: number;
    logicCutsceneZoom: number;
  };
  /** Call.* server actions. */
  call: LogicCallHooks;
  /** Unit queries (radar/ucontrol). */
  units: LogicUnitsView;
  /** logic.skipWave / spawner. */
  logic: {
    skipWave(): void;
    spawnEffect(unit: UnitLike): void;
    spawnUnit(group: unknown, x: number, y: number): void;
    /** Events.fire(new UnitSpawnEvent(unit)) for no-effect spawns; optional. */
    unitSpawnEvent?(unit: UnitLike): void;
  };
  /** Map objectives markers. */
  markers: MarkersView;
  /** marker type name → factory (makemarker). */
  markerFactory: { get(type: string): (() => ObjectiveMarkerLike) | null };
  /** Current player (GlobalVars client vars). */
  player: PlayerView | null;
  /** mobile detection. */
  mobile: boolean;
}

/** World access needed by unit instructions. */
export interface LogicWorldView {
  width(): number;
  height(): number;
  /** world.tile(x, y) — tile coords. */
  tile(x: number, y: number): TileLike | null;
  /** world.tileWorld — world coords. */
  tileWorld(x: number, y: number): TileLike | null;
  /** world.build(x, y) — tile coords. */
  build(x: number, y: number): BuildingLike | null;
  /** world.buildWorld — world coords. */
  buildWorld(x: number, y: number): BuildingLike | null;
  /** World.conv — world→tile units. */
  conv(coord: number): number;
  /** World.unconv — tile→world units. */
  unconv(coord: number): number;
  /** World.toTile. */
  toTile(coord: number): number;
  /** World.tilesize. */
  tilesize: number;
  checkMapArea(x: number, y: number, w: number, h: number): void;
}

/** Call.* remote hooks used by instructions. */
export interface LogicCallHooks {
  payloadDropped(unit: UnitLike, x: number, y: number): void;
  pickedUnitPayload(unit: UnitLike, result: UnitLike): void;
  pickedBuildPayload(unit: UnitLike, build: BuildingLike, whole: boolean): void;
  unitBuildingControlSelect(unit: UnitLike, build: BuildingLike): void;
  transferItemTo(unit: UnitLike, item: ItemLike, amount: number, x: number, y: number, to: BuildingLike): void;
  takeItems(from: BuildingLike, item: ItemLike, amount: number, to: UnitLike): void;
  createWeather(weather: WeatherLike, intensity: number, duration: number, windX: number, windY: number): void;
  setFlag(flag: string, add: boolean): void;
  setMapArea(x: number, y: number, w: number, h: number): void;
  /**
   * Java SetRuleI ban/unban: `ui.hudfrag.blockfrag.rebuild()` when a Block
   * ban actually changed the set (LExecutor.java L1799-1813). Optional —
   * no-op until the HUD registers it.
   */
  rebuildBlockfrag?(): void;
  logicExplosion(team: TeamLike, x: number, y: number, radius: number, damage: number,
    air: boolean, ground: boolean, pierce: boolean, effect: boolean): void;
  syncVariable(building: BuildingLike, variable: number, value: unknown): void;
  clientLogicDataReliable(channel: string, value: unknown): void;
  clientLogicDataUnreliable(channel: string, value: unknown): void;
}

/** Unit queries needed by radar / bind / control. */
export interface LogicUnitsView {
  /** Units.nearby(team, x, y, range) → iterable snapshot. */
  nearby(team: TeamLike, x: number, y: number, range: number): UnitLike[];
  /** Units.closest(team, x, y, range, pred). */
  closest(team: TeamLike, x: number, y: number, range: number, pred: (u: UnitLike) => boolean): UnitLike | null;
  /** Units.findDamagedTile. */
  findDamagedTile(team: TeamLike, x: number, y: number): BuildingLike | null;
  /** Units.canCreate. */
  canCreate(team: TeamLike, type: UnitTypeLike): boolean;
  /** indexer.findClosestOre. */
  findClosestOre(unit: UnitLike, item: ItemLike): TileLike | null;
  /** indexer.getEnemy(team, flag). */
  getEnemyBuildings(team: TeamLike, flag: Named): BuildingLike[];
  /** indexer.getFlagged(team, flag). */
  getFlaggedBuildings(team: TeamLike, flag: Named): BuildingLike[];
  /** spawner.getSpawns(). */
  getSpawns(): TileLike[];
  /** team data for a team (state.teams.data). */
  data(team: TeamLike): TeamDataLike | null;
  /** all present team data (state.teams.present). */
  present(): TeamDataLike[];
  /** bullets tree intersect (query bullet — currently unused upstream). */
  bulletsIntersect(x: number, y: number, w: number, h: number, out: unknown[]): void;
}

function noopMarkers(): MarkersView {
  const map = new Map<number, ObjectiveMarkerLike>();
  return {
    size: 0,
    has: (id) => map.has(id),
    get: (id) => map.get(id) ?? null,
    remove: (id) => { map.delete(id); },
    add: (id, m) => { map.set(id, m); },
  };
}

/** Internal stand-in for Blocks.air when no world is bound. */
export const airBlockStub: BlockLike = {
  name: 'air', contentType: ContentType.block, id: -1, size: 1,
  isAir: () => true, isFloor: () => false, canBeBuilt: () => false, unlockedNow: () => true,
};

function noopWorld(): LogicWorldView {
  return {
    width: () => 0,
    height: () => 0,
    tile: () => null,
    tileWorld: () => null,
    build: () => null,
    buildWorld: () => null,
    conv: (c) => c / 8,
    unconv: (c) => c * 8,
    toTile: (c) => Math.round(c / 8),
    tilesize: 8,
    checkMapArea: () => { /* noop */ },
  };
}

/** Default no-op environment so the VM runs standalone. */
export function defaultLogicEnv(): LogicEnv {
  const markers = noopMarkers();
  return {
    headless: false,
    time: { delta: 1, time: 0, millis: () => 0, timeSinceMillis: () => 0 },
    state: {
      tick: 0,
      wave: 0,
      wavetime: 0,
      mapWidth: 0,
      mapHeight: 0,
      rules: defaultRules(),
      teams: { present: [] },
      markers,
      mapLocales: { getProperty: () => null, containsProperty: () => false },
      data: {},
    },
    world: noopWorld(),
    net: { client: () => false, server: () => false, active: () => false },
    logicVars,
    font: defaultFontMetrics(),
    airBlock: airBlockStub,
    sounds: { getSound: () => null },
    effects: { get: () => null },
    statusEffects: { get: () => null },
    audio: {
      sfxVolume: 1,
      isPlaying: () => false,
      getCurrent: () => null,
      playMusic: () => { /* noop */ },
      findMusic: () => null,
    },
    ui: {
      hasAnnouncement: () => false,
      hasToast: () => false,
      announce: () => { /* noop */ },
      showToast: () => { /* noop */ },
      showInfoToast: () => { /* noop */ },
      formatIcons: (t) => t,
    },
    bundle: { has: () => false, get: (k) => k },
    input: {
      logicCutscene: false,
      logicCamPan: { x: 0, y: 0 },
      logicCamSpeed: 0.06,
      logicCutsceneZoom: 1,
    },
    call: {
      payloadDropped: () => { /* noop */ },
      pickedUnitPayload: () => { /* noop */ },
      pickedBuildPayload: () => { /* noop */ },
      unitBuildingControlSelect: () => { /* noop */ },
      transferItemTo: () => { /* noop */ },
      takeItems: () => { /* noop */ },
      createWeather: () => { /* noop */ },
      setFlag: () => { /* noop */ },
      setMapArea: () => { /* noop */ },
      logicExplosion: () => { /* noop */ },
      syncVariable: () => { /* noop */ },
      clientLogicDataReliable: () => { /* noop */ },
      clientLogicDataUnreliable: () => { /* noop */ },
    },
    units: {
      nearby: () => [],
      closest: () => null,
      findDamagedTile: () => null,
      canCreate: () => false,
      findClosestOre: () => null,
      getEnemyBuildings: () => [],
      getFlaggedBuildings: () => [],
      getSpawns: () => [],
      data: () => null,
      present: () => [],
      bulletsIntersect: () => { /* noop */ },
    },
    logic: {
      skipWave: () => { /* noop */ },
      spawnEffect: () => { /* noop */ },
      spawnUnit: () => { /* noop */ },
    },
    markers,
    markerFactory: { get: () => null },
    player: null,
    mobile: false,
  };
}

//endregion
