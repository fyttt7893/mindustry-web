/**
 * effects.ts — port of mindustry.entities.Effect + mindustry.content.Fx
 * (v159.7 @ c9686eb5) plus the small helpers the Fx renderers need:
 * arc.math.Interp (subset), arc.math.Scaled semantics (on EffectContainer),
 * Angles.randLenVectors, Mathf.randomSeed*, mindustry.graphics.{Pal, Drawf}
 * (minimal) and a local copy of the mindustry.graphics.Layer constants.
 *
 * Sources:
 *   mindustry/core/src/mindustry/entities/Effect.java
 *   mindustry/core/src/mindustry/content/Fx.java            (~190 effects ported)
 *   mindustry/core/src/mindustry/entities/comp/EffectStateComp.java
 *   mindustry/core/src/mindustry/graphics/{Drawf, Pal, Layer}.java
 *   arc/arc-core/src/arc/math/{Interp, Scaled, Angles, geom/Vec2}.java
 *
 * Web-port notes / deviations (all documented in the final report):
 *  - Effects are a plain queue, not pooled entities. `Effect.create()` queues an
 *    EffectState; the cap (5000 live states, oldest dropped first) mirrors the
 *    contract's "EffectCap". Camera-bounds culling from Java `create()` is not
 *    performed (the renderer wave can cull at draw time).
 *  - `Effect.update()` advances every state by `Time.delta` (1 tick at 60 tps);
 *    lifetimes are in ticks, exactly like Java (lifetime 30 == 0.5s).
 *  - `Effect.render()` is a NO-OP while `Draw.batch` is null (headless tests /
 *    pre-boot). All renderers therefore never touch GL headlessly.
 *  - The renderer callback receives an `EffectContainer` with Java's Scaled
 *    helpers as METHODS (`e.fin()`, `e.fout()`, `e.fin(interp)`, `e.fout(interp)`,
 *    `e.fout(margin)`, `e.finpow()`, `e.fslope()`, `e.scaled(life, cons)`) —
 *    faithful to Fx.java instead of the contract's sketch of numeric
 *    fin/fout fields. `e.lifetime` writes persist (Java render() return value).
 *  - Regions are atlas NAME strings (W1 contract); Draw.rect with a missing
 *    atlas is a graceful no-op. `block.fullIcon` -> block.icon(),
 *    `unit.fullIcon` -> unit.icon() (or data.fullIcon when present).
 *  - startDelay is implemented as a per-state tick delay (no Time.run).
 *  - followParent: the state tracks `data` (Posc-like: object with numeric
 *    x/y, not an array) each render; rotWithParent adds parent rotation.
 *  - Fx.rand / Fx.v module statics are kept (exported) like Java.
 *  - W11-A3: all five former no-op DEVIGATION fallbacks are now ported 1:1 —
 *    trailFade (needs the Trail class, ported below), airBubble (bubble-0..15
 *    atlas regions, Java Renderer.java L51/L108), payloadDeposit (duck-typed
 *    YeetData {target,item}), arcShieldBreak (duck-typed ShieldArcAbility —
 *    structural check, no class import: content/units.ts imports this module,
 *    a static import would be a cycle), legDestroy (guarded on
 *    LegDestroyData-like {a,b,region} — legs are not simulated yet, so nothing
 *    passes that data; the body is ready for when they are).
 *  - W11-A3: Effect.decal/scorch/rubble/floorDust/floorDustAngle/shockwaveDust
 *    statics (Effect.java L214-289) + a lightweight Decal list mirroring
 *    DecalComp (entities/comp/DecalComp.java) are implemented below. Decals
 *    render at the START of Effect.render() (Draw.z(Layer.scorch)) until the
 *    renderer calls Effect.renderDecals() itself and sets
 *    Effect.decalPassHooked = true (patch in the W11-A3 report).
 *  - Drawf.light is a no-op hook (light renderer arrives with the render wave).
 *  - Draw.z is a hint only (the batch has no z-sorting yet); layer values are
 *    still recorded like Java. W14-A8: the renderer now HONORS per-effect
 *    layers via Effect.renderRange(minZ, maxZ) boundary sub-passes called at
 *    every Java pass boundary (see renderer.ts draw()) — effects below
 *    Layer.darkness (e.g. ventSteam = darkness-1) draw under the darkness
 *    overlay again, 1:1 with Java's globally z-sorted batch.
 */
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Core } from '@/game/core';
import { Vars } from '@/game/mindustry/core/vars';
import { state } from '@/game/mindustry/core/state';
import { Liquids } from '@/game/mindustry/content/liquids';
import { registerEffectRunner, playSound } from '@/game/mindustry/world/blocks/behavior-bridge';
import { BuildingFxHooks } from '@/game/mindustry/world/building-hooks';
// cycle-safe (graph-verified): world.ts does not transitively import this module
import { world } from '@/game/mindustry/world/world';

const tilesize = Vars.tilesize;

// ===========================================================================
// arc.math.Rand — bit-exact xorshift128+ port
// ---------------------------------------------------------------------------
// Java's Fx/Angles/Mathf randomness all use arc.math.Rand (xorshift128+), NOT
// java.util.Random. The shared arc/util/math Rand is the java.util.Random LCG
// (used by save IO / world gen) and produces a completely different stream,
// so every effect particle position was wrong vs Java. This local class is a
// 1:1 port of arc/arc-core/src/arc/math/Rand.java (same as graphics/layer.ts).
// ===========================================================================

/** Rand.murmurHash3 — 64-bit finalizer with signed long arithmetic. */
function arcMurmurHash3(x: bigint): bigint {
  let h = BigInt.asIntN(64, x);
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xff51afd7ed558ccdn));
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xc4ceb9fe1a85ec53n));
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  return h;
}

/** arc.math.Rand — xorshift128+ (Fx.rand, Angles.rand, Mathf.seedr). */
export class ArcRand {
  private seed0 = 0n;
  private seed1 = 0n;

  /** Rand.setSeed(long) — murmur-hashed initial state (0 → Long.MIN_VALUE). */
  setSeed(seed: bigint): void {
    const s = seed === 0n ? 0x8000000000000000n : seed;
    const s0 = arcMurmurHash3(s);
    this.seed0 = s0;
    this.seed1 = arcMurmurHash3(s0);
  }

  /** Rand.nextLong — one xorshift128+ step (signed 64-bit result). */
  nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = BigInt.asIntN(64, s1 ^ BigInt.asIntN(64, s1 << 23n)); // s1 ^= s1 << 23 (arc Rand.java L73)
    const next = BigInt.asIntN(
      64,
      s1 ^ s0 ^ (BigInt.asUintN(64, s1) >> 17n) ^ (BigInt.asUintN(64, s0) >> 26n),
    );
    this.seed1 = next;
    return BigInt.asIntN(64, next + s0);
  }

  /** Rand.nextInt() — (int)nextLong(). */
  nextInt(): number {
    return Number(BigInt.asIntN(32, this.nextLong()));
  }

  /** Rand.nextInt(n) — (int)nextLong(n) with the Java rejection rule. */
  nextIntBound(n: number): number {
    const bn = BigInt(n);
    for (;;) {
      const bits = BigInt.asUintN(64, this.nextLong()) >> 1n; // >>> 1
      const value = bits % bn;
      if (BigInt.asIntN(64, bits - value + (bn - 1n)) >= 0n) {
        return Number(value);
      }
    }
  }

  /** Rand.nextFloat — (float)((nextLong() >>> 40) * NORM_FLOAT). */
  nextFloat(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }

  /** Rand.range(float) — symmetric -amount..amount. */
  range(amount: number): number {
    return this.nextFloat() * amount * 2 - amount;
  }

  /**
   * Rand.random — the FLOAT overloads:
   *   random(max)          → nextFloat() * max
   *   random(min, max)     → min + (max - min) * nextFloat()
   * Java picks these for every f-suffixed call in Fx.java; the INT overload
   * (int literals, inclusive) is `randomInt` below / the randInt helper.
   */
  random(minOrMax: number, max?: number): number {
    if (max === undefined) return this.nextFloat() * minOrMax;
    return minOrMax + (max - minOrMax) * this.nextFloat();
  }

  /** Rand.random(int min, int max) — INT overload, inclusive (Fx.java int literals). */
  randomInt(min: number, max: number): number {
    if (min >= max) return min;
    return min + this.nextIntBound(max - min + 1);
  }
}

// ===========================================================================
// arc.math.Interp — subset used by Fx renderers
// ===========================================================================

export type InterpFn = (a: number) => number;

function powIn(power: number): InterpFn { return (a) => Math.pow(a, power); }
function powOut(power: number): InterpFn {
  return (a) => Math.pow(a - 1, power) * (power % 2 === 0 ? -1 : 1) + 1;
}

/** arc.math.Interp (v159.7) — the interpolators referenced by Fx.java. */
export const Interp = {
  linear: ((a) => a) as InterpFn,
  reverse: ((a) => 1 - a) as InterpFn,
  /** Aka "smoothstep". */
  smooth: ((a) => a * a * (3 - 2 * a)) as InterpFn,
  smooth2: ((a) => { a = a * a * (3 - 2 * a); return a * a * (3 - 2 * a); }) as InterpFn,
  slope: ((a) => 1 - Math.abs(a - 0.5) * 2) as InterpFn,
  pow2In: powIn(2),
  pow2Out: powOut(2),
  pow2InInverse: ((a) => Math.sqrt(a)) as InterpFn,
  pow3: ((a) => (a <= 0.5 ? Math.pow(a * 2, 3) / 2 : Math.pow((a - 1) * 2, 3) / (3 % 2 === 0 ? -2 : 2) + 1)) as InterpFn,
  pow3In: powIn(3),
  pow3Out: powOut(3),
  pow4In: powIn(4),
  pow4Out: powOut(4),
  pow5In: powIn(5),
  pow5Out: powOut(5),
  pow10In: powIn(10),
  pow10Out: powOut(10),
};

// ===========================================================================
// mindustry.graphics.Layer — values referenced by Fx (local copy until the
// graphics wave owns a full Layer module; values are 1:1 with Layer.java)
// ===========================================================================

const Layer = {
  floor: 0,
  scorch: 10,
  debris: 20,
  block: 30,
  turret: 50,
  groundUnit: 60,
  power: 70,
  darkness: 80,
  flyingUnitLow: 90,
  bullet: 100,
  effect: 110,
  flyingUnit: 115,
  overlayUI: 120,
  buildBeam: 122,
  shields: 125,
  weather: 130,
  light: 140,
};

// ===========================================================================
// mindustry.graphics.Pal — 1:1 color values (Pal.java)
// ===========================================================================

function pal(hex: string): Color { return new Color().setHex(hex); }

/** mindustry.graphics.Pal port. The graphics wave may centralize this later. */
export const Pal = {
  water: pal('596ab8'),
  darkOutline: pal('2d2f39'),
  thoriumPink: pal('f9a3c7'),
  coalBlack: pal('272727'),

  items: pal('2ea756'),
  command: pal('eab678'),

  sap: pal('665c9f'),
  sapBullet: pal('bf92f9'),
  sapBulletBack: pal('6d56bf'),

  suppress: new Color().setc(pal('665c9f')).mulFloat(1.6),

  regen: pal('d1efff'),

  reactorPurple: pal('bf92f9'),
  reactorPurple2: pal('8a73c6'),

  spore: pal('7457ce'),

  shield: pal('ffd37f').aof(0.7),

  bulletYellow: pal('fff8e8'),
  bulletYellowBack: pal('f9c27a'),

  darkMetal: pal('6e7080'),
  darkerMetal: pal('565666'),
  darkestMetal: pal('38393f'),

  missileYellow: pal('ffd2ae'),
  missileYellowBack: pal('e58956'),

  meltdownHit: pal('ffb98b'),

  plastaniumBack: pal('d8d97f'),
  plastaniumFront: pal('fffac6'),

  lightFlame: pal('ffdd55'),
  darkFlame: pal('db401c'),

  lightPyraFlame: pal('ffb855'),
  darkPyraFlame: pal('db661c'),

  turretHeat: pal('ab3400'),

  lightOrange: pal('f68021'),
  lightishOrange: pal('f8ad42'),
  lighterOrange: pal('f6e096'),

  lightishGray: pal('a2a2a2'),
  darkishGray: new Color(0.3, 0.3, 0.3, 1),
  darkerGray: new Color(0.2, 0.2, 0.2, 1),
  darkestGray: new Color(0.1, 0.1, 0.1, 1),
  darkestestGray: new Color(0.05, 0.05, 0.05, 1),
  shadow: new Color(0, 0, 0, 0.22),
  ammo: pal('ff8947'),
  rubble: pal('1c1817'),

  boostTo: pal('ffad4d'),
  boostFrom: pal('ff7f57'),

  lancerLaser: pal('a9d8ff'),

  stoneGray: pal('8f8f8f'),
  engine: pal('ffbb64'),

  yellowBoltFront: pal('ffd27e'),
  health: pal('ff341c'),
  heal: pal('98ffa9'),
  bar: Color.slate,
  accent: pal('ffd37f'),
  stat: pal('ffd37f'),
  negativeStat: pal('e55454'),
  gray: pal('454545'),
  metalGrayDark: pal('6e7080'),
  accentBack: pal('d4816b'),
  place: pal('6335f8'),
  remove: pal('e55454'),
  noplace: pal('ffa697'),
  removeBack: pal('a73e3e'),
  placeRotate: null as unknown as Color,
  breakInvalid: pal('d44b3d'),
  range: pal('f4ba6e'),
  power: pal('fbad67'),
  powerBar: pal('ec7b4c'),
  powerLight: pal('fbd367'),
  placing: null as unknown as Color,

  unitFront: pal('ffa665'),
  unitBack: pal('d06b53'),

  lightTrail: pal('ffe2a9'),

  surge: pal('f3e979'),

  plastanium: pal('a1b46e'),

  redSpark: pal('fbb97f'),
  orangeSpark: pal('d2b29c'),

  redDust: pal('ffa480'),
  redderDust: pal('ff7b69'),

  plasticSmoke: pal('f1e479'),

  adminChat: pal('ff4000'),

  neoplasmOutline: pal('2e191d'),
  neoplasm1: pal('f98f4a'),
  neoplasmMid: pal('e05438'),
  neoplasm2: pal('9e172c'),
  neoplasmAcid: pal('8ead44'),
  neoplasmAcidGlow: pal('68e43e'),

  logicBlocks: pal('d4816b'),
  logicControl: pal('6bb2b2'),
  logicOperations: pal('877bad'),
  logicIo: pal('a08a8a'),
  logicUnits: pal('c7b59d'),
  logicWorld: pal('6b84d4'),

  berylShot: pal('b1dd7e'),
  tungstenShot: pal('768a9a'),

  plasticBurn: pal('e9ead3'),

  muddy: pal('432722'),

  redLight: pal('feb380'),
  slagOrange: pal('ffa166'),
  techBlue: pal('8ca9e8'),

  vent: pal('6b4e4e'),
  vent2: pal('3b2a2a'),

  copperAmmoFront: pal('eac1a8'),
  copperAmmoBack: pal('d39169'),

  graphiteAmmoBack: pal('7d89d8'),
  graphiteAmmoFront: pal('dae1ee'),

  siliconAmmoBack: pal('707594'),
  siliconAmmoFront: pal('999ba0'),

  glassAmmoBack: pal('b9c9df'),
  glassAmmoFront: pal('ffffff'),

  scrapAmmoFront: pal('f5e0cc'),
  scrapAmmoBack: pal('d8887e'),

  surgeAmmoFront: Color.white.cpy(),
  surgeAmmoBack: null as unknown as Color,

  blastAmmoBack: pal('e9665b'),
  blastAmmoFront: pal('eeab89'),

  thoriumAmmoBack: pal('f595be'),
  thoriumAmmoFront: Color.white.cpy(),
};
Pal.placeRotate = Pal.accent;
Pal.placing = Pal.accent;
Pal.surgeAmmoBack = Pal.surge.cpy();

// ===========================================================================
// scratch objects + helpers (Java Tmp.*, Angles.trnsx/y, Fx.rand, Fx.v)
// ===========================================================================

const Tmp = {
  v1: new Vec2(),
  v2: new Vec2(),
  v3: new Vec2(),
  v4: new Vec2(),
  c1: new Color(),
  c2: new Color(),
};

function trnsx(angle: number, len: number): number { return Math.cos(angle * Math.PI / 180) * len; }
function trnsy(angle: number, len: number): number { return Math.sin(angle * Math.PI / 180) * len; }
/** Vec2.trns(angle, len) — set to a rotation vector. */
function vtrns(v: Vec2, angle: number, len: number): Vec2 {
  return v.set(trnsx(angle, len), trnsy(angle, len));
}

/** Fx.rand (Java public static arc.math.Rand). */
export const fxRand = new ArcRand();
/** Fx.v (Java public static Vec2). */
export const fxV = new Vec2();
/** Java `Mathf.signs`. */
const SIGNS = [-1, 1];

/** Rand.range(amount) — delegate (arc semantics, xorshift128+ stream). */
function randRange(rand: ArcRand, amount: number): number { return rand.range(amount); }
/** Rand.random(min, max) int overload — delegate. */
function randInt(rand: ArcRand, min: number, max: number): number {
  return rand.randomInt(min, max);
}
function seedOf(n: number): bigint { return BigInt(Math.trunc(n) | 0); }

// --- Mathf.randomSeed family (deterministic, Java-compatible) ---------------
// Exact arc.math.RandomSeed semantics on the arc Rand (seedr is `static final
// Rand seedr` in Mathf.java); note the *99999 seed scrambling appears in every
// overload EXCEPT randomSeed(seed, min, max).

const seedr = new ArcRand();

/** Mathf.randomSeed(seed) — float in 0..1. */
function randomSeed(seed: number): number {
  seedr.setSeed(seedOf(seed * 99999));
  return seedr.nextFloat();
}
/** Mathf.randomSeed(seed, max) — float in 0..max. */
function randomSeedMax(seed: number, max: number): number {
  seedr.setSeed(seedOf(seed * 99999));
  return seedr.nextFloat() * max;
}
/** Mathf.randomSeed(seed, min, max) — float in min..max (NO 99999 scramble). */
function randomSeedMinMax(seed: number, min: number, max: number): number {
  seedr.setSeed(seedOf(seed));
  return min + seedr.nextFloat() * (max - min);
}
/** Mathf.randomSeedRange(seed, range) — float in -range..range. */
function randomSeedRange(seed: number, range: number): number {
  seedr.setSeed(seedOf(seed * 99999));
  return range * (seedr.nextFloat() - 0.5) * 2;
}
/** Mathf.chance. */
function chance(d: number): boolean { return d >= 1 || Math.random() < d; }

// ===========================================================================
// Angles.randLenVectors — arc port (uses its own static Rand, like Java)
// ===========================================================================

const anglesRand = new ArcRand();
const anglesV = new Vec2();

function randLenVectors(
  seed: number, amount: number, length: number, cons: (x: number, y: number) => void,
): void {
  anglesRand.setSeed(seedOf(seed));
  for (let i = 0; i < amount; i++) {
    vtrns(anglesV, anglesRand.random(360), anglesRand.random(length));
    cons(anglesV.x, anglesV.y);
  }
}

function randLenVectorsMin(
  seed: number, amount: number, minLength: number, length: number, cons: (x: number, y: number) => void,
): void {
  anglesRand.setSeed(seedOf(seed));
  for (let i = 0; i < amount; i++) {
    vtrns(anglesV, anglesRand.random(360), minLength + anglesRand.random(length));
    cons(anglesV.x, anglesV.y);
  }
}

function randLenVectorsAngle(
  seed: number, amount: number, length: number, angle: number, range: number,
  cons: (x: number, y: number) => void,
): void {
  anglesRand.setSeed(seedOf(seed));
  for (let i = 0; i < amount; i++) {
    vtrns(anglesV, angle + randRange(anglesRand, range), anglesRand.random(length));
    cons(anglesV.x, anglesV.y);
  }
}

/** randLenVectors(seed, fin, amount, length, ParticleConsumer). */
export function randLenVectorsFin(
  seed: number, fin: number, amount: number, length: number,
  cons: (x: number, y: number, in_: number, out: number) => void,
): void {
  anglesRand.setSeed(seedOf(seed));
  for (let i = 0; i < amount; i++) {
    const l = anglesRand.nextFloat();
    vtrns(anglesV, anglesRand.random(360), length * l * fin);
    cons(anglesV.x, anglesV.y, fin * l, (1 - fin) * l);
  }
}

// ===========================================================================
// EffectContainer — port of Effect.EffectContainer + arc Scaled
// ===========================================================================

/**
 * State handed to effect renderers. Field-for-field port of Java's
 * EffectContainer; the Scaled helpers are methods (see file header).
 */
export class EffectContainer {
  x = 0;
  y = 0;
  time = 0;
  lifetime = 1;
  rotation = 0;
  color: Color = Color.white;
  id = 0;
  data: any = null;

  private innerContainer: EffectContainer | null = null;

  set(id: number, color: Color, life: number, lifetime: number, rotation: number,
    x: number, y: number, data: any): void {
    this.x = x;
    this.y = y;
    this.color = color;
    this.time = life;
    this.lifetime = lifetime;
    this.id = id;
    this.rotation = rotation;
    this.data = data;
  }

  /** Java `<T> T data()` — data is already untyped here. */
  dataOf<T>(): T { return this.data as T; }

  inner(): EffectContainer {
    if (this.innerContainer === null) this.innerContainer = new EffectContainer();
    return this.innerContainer;
  }

  /** Runs the callback with a shortened lifetime while time <= lifetime. */
  scaled(lifetime: number, cons: (e: EffectContainer) => void): void {
    if (this.time <= lifetime) {
      this.inner().set(this.id, this.color, this.time, lifetime, this.rotation, this.x, this.y, this.data);
      cons(this.inner());
    }
  }

  // ----- Scaled (arc.math.Scaled) -----
  fin(): number;
  fin(interp: InterpFn): number;
  fin(interp?: InterpFn): number {
    const base = this.time / this.lifetime;
    return interp ? interp(base) : base;
  }

  fout(): number;
  fout(interp: InterpFn): number;
  /** 1 to 0, ending at the specified margin. */
  fout(margin: number): number;
  fout(a?: InterpFn | number): number {
    const base = 1 - this.time / this.lifetime;
    if (typeof a === 'function') return a(base);
    if (typeof a === 'number') {
      const f = this.time / this.lifetime;
      if (f >= 1 - a) return 1 - (f - (1 - a)) / a;
      return 1;
    }
    return base;
  }

  finpow(): number { return Interp.pow3Out(this.time / this.lifetime); }
  foutpow(): number { return 1 - Interp.pow3Out(this.time / this.lifetime); }
  finpowdown(): number { return Interp.pow3In(this.time / this.lifetime); }
  foutpowdown(): number { return 1 - Interp.pow3In(this.time / this.lifetime); }
  fslope(): number { return (0.5 - Math.abs(this.time / this.lifetime - 0.5)) * 2; }
}

// ===========================================================================
// Effect — port of mindustry.entities.Effect
// ===========================================================================

/** A live effect instance (Java gen EffectState). */
interface LiveEffectState {
  effect: Effect;
  x: number;
  y: number;
  rotation: number;
  color: Color;
  data: any;
  time: number;
  lifetime: number;
  id: number;
  /** startDelay ticks remaining before the effect starts. */
  delay: number;
  /** Posc-like parent (data), when effect.followParent. */
  parent: { x: number; y: number; rotation?: number } | null;
  rotWithParent: boolean;
}

/** Maximum live effect states (oldest dropped; contract "EffectCap"). */
const maxEffectStates = 5000;

export class Effect {
  /** All registered effects, in registration order (Java Effect.all). */
  static readonly all: Effect[] = [];

  readonly id: number;

  lifetime = 50;
  /** Clip size. */
  clip = 50;
  /** Time delay before the effect starts. */
  startDelay = 0;
  /** Amount added to rotation. */
  baseRotation = 0;
  /** If true, parent unit in data is followed. */
  followParent = true;
  /** If this and followParent are true, offset/rotate with parent's rotation. */
  rotWithParent = false;
  layer = Layer.effect;
  layerDuration = 0;

  renderer: ((e: EffectContainer) => void) | null = null;

  private initialized = false;

  constructor();
  constructor(cons: (e: Effect) => void);
  constructor(life: number, renderer: ((e: EffectContainer) => void) | null);
  constructor(life: number, clip: number, renderer: ((e: EffectContainer) => void) | null);
  constructor(
    a?: number | ((e: Effect) => void),
    b?: number | ((e: EffectContainer) => void) | null,
    c?: ((e: EffectContainer) => void) | null,
  ) {
    this.id = Effect.all.length;
    Effect.all.push(this);
    if (typeof a === 'function') {
      // custom implementation constructor
      a(this);
    } else if (typeof a === 'number' && typeof b === 'number' && c !== undefined) {
      this.lifetime = a;
      this.clip = b;
      this.renderer = c;
    } else if (typeof a === 'number') {
      this.lifetime = a;
      this.renderer = (b as ((e: EffectContainer) => void) | null) ?? null;
    }
  }

  // ----- fluent setters (Java) -----

  setStartDelay(d: number): this { this.startDelay = d; return this; }
  setFollowParent(follow: boolean): this { this.followParent = follow; return this; }
  setRotWithParent(follow: boolean): this { this.rotWithParent = follow; return this; }
  setLayer(l: number): this { this.layer = l; return this; }
  setLayerDuration(l: number, duration: number): this { this.layer = l; this.layerDuration = duration; return this; }
  setBaseRotation(d: number): this { this.baseRotation = d; return this; }

  // ----- creation (Java at()/create()) -----

  /** Java at(...) overloads (see header for the dropped ambiguous overload). */
  at(x: number, y: number): void;
  at(x: number, y: number, rotation: number): void;
  at(x: number, y: number, rotation: number, color: Color): void;
  at(x: number, y: number, rotation: number, color: Color, data: any): void;
  at(x: number, y: number, color: Color): void;
  at(x: number, y: number, rotation: number, data: any): void;
  at(
    x: number, y: number,
    rotationOrColor?: number | Color,
    colorOrData?: Color | any,
    data?: any,
  ): void {
    let rotation = 0;
    let color = Color.white;
    let d: any = null;
    if (rotationOrColor !== undefined) {
      if (rotationOrColor instanceof Color) {
        color = rotationOrColor;
        d = colorOrData ?? null;
      } else {
        rotation = rotationOrColor;
        if (colorOrData instanceof Color) {
          color = colorOrData;
          d = data ?? null;
        } else if (colorOrData !== undefined) {
          // at(x, y, rotation, data)
          d = colorOrData;
        }
      }
    }
    this.create(x, y, rotation, color, d);
  }

  /** Java at(Position ...) — any object with x/y (or getX/getY). */
  atPos(pos: { x?: number; y?: number; getX?: () => number; getY?: () => number },
    rotation = 0, color: Color = Color.white, data: any = null): void {
    const px = typeof pos.getX === 'function' ? pos.getX() : (pos.x ?? 0);
    const py = typeof pos.getY === 'function' ? pos.getY() : (pos.y ?? 0);
    this.create(px, py, rotation, color, data);
  }

  shouldCreate(): boolean {
    return this !== Fx.none && effectsEnabled;
  }

  /** Java create(x, y, rotation, color, data). */
  create(x: number, y: number, rotation = 0, color: Color = Color.white, data: any = null): void {
    if (!this.shouldCreate()) return;

    if (!this.initialized) {
      this.initialized = true;
      this.init();
    }

    if (this.startDelay <= 0) {
      this.add(x, y, rotation, color, data);
    } else {
      this.add(x, y, rotation, color, data, this.startDelay);
    }
  }

  /** Static form required by the W3-P contract. */
  static create(effect: Effect, x: number, y: number, rotation = 0,
    color: Color = Color.white, data: any = null): void {
    effect.create(x, y, rotation, color, data);
  }

  protected add(x: number, y: number, rotation: number, color: Color, data: any, delay = 0): void {
    const state: LiveEffectState = {
      effect: this,
      x, y,
      rotation: this.baseRotation + rotation,
      color: color.cpy(),
      data,
      time: 0,
      lifetime: this.lifetime,
      id: nextEffectId++,
      delay,
      parent: null,
      rotWithParent: this.rotWithParent,
    };
    if (this.followParent && isPoscLike(data)) {
      state.parent = data;
    }
    states.push(state);
    if (states.length > maxEffectStates) {
      // drop oldest (contract EffectCap)
      states.splice(0, states.length - maxEffectStates);
    }
  }

  init(): void { /* overridable */ }

  /** Renders through the shared container; returns the (possibly mutated) lifetime. */
  render(id: number, color: Color, life: number, lifetime: number, rotation: number,
    x: number, y: number, data: any): number {
    container.set(id, color, life, lifetime, rotation, x, y, data);
    Draw.z(this.layer);
    Draw.reset();
    this.renderContainer(container);
    Draw.reset();
    return container.lifetime;
  }

  renderContainer(e: EffectContainer): void {
    if (this.renderer !== null) this.renderer(e);
  }

  // ----- static registry -----

  static get(id: number): Effect | null {
    return id >= Effect.all.length || id < 0 ? null : Effect.all[id];
  }

  /** Number of live effect states (web-port helper for tests/monitoring). */
  static count(): number { return states.length; }

  /** Java static clear for this effect's live states. */
  remove(): void {
    for (let i = states.length - 1; i >= 0; i--) {
      if (states[i].effect === this) states.splice(i, 1);
    }
  }

  // ----- lifecycle -----

  /** Advances all live effects (and decals) by Time.delta (1 == one tick @60tps). */
  static update(): void {
    const delta = Time.delta;
    if (states.length > 0) {
      for (let i = states.length - 1; i >= 0; i--) {
        const s = states[i];
        if (s.delay > 0) {
          s.delay -= delta;
          continue;
        }
        s.time += delta;
        if (s.time >= s.lifetime) {
          states.splice(i, 1);
        }
      }
    }
    // W11-A3: Decal entities (Java Timedc update — DecalComp.java)
    if (decalStates.length > 0) {
      for (let i = decalStates.length - 1; i >= 0; i--) {
        const d = decalStates[i];
        d.time += delta;
        if (d.time >= d.lifetime) decalStates.splice(i, 1);
      }
    }
  }

  /**
   * Draws all live effects. NO-OP while `Draw.batch` is null (headless).
   * The optional batch argument is ignored — Draw.batch is the source of
   * truth (kept in the signature for the W3-P contract).
   */
  static render(_batch?: unknown): void {
    Effect.renderRange(-Infinity, Infinity);
  }

  /**
   * W14-A8: draws live effects whose `layer` falls in [minZ, maxZ).
   *
   * Java: EffectState is a Drawc entity inside ONE globally z-sorted batch
   * (Renderer.java `Draw.sort(true)` + `Groups.draw`, Effect.java L177-179
   * `Draw.z(layer)`) — every effect interleaves with the world passes at its
   * exact layer. Our batch has no z-sort, so the renderer approximates this
   * with boundary sub-passes: it calls renderRange at every Java pass
   * boundary (Layer.blockProp / groundUnit / darkness / bullet / flyingUnit /
   * overlayUI / buildBeam — renderer.ts draw()). The sub-passes partition the
   * layer space, so each state still renders exactly once per frame; within
   * one sub-pass the creation order is kept (Java equal-z = stable insertion
   * order).
   */
  static renderRange(minZ: number, maxZ: number): void {
    if (Draw.batch === null) return;
    // W11-A3 decals (Layer.scorch=10): fallback draw inside the sub-pass that
    // owns the scorch layer, until the renderer hooks the exact pass
    // (blockrenderer.draw calls renderDecals + sets decalPassHooked).
    if (!Effect.decalPassHooked && Layer.scorch >= minZ && Layer.scorch < maxZ) {
      Effect.renderDecals();
    }
    if (states.length === 0) return;
    for (const s of states) {
      if (s.effect.layer < minZ || s.effect.layer >= maxZ) continue;
      if (s.delay > 0) continue;
      if (s.parent !== null) {
        s.x = s.parent.x;
        s.y = s.parent.y;
        if (s.rotWithParent && typeof s.parent.rotation === 'number') {
          s.rotation = s.parent.rotation;
        }
      }
      s.lifetime = s.effect.render(s.id, s.color, s.time, s.lifetime, s.rotation, s.x, s.y, s.data);
    }
  }

  /** Clears all live effect states (and decals — Java entities reset with the world). */
  static clear(): void {
    states.length = 0;
    decalStates.length = 0;
  }

  /** Java static none (alias of Fx.none, assigned after Fx is declared). */
  static none: Effect = null as unknown as Effect;

  // ----- W11-A3: decal statics (Java: Effect.java L214-289 + DecalComp.java) -----

  /**
   * Java: Effect.java L234-247 decal(region, x, y, rotation, lifetime, color).
   * Region may be an atlas NAME string or a TextureRegion-like object.
   */
  static decal(region: string | { name?: string; width?: number } | null, x: number, y: number, rotation: number,
    lifetime = 3600, color: Color = Pal.rubble): void {
    const name = typeof region === 'string' ? region : region?.name;
    if (!name || !Core.atlas || !Core.atlas.has(name)) return; // Java: region null || !isFound

    const tile = world.tileWorld(x, y);
    if (tile == null || !floorHasSurface(tile)) return;

    decalStates.push({
      x, y, rotation,
      lifetime,
      time: 0,
      color: color.cpy(),
      region: name,
    });
    if (decalStates.length > maxDecals) decalStates.splice(0, decalStates.length - maxDecals);
  }

  /** Java: Effect.java L249-256 scorch — scorch marks on bullet/unit death. */
  static scorch(x: number, y: number, size: number): void {
    if (!effectsEnabled) return; // headless

    size = Mathf.clamp(size, 0, 9);

    const region = `scorch-${size}-${Mathf.randomInt(0, 2)}`;
    Effect.decal(region, x, y, Mathf.randomInt(0, 4) * 90, 3600, Pal.rubble);
  }

  /** Java: Effect.java L258-263 rubble — rubble decals on building destroy. */
  static rubble(x: number, y: number, blockSize: number): void {
    if (!effectsEnabled) return;

    const alt = Core.atlas?.has(`rubble-${blockSize}-1`) === true ? `${Mathf.randomInt(0, 1)}` : '0';
    const region = `rubble-${blockSize}-${alt}`;
    Effect.decal(region, x, y, Mathf.randomInt(0, 4) * 90, 3600, Pal.rubble);
  }

  /** Java: Effect.java L265-289 shockwaveDust — core-landing dust rings. */
  static shockwaveDust(x: number, y: number, rad: number, density = 1): void {
    const spacing = 12;
    const waves = Math.max(1, Mathf.ceil(rad / spacing));
    for (let i = 0; i < waves; i++) {
      const fi = i;
      Time.run(i * 3.5, () => {
        const radius = 1 + spacing * fi;
        const rays = Mathf.ceil((radius * Mathf.PI2) / 6 * density);
        for (let r = 0; r < rays; r++) {
          if (chance(0.7 - fi * 0.02)) {
            const angle = (r * 360) / rays;
            const ox = trnsx(angle, radius), oy = trnsy(angle, radius);
            const t = world.tileWorld(x + ox, y + oy);
            if (t != null) {
              const fc = new Color().setInt(t.getFloorColor()).mulFloat(1.7 + Mathf.range(0.15));
              Fx.podLandDust.at(t.worldx(), t.worldy(), angle + Mathf.range(30), fc);
            }
          }
        }
      });
    }
  }

  /** Java: Effect.java L214-220 floorDust — unitLand dust with floor color. */
  static floorDust(x: number, y: number, size: number): void {
    const tile = world.tileWorld(x, y);
    if (tile != null) {
      Fx.unitLand.at(x, y, size, new Color().setInt(tile.getFloorColor()));
    }
  }

  /** Java: Effect.java L222-228 floorDustAngle — tread dust with floor color. */
  static floorDustAngle(effect: Effect, x: number, y: number, angle: number): void {
    const tile = world.tileWorld(x, y);
    if (tile != null) {
      effect.at(x, y, angle, new Color().setInt(tile.getFloorColor()));
    }
  }

  /**
   * Decal draw pass (Java: Decal entities draw at Layer.scorch, DecalComp.java
   * L19-26). The renderer should call this right after the FLOOR pass and set
   * `Effect.decalPassHooked = true` so Effect.render() stops drawing them in
   * the effects pass (see W11-A3 report for the renderer.ts patch).
   */
  static renderDecals(): void {
    if (Draw.batch === null || decalStates.length === 0) return;
    for (const d of decalStates) {
      Draw.z(Layer.scorch);
      Draw.mixcol(d.color, d.color.a);
      Draw.alpha(1 - Mathf.curve(d.time / d.lifetime, 0.98));
      Draw.rect(d.region, d.x, d.y, d.rotation);
      Draw.reset();
    }
  }

  /** Set by the renderer once it owns the decal draw pass (see renderDecals). */
  static decalPassHooked = false;

  /**
   * Registered by the renderer wave; receives (intensity, duration).
   * Distance falloff (Java Effect.shake, Effect.java L201-208) is applied in
   * shake() below when `cameraPosition` is registered; the handler gets the
   * already-scaled intensity like Java's private shake(intensity, duration).
   */
  static shakeHandler: ((intensity: number, duration: number, x?: number, y?: number) => void) | null = null;

  /** Camera position provider for shake distance falloff (Effect.java L203-207). */
  static cameraPosition: (() => { x: number; y: number } | null) | null = null;

  /** Java: Effect.java L201-208 shake — distance falloff from the camera. */
  static shake(intensity: number, duration: number, x?: number, y?: number): void {
    if (Effect.shakeHandler === null) return;
    if (x !== undefined && y !== undefined && Effect.cameraPosition !== null) {
      const cam = Effect.cameraPosition();
      if (cam == null) return; // Java: Core.camera == null
      let distance = Mathf.dst(cam.x, cam.y, x, y);
      if (distance < 1) distance = 1;
      // Java: shakeFalloff = 10000f (Effect.java L21)
      intensity = Mathf.clamp(1 / ((distance * distance) / 10000)) * intensity;
    }
    Effect.shakeHandler(intensity, duration, x, y);
  }
}

/** Whether effects are created at all (Java renderer.enableEffects / headless). */
export let effectsEnabled = true;
export function setEffectsEnabled(v: boolean): void { effectsEnabled = v; }

const states: LiveEffectState[] = [];
let nextEffectId = 1;
const container = new EffectContainer();

// W11-A3: Decal entities (Java mindustry/entities/comp/DecalComp.java —
// pooled entity with x/y/rotation/lifetime/color/region, drawn at Layer.scorch)
interface DecalState {
  x: number;
  y: number;
  rotation: number;
  lifetime: number;
  time: number;
  color: Color;
  region: string;
}
const decalStates: DecalState[] = [];
/** No Java cap (pooled entities); web port guards unbounded growth instead. */
const maxDecals = 600;

/** Java: Floor.hasSurface (world/blocks/environment/Floor.java L323-325). */
function floorHasSurface(tile: { floor: { isLiquid?: boolean; solid?: boolean } }): boolean {
  const f = tile.floor;
  return f.isLiquid !== true && f.solid !== true;
}

function isPoscLike(data: any): boolean {
  return (
    typeof data === 'object' && data !== null && !Array.isArray(data) &&
    typeof data.x === 'number' && typeof data.y === 'number'
  );
}

// ===========================================================================
// Drawf — minimal port of mindustry.graphics.Drawf
// ===========================================================================

export const Drawf = {
  /** Drawf.tri — filled triangle pointing at `rotation`. */
  tri(x: number, y: number, width: number, length: number, rotation: number): void {
    const fx = trnsx(rotation, length);
    const fy = trnsy(rotation, length);
    const rx = trnsx(rotation - 90, width / 2);
    const ry = trnsy(rotation - 90, width / 2);
    Fill.tri(x + rx, y + ry, x + fx, y + fy, x - rx, y - ry);
  },

  /** Drawf.light — no-op hook until the light renderer exists. */
  light(_x: number, _y: number, _radius: number, _color: Color, _opacity: number): void { /* no-op */ },

  /** Drawf.light(x1, y1, x2, y2, stroke, tint, alpha) — no-op hook. */
  lightLine(
    _x: number, _y: number, _x2: number, _y2: number,
    _stroke: number, _tint: Color, _alpha: number,
  ): void { /* no-op */ },

  /** Drawf.shadow — soft dark circle (alpha 0.4 * alpha, like Java). */
  shadow(x: number, y: number, rad: number, alpha = 1): void {
    Draw.color(0, 0, 0, 0.4 * alpha);
    Fill.circle(x, y, rad);
    Draw.color();
  },

  /** Java: Drawf.java L354-358 squareShadow — square-shadow region, rad*xscl/yscl. */
  squareShadow(x: number, y: number, rad: number, alpha = 1): void {
    Draw.color(0, 0, 0, 0.4 * alpha);
    Draw.rect('square-shadow', x, y, rad * Draw.xscl, rad * Draw.yscl);
    Draw.color();
  },

  /** Drawf.square — rotated filled square outline helper (used by later waves). */
  square(x: number, y: number, size: number, rotation = 0, color: Color = Color.white): void {
    Draw.color(color);
    Fill.squareRot(x, y, size, rotation);
    Draw.color();
  },
};

// ===========================================================================
// W11-A3: mindustry.graphics.Trail — 1:1 port (Java: graphics/Trail.java, 147 lines)
// ===========================================================================

/** Angles.angleRad (Java: Angles.java L62-64) — radians, arc arg order. */
function angleRad(x1: number, y1: number, x2: number, y2: number): number {
  return Math.atan2(y2 - y1, x2 - x1);
}

/** Java: arc/math/Mathf.java L624-628 curveMargin(f, marginLeft, marginRight). */
function curveMargin(f: number, marginLeft: number, marginRight: number): number {
  if (f < marginLeft) return (f / marginLeft) * 0.5;
  if (f > 1 - marginRight) return ((f - 1 + marginRight) / marginRight) * 0.5 + 0.5;
  return 0.5;
}

/**
 * Java: mindustry/graphics/Trail.java — ring buffer of (x, y, w) points drawn
 * as a quad-strip. Used by unit engine trails; Fx.trailFade fades one out.
 * `points` is a flat FloatSeq ([x0,y0,w0, x1,y1,w1, ...]).
 */
export class Trail {
  length: number;
  protected points: number[] = [];
  protected lastX = -1;
  protected lastY = -1;
  protected lastAngle = -1;
  protected counter = 0;
  protected lastW = 0;

  constructor(length: number) {
    this.length = length;
    this.points = new Array(length * 3).fill(0);
    this.points.length = 0; // capacity only, like FloatSeq(length*3)
  }

  copy(): Trail {
    // Java: Trail.java L22-27
    const out = new Trail(this.length);
    out.points.push(...this.points);
    out.lastX = this.lastX;
    out.lastY = this.lastY;
    out.lastAngle = this.lastAngle;
    return out;
  }

  width(): number { return this.lastW; } // Java L29-31

  clear(): void { this.points.length = 0; } // Java L33-35

  size(): number { return Math.trunc(this.points.length / 3); } // Java L37-39

  drawCap(color: Color, width: number): void {
    // Java: Trail.java L41-53
    if (this.points.length > 0) {
      Draw.color(color);
      const items = this.points;
      const i = items.length - 3;
      const x1 = items[i], y1 = items[i + 1], w1 = items[i + 2];
      const w = w1 * width / Math.trunc(items.length / 3) * (i / 3) * 2;
      if (w1 <= 0.001) return;
      Draw.rect('hcircle', x1, y1, w, w, -(180 / Math.PI) * this.lastAngle + 180);
      Draw.reset();
    }
  }

  draw(color: Color, width: number): void {
    // Java: Trail.java L55-101
    Draw.color(color);
    const items = this.points;
    let lastAngle = this.lastAngle;
    const size = width / Math.trunc(items.length / 3);

    for (let i = 0; i < items.length; i += 3) {
      let x1 = items[i], y1 = items[i + 1], w1 = items[i + 2];
      let x2: number, y2: number, w2: number;

      // last position is always lastX/Y/W
      if (i < items.length - 3) {
        x2 = items[i + 3];
        y2 = items[i + 4];
        w2 = items[i + 5];

        if (i === 0 && items.length >= (this.length - 1) * 3) {
          x1 = Mathf.lerp(x1, x2, this.counter);
          y1 = Mathf.lerp(y1, y2, this.counter);
          w1 = Mathf.lerp(w1, w2, this.counter);
        }
      } else {
        x2 = this.lastX;
        y2 = this.lastY;
        w2 = this.lastW;
      }

      const z2 = -angleRad(x1, y1, x2, y2);
      // end of the trail (i = 0) has the same angle as the next
      const z1 = i === 0 ? z2 : lastAngle;
      if (w1 <= 0.001 || w2 <= 0.001) continue;

      const
        cx = Math.sin(z1) * (i / 3) * size * w1,
        cy = Math.cos(z1) * (i / 3) * size * w1,
        nx = Math.sin(z2) * (i / 3 + 1) * size * w2,
        ny = Math.cos(z2) * (i / 3 + 1) * size * w2;

      Fill.quad(
        x1 - cx, y1 - cy,
        x1 + cx, y1 + cy,
        x2 + nx, y2 + ny,
        x2 - nx, y2 - ny,
      );

      lastAngle = z2;
    }

    Draw.reset();
  }

  /** Removes the last point from the trail at intervals. Java: Trail.java L103-110. */
  shorten(): void {
    const count = Math.trunc(this.counter += Time.delta);
    this.counter -= count;

    if (count > 0 && this.points.length > 0) {
      this.points.splice(0, Math.min(count * 3, this.points.length));
    }
  }

  /** Adds a new point to the trail at intervals. Java: Trail.java L112-147. */
  update(x: number, y: number, width = 1): void {
    const count = Math.trunc(this.counter += Time.delta);
    this.counter -= count;

    if (count > 0) {
      const toRemove = this.points.length + (count - 1 - this.length) * 3;
      if (toRemove > 0 && this.points.length > 0) {
        this.points.splice(0, Math.min(toRemove, this.points.length));
      }

      // if lastX is -1, this trail has never updated, so only add one point
      if (count === 1 || this.lastX === -1) {
        this.points.push(x, y, width);
      } else {
        for (let i = 0; i < count; i++) {
          const f = (i + 1) / count;
          this.points.push(Mathf.lerp(this.lastX, x, f), Mathf.lerp(this.lastY, y, f), Mathf.lerp(this.lastW, width, f));
        }
      }
    }

    // update last position regardless, so it joins at the origin
    this.lastAngle = -angleRad(x, y, this.lastX, this.lastY);
    this.lastX = x;
    this.lastY = y;
    this.lastW = width;
  }
}

/** Fx.trailFade data guard — Trail or Trail-like object. */
function isTrailLike(d: any): d is Trail {
  return d != null && typeof d === 'object' &&
    typeof (d as Trail).length === 'number' &&
    typeof (d as Trail).shorten === 'function' &&
    typeof (d as Trail).draw === 'function' &&
    typeof (d as Trail).drawCap === 'function';
}

// ===========================================================================
// W11-A3: bubble regions (Java Renderer.java L51: TextureRegion[16] bubbles;
// L108: bubbles[i] = atlas.find("bubble-" + i)) — lazy so boot order is free.
// ===========================================================================
let bubbleNames: string[] | null = null;
function bubbles(): string[] {
  if (bubbleNames === null) {
    bubbleNames = [];
    for (let i = 0; i < 16; i++) bubbleNames.push(`bubble-${i}`);
  }
  return bubbleNames;
}

/**
 * Java: UnitType.drawSoftShadow (type/UnitType.java L1672-1678) — soft dark
 * ellipse under a unit. `size` = max(region.width, region.height) * scl.
 */
function drawSoftShadow(x: number, y: number, rotation: number, alpha: number, size: number, square: boolean): void {
  Draw.color(0, 0, 0, 0.4 * alpha);
  const rad = 1.6;
  // Java softShadowRegion: squareShape ? "square-shadow" : hitSize<=10|linear ? "particle" : "circle-shadow"
  const region = square ? 'square-shadow' : size <= 10 ? 'particle' : 'circle-shadow';
  Draw.rect(region, x, y, size * rad * Draw.xscl, size * rad * Draw.yscl, rotation - 90);
  Draw.color();
}

// ===========================================================================
// Fx — port of mindustry.content.Fx (simple Draw-based effects)
// ===========================================================================

/** helper: block fullIcon region name. */
function blockIcon(block: { icon?: () => string; fullIcon?: string }): string {
  return block.fullIcon ?? block.icon?.() ?? '';
}
/** helper: unlockable-content fullIcon region name. */
function contentIcon(c: { fullIcon?: string; icon?: () => string }): string {
  return c.fullIcon ?? (typeof c.icon === 'function' ? c.icon() : '') ?? '';
}
/** helper: liquid color with fallback (Liquids.load() may not have run). */
function liquidColor(l: { color?: Color } | null | undefined, fallback: Color): Color {
  return l && l.color ? l.color : fallback;
}
/** helper: position x/y (Java Position). */
function posX(p: any): number { return typeof p?.getX === 'function' ? p.getX() : (p?.x ?? 0); }
function posY(p: any): number { return typeof p?.getY === 'function' ? p.getY() : (p?.y ?? 0); }
/** helper: unit hitSize (field or method). */
function hitSizeOf(u: any): number {
  if (u == null) return 8;
  if (typeof u.hitSize === 'function') return u.hitSize();
  return typeof u.hitSize === 'number' ? u.hitSize : 8;
}

/**
 * mindustry.content.Fx — every simple Draw-based effect from Fx.java.
 * Complex/unported systems fall back to no-op renderers (see file header).
 */
export const Fx = {

  // -----------------------------------------------------------------------
  none: new Effect(0, 0, null),

  // Java: Fx.java L43-53 trailFade (data: Trail)
  trailFade: new Effect(400, (e) => {
    const trail = e.data;
    if (!isTrailLike(trail)) return;
    // lifetime is how many frames it takes to fade out the trail
    e.lifetime = trail.length * 1.4;

    if (!state.isPaused) {
      trail.shorten();
    }
    trail.drawCap(e.color, e.rotation);
    trail.draw(e.color, e.rotation);
  }),

  blockCrash: new Effect(90, (e) => {
    const block = e.data;
    if (block == null || typeof block.size !== 'number') return;

    Draw.alpha(e.fin() + 0.5);
    const offset = Mathf.lerp(0, 180, e.fout());
    Draw.color(0, 0, 0, 0.44);
    Draw.rect(blockIcon(block), e.x - offset * 4, e.y, block.size * 8, block.size * 8);
    Draw.color(Color.white);
    Draw.rect(blockIcon(block), e.x + offset, e.y + offset * 5, block.size * 8, block.size * 8);
  }),

  unitSpawn: new Effect(30, (e) => {
    const unit = e.data;
    if (unit == null) return;

    const region = contentIcon(unit);
    const scl = 1 + e.fout() * 2; // region.scl() folded into xscl (see header)

    Draw.alpha(e.fout());
    Draw.mixcol(Color.white, e.fin());
    Draw.rect(region, e.x, e.y, 180);

    Draw.reset();

    Draw.alpha(e.fin());
    Draw.xscl = scl;
    Draw.yscl = scl;
    Draw.rect(region, e.x, e.y, e.rotation - 90);
    Draw.xscl = 1;
    Draw.yscl = 1;
  }),

  unitCapKill: new Effect(80, (e) => {
    Draw.color(Color.scarlet);
    Draw.alpha(e.fout(Interp.pow4Out));

    const size = 10 + e.fout(Interp.pow10In) * 25;
    Draw.rect('warning', e.x, e.y, size, size);
  }),

  unitEnvKill: new Effect(80, (e) => {
    Draw.color(Color.scarlet);
    Draw.alpha(e.fout(Interp.pow4Out));

    const size = 10 + e.fout(Interp.pow10In) * 25;
    Draw.rect('cancel', e.x, e.y, size, size);
  }),

  unitControl: new Effect(30, (e) => {
    const select = e.data;
    if (select == null || typeof select.x !== 'number') return;
    // DEVIGATION: BlockUnitc branch omitted (no block-units yet)

    Draw.mixcol(Pal.accent, 1);
    Draw.alpha(e.fout());
    Draw.rect(contentIcon(select.type ?? select), select.x, select.y, select.rotation - 90);
    Draw.alpha(1);
    Lines.stroke(e.fslope());
    Lines.squareRot(select.x, select.y, e.fout() * hitSizeOf(select) * 2, 45);
    Lines.stroke(e.fslope() * 2);
    Lines.squareRot(select.x, select.y, e.fout() * hitSizeOf(select) * 3, 45);
    Draw.reset();
  }),

  unitDespawn: new Effect(100, (e) => {
    const select = e.data;
    if (select == null || select.type == null) return;

    const scl = e.fout(Interp.pow2Out);
    const p = Draw.scl;
    Draw.scl *= scl;

    Draw.mixcol(Pal.accent, 1);
    Draw.rect(contentIcon(select.type), select.x, select.y, select.rotation - 90);
    Draw.reset();

    Draw.scl = p;
  }),

  unitSpirit: new Effect(17, (e) => {
    const to = e.data;
    if (to == null) return;

    Draw.color(Pal.accent);

    Tmp.v1.set(e.x, e.y);
    Tmp.v2.set(posX(to), posY(to));
    lerpVec(Tmp.v1, Tmp.v2, e.fin(), Interp.pow2In);
    const x = Tmp.v1.x, y = Tmp.v1.y;
    const size = 2.5 * e.fin();

    Fill.squareRot(x, y, 1.5 * size, 45);

    Tmp.v1.set(e.x, e.y);
    lerpVec(Tmp.v1, Tmp.v2, e.fin(), Interp.pow5In);
    Fill.squareRot(Tmp.v1.x, Tmp.v1.y, size, 45);
  }),

  itemTransfer: new Effect(12, (e) => {
    const to = e.data;
    if (to == null) return;
    Tmp.v1.set(e.x, e.y);
    Tmp.v2.set(posX(to), posY(to));
    lerpVec(Tmp.v1, Tmp.v2, e.fin(), Interp.pow3);
    // perpendicular offset (Java: nor().rotate90(1).scl(rand * fslope * 10))
    Tmp.v2.sub(e.x, e.y).nor().rotate(90).scl(randomSeedRange(e.id, 1) * e.fslope() * 10);
    Tmp.v1.addv(Tmp.v2);
    const x = Tmp.v1.x, y = Tmp.v1.y;
    const size = 1;

    Draw.color(Pal.accent);
    Fill.circle(x, y, e.fslope() * 3 * size);

    Draw.color(e.color);
    Fill.circle(x, y, e.fslope() * 1.5 * size);
  }),

  pointBeam: new Effect(25, 300, (e) => {
    const pos = e.data;
    if (pos == null) return;

    Draw.color(e.color, e.fout());
    Lines.stroke(1.5);
    Lines.line(e.x, e.y, posX(pos), posY(pos));
    Drawf.lightLine(e.x, e.y, posX(pos), posY(pos), 20, e.color, 0.6 * e.fout());
  }),

  pointHit: new Effect(8, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() + 0.2);
    Lines.circle(e.x, e.y, e.fin() * 6);
  }),

  hitScepterSecondary: new Effect(8, (e) => {
    fxRand.setSeed(seedOf(e.id));

    for (const i of SIGNS) {
      Draw.colorLerp(Pal.bulletYellow, Pal.bulletYellowBack, e.fout() * 1.2);
      Drawf.tri(e.x, e.y, e.fout() * 0.2 + 2, 5 + 30 * e.fout(), e.rotation + 155 * i);
    }

    for (let s = 0, n = randInt(fxRand, 1, 5); s < n; s++) {
      const stroke = fxRand.random(e.fin() * 0.5, e.fin());
      const angle = fxRand.random(e.rotation - 20, e.rotation + 20);
      vtrns(Tmp.v1, angle, fxRand.random(2, 40) * e.fin());
      Draw.alpha(e.fout() * fxRand.random(0.4, 2));

      Draw.colorLerp(Pal.surge, Color.white, e.fin() * 0.8);
      Lines.stroke(stroke * 1.5 * e.fin() + 0.2);
      Lines.lineAngle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, angle, fxRand.random(3, 9) + 1.5 * e.fin());
    }
  }).setLayer(Layer.bullet - 1),

  lightning: new Effect(10, 500, (e) => {
    const lines = e.data;
    if (!Array.isArray(lines)) return;

    Lines.stroke(3 * e.fout());
    Draw.colorLerp(e.color, Color.white, e.fin());

    for (let i = 0; i < lines.length - 1; i++) {
      const cur = lines[i];
      const next = lines[i + 1];
      Lines.lineCap(cur.x, cur.y, next.x, next.y, false);
    }

    for (const p of lines) {
      Fill.circle(p.x, p.y, Lines.getStroke() / 2);
    }
  }),

  coreBuildShockwave: new Effect(120, (e) => {
    e.lifetime = e.rotation;

    Draw.color(Pal.command);
    Lines.stroke(e.fout(Interp.pow5Out) * 4);
    Lines.circle(e.x, e.y, e.fin() * e.rotation * 2);
  }),

  coreBuildBlock: new Effect(80, (e) => {
    const block = e.data;
    if (block == null) return;

    Draw.mixcol(Pal.accent, 1);
    Draw.alpha(e.fout());
    Draw.rect(blockIcon(block), e.x, e.y);
  }).setLayer(Layer.turret - 5),

  pointShockwave: new Effect(20, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, e.finpow() * e.rotation);
    randLenVectors(e.id + 1, 8, 1 + 23 * e.finpow(), (x, y) =>
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3));
  }),

  moveCommand: new Effect(20, (e) => {
    Draw.color(Pal.command);
    Lines.stroke(e.fout() * 5);
    Lines.circle(e.x, e.y, 6 + e.fin() * 2);
  }).setLayer(Layer.overlayUI),

  attackCommand: new Effect(20, (e) => {
    Draw.color(Pal.remove);
    Lines.stroke(e.fout() * 5);
    Lines.poly(e.x, e.y, 4, 7 + e.fin() * 2);
  }).setLayer(Layer.overlayUI),

  commandSend: new Effect(28, (e) => {
    Draw.color(Pal.command);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * e.rotation);
  }),

  upgradeCore: new Effect(120, (e) => {
    const block = e.data;
    if (block == null) return;

    Draw.mixcol(Tmp.c1.setc(Color.white).lerp(Pal.accent, e.fin()), 1);
    Draw.alpha(e.fout());
    Draw.rect(blockIcon(block), e.x, e.y);
  }).setLayer(Layer.turret - 5),

  upgradeCoreBloom: new Effect(80, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(4 * e.fout());
    Lines.square(e.x, e.y, tilesize / 2 * e.rotation + 2);
  }),

  placeBlock: new Effect(16, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(3 - e.fin() * 2);
    Lines.square(e.x, e.y, tilesize / 2 * e.rotation + e.fin() * 3);
  }),

  coreLaunchConstruct: new Effect(35, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(4 - e.fin() * 3);
    Lines.square(e.x, e.y, tilesize / 2 * e.rotation * 1.2 + e.fin() * 5);

    randLenVectors(e.id, 5 + Math.trunc(e.rotation * 5), e.rotation * 3 + (tilesize * e.rotation) * e.finpow() * 1.5, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * (4 + e.rotation));
    });
  }),

  tapBlock: new Effect(12, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(3 - e.fin() * 2);
    Lines.circle(e.x, e.y, 4 + (tilesize / 1.5 * e.rotation) * e.fin());
  }),

  breakBlock: new Effect(12, (e) => {
    Draw.color(Pal.remove);
    Lines.stroke(3 - e.fin() * 2);
    Lines.square(e.x, e.y, tilesize / 2 * e.rotation + e.fin() * 3);

    randLenVectors(e.id, 3 + Math.trunc(e.rotation * 3), e.rotation * 2 + (tilesize * e.rotation) * e.finpow(), (x, y) => {
      Fill.square(e.x + x, e.y + y, 1 + e.fout() * (3 + e.rotation));
    });
  }),

  // Java: Fx.java L295-309 payloadDeposit (data: YeetData {target, item})
  payloadDeposit: new Effect(30, (e) => {
    const data = e.data;
    if (data == null || data.target == null || data.item == null) return;
    // Java: Tmp.v1.set(e.x, e.y).lerp(data.target, e.finpow())
    const t = e.finpow();
    const x = Mathf.lerp(e.x, posX(data.target), t);
    const y = Mathf.lerp(e.y, posY(data.target), t);

    // Java scl(f): Draw.xscl = Draw.yscl = f (Draw.java L107-109); the next
    // Draw.reset() (Effect.render) restores 1 like Java
    const sclv = e.fout(Interp.pow3Out) * 1.05;
    Draw.xscl = sclv;
    Draw.yscl = sclv;
    const item = data.item as { size?: number; fullIcon?: string; icon?: () => string; squareShape?: boolean; softShadowScl?: number };
    if (typeof item.size === 'number') {
      // Block payload — Drawf.squareShadow (Drawf.java L354-358)
      Drawf.squareShadow(x, y, item.size * tilesize * 1.85, 1);
    } else {
      // UnitType payload — UnitType.drawSoftShadow (UnitType.java L1672-1678)
      const icon = contentIcon(item as never);
      const reg = Core.atlas?.opt(icon);
      const size = Math.max(reg?.width ?? 8, reg?.height ?? 8) * (item.softShadowScl ?? 1);
      drawSoftShadow(e.x, e.y, e.rotation, 1, size, item.squareShape === true);
    }

    Draw.mixcol(Pal.accent, e.fin());
    Draw.rect(contentIcon(item as never), x, y, typeof item.size === 'number' ? 0 : e.rotation - 90);
  }).setLayer(Layer.flyingUnitLow - 5),

  select: new Effect(23, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(e.fout() * 3);
    Lines.circle(e.x, e.y, 3 + e.fin() * 14);
  }),

  smoke: new Effect(100, (e) => {
    Draw.colorLerp(Color.gray, Pal.darkishGray, e.fin());
    Fill.circle(e.x, e.y, (7 - e.fin() * 7) / 2);
  }),

  fallSmoke: new Effect(110, (e) => {
    Draw.colorLerp(Color.gray, Color.darkGray, e.rotation);
    Fill.circle(e.x, e.y, e.fout() * 3.5);
  }),

  unitWreck: new Effect(200, (e) => {
    const reg = e.data; // region NAME string (web port) or {name}
    const regionName = typeof reg === 'string' ? reg : reg?.name;
    if (!regionName) return;

    Draw.mixcol(Pal.rubble, 1);

    const vel = e.fin(Interp.pow5Out) * 2 * randomSeedMax(e.id, 1);
    const totalRot = randomSeedMinMax(e.id + 1, 0, 10);
    vtrns(Tmp.v1, randomSeedMinMax(e.id + 2, 0, 360), vel);

    Draw.z(Mathf.lerp(Layer.flyingUnitLow, Layer.debris, e.fin()));
    Draw.alpha(e.fout(Interp.pow5Out));

    Draw.rect(regionName, e.x + Tmp.v1.x, e.y + Tmp.v1.y, e.rotation - 90 + totalRot * e.fin(Interp.pow5Out));
  }),

  rocketSmoke: new Effect(120, (e) => {
    Draw.color(Color.gray);
    Draw.alpha(Mathf.clamp(e.fout() * 1.6 - Interp.pow3In(e.rotation) * 1.2, 0, 1));
    Fill.circle(e.x, e.y, (1 + 6 * e.rotation) - e.fin() * 2);
  }),

  rocketSmokeLarge: new Effect(220, (e) => {
    Draw.color(Color.gray);
    Draw.alpha(Mathf.clamp(e.fout() * 1.6 - Interp.pow3In(e.rotation) * 1.2, 0, 1));
    Fill.circle(e.x, e.y, (1 + 6 * e.rotation * 1.3) - e.fin() * 2);
  }),

  magmasmoke: new Effect(110, (e) => {
    Draw.color(Color.gray);
    Fill.circle(e.x, e.y, e.fslope() * 6);
  }),

  spawn: new Effect(30, (e) => {
    Lines.stroke(2 * e.fout());
    Draw.color(Pal.accent);
    Lines.poly(e.x, e.y, 4, 5 + e.fin() * 12);
  }),

  unitAssemble: new Effect(70, (e) => {
    const type = e.data;
    if (type == null) return;

    Draw.alpha(e.fout());
    Draw.mixcol(Pal.accent, e.fout());
    Draw.rect(contentIcon(type), e.x, e.y, e.rotation);
  }).setLayer(Layer.flyingUnit + 5),

  padlaunch: new Effect(10, (e) => {
    Lines.stroke(4 * e.fout());
    Draw.color(Pal.accent);
    Lines.poly(e.x, e.y, 4, 5 + e.fin() * 60);
  }),

  breakProp: new Effect(23, (e) => {
    const scl = Math.max(e.rotation, 1);
    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.1));
    randLenVectors(e.id, 6, 19 * e.finpow() * scl, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3.5 * scl + 0.3);
    });
  }).setLayer(Layer.debris),

  unitDrop: new Effect(30, (e) => {
    Draw.color(Pal.lightishGray);
    randLenVectors(e.id, 9, 3 + 20 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.4);
    });
  }).setLayer(Layer.debris),

  unitLand: new Effect(30, (e) => {
    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.1));
    randLenVectors(e.id, 6, 17 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.3);
    });
  }).setLayer(Layer.debris),

  unitDust: new Effect(30, (e) => {
    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.3));
    randLenVectorsAngle(e.id, 3, 8 * e.finpow(), e.rotation, 30, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3 + 0.3);
    });
  }).setLayer(Layer.debris),

  unitLandSmall: new Effect(30, (e) => {
    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.1));
    randLenVectors(e.id, Math.trunc(6 * e.rotation), 12 * e.finpow() * e.rotation, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3 + 0.1);
    });
  }).setLayer(Layer.debris),

  unitPickup: new Effect(18, (e) => {
    Draw.color(Pal.lightishGray);
    Lines.stroke(e.fin() * 2);
    Lines.poly(e.x, e.y, 4, 13 * e.fout());
  }).setLayer(Layer.debris),

  crawlDust: new Effect(35, (e) => {
    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.6));
    randLenVectors(e.id, 2, 10 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fslope() * 4 + 0.3);
    });
  }).setLayer(Layer.debris),

  landShock: new Effect(12, (e) => {
    Draw.color(Pal.lancerLaser);
    Lines.stroke(e.fout() * 3);
    Lines.poly(e.x, e.y, 12, 20 * e.fout());
  }).setLayer(Layer.debris),

  pickup: new Effect(18, (e) => {
    Draw.color(Pal.lightishGray);
    Lines.stroke(e.fout() * 2);
    Lines.spikes(e.x, e.y, 1 + e.fin() * 6, e.fout() * 4, 6);
  }),

  sparkExplosion: new Effect(30, 160, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 3);
    const circleRad = 6 + e.finpow() * e.rotation;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 16; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      Lines.lineAngleOffset(e.x, e.y, angle, e.foutpow() * e.rotation * 0.8 * fxRand.random(0.6, 1) + 2,
        e.finpow() * e.rotation * 1.2 * lenRand + 6);
    }
  }),

  titanExplosion: new Effect(30, 160, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 3);
    const circleRad = 6 + e.finpow() * 60;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 16; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      Lines.lineAngleOffset(e.x, e.y, angle, e.foutpow() * 50 * fxRand.random(0.6, 1) + 2, e.finpow() * 70 * lenRand + 6);
    }
  }),

  titanExplosionLarge: new Effect(45, 220, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 3);
    const circleRad = 6 + e.finpow() * 110;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 21; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      Lines.lineAngleOffset(e.x, e.y, angle, e.foutpow() * 50 * fxRand.random(0.6, 1) + 2, e.finpow() * 100 * lenRand + 6);
    }
  }),

  titanExplosionSmall: new Effect(22, 120, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 3);
    const circleRad = 6 + e.finpow() * 45;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 12; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      Lines.lineAngleOffset(e.x, e.y, angle, e.foutpow() * 50 * fxRand.random(0.6, 1) + 2, e.finpow() * 50 * lenRand + 6);
    }
  }),

  titanExplosionFrag: new Effect(20, 50, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);
    const circleRad = 6 + e.finpow() * 20;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 8; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      vtrns(Tmp.v1, angle, circleRad);

      for (const s of SIGNS) {
        Drawf.tri(e.x + Tmp.v1.x, e.y + Tmp.v1.y, e.foutpow() * 15, e.fout() * 20 * lenRand + 6, angle + 90 + s * 90);
      }
    }
  }),

  titanSmoke: new Effect(300, 300, (b) => {
    const intensity = 3;

    Draw.color(b.color, 0.7);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 22 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }),

  titanSmokeLarge: new Effect(400, 400, (b) => {
    const intensity = 4;

    Draw.color(b.color, 0.65);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 26 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }),

  titanSmokeSmall: new Effect(200, 200, (b) => {
    const intensity = 2.5;

    Draw.color(b.color, 0.7);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 18 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }),

  coreExplosion: new Effect(55, 240, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 4);
    const circleRad = 6 + e.finpow() * 120;
    Lines.circle(e.x, e.y, circleRad);

    Lines.stroke(e.fout() * 2.5);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 30; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      Lines.lineAngleOffset(e.x, e.y, angle, e.foutpow() * 50 * fxRand.random(0.6, 1) + 2, e.finpow() * 100 * lenRand + 6);
    }

    Lines.stroke(e.fout() * 2);

    for (let i = 0; i < 30; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      const speed = fxRand.random(0.6, 1);
      let fin = e.finpow() / fxRand.random(0.3, 1);
      const fout = 1 - fin;

      if (fin < 1) {
        Lines.stroke(fout * 2);
        Lines.lineAngleOffset(e.x, e.y, angle, Interp.pow3Out(Math.min(fin, 1)) * 80 * speed + 2, fin * 100 * lenRand + 6);
      }
    }
  }),

  smokeAoeCloud: new Effect(60 * 3, 250, (e) => {
    Draw.color(e.color, 0.65);

    randLenVectors(e.id, 80, 90, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 6 * Mathf.clamp(e.fin() / 0.1, 0, 1) * Mathf.clamp(e.fout() / 0.1, 0, 1));
    });
  }),

  missileTrailSmoke: new Effect(180, 300, (b) => {
    const intensity = 2;

    Draw.color(b.color, 0.7);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 13 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }).setLayer(Layer.bullet - 1),

  missileTrailSmokeSmall: new Effect(120, 200, (b) => {
    const intensity = 1.3;

    Draw.color(b.color, 0.7);
    for (let i = 0; i < 3; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 13 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }).setLayer(Layer.bullet - 1),

  neoplasmSplat: new Effect(400, 300, (b) => {
    const intensity = 3;

    Draw.color(Pal.neoplasm1);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.5, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(5 * intensity), 22 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 1.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, b.color, 0.5);
        });
      });
    }
  }).setLayer(Layer.bullet - 2),

  scatheExplosion: new Effect(60, 160, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 5);
    const circleRad = 6 + e.finpow() * 60;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 16; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      vtrns(Tmp.v1, angle, circleRad);

      for (const s of SIGNS) {
        Drawf.tri(e.x + Tmp.v1.x, e.y + Tmp.v1.y, e.foutpow() * 40, e.fout() * 30 * lenRand + 6, angle + 90 + s * 90);
      }
    }
  }),

  scatheExplosionSmall: new Effect(40, 160, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 4);
    const circleRad = 6 + e.finpow() * 40;
    Lines.circle(e.x, e.y, circleRad);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 16; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1);
      vtrns(Tmp.v1, angle, circleRad);

      for (const s of SIGNS) {
        Drawf.tri(e.x + Tmp.v1.x, e.y + Tmp.v1.y, e.foutpow() * 30, e.fout() * 25 * lenRand + 6, angle + 90 + s * 90);
      }
    }
  }),

  scatheLight: new Effect(60, 160, (e) => {
    const circleRad = 6 + e.finpow() * 60;

    Draw.color(e.color, e.foutpow());
    Fill.circle(e.x, e.y, circleRad);
  }).setLayer(Layer.bullet + 2),

  scatheLightSmall: new Effect(60, 160, (e) => {
    const circleRad = 6 + e.finpow() * 40;

    Draw.color(e.color, e.foutpow());
    Fill.circle(e.x, e.y, circleRad);
  }).setLayer(Layer.bullet + 2),

  titanLightSmall: new Effect(40, 100, (e) => {
    const circleRad = 6 + e.finpow() * 20;

    Draw.color(e.color, e.foutpow());
    Fill.circle(e.x, e.y, circleRad);
  }).setLayer(Layer.bullet + 2),

  scatheSlash: new Effect(40, 160, (e) => {
    Draw.color(e.color);
    for (const s of SIGNS) {
      Drawf.tri(e.x, e.y, e.fout() * 25, e.foutpow() * 66 + 6, e.rotation + s * 90);
    }
  }),

  dynamicSpikes: new Effect(40, 100, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);
    const circleRad = 4 + e.finpow() * e.rotation;
    Lines.circle(e.x, e.y, circleRad);

    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 6, e.rotation * 1.5 * e.fout(), i * 90);
    }

    Draw.color();
    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 3, e.rotation * 1.45 / 3 * e.fout(), i * 90);
    }

    Drawf.light(e.x, e.y, circleRad * 1.6, Pal.heal, e.fout());
  }),

  greenBomb: new Effect(40, 100, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 2);
    const circleRad = 4 + e.finpow() * 65;
    Lines.circle(e.x, e.y, circleRad);

    Draw.color(Pal.heal);
    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 6, 100 * e.fout(), i * 90);
    }

    Draw.color();
    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 3, 35 * e.fout(), i * 90);
    }

    Drawf.light(e.x, e.y, circleRad * 1.6, Pal.heal, e.fout());
  }),

  greenLaserCharge: new Effect(80, 100, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fin() * 2);
    Lines.circle(e.x, e.y, 4 + e.fout() * 100);

    Fill.circle(e.x, e.y, e.fin() * 20);

    randLenVectors(e.id, 20, 40 * e.fout(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fin() * 5);
      Drawf.light(e.x + x, e.y + y, e.fin() * 15, Pal.heal, 0.7);
    });

    Draw.color();

    Fill.circle(e.x, e.y, e.fin() * 10);
    Drawf.light(e.x, e.y, e.fin() * 20, Pal.heal, 0.7);
  }).setFollowParent(true).setRotWithParent(true),

  greenLaserChargeSmall: new Effect(40, 100, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fin() * 2);
    Lines.circle(e.x, e.y, e.fout() * 50);
  }).setFollowParent(true).setRotWithParent(true),

  greenCloud: new Effect(80, (e) => {
    Draw.color(Pal.heal);
    randLenVectorsFin(e.id, e.fin(), 7, 9, (x, y, _fin, fout) => {
      Fill.circle(e.x + x, e.y + y, 5 * fout);
    });
  }),

  healWaveDynamic: new Effect(22, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * e.rotation);
  }),

  healWave: new Effect(22, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * 60);
  }),

  heal: new Effect(11, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 2 + e.finpow() * 7);
  }),

  dynamicWave: new Effect(22, (e) => {
    Draw.color(e.color, 0.7);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * e.rotation);
  }),

  shieldWave: new Effect(22, (e) => {
    Draw.color(e.color, 0.7);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * 60);
  }),

  shieldApply: new Effect(11, (e) => {
    Draw.color(e.color, 0.7);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 2 + e.finpow() * 7);
  }),

  disperseTrail: new Effect(13, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(0.6 + e.fout() * 1.7);
    fxRand.setSeed(seedOf(e.id));

    for (let i = 0; i < 2; i++) {
      const rot = e.rotation + randRange(fxRand, 15) + 180;
      vtrns(fxV, rot, fxRand.random(e.fin() * 27));
      Lines.lineAngle(e.x + fxV.x, e.y + fxV.y, rot, e.fout() * fxRand.random(2, 7) + 1.5);
    }
  }),

  hitBulletSmall: new Effect(14, (e) => {
    Draw.colorLerp(Color.white, Pal.lightOrange, e.fin());

    e.scaled(7, (s) => {
      Lines.stroke(0.5 + s.fout());
      Lines.circle(e.x, e.y, s.fin() * 5);
    });

    Lines.stroke(0.5 + e.fout());

    randLenVectors(e.id, 5, e.fin() * 15, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 3 + 1);
    });

    Drawf.light(e.x, e.y, 20, Pal.lightOrange, 0.6 * e.fout());
  }),

  hitBulletColor: new Effect(14, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());

    e.scaled(7, (s) => {
      Lines.stroke(0.5 + s.fout());
      Lines.circle(e.x, e.y, s.fin() * 5);
    });

    Lines.stroke(0.5 + e.fout());

    randLenVectors(e.id, 5, e.fin() * 15, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 3 + 1);
    });

    Drawf.light(e.x, e.y, 20, e.color, 0.6 * e.fout());
  }),

  hitSquaresColor: new Effect(14, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());

    e.scaled(7, (s) => {
      Lines.stroke(0.5 + s.fout());
      Lines.circle(e.x, e.y, s.fin() * 5);
    });

    Lines.stroke(0.5 + e.fout());

    randLenVectors(e.id, 5, e.fin() * 17, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 3.2, ang);
    });

    Drawf.light(e.x, e.y, 20, e.color, 0.6 * e.fout());
  }),

  squareWaveEffect: new Effect(14, 40, (e) => {
    fxRand.setSeed(seedOf(e.id));
    Draw.colorLerp(Color.white, e.color, fxRand.random(0.8, 1.5) * e.fin());
    Lines.stroke(fxRand.random(0.4, 0.8) + e.fout() * 2);
    const rot = fxRand.random(45, 180) * e.fin();
    const rotation = randInt(fxRand, 0, 1) > 0.5 ? rot : -rot;
    Lines.squareRot(e.x, e.y, e.fin() * fxRand.random(4, 11) + 4, e.rotation + fxRand.random(360) + rotation);
    Drawf.light(e.x, e.y, 23, e.color, e.fout() * 0.7);
  }),

  hitFuse: new Effect(14, (e) => {
    Draw.colorLerp(Color.white, Pal.surge, e.fin());

    e.scaled(7, (s) => {
      Lines.stroke(0.5 + s.fout());
      Lines.circle(e.x, e.y, s.fin() * 7);
    });

    Lines.stroke(0.5 + e.fout());

    randLenVectors(e.id, 6, e.fin() * 15, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 3 + 1);
    });
  }),

  hitBulletBig: new Effect(13, (e) => {
    Draw.colorLerp(Color.white, Pal.lightOrange, e.fin());
    Lines.stroke(0.5 + e.fout() * 1.5);

    randLenVectorsAngle(e.id, 8, e.finpow() * 30, e.rotation, 50, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1.5);
    });
  }),

  hitFlameSmall: new Effect(14, (e) => {
    Draw.colorLerp(Pal.lightFlame, Pal.darkFlame, e.fin());
    Lines.stroke(0.5 + e.fout());

    randLenVectorsAngle(e.id, 2, 1 + e.fin() * 15, e.rotation, 50, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 3 + 1);
    });
  }),

  hitFlamePlasma: new Effect(14, (e) => {
    Draw.colorLerp(Color.white, Pal.heal, e.fin());
    Lines.stroke(0.5 + e.fout());

    randLenVectorsAngle(e.id, 2, 1 + e.fin() * 15, e.rotation, 50, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 3 + 1);
    });
  }),

  hitLiquid: new Effect(16, (e) => {
    Draw.color(e.color);

    randLenVectorsAngle(e.id, 5, 1 + e.fin() * 15, e.rotation, 60, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 2);
    });
  }),

  hitLaserBlast: new Effect(12, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 1.5);

    randLenVectors(e.id, 8, e.finpow() * 17, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  hitEmpSpark: new Effect(40, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 1.6);

    randLenVectorsAngle(e.id, 18, e.finpow() * 27, e.rotation, 360, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 6 + 1);
    });
  }),

  hitLancer: new Effect(12, (e) => {
    Draw.color(Color.white);
    Lines.stroke(e.fout() * 1.5);

    randLenVectors(e.id, 8, e.finpow() * 17, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  hitLancerLow: new Effect(12, (e) => {
    Draw.color(Color.white);
    Lines.stroke(e.fout() * 1.5);

    randLenVectors(e.id, 4, e.finpow() * 17, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  hitBeam: new Effect(12, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);

    randLenVectors(e.id, 6, e.finpow() * 18, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  hitFlameBeam: new Effect(19, (e) => {
    Draw.color(e.color);

    randLenVectors(e.id, 7, e.finpow() * 11, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 2 + 0.5);
    });
  }),

  hitMeltdown: new Effect(12, (e) => {
    Draw.color(Pal.meltdownHit);
    Lines.stroke(e.fout() * 2);

    randLenVectors(e.id, 6, e.finpow() * 18, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  hitMeltHeal: new Effect(12, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(e.fout() * 2);

    randLenVectors(e.id, 6, e.finpow() * 18, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  instBomb: new Effect(15, 100, (e) => {
    Draw.color(Pal.bulletYellowBack);
    Lines.stroke(e.fout() * 4);
    Lines.circle(e.x, e.y, 4 + e.finpow() * 20);

    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 6, 80 * e.fout(), i * 90 + 45);
    }

    Draw.color();
    for (let i = 0; i < 4; i++) {
      Drawf.tri(e.x, e.y, 3, 30 * e.fout(), i * 90 + 45);
    }

    Drawf.light(e.x, e.y, 150, Pal.bulletYellowBack, 0.9 * e.fout());
  }),

  instTrail: new Effect(30, (e) => {
    for (let i = 0; i < 2; i++) {
      Draw.color(i === 0 ? Pal.bulletYellowBack : Pal.bulletYellow);

      const m = i === 0 ? 1 : 0.5;

      const rot = e.rotation + 180;
      const w = 15 * e.fout() * m;
      Drawf.tri(e.x, e.y, w, (30 + randomSeedRange(e.id, 15)) * m, rot);
      Drawf.tri(e.x, e.y, w, 10 * m, rot + 180);
    }

    Drawf.light(e.x, e.y, 60, Pal.bulletYellowBack, 0.6 * e.fout());
  }),

  instShoot: new Effect(24, (e) => {
    e.scaled(10, (b) => {
      Draw.colorLerp(Color.white, Pal.bulletYellowBack, b.fin());
      Lines.stroke(b.fout() * 3 + 0.2);
      Lines.circle(b.x, b.y, b.fin() * 50);
    });

    Draw.color(Pal.bulletYellowBack);

    for (const i of SIGNS) {
      Drawf.tri(e.x, e.y, 13 * e.fout(), 85, e.rotation + 90 * i);
      Drawf.tri(e.x, e.y, 13 * e.fout(), 50, e.rotation + 20 * i);
    }

    Drawf.light(e.x, e.y, 180, Pal.bulletYellowBack, 0.9 * e.fout());
  }),

  instHit: new Effect(20, 200, (e) => {
    Draw.color(Pal.bulletYellowBack);

    for (let i = 0; i < 2; i++) {
      Draw.color(i === 0 ? Pal.bulletYellowBack : Pal.bulletYellow);

      const m = i === 0 ? 1 : 0.5;

      for (let j = 0; j < 5; j++) {
        const rot = e.rotation + randomSeedRange(e.id + j, 50);
        const w = 23 * e.fout() * m;
        Drawf.tri(e.x, e.y, w, (80 + randomSeedRange(e.id + j, 40)) * m, rot);
        Drawf.tri(e.x, e.y, w, 20 * m, rot + 180);
      }
    }

    e.scaled(10, (c) => {
      Draw.color(Pal.bulletYellow);
      Lines.stroke(c.fout() * 2 + 0.2);
      Lines.circle(e.x, e.y, c.fin() * 30);
    });

    e.scaled(12, (c) => {
      Draw.color(Pal.bulletYellowBack);
      randLenVectorsAngle(e.id, 25, 5 + e.fin() * 80, e.rotation, 60, (x, y) => {
        Fill.squareRot(e.x + x, e.y + y, c.fout() * 3, 45);
      });
    });
  }),

  hitLaser: new Effect(8, (e) => {
    Draw.colorLerp(Color.white, Pal.heal, e.fin());
    Lines.stroke(0.5 + e.fout());
    Lines.circle(e.x, e.y, e.fin() * 5);

    Drawf.light(e.x, e.y, 23, Pal.heal, e.fout() * 0.7);
  }),

  hitLaserColor: new Effect(8, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(0.5 + e.fout());
    Lines.circle(e.x, e.y, e.fin() * 5);

    Drawf.light(e.x, e.y, 23, e.color, e.fout() * 0.7);
  }),

  despawn: new Effect(12, (e) => {
    Draw.colorLerp(Pal.lighterOrange, Color.gray, e.fin());
    Lines.stroke(e.fout());

    randLenVectorsAngle(e.id, 7, e.fin() * 7, e.rotation, 40, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 2 + 1);
    });
  }),

  // Java: Fx.java L1156-1160 airBubble (bubbles: Renderer.java L51/L108 —
  // TextureRegion[16], bubbles[i] = atlas.find("bubble-" + i))
  airBubble: new Effect(100, (e) => {
    randLenVectors(e.id, 1, e.fin() * 12, (x, y) => {
      const regs = bubbles();
      const idx = Math.min(Math.trunc(regs.length * curveMargin(e.fin(), 0.11, 0.06)), regs.length - 1);
      Draw.rect(regs[idx], e.x + x, e.y + y);
    });
  }).setLayer(Layer.flyingUnitLow + 1),

  flakExplosion: new Effect(20, (e) => {
    Draw.color(Pal.bulletYellow);

    e.scaled(6, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 10);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 5, 2 + 23 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3 + 0.5);
    });

    Draw.color(Pal.lighterOrange);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 4, 1 + 23 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });

    Drawf.light(e.x, e.y, 50, Pal.lighterOrange, 0.8 * e.fout());
  }),

  plasticExplosion: new Effect(24, (e) => {
    Draw.color(Pal.plastaniumFront);

    e.scaled(7, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 24);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 7, 2 + 28 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.plastaniumBack);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 4, 1 + 25 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });

    Drawf.light(e.x, e.y, 50, Pal.plastaniumBack, 0.8 * e.fout());
  }),

  plasticExplosionFlak: new Effect(28, (e) => {
    Draw.color(Pal.plastaniumFront);

    e.scaled(7, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 34);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 7, 2 + 30 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.plastaniumBack);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 4, 1 + 30 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });
  }),

  blastExplosion: new Effect(22, (e) => {
    Draw.color(Pal.missileYellow);

    e.scaled(6, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 15);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 5, 2 + 23 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.missileYellowBack);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 4, 1 + 23 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });

    Drawf.light(e.x, e.y, 45, Pal.missileYellowBack, 0.8 * e.fout());
  }),

  sapExplosion: new Effect(25, (e) => {
    Draw.color(Pal.sapBullet);

    e.scaled(6, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 80);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 9, 2 + 70 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.sapBulletBack);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 8, 1 + 60 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });

    Drawf.light(e.x, e.y, 90, Pal.sapBulletBack, 0.8 * e.fout());
  }),

  massiveExplosion: new Effect(30, (e) => {
    Draw.color(Pal.missileYellow);

    e.scaled(7, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 4 + i.fin() * 30);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 8, 2 + 30 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.missileYellowBack);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 6, 1 + 29 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 4);
    });

    Drawf.light(e.x, e.y, 50, Pal.missileYellowBack, 0.8 * e.fout());
  }),

  artilleryTrail: new Effect(50, (e) => {
    Draw.color(e.color);
    Fill.circle(e.x, e.y, e.rotation * e.fout());
  }).setLayer(Layer.bullet - 0.01),

  incendTrail: new Effect(50, (e) => {
    Draw.color(Pal.lightOrange);
    Fill.circle(e.x, e.y, e.rotation * e.fout());
  }),

  missileTrail: new Effect(50, (e) => {
    Draw.color(e.color);
    Fill.circle(e.x, e.y, e.rotation * e.fout());
  }).setLayer(Layer.bullet - 0.001),

  missileTrailShort: new Effect(22, (e) => {
    Draw.color(e.color);
    Fill.circle(e.x, e.y, e.rotation * e.fout());
  }).setLayer(Layer.bullet - 0.001),

  bulletSparkSmokeTrailSmall: new Effect(28, (e) => {
    Draw.color(e.color);
    fxRand.setSeed(seedOf(e.id));

    for (let i = 0; i < 3; i++) {
      const len = fxRand.random(0.3, 0.8);
      const angle = fxRand.random(360);
      vtrns(Tmp.v1, angle, e.fin() * 10 * len);

      const alpha = 0.4 - Math.abs(e.fin() - 0.5) * 1.5;
      Draw.alpha(fxRand.random(alpha, alpha * 2));
      Fill.circle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, 0.4 + e.fout() * 3.5);
    }

    for (let s = 0, n = randInt(fxRand, 0, 2); s < n; s++) {
      const len = fxRand.random(0.5, 1.2);
      const angle = fxRand.random(360);
      vtrns(Tmp.v2, angle, e.fin() * 10 * len);

      Draw.colorLerp(Pal.surge, Color.white, e.fin());
      Draw.alpha(e.fout() * 0.9);

      Lines.stroke(1.5 * e.fout());
      Lines.lineAngle(e.x + Tmp.v2.x, e.y + Tmp.v2.y, angle, 2.5 + 3 * e.fout());
    }
  }),

  colorTrail: new Effect(50, (e) => {
    Draw.color(e.color);
    Fill.circle(e.x, e.y, e.rotation * e.fout());
  }),

  absorb: new Effect(12, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(2 * e.fout());
    Lines.circle(e.x, e.y, 5 * e.fout());
  }),

  forceShrink: new Effect(20, (e) => {
    Draw.color(e.color, e.fout());
    if (FxFlags.animateShields) {
      Fill.poly(e.x, e.y, 6, e.rotation * e.fout());
    } else {
      Lines.stroke(1.5);
      Draw.alpha(0.09);
      Fill.poly(e.x, e.y, 6, e.rotation * e.fout());
      Draw.alpha(1);
      Lines.poly(e.x, e.y, 6, e.rotation * e.fout());
    }
  }).setLayer(Layer.shields),

  flakExplosionBig: new Effect(30, (e) => {
    Draw.color(Pal.bulletYellowBack);

    e.scaled(6, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 25);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 6, 2 + 23 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 + 0.5);
    });

    Draw.color(Pal.bulletYellow);
    Lines.stroke(e.fout());

    randLenVectors(e.id + 1, 4, 1 + 23 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });

    Drawf.light(e.x, e.y, 60, Pal.bulletYellowBack, 0.7 * e.fout());
  }),

  burning: new Effect(35, (e) => {
    Draw.colorLerp(Pal.lightFlame, Pal.darkFlame, e.fin());

    randLenVectors(e.id, 3, 2 + e.fin() * 7, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.1 + e.fout() * 1.4);
    });
  }),

  fireRemove: new Effect(70, (e) => {
    // DEVIGATION: Fire.regions -> atlas "fireN" region names (3 frames)
    Draw.alpha(e.fout());
    Draw.rect('fire' + (Math.trunc(e.rotation + e.fin() * 3) % 3),
      e.x + randomSeedRange(Math.trunc(e.y), 2), e.y + randomSeedRange(Math.trunc(e.x), 2));
    Drawf.light(e.x, e.y, 50 + Mathf.absin(5, 5), Pal.lightFlame, 0.6 * e.fout());
  }),

  fire: new Effect(50, (e) => {
    Draw.colorLerp(Pal.lightFlame, Pal.darkFlame, e.fin());

    randLenVectors(e.id, 2, 2 + e.fin() * 9, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fslope() * 1.5);
    });

    Draw.color();

    Drawf.light(e.x, e.y, 20 * e.fslope(), Pal.lightFlame, 0.5);
  }),

  fireHit: new Effect(35, (e) => {
    Draw.colorLerp(Pal.lightFlame, Pal.darkFlame, e.fin());

    randLenVectors(e.id, 3, 2 + e.fin() * 10, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fout() * 1.6);
    });

    Draw.color();
  }),

  fireSmoke: new Effect(35, (e) => {
    Draw.color(Color.gray);

    randLenVectors(e.id, 1, 2 + e.fin() * 7, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fslope() * 1.5);
    });
  }),

  neoplasmHeal: new Effect(120, (e) => {
    Draw.colorLerp(Pal.neoplasm1, Pal.neoplasm2, e.fin());

    randLenVectors(e.id, 1, e.fin() * 3, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fslope() * 2);
    });
  }).setFollowParent(true).setRotWithParent(true).setLayer(Layer.bullet - 2),

  steam: new Effect(35, (e) => {
    Draw.color(Color.lightGray);

    randLenVectors(e.id, 2, 2 + e.fin() * 7, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fslope() * 1.5);
    });
  }),

  ventSteam: new Effect(140, (e) => {
    Draw.colorLerp(e.color, Pal.vent2, e.fin());

    Draw.alpha(e.fslope() * 0.78);

    const length = 3 + e.finpow() * 10;
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0, n = randInt(fxRand, 3, 5); i < n; i++) {
      vtrns(fxV, fxRand.random(360), fxRand.random(length));
      Fill.circle(e.x + fxV.x, e.y + fxV.y, fxRand.random(1.2, 3.5) + e.fslope() * 1.1);
    }
  }).setLayer(Layer.darkness - 1),

  drillSteam: new Effect(220, (e) => {
    const length = 3 + e.finpow() * 20;
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 13; i++) {
      vtrns(fxV, fxRand.random(360), fxRand.random(length));
      const sizer = fxRand.random(1.3, 3.7);

      e.scaled(e.lifetime * fxRand.random(0.5, 1), (b) => {
        Draw.color(Color.gray, b.fslope() * 0.93);

        Fill.circle(e.x + fxV.x, e.y + fxV.y, sizer + b.fslope() * 1.2);
      });
    }
  }).setStartDelay(30),

  fluxVapor: new Effect(140, (e) => {
    Draw.color(e.color);
    Draw.alpha(e.fout() * 0.7);

    randLenVectors(e.id, 2, 3 + e.finpow() * 10, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.6 + e.fin() * 5);
    });
  }).setLayer(Layer.bullet - 1),

  corrosionVapor: new Effect(50, (e) => {
    Draw.color(e.color);
    Draw.alpha(Interp.pow2Out(e.fslope()) * 0.5);

    randLenVectors(e.id, 2, 8 + e.finpow() * 3, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 3);
    });
  }),

  vapor: new Effect(110, (e) => {
    Draw.color(e.color);
    Draw.alpha(e.fout());

    randLenVectors(e.id, 3, 2 + e.finpow() * 11, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.6 + e.fin() * 5);
    });
  }),

  vaporSmall: new Effect(50, (e) => {
    Draw.color(e.color);
    Draw.alpha(e.fout());

    randLenVectors(e.id, 4, 2 + e.finpow() * 5, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 1 + e.fin() * 4);
    });
  }),

  fireballsmoke: new Effect(25, (e) => {
    Draw.color(Color.gray);

    randLenVectors(e.id, 1, 2 + e.fin() * 7, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fout() * 1.5);
    });
  }),

  ballfire: new Effect(25, (e) => {
    Draw.colorLerp(Pal.lightFlame, Pal.darkFlame, e.fin());

    randLenVectors(e.id, 2, 2 + e.fin() * 7, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fout() * 1.5);
    });
  }),

  freezing: new Effect(40, (e) => {
    Draw.color(liquidColor(Liquids.cryofluid, Pal.heal));

    randLenVectors(e.id, 2, 1 + e.fin() * 2, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 1.2);
    });
  }),

  melting: new Effect(40, (e) => {
    Draw.colorLerp(liquidColor(Liquids.slag, Pal.slagOrange), Color.white, e.fout() / 5 + randomSeedRange(e.id, 0.12));

    randLenVectors(e.id, 2, 1 + e.fin() * 3, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.2 + e.fout() * 1.2);
    });
  }),

  wet: new Effect(80, (e) => {
    Draw.color(liquidColor(Liquids.water, Pal.water));
    Draw.alpha(Mathf.clamp(e.fin() * 2, 0, 1));

    Fill.circle(e.x, e.y, e.fout());
  }),

  muddy: new Effect(80, (e) => {
    Draw.color(Pal.muddy);
    Draw.alpha(Mathf.clamp(e.fin() * 2, 0, 1));

    Fill.circle(e.x, e.y, e.fout());
  }),

  sapped: new Effect(40, (e) => {
    Draw.color(Pal.sap);

    randLenVectors(e.id, 2, 1 + e.fin() * 2, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fslope() * 1.1, 45);
    });
  }),

  electrified: new Effect(40, (e) => {
    Draw.color(Pal.heal);

    randLenVectors(e.id, 2, 1 + e.fin() * 2, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fslope() * 1.1, 45);
    });
  }),

  sporeSlowed: new Effect(40, (e) => {
    Draw.color(Pal.spore);

    Fill.circle(e.x, e.y, e.fslope() * 1.1);
  }),

  oily: new Effect(42, (e) => {
    Draw.color(liquidColor(Liquids.oil, Color.black));

    randLenVectors(e.id, 2, 1 + e.fin() * 2, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout());
    });
  }),

  overdriven: new Effect(20, (e) => {
    Draw.color(e.color);

    randLenVectors(e.id, 2, 1 + e.fin() * 2, (x, y) => {
      Fill.square(e.x + x, e.y + y, e.fout() * 2.3 + 0.5);
    });
  }),

  overclocked: new Effect(50, (e) => {
    Draw.color(e.color);

    Fill.squareRot(e.x, e.y, e.fslope() * 2, 45);
  }),

  dropItem: new Effect(20, (e) => {
    const length = 20 * e.finpow();
    const size = 7 * e.fout();

    const item = e.data;
    if (item == null) return;

    Draw.rect(contentIcon(item), e.x + trnsx(e.rotation, length), e.y + trnsy(e.rotation, length), size, size);
  }),

  shockwave: new Effect(10, 80, (e) => {
    Draw.colorLerp(Color.white, Color.lightGray, e.fin());
    Lines.stroke(e.fout() * 2 + 0.2);
    Lines.circle(e.x, e.y, e.fin() * 28);
  }),

  shockwaveSmaller: new Effect(9, 80, (e) => {
    Draw.colorLerp(Color.white, Color.lightGray, e.fin());
    Lines.stroke(e.fout() * 2 + 0.2);
    Lines.circle(e.x, e.y, e.fin() * 22);
  }),

  bigShockwave: new Effect(10, 80, (e) => {
    Draw.colorLerp(Color.white, Color.lightGray, e.fin());
    Lines.stroke(e.fout() * 3);
    Lines.circle(e.x, e.y, e.fin() * 50);
  }),

  spawnShockwave: new Effect(20, 400, (e) => {
    Draw.colorLerp(Color.white, Color.lightGray, e.fin());
    Lines.stroke(e.fout() * 3 + 0.5);
    Lines.circle(e.x, e.y, e.fin() * (e.rotation + 50));
  }),

  podLandShockwave: new Effect(12, 80, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(e.fout() * 2 + 0.2);
    Lines.circle(e.x, e.y, e.fin() * 26);
  }),

  explosion: new Effect(30, (e) => {
    e.scaled(7, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, 3 + i.fin() * 10);
    });

    Draw.color(Color.gray);

    randLenVectors(e.id, 6, 2 + 19 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3 + 0.5);
      Fill.circle(e.x + x / 2, e.y + y / 2, e.fout());
    });

    Draw.colorLerp3(Pal.lighterOrange, Pal.lightOrange, Color.gray, e.fin());
    Lines.stroke(1.5 * e.fout());

    randLenVectors(e.id + 1, 8, 1 + 23 * e.finpow(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + e.fout() * 3);
    });
  }),

  dynamicExplosion: new Effect(30, 500, (b) => {
    const intensity = b.rotation;
    const baseLifetime = 26 + intensity * 15;
    b.lifetime = 43 + intensity * 35;

    Draw.color(Color.gray);
    Draw.alpha(0.9);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.4, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(3 * intensity), 14 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          Fill.circle(e.x + x, e.y + y, fout * ((2 + intensity) * 1.8));
        });
      });
    }

    b.scaled(baseLifetime, (e) => {
      e.scaled(5 + intensity * 2.5, (i) => {
        Lines.stroke((3.1 + intensity / 5) * i.fout());
        Lines.circle(e.x, e.y, (3 + i.fin() * 14) * intensity);
        Drawf.light(e.x, e.y, i.fin() * 14 * 2 * intensity, Color.white, 0.9 * e.fout());
      });

      Draw.colorLerp3(Pal.lighterOrange, Pal.lightOrange, Color.gray, e.fin());
      Lines.stroke(1.7 * e.fout() * (1 + (intensity - 1) / 2));

      Draw.z(Layer.effect + 0.001);
      randLenVectorsFin(e.id + 1, e.finpow() + 0.001, Math.trunc(9 * intensity), 40 * intensity, (x, y, _in, out) => {
        Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + out * 4 * (3 + intensity));
        Drawf.light(e.x + x, e.y + y, (out * 4 * (3 + intensity)) * 3.5, Draw.getColor(), 0.8);
      });
    });
  }),

  reactorExplosion: new Effect(30, 500, (b) => {
    const intensity = 6.8;
    const baseLifetime = 25 + intensity * 11;
    b.lifetime = 50 + intensity * 65;

    Draw.color(Pal.reactorPurple2);
    Draw.alpha(0.7);
    for (let i = 0; i < 4; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.4, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.9 * intensity), 22 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.5, Pal.reactorPurple, 0.5);
        });
      });
    }

    b.scaled(baseLifetime, (e) => {
      Draw.color();
      e.scaled(5 + intensity * 2, (i) => {
        Lines.stroke((3.1 + intensity / 5) * i.fout());
        Lines.circle(e.x, e.y, (3 + i.fin() * 14) * intensity);
        Drawf.light(e.x, e.y, i.fin() * 14 * 2 * intensity, Color.white, 0.9 * e.fout());
      });

      Draw.colorLerp(Pal.lighterOrange, Pal.reactorPurple, e.fin());
      Lines.stroke(2 * e.fout());

      Draw.z(Layer.effect + 0.001);
      randLenVectorsFin(e.id + 1, e.finpow() + 0.001, Math.trunc(8 * intensity), 28 * intensity, (x, y, _in, out) => {
        Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + out * 4 * (4 + intensity));
        Drawf.light(e.x + x, e.y + y, (out * 4 * (3 + intensity)) * 3.5, Draw.getColor(), 0.8);
      });
    });
  }),

  impactReactorExplosion: new Effect(30, 500, (b) => {
    const intensity = 8;
    const baseLifetime = 25 + intensity * 15;
    b.lifetime = 50 + intensity * 64;

    Draw.color(Pal.lighterOrange);
    Draw.alpha(0.8);
    for (let i = 0; i < 5; i++) {
      fxRand.setSeed(seedOf(b.id * 2 + i));
      const lenScl = fxRand.random(0.25, 1);
      const fi = i;
      b.scaled(b.lifetime * lenScl, (e) => {
        randLenVectorsFin(e.id + fi - 1, e.fin(Interp.pow10Out), Math.trunc(2.8 * intensity), 25 * intensity, (x, y) => {
          const fout = e.fout(Interp.pow5Out) * fxRand.random(0.5, 1);
          const rad = fout * ((2 + intensity) * 2.35);

          Fill.circle(e.x + x, e.y + y, rad);
          Drawf.light(e.x + x, e.y + y, rad * 2.6, Pal.lighterOrange, 0.7);
        });
      });
    }

    b.scaled(baseLifetime, (e) => {
      Draw.color();
      e.scaled(5 + intensity * 2, (i) => {
        Lines.stroke((3.1 + intensity / 5) * i.fout());
        Lines.circle(e.x, e.y, (3 + i.fin() * 14) * intensity);
        Drawf.light(e.x, e.y, i.fin() * 14 * 2 * intensity, Color.white, 0.9 * e.fout());
      });

      Draw.colorLerp(Color.white, Pal.lighterOrange, e.fin());
      Lines.stroke(2 * e.fout());

      Draw.z(Layer.effect + 0.001);
      randLenVectorsFin(e.id + 1, e.finpow() + 0.001, Math.trunc(8 * intensity), 30 * intensity, (x, y, _in, out) => {
        Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), 1 + out * 4 * (4 + intensity));
        Drawf.light(e.x + x, e.y + y, (out * 4 * (3 + intensity)) * 3.5, Draw.getColor(), 0.8);
      });
    });
  }),

  blockExplosionSmoke: new Effect(30, (e) => {
    Draw.color(Color.gray);

    randLenVectors(e.id, 6, 4 + 30 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3);
      Fill.circle(e.x + x / 2, e.y + y / 2, e.fout());
    });
  }),

  steamCoolSmoke: new Effect(35, (e) => {
    Draw.colorLerp(Pal.water, Color.lightGray, e.fin(Interp.pow2Out));
    Draw.alpha(e.fout(Interp.pow3Out));

    randLenVectorsAngle(e.id, 4, e.finpow() * 7, e.rotation, 30, (x, y) => {
      Fill.circle(e.x + x, e.y + y, Math.max(e.fout(), Math.min(1, e.fin() * 8)) * 2.8);
    });
  }),

  smokePuff: new Effect(30, (e) => {
    Draw.color(e.color);

    randLenVectors(e.id, 6, 4 + 30 * e.finpow(), (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 3);
      Fill.circle(e.x + x / 2, e.y + y / 2, e.fout());
    });
  }),

  shootSmall: new Effect(8, (e) => {
    Draw.colorLerp(Pal.lighterOrange, Pal.lightOrange, e.fin());
    const w = 1 + 5 * e.fout();
    Drawf.tri(e.x, e.y, w, 15 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 3 * e.fout(), e.rotation + 180);
  }),

  shootSmallColor: new Effect(8, (e) => {
    Draw.colorLerp(e.color, Color.gray, e.fin());
    const w = 1 + 5 * e.fout();
    Drawf.tri(e.x, e.y, w, 15 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 3 * e.fout(), e.rotation + 180);
  }),

  shootHeal: new Effect(8, (e) => {
    Draw.color(Pal.heal);
    const w = 1 + 5 * e.fout();
    Drawf.tri(e.x, e.y, w, 17 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 4 * e.fout(), e.rotation + 180);
  }),

  shootHealYellow: new Effect(8, (e) => {
    Draw.color(Pal.lightTrail);
    const w = 1 + 5 * e.fout();
    Drawf.tri(e.x, e.y, w, 17 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 4 * e.fout(), e.rotation + 180);
  }),

  shootSmallSmoke: new Effect(20, (e) => {
    Draw.colorLerp3(Pal.lighterOrange, Color.lightGray, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 5, e.finpow() * 6, e.rotation, 20, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 1.5);
    });
  }),

  shootBig: new Effect(9, (e) => {
    Draw.colorLerp(Pal.lighterOrange, Pal.lightOrange, e.fin());
    const w = 1.2 + 7 * e.fout();
    Drawf.tri(e.x, e.y, w, 25 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 4 * e.fout(), e.rotation + 180);
  }),

  shootBig2: new Effect(10, (e) => {
    Draw.colorLerp(Pal.lightOrange, Color.gray, e.fin());
    const w = 1.2 + 8 * e.fout();
    Drawf.tri(e.x, e.y, w, 29 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 5 * e.fout(), e.rotation + 180);
  }),

  shootBigColor: new Effect(11, (e) => {
    Draw.colorLerp(e.color, Color.gray, e.fin());
    const w = 1.2 + 9 * e.fout();
    Drawf.tri(e.x, e.y, w, 32 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 3 * e.fout(), e.rotation + 180);
  }),

  shootScepterSecondary: new Effect(4, (e) => {
    const w = 1.2 + 7 * e.fout();

    for (const i of SIGNS) {
      Draw.colorLerp(Pal.bulletYellow, Pal.bulletYellowBack, e.fout() * 1.5);
      Drawf.tri(e.x, e.y, w, 10 + e.fout() * 2, e.rotation + i * 90);
    }

    Draw.colorLerp(Pal.bulletYellow, Pal.bulletYellowBack, e.fout() * 0.5);
    Drawf.tri(e.x, e.y, w, 15 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 3 * e.fout(), e.rotation + 180);
  }).setLayer(Layer.effect + 1),

  shootQuellPulse: new Effect(40, (e) => {
    fxRand.setSeed(seedOf(e.id));

    const randSize = 0.1;
    const fout = e.fout() * fxRand.random(1 - randSize, 1);
    const coreRadius = 30 * e.fout(Interp.smooth2);

    const coreColor = Tmp.c1.setc(e.color).mulFloat(0.8);
    const edgeColor = e.color;

    e.scaled(10, (i) => {
      Lines.stroke(4 * i.fout());
      Lines.circle(e.x, e.y, 2 + i.fin() * 40);
    });

    const count = 8;
    for (let i = 0; i < count; i++) {
      const t = (i + 1) / count;
      Draw.color(Tmp.c2.setc(coreColor).mulFloat(1 + fout / 8));
      Draw.alpha(Math.pow(1 - t, 2.5) * fout * 0.5);
      Fill.circle(e.x, e.y, Mathf.lerp(coreRadius * 0.6, coreRadius * 1.7, t));
    }

    Draw.color(Tmp.c2.setc(edgeColor).mulFloat(1.2));
    e.scaled(fout * 0.8, (i) => {
      Lines.stroke(3 * i.fout());
      Lines.circle(e.x, e.y, coreRadius * 0.6);
    });

    Draw.color(coreColor);
    Draw.alpha(0.5 * e.fout(Interp.smooth) + 0.8);
    Lines.stroke(e.fout(Interp.pow2InInverse) * 3);
    const circleRad = e.finpow() * 28;
    Lines.circle(e.x, e.y, circleRad);

    Lines.stroke(e.fout(Interp.smooth) * 3);
    for (let i = 0; i < 9; i++) {
      const angle = fxRand.random(360);
      const lenRand = fxRand.random(0.5, 1.2);
      vtrns(Tmp.v1, angle, circleRad);

      for (const s of SIGNS) {
        Drawf.tri(e.x + Tmp.v1.x, e.y + Tmp.v1.y, e.fout() * 10, e.fout() * 10 * lenRand + 8, angle + 90 + s * 90);
      }
    }

    Draw.color(edgeColor);
    Draw.alpha(e.fout(Interp.pow2InInverse) + 0.5);

    for (let i = 0; i < randInt(fxRand, 8, 13); i++) {
      const randomPos = fxRand.random(0.9, 1.1);
      const angle = fxRand.random(360);
      const len = fxRand.random(0.7, 1.3) * 10 + fout * 2;
      const width = fxRand.random(1, 4) * 1.5 * fout + 1;
      const dist = 8 + coreRadius * fxRand.random(0.8, 1.4);
      vtrns(Tmp.v1, angle, circleRad);

      for (const s of SIGNS) {
        Drawf.tri(
          e.x + trnsx(angle, dist) - Tmp.v1.x / 2,
          e.y + trnsy(angle, dist) * randomPos - Tmp.v1.y * randomPos / 2,
          width, len, angle + 90 + s * 90,
        );
      }
    }

    Draw.reset();
  }),

  shootTitan: new Effect(10, (e) => {
    Draw.colorLerp(Pal.lightOrange, e.color, e.fin());
    const w = 1.3 + 10 * e.fout();
    Drawf.tri(e.x, e.y, w, 35 * e.fout(), e.rotation);
    Drawf.tri(e.x, e.y, w, 6 * e.fout(), e.rotation + 180);
  }),

  shootBigSmoke: new Effect(17, (e) => {
    Draw.colorLerp3(Pal.lighterOrange, Color.lightGray, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 8, e.finpow() * 19, e.rotation, 10, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 2 + 0.2);
    });
  }),

  shootBigSmoke2: new Effect(18, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Color.lightGray, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 9, e.finpow() * 23, e.rotation, 20, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 2.4 + 0.2);
    });
  }),

  shootSmokeDisperse: new Effect(25, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Color.white, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 9, e.finpow() * 29, e.rotation, 18, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 2.2 + 0.1);
    });
  }),

  shootSmokeSquare: new Effect(20, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 6; i++) {
      const rot = e.rotation + randRange(fxRand, 22);
      vtrns(fxV, rot, fxRand.random(e.finpow() * 21));
      Fill.poly(e.x + fxV.x, e.y + fxV.y, 4, e.fout() * 2 + 0.2, fxRand.random(360));
    }
  }),

  shootSmokeSquareSparse: new Effect(30, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 2; i++) {
      const rot = e.rotation + randRange(fxRand, 30);
      vtrns(fxV, rot, fxRand.random(e.finpow() * 27));
      Fill.poly(e.x + fxV.x, e.y + fxV.y, 4, e.fout() * 3.8 + 0.2, fxRand.random(360));
    }
  }),

  shootSmokeSquareBig: new Effect(32, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 13; i++) {
      const rot = e.rotation + randRange(fxRand, 26);
      vtrns(fxV, rot, fxRand.random(e.finpow() * 30));
      Fill.poly(e.x + fxV.x, e.y + fxV.y, 4, e.fout() * 4 + 0.2, fxRand.random(360));
    }
  }),

  shootSmokeTitan: new Effect(70, (e) => {
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 13; i++) {
      vtrns(fxV, e.rotation + randRange(fxRand, 30), fxRand.random(e.finpow() * 40));
      e.scaled(e.lifetime * fxRand.random(0.3, 1), (b) => {
        Draw.colorLerp(e.color, Pal.lightishGray, b.fin());
        Fill.circle(e.x + fxV.x, e.y + fxV.y, b.fout() * 3.4 + 0.3);
      });
    }
  }),

  shootSmokeSmite: new Effect(70, (e) => {
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 13; i++) {
      const a = e.rotation + randRange(fxRand, 30);
      vtrns(fxV, a, fxRand.random(e.finpow() * 50));
      e.scaled(e.lifetime * fxRand.random(0.3, 1), (b) => {
        Draw.color(e.color);
        Lines.stroke(b.fout() * 3 + 0.5);
        Lines.lineAngle(e.x + fxV.x, e.y + fxV.y, a, b.fout() * 8 + 0.4);
      });
    }
  }),

  shootSmokeMissile: new Effect(130, 300, (e) => {
    Draw.color(Pal.redLight);
    Draw.alpha(0.5);
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 35; i++) {
      vtrns(fxV, e.rotation + 180 + randRange(fxRand, 21), fxRand.random(e.finpow() * 90));
      fxV.x += randRange(fxRand, 3);
      fxV.y += randRange(fxRand, 3);
      e.scaled(e.lifetime * fxRand.random(0.2, 1), (b) => {
        Fill.circle(e.x + fxV.x, e.y + fxV.y, b.fout() * 9 + 0.3);
      });
    }
  }),

  shootSmokeMissileColor: new Effect(130, 300, (e) => {
    Draw.color(e.color);
    Draw.alpha(0.5);
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 35; i++) {
      vtrns(fxV, e.rotation + 180 + randRange(fxRand, 21), fxRand.random(e.finpow() * 90));
      fxV.x += randRange(fxRand, 3);
      fxV.y += randRange(fxRand, 3);
      e.scaled(e.lifetime * fxRand.random(0.2, 1), (b) => {
        Fill.circle(e.x + fxV.x, e.y + fxV.y, b.fout() * 9 + 0.3);
      });
    }
  }),

  regenParticle: new Effect(100, (e) => {
    Draw.color(Pal.regen);

    Fill.squareRot(e.x, e.y, e.fslope() * 1.5 + 0.14, 45);
  }),

  regenSuppressParticle: new Effect(35, (e) => {
    Draw.colorLerp(e.color, Color.white, e.fin());
    Lines.stroke(e.fout() * 1.4 + 0.5);

    randLenVectors(e.id, 4, 17 * e.fin(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 3 + 0.5);
    });
  }),

  regenSuppressSeek: new Effect(140, (e) => {
    e.lifetime = randomSeedMinMax(e.id, 120, 200);

    const to = e.data;
    if (to == null) return;

    Tmp.v2.set(posX(to) - e.x, posY(to) - e.y).nor().rotate(90).scl(randomSeedRange(e.id, 1) * 50);
    Tmp.v2.x += e.x;
    Tmp.v2.y += e.y;

    // quadratic bezier (Java Tmp.bz2)
    const t = e.fout();
    const it = 1 - t;
    Tmp.v4.set(
      it * it * e.x + 2 * it * t * Tmp.v2.x + t * t * posX(to),
      it * it * e.y + 2 * it * t * Tmp.v2.y + t * t * posY(to),
    );

    Draw.color(e.color);
    Fill.circle(Tmp.v4.x, Tmp.v4.y, e.fslope() * 2 + 0.1);
  }).setFollowParent(false).setRotWithParent(false),

  surgeCruciSmoke: new Effect(160, (e) => {
    Draw.color(Pal.slagOrange);
    Draw.alpha(0.6);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 3; i++) {
      const len = fxRand.random(6);
      const rot = randRange(fxRand, 40) + e.rotation;

      e.scaled(e.lifetime * fxRand.random(0.3, 1), (b) => {
        vtrns(fxV, rot, len * b.finpow());
        Fill.circle(e.x + fxV.x, e.y + fxV.y, 2 * b.fslope() + 0.2);
      });
    }
  }),

  neoplasiaSmoke: new Effect(280, (e) => {
    Draw.color(Pal.neoplasmMid);
    Draw.alpha(0.6);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 6; i++) {
      const len = fxRand.random(10);
      const rot = randRange(fxRand, 120) + e.rotation;

      e.scaled(e.lifetime * fxRand.random(0.3, 1), (b) => {
        vtrns(fxV, rot, len * b.finpow());
        Fill.circle(e.x + fxV.x, e.y + fxV.y, 3.3 * b.fslope() + 0.2);
      });
    }
  }),

  heatReactorSmoke: new Effect(180, (e) => {
    Draw.color(Color.gray);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 5; i++) {
      const len = fxRand.random(6);
      const rot = randRange(fxRand, 50) + e.rotation;

      e.scaled(e.lifetime * fxRand.random(0.3, 1), (b) => {
        Draw.alpha(0.9 * b.fout());
        vtrns(fxV, rot, len * b.finpow());
        Fill.circle(e.x + fxV.x, e.y + fxV.y, 2.4 * b.fin() + 0.6);
      });
    }
  }),

  circleColorSpark: new Effect(21, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() * 1.1 + 0.5);

    randLenVectorsMin(e.id, 9, 27 * e.fin(), 9, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 5 + 0.5);
    });
  }),

  colorSpark: new Effect(21, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() * 1.1 + 0.5);

    randLenVectorsAngle(e.id, 5, 27 * e.fin(), e.rotation, 9, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 5 + 0.5);
    });
  }),

  colorSparkBig: new Effect(25, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() * 1.3 + 0.7);

    randLenVectorsAngle(e.id, 8, 41 * e.fin(), e.rotation, 10, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 6 + 0.5);
    });
  }),

  randLifeSpark: new Effect(24, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() * 1.5 + 0.5);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 15; i++) {
      const ang = e.rotation + randRange(fxRand, 9);
      const len = fxRand.random(90 * e.finpow());
      e.scaled(e.lifetime * fxRand.random(0.5, 1), (p) => {
        vtrns(fxV, ang, len);
        Lines.lineAngle(e.x + fxV.x, e.y + fxV.y, ang, p.fout() * 7 + 0.5);
      });
    }
  }),

  shootPayloadDriver: new Effect(30, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(0.5 + 0.5 * e.fout());
    const spread = 9;

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 20; i++) {
      const ang = e.rotation + randRange(fxRand, 17);
      vtrns(fxV, ang, fxRand.random(e.fin() * 55));
      Lines.lineAngle(e.x + fxV.x + randRange(fxRand, spread), e.y + fxV.y + randRange(fxRand, spread), ang, e.fout() * 5 * fxRand.random(1) + 1);
    }
  }),

  shootSmallFlame: new Effect(32, 80, (e) => {
    Draw.colorLerp3(Pal.lightFlame, Pal.darkFlame, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 12, e.finpow() * 60, e.rotation, 10, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.65 + e.fout() * 1.5);
    });
  }).setFollowParent(false),

  shootPyraFlame: new Effect(33, 80, (e) => {
    Draw.colorLerp3(Pal.lightPyraFlame, Pal.darkPyraFlame, Color.gray, e.fin());

    randLenVectorsAngle(e.id, 13, e.finpow() * 70, e.rotation, 10, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.65 + e.fout() * 1.6);
    });
  }).setFollowParent(false),

  shootLiquid: new Effect(15, 80, (e) => {
    Draw.color(e.color);

    randLenVectorsAngle(e.id, 2, e.finpow() * 15, e.rotation, 11, (x, y) => {
      Fill.circle(e.x + x, e.y + y, 0.5 + e.fout() * 2.5);
    });
  }),

  casing1: new Effect(30, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Color.lightGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.3));
    const rot = Math.abs(e.rotation) + 90;
    const i = -Mathf.signum(e.rotation);

    const len = (2 + e.finpow() * 6) * i;
    const lr = rot + e.fin() * 30 * i;
    Fill.rectRot(
      e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
      e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
      1, 2, rot + e.fin() * 50 * i,
    );
  }).setLayer(Layer.bullet),

  casing2: new Effect(34, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Color.lightGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.5));
    const rot = Math.abs(e.rotation) + 90;
    const i = -Mathf.signum(e.rotation);
    const len = (2 + e.finpow() * 10) * i;
    const lr = rot + e.fin() * 20 * i;
    Draw.rect('casing',
      e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
      e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
      2, 3, rot + e.fin() * 50 * i);
  }).setLayer(Layer.bullet),

  casing3: new Effect(40, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Pal.lightishGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.5));
    const rot = Math.abs(e.rotation) + 90;
    const i = -Mathf.signum(e.rotation);
    const len = (4 + e.finpow() * 9) * i;
    const lr = rot + randomSeedRange(e.id + i + 6, 20 * e.fin()) * i;

    Draw.rect('casing',
      e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
      e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
      2.5, 4,
      rot + e.fin() * 50 * i);
  }).setLayer(Layer.bullet),

  casing4: new Effect(45, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Pal.lightishGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.5));
    const rot = Math.abs(e.rotation) + 90;
    const i = -Mathf.signum(e.rotation);
    const len = (4 + e.finpow() * 9) * i;
    const lr = rot + randomSeedRange(e.id + i + 6, 20 * e.fin()) * i;

    Draw.rect('casing',
      e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
      e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
      3, 6,
      rot + e.fin() * 50 * i);
  }).setLayer(Layer.bullet),

  casing2Double: new Effect(34, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Color.lightGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.5));
    const rot = Math.abs(e.rotation) + 90;
    for (const i of SIGNS) {
      const len = (2 + e.finpow() * 10) * i;
      const lr = rot + e.fin() * 20 * i;
      Draw.rect('casing',
        e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
        e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
        2, 3, rot + e.fin() * 50 * i);
    }
  }).setLayer(Layer.bullet),

  casing3Double: new Effect(40, (e) => {
    Draw.colorLerp3(Pal.lightOrange, Pal.lightishGray, Pal.lightishGray, e.fin());
    Draw.alpha(e.fout(0.5));
    const rot = Math.abs(e.rotation) + 90;

    for (const i of SIGNS) {
      const len = (4 + e.finpow() * 9) * i;
      const lr = rot + randomSeedRange(e.id + i + 6, 20 * e.fin()) * i;

      Draw.rect('casing',
        e.x + trnsx(lr, len) + randomSeedRange(e.id + i + 7, 3 * e.fin()),
        e.y + trnsy(lr, len) + randomSeedRange(e.id + i + 8, 3 * e.fin()),
        2.5, 4,
        rot + e.fin() * 50 * i);
    }
  }).setLayer(Layer.bullet),

  railShoot: new Effect(24, (e) => {
    e.scaled(10, (b) => {
      Draw.colorLerp(Color.white, Color.lightGray, b.fin());
      Lines.stroke(b.fout() * 3 + 0.2);
      Lines.circle(b.x, b.y, b.fin() * 50);
    });

    Draw.color(Pal.orangeSpark);

    for (const i of SIGNS) {
      Drawf.tri(e.x, e.y, 13 * e.fout(), 85, e.rotation + 90 * i);
    }
  }),

  railTrail: new Effect(16, (e) => {
    Draw.color(Pal.orangeSpark);

    for (const i of SIGNS) {
      Drawf.tri(e.x, e.y, 10 * e.fout(), 24, e.rotation + 90 + 90 * i);
    }

    Drawf.light(e.x, e.y, 60 * e.fout(), Pal.orangeSpark, 0.5);
  }),

  railHit: new Effect(18, 200, (e) => {
    Draw.color(Pal.orangeSpark);

    for (const i of SIGNS) {
      Drawf.tri(e.x, e.y, 10 * e.fout(), 60, e.rotation + 140 * i);
    }
  }),

  lancerLaserShoot: new Effect(21, (e) => {
    Draw.color(Pal.lancerLaser);

    for (const i of SIGNS) {
      Drawf.tri(e.x, e.y, 4 * e.fout(), 29, e.rotation + 90 * i);
    }
  }),

  lancerLaserShootSmoke: new Effect(26, (e) => {
    Draw.color(Color.white);
    const length = typeof e.data === 'number' ? e.data : 70;

    randLenVectorsAngle(e.id, 7, length, e.rotation, 0, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fout() * 9);
    });
  }),

  lancerLaserCharge: new Effect(38, (e) => {
    Draw.color(Pal.lancerLaser);

    randLenVectorsAngle(e.id, 14, 1 + 20 * e.fout(), e.rotation, 120, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 3 + 1);
    });
  }),

  lancerLaserChargeBegin: new Effect(60, (e) => {
    const margin = 1 - curve(e.fin(), 0.9);
    const fin = Math.min(margin, e.fin());

    Draw.color(Pal.lancerLaser);
    Fill.circle(e.x, e.y, fin * 3);

    Draw.color();
    Fill.circle(e.x, e.y, fin * 2);
  }),

  lightningCharge: new Effect(38, (e) => {
    Draw.color(Pal.lancerLaser);

    randLenVectorsAngle(e.id, 2, 1 + 20 * e.fout(), e.rotation, 120, (x, y) => {
      Drawf.tri(e.x + x, e.y + y, e.fslope() * 3 + 1, e.fslope() * 3 + 1, Mathf.angleDeg(x, y));
    });
  }),

  sparkShoot: new Effect(12, (e) => {
    Draw.colorLerp(Color.white, e.color, e.fin());
    Lines.stroke(e.fout() * 1.2 + 0.6);

    randLenVectorsAngle(e.id, 7, 25 * e.finpow(), e.rotation, 3, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 5 + 0.5);
    });
  }),

  lightningShoot: new Effect(12, (e) => {
    Draw.colorLerp(Color.white, Pal.lancerLaser, e.fin());
    Lines.stroke(e.fout() * 1.2 + 0.5);

    randLenVectorsAngle(e.id, 7, 25 * e.finpow(), e.rotation, 50, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fin() * 5 + 2);
    });
  }),

  thoriumShoot: new Effect(12, (e) => {
    Draw.colorLerp(Color.white, Pal.thoriumPink, e.fin());
    Lines.stroke(e.fout() * 1.2 + 0.5);

    randLenVectorsAngle(e.id, 7, 25 * e.finpow(), e.rotation, 50, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fin() * 5 + 2);
    });
  }),

  reactorsmoke: new Effect(17, (e) => {
    randLenVectors(e.id, 4, e.fin() * 8, (x, y) => {
      const size = 1 + e.fout() * 5;
      Draw.colorLerp(Color.lightGray, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, size / 2);
    });
  }),

  redgeneratespark: new Effect(90, (e) => {
    Draw.color(Pal.redSpark);
    Draw.alpha(e.fslope());

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 2; i++) {
      vtrns(fxV, fxRand.random(360), fxRand.random(e.finpow() * 9));
      Fill.circle(e.x + fxV.x, e.y + fxV.y, fxRand.random(1.4, 2.4));
    }
  }).setLayer(Layer.bullet - 1),

  turbinegenerate: new Effect(100, (e) => {
    Draw.color(Pal.vent);
    Draw.alpha(e.fslope() * 0.8);

    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 3; i++) {
      vtrns(fxV, fxRand.random(360), fxRand.random(e.finpow() * 14));
      Fill.circle(e.x + fxV.x, e.y + fxV.y, fxRand.random(1.4, 3.4));
    }
  }).setLayer(Layer.bullet - 1),

  generatespark: new Effect(18, (e) => {
    randLenVectors(e.id, 5, e.fin() * 8, (x, y) => {
      Draw.colorLerp(Pal.orangeSpark, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, e.fout() * 4 / 2);
    });
  }),

  fuelburn: new Effect(23, (e) => {
    randLenVectors(e.id, 5, e.fin() * 9, (x, y) => {
      Draw.colorLerp(Color.lightGray, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, e.fout() * 2);
    });
  }),

  incinerateSlag: new Effect(34, (e) => {
    randLenVectors(e.id, 4, e.finpow() * 5, (x, y) => {
      Draw.colorLerp(Pal.slagOrange, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, e.fout() * 1.7);
    });
  }),

  coreBurn: new Effect(23, (e) => {
    randLenVectors(e.id, 5, e.fin() * 9, (x, y) => {
      const len = e.fout() * 4;
      Draw.colorLerp(Pal.accent, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, len / 2);
    });
  }),

  plasticburn: new Effect(40, (e) => {
    randLenVectors(e.id, 5, 3 + e.fin() * 5, (x, y) => {
      Draw.colorLerp(Pal.plasticBurn, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, e.fout());
    });
  }),

  conveyorPoof: new Effect(35, (e) => {
    Draw.colorLerp(Pal.plasticBurn, Color.gray, e.fin());

    randLenVectors(e.id, 4, 3 + e.fin() * 4, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() * 1.11);
    });
  }),

  pulverize: new Effect(40, (e) => {
    randLenVectors(e.id, 5, 3 + e.fin() * 8, (x, y) => {
      Draw.color(Pal.stoneGray);
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2 + 0.5, 45);
    });
  }),

  pulverizeRed: new Effect(40, (e) => {
    randLenVectors(e.id, 5, 3 + e.fin() * 8, (x, y) => {
      Draw.colorLerp(Pal.redDust, Pal.stoneGray, e.fin());
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2 + 0.5, 45);
    });
  }),

  pulverizeSmall: new Effect(30, (e) => {
    randLenVectors(e.id, 3, e.fin() * 5, (x, y) => {
      Draw.color(Pal.stoneGray);
      Fill.squareRot(e.x + x, e.y + y, e.fout() + 0.5, 45);
    });
  }),

  pulverizeMedium: new Effect(30, (e) => {
    randLenVectors(e.id, 5, 3 + e.fin() * 8, (x, y) => {
      Draw.color(Pal.stoneGray);
      Fill.squareRot(e.x + x, e.y + y, e.fout() + 0.5, 45);
    });
  }),

  // Java v160.8 Fx.java L2521-2526: unit mining particles — fired per mined
  // item by MinerComp (v160.8 MinerComp.java L92, Fx.unitMine.at(tile, 0,
  // item.color); the unit.ts call site is R1's — see W20R-R7 handover).
  unitMine: new Effect(30, (e) => {
    Draw.colorLerp(e.color, Pal.stoneGray, e.finpowdown());
    randLenVectors(e.id, 4, e.fin() * 6, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 1.3 + 0.4, 45);
    });
  }),

  producesmoke: new Effect(12, (e) => {
    randLenVectors(e.id, 8, 4 + e.fin() * 18, (x, y) => {
      Draw.colorLerp(Color.white, Pal.accent, e.fin());
      Fill.squareRot(e.x + x, e.y + y, 1 + e.fout() * 3, 45);
    });
  }),

  artilleryTrailSmoke: new Effect(50, (e) => {
    Draw.color(e.color);
    fxRand.setSeed(seedOf(e.id));
    for (let i = 0; i < 13; i++) {
      const fin = e.fin() / fxRand.random(0.5, 1);
      const fout = 1 - fin;
      const angle = fxRand.random(360);
      const len = fxRand.random(0.5, 1);

      if (fin <= 1) {
        vtrns(Tmp.v1, angle, fin * 24 * len);

        Draw.alpha((0.5 - Math.abs(fin - 0.5)) * 2);
        Fill.circle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, 0.5 + fout * 4);
      }
    }
  }),

  smokeCloud: new Effect(70, (e) => {
    randLenVectorsFin(e.id, e.fin(), 30, 30, (x, y, fin, fout) => {
      Draw.color(Color.gray);
      Draw.alpha((0.5 - Math.abs(fin - 0.5)) * 2);
      Fill.circle(e.x + x, e.y + y, 0.5 + fout * 4);
    });
  }),

  smeltsmoke: new Effect(15, (e) => {
    randLenVectors(e.id, 6, 4 + e.fin() * 5, (x, y) => {
      Draw.colorLerp(Color.white, e.color, e.fin());
      Fill.squareRot(e.x + x, e.y + y, 0.5 + e.fout() * 2, 45);
    });
  }),

  coalSmeltsmoke: new Effect(40, (e) => {
    randLenVectorsFin(e.id, 0.2 + e.fin(), 4, 6.3, (x, y, _fin, out) => {
      Draw.colorLerp(Color.darkGray, Pal.coalBlack, e.finpowdown());
      Fill.circle(e.x + x, e.y + y, out * 2 + 0.35);
    });
  }),

  formsmoke: new Effect(40, (e) => {
    randLenVectors(e.id, 6, 5 + e.fin() * 8, (x, y) => {
      Draw.colorLerp(Pal.plasticSmoke, Color.lightGray, e.fin());
      Fill.squareRot(e.x + x, e.y + y, 0.2 + e.fout() * 2, 45);
    });
  }),

  blastsmoke: new Effect(26, (e) => {
    randLenVectors(e.id, 12, 1 + e.fin() * 23, (x, y) => {
      const size = 2 + e.fout() * 6;
      Draw.colorLerp(Color.lightGray, Color.darkGray, e.fin());
      Fill.circle(e.x + x, e.y + y, size / 2);
    });
  }),

  lava: new Effect(18, (e) => {
    randLenVectors(e.id, 3, 1 + e.fin() * 10, (x, y) => {
      const size = e.fslope() * 4;
      Draw.colorLerp(Color.orange, Color.gray, e.fin());
      Fill.circle(e.x + x, e.y + y, size / 2);
    });
  }),

  dooropen: new Effect(10, (e) => {
    Lines.stroke(e.fout() * 1.6);
    Lines.square(e.x, e.y, e.rotation * tilesize / 2 + e.fin() * 2);
  }),

  doorclose: new Effect(10, (e) => {
    Lines.stroke(e.fout() * 1.6);
    Lines.square(e.x, e.y, e.rotation * tilesize / 2 + e.fout() * 2);
  }),

  dooropenlarge: new Effect(10, (e) => {
    Lines.stroke(e.fout() * 1.6);
    Lines.square(e.x, e.y, tilesize + e.fin() * 2);
  }),

  doorcloselarge: new Effect(10, (e) => {
    Lines.stroke(e.fout() * 1.6);
    Lines.square(e.x, e.y, tilesize + e.fout() * 2);
  }),

  generate: new Effect(11, (e) => {
    Draw.colorLerp(Color.orange, Color.yellow, e.fin());
    Lines.stroke(1);
    Lines.spikes(e.x, e.y, e.fin() * 5, 2, 8);
  }),

  mineWallSmall: new Effect(50, (e) => {
    Draw.colorLerp(e.color, Color.darkGray, e.fin());
    randLenVectors(e.id, 2, e.fin() * 6, (x, y) => {
      Fill.circle(e.x + x, e.y + y, e.fout() + 0.5);
    });
  }),

  mineSmall: new Effect(30, (e) => {
    Draw.colorLerp(e.color, Color.lightGray, e.fin());
    randLenVectors(e.id, 3, e.fin() * 5, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() + 0.5, 45);
    });
  }),

  mine: new Effect(20, (e) => {
    Draw.colorLerp(e.color, Color.lightGray, e.fin());
    randLenVectors(e.id, 6, 3 + e.fin() * 6, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2, 45);
    });
  }),

  mineBig: new Effect(30, (e) => {
    Draw.colorLerp(e.color, Color.lightGray, e.fin());
    randLenVectors(e.id, 6, 4 + e.fin() * 8, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2 + 0.2, 45);
    });
  }),

  mineHuge: new Effect(40, (e) => {
    Draw.colorLerp(e.color, Color.lightGray, e.fin());
    randLenVectors(e.id, 8, 5 + e.fin() * 10, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2 + 0.5, 45);
    });
  }),

  mineImpact: new Effect(90, (e) => {
    Draw.colorLerp(e.color, Color.lightGray, e.fin());
    randLenVectors(e.id, 12, 5 + e.finpow() * 22, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2.5 + 0.5, 45);
    });
  }),

  mineImpactWave: new Effect(50, (e) => {
    Draw.color(e.color);

    Lines.stroke(e.fout() * 1.5);

    randLenVectors(e.id, 12, 4 + e.finpow() * e.rotation, (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fout() * 5 + 1);
    });

    e.scaled(30, (b) => {
      Lines.stroke(5 * b.fout());
      Lines.circle(e.x, e.y, b.finpow() * 28);
    });
  }),

  payloadReceive: new Effect(30, (e) => {
    Draw.colorLerp(Color.white, Pal.accent, e.fin());
    randLenVectors(e.id, 12, 7 + e.fin() * 13, (x, y) => {
      Fill.squareRot(e.x + x, e.y + y, e.fout() * 2.1 + 0.5, 45);
    });
  }),

  teleportActivate: new Effect(50, (e) => {
    Draw.color(e.color);

    e.scaled(8, (e2) => {
      Lines.stroke(e2.fout() * 4);
      Lines.circle(e2.x, e2.y, 4 + e2.fin() * 27);
    });

    Lines.stroke(e.fout() * 2);

    randLenVectors(e.id, 30, 4 + 40 * e.fin(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fin() * 4 + 1);
    });
  }),

  teleport: new Effect(60, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fin() * 2);
    Lines.circle(e.x, e.y, 7 + e.fout() * 8);

    randLenVectors(e.id, 20, 6 + 20 * e.fout(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fin() * 4 + 1);
    });
  }),

  teleportOut: new Effect(20, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 7 + e.fin() * 8);

    randLenVectors(e.id, 20, 4 + 20 * e.fin(), (x, y) => {
      Lines.lineAngle(e.x + x, e.y + y, Mathf.angleDeg(x, y), e.fslope() * 4 + 1);
    });
  }),

  ripple: new Effect(30, (e) => {
    e.lifetime = 30 * e.rotation;

    Draw.color(Tmp.c1.setc(e.color).mulFloat(1.5));
    Lines.stroke(e.fout() * 1.4);
    Lines.circle(e.x, e.y, (2 + e.fin() * 4) * e.rotation);
  }).setLayer(Layer.debris),

  bubble: new Effect(20, (e) => {
    Draw.color(Tmp.c1.setc(e.color).aof(Mathf.clamp(e.color.value() + 0.1, 0, 1)));
    Lines.stroke(e.fout() + 0.2);
    randLenVectors(e.id, 2, e.rotation * 0.9, (x, y) => {
      Lines.circle(e.x + x, e.y + y, 1 + e.fin() * 3);
    });
  }),

  launchAccelerator: new Effect(22, (e) => {
    Draw.color(Pal.accent);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * 160);
  }),

  launch: new Effect(28, (e) => {
    Draw.color(Pal.command);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, 4 + e.finpow() * 120);
  }),

  launchPod: new Effect(50, (e) => {
    Draw.color(Pal.engine);

    e.scaled(25, (f) => {
      Lines.stroke(f.fout() * 2);
      Lines.circle(e.x, e.y, 4 + f.finpow() * 30);
    });

    Lines.stroke(e.fout() * 2);

    randLenVectors(e.id, 24, e.finpow() * 50, (x, y) => {
      const ang = Mathf.angleDeg(x, y);
      Lines.lineAngle(e.x + x, e.y + y, ang, e.fout() * 4 + 1);
    });
  }),

  healWaveMend: new Effect(40, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout() * 2);
    Lines.circle(e.x, e.y, e.finpow() * e.rotation);
  }),

  overdriveWave: new Effect(50, (e) => {
    Draw.color(e.color);
    Lines.stroke(e.fout());
    Lines.circle(e.x, e.y, e.finpow() * e.rotation);
  }),

  healBlock: new Effect(20, (e) => {
    Draw.color(Pal.heal);
    Lines.stroke(2 * e.fout() + 0.5);
    Lines.square(e.x, e.y, 1 + (e.fin() * e.rotation * tilesize / 2 - 1));
  }),

  healBlockFull: new Effect(20, (e) => {
    const block = e.data;
    if (block == null) return;

    Draw.mixcol(e.color, 1);
    Draw.alpha(e.fout());
    Draw.rect(blockIcon(block), e.x, e.y);
  }),

  rotateBlock: new Effect(30, (e) => {
    Draw.color(Pal.accent);
    Draw.alpha(e.fout() * 1);
    Fill.square(e.x, e.y, e.rotation * tilesize / 2);
  }),

  lightBlock: new Effect(60, (e) => {
    Draw.color(e.color);
    Draw.alpha(e.fout() * 1);
    Fill.square(e.x, e.y, e.rotation * tilesize / 2);
  }),

  overdriveBlockFull: new Effect(60, (e) => {
    Draw.color(e.color);
    Draw.alpha(e.fslope() * 0.4);
    Fill.square(e.x, e.y, e.rotation * tilesize);
  }),

  shieldBreak: new Effect(40, (e) => {
    Draw.color(e.color);
    Lines.stroke(3 * e.fout());
    // Java v160.8 Fx.java L2818-2822: data may be the ForceProjector BLOCK
    // (sides + shieldRotation — new in v160.8) or a ForceFieldAbility
    // (sides + rotation); duck-typed (no class import — content cycle).
    // Fallback 6 sides / 6 rotation offset is Java verbatim (incl. its 6).
    const d = e.data as { sides?: number; shieldRotation?: number; rotation?: number } | null | undefined;
    const sides = typeof d?.sides === 'number' ? d.sides : 6;
    const polyRot = typeof d?.shieldRotation === 'number' ? d.shieldRotation
      : typeof d?.rotation === 'number' ? d.rotation : 6;
    Lines.poly(e.x, e.y, sides, e.rotation + e.fin(), polyRot);
  }).setFollowParent(true),

  // Java: Fx.java L2818-2836 arcShieldBreak (data: Unit; abilities hold a
  // ShieldArcAbility — structural duck-type, no class import: cycle)
  arcShieldBreak: new Effect(40, (e) => {
    Lines.stroke(3 * e.fout(), e.color);
    const u = e.data;
    if (u != null && Array.isArray(u.abilities) && typeof u.rotation === 'number') {
      // Structs.find(u.abilities, a -> a instanceof ShieldArcAbility)
      const ab = u.abilities.find((a: any) =>
        a != null && typeof a === 'object' &&
        typeof a.angle === 'number' && typeof a.width === 'number' &&
        typeof a.radius === 'number' && typeof a.x === 'number' && typeof a.y === 'number');
      if (ab != null) {
        const angleOffset = typeof ab.angleOffset === 'number' ? ab.angleOffset : 0;
        Tmp.v1.set(ab.x, ab.y).rotate(u.rotation - 90).addv(u as never);
        const pos = Tmp.v1;
        Lines.arc(pos.x, pos.y, ab.radius + ab.width / 2, ab.angle / 360, u.rotation + angleOffset - ab.angle / 2);
        Lines.arc(pos.x, pos.y, ab.radius - ab.width / 2, ab.angle / 360, u.rotation + angleOffset - ab.angle / 2);
        for (const i of SIGNS) {
          const
            px = pos.x + trnsx(u.rotation + angleOffset - (ab.angle / 2) * i, ab.radius + ab.width / 2),
            py = pos.y + trnsy(u.rotation + angleOffset - (ab.angle / 2) * i, ab.radius + ab.width / 2),
            px1 = pos.x + trnsx(u.rotation + angleOffset - (ab.angle / 2) * i, ab.radius - ab.width / 2),
            py1 = pos.y + trnsy(u.rotation + angleOffset - (ab.angle / 2) * i, ab.radius - ab.width / 2);
          Lines.line(px, py, px1, py1);
        }
      }
    }
  }).setFollowParent(true),

  coreLandDust: new Effect(100, (e) => {
    Draw.color(e.color, e.fout(0.1));
    fxRand.setSeed(seedOf(e.id));
    vtrns(Tmp.v1, e.rotation, e.finpow() * 90 * fxRand.random(0.2, 1));
    Fill.circle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, 8 * fxRand.random(0.6, 1) * e.fout(0.2));
  }).setLayer(Layer.groundUnit + 1),

  podLandDust: new Effect(70, (e) => {
    Draw.color(e.color, e.fout(0.1));
    fxRand.setSeed(seedOf(e.id));
    vtrns(Tmp.v1, e.rotation, e.finpow() * 35 * fxRand.random(0.2, 1));
    Fill.circle(e.x + Tmp.v1.x, e.y + Tmp.v1.y, 5 * fxRand.random(0.6, 1) * e.fout(0.2));
  }).setLayer(Layer.groundUnit + 1),

  unitShieldBreak: new Effect(35, (e) => {
    const unit = e.data;
    if (unit == null) return;

    const radius = hitSizeOf(unit) * 1.3;

    e.scaled(16, (c) => {
      Draw.color(e.color, 0.9);
      Lines.stroke(c.fout() * 2 + 0.1);

      randLenVectors(e.id, Math.trunc(radius * 1.2), radius / 2 + c.finpow() * radius * 1.25, (x, y) => {
        Lines.lineAngle(c.x + x, c.y + y, Mathf.angleDeg(x, y), c.fout() * 5 + 1);
      });
    });

    Draw.color(e.color, e.fout() * 0.9);
    Lines.stroke(e.fout());
    Lines.circle(e.x, e.y, radius);
  }),

  chainLightning: new Effect(20, 300, (e) => {
    const p = e.data;
    if (p == null) return;
    const tx = posX(p), ty = posY(p);
    const dst = Mathf.dst(e.x, e.y, tx, ty);
    Tmp.v1.set(tx - e.x, ty - e.y).nor();

    const normx = Tmp.v1.x, normy = Tmp.v1.y;
    const range = 6;
    const links = Mathf.ceil(dst / range);
    const spacing = dst / links;

    Lines.stroke(2.5 * e.fout());
    Draw.colorLerp(Color.white, e.color, e.fin());

    Lines.beginLine();

    Lines.linePoint(e.x, e.y);

    fxRand.setSeed(seedOf(e.id));

    for (let i = 0; i < links; i++) {
      let nx: number, ny: number;
      if (i === links - 1) {
        nx = tx;
        ny = ty;
      } else {
        const len = (i + 1) * spacing;
        vtrns(Tmp.v1, fxRand.random(360), range / 2);
        nx = e.x + normx * len + Tmp.v1.x;
        ny = e.y + normy * len + Tmp.v1.y;
      }

      Lines.linePoint(nx, ny);
    }

    Lines.endLine();
  }).setFollowParent(false).setRotWithParent(false),

  chainEmp: new Effect(30, 300, (e) => {
    const p = e.data;
    if (p == null) return;
    const tx = posX(p), ty = posY(p);
    const dst = Mathf.dst(e.x, e.y, tx, ty);
    Tmp.v1.set(tx - e.x, ty - e.y).nor();

    const normx = Tmp.v1.x, normy = Tmp.v1.y;
    const range = 6;
    const links = Mathf.ceil(dst / range);
    const spacing = dst / links;

    Lines.stroke(4 * e.fout());
    Draw.colorLerp(Color.white, e.color, e.fin());

    Lines.beginLine();

    Lines.linePoint(e.x, e.y);

    fxRand.setSeed(seedOf(e.id));

    for (let i = 0; i < links; i++) {
      let nx: number, ny: number;
      if (i === links - 1) {
        nx = tx;
        ny = ty;
      } else {
        const len = (i + 1) * spacing;
        vtrns(Tmp.v1, fxRand.random(360), range / 2);
        nx = e.x + normx * len + Tmp.v1.x;
        ny = e.y + normy * len + Tmp.v1.y;
      }

      Lines.linePoint(nx, ny);
    }

    Lines.endLine();
  }).setFollowParent(false).setRotWithParent(false),

  // Java: Fx.java L2945-2958 legDestroy (data: LegDestroyData {a, b, region}).
  // Legs are not simulated yet, so nothing passes that data — the guard makes
  // it a no-op until the leg system exists (body is 1:1 from this point on).
  legDestroy: new Effect(90, 100, (e) => {
    const data = e.data;
    if (data == null || data.a == null || data.b == null || data.region == null) return;
    fxRand.setSeed(seedOf(e.id));

    e.lifetime = fxRand.random(70, 130);

    const reg = typeof data.region === 'string' ? Core.atlas?.opt(data.region) : data.region;
    if (reg == null) return;
    const regW = reg.width ?? 8;
    const regH = reg.height ?? 8;

    vtrns(Tmp.v1, fxRand.random(360), fxRand.random(regW / 8) * e.finpow());
    const ox = Tmp.v1.x, oy = Tmp.v1.y;

    Draw.alpha(e.foutpowdown());

    Lines.stroke(regH * Draw.scl);
    Lines.lineRegion(reg, data.a.x + ox, data.a.y + oy, data.b.x + ox, data.b.y + oy, false);
  }).setLayer(Layer.groundUnit + 5),

  debugLine: new Effect(90, 1000000000000, (e) => {
    const vec = e.data;
    if (!Array.isArray(vec)) return;

    Draw.color(e.color);
    Lines.stroke(2);

    if (vec.length === 2) {
      Lines.line(vec[0].x, vec[0].y, vec[1].x, vec[1].y);
    } else {
      Lines.beginLine();
      for (const v of vec) Lines.linePoint(v.x, v.y);
      Lines.endLine();
    }

    Draw.reset();
  }),

  debugRect: new Effect(90, 1000000000000, (e) => {
    const rect = e.data;
    if (rect == null || typeof rect.width !== 'number') return;

    Draw.color(e.color);
    Lines.stroke(2);

    Lines.rect(rect.x, rect.y, rect.width, rect.height);

    Draw.reset();
  }),
};

/** Java Fx.static initialization size (effects registered in this module). */
export const fxCount = Object.keys(Fx).length;

/** Java Effect.none == Fx.none. */
Effect.none = Fx.none;

// ===========================================================================
// bridge wiring — block behaviors run effects by NAME (behavior-bridge)
// ===========================================================================
//
// W19-D1 EMERGENCY BOOT FIX (effects.ts is C1-owned — cross-ownership edit
// documented in agent-ctx/W19-D1.md; C1 finished at 17:21 and boot has been
// dead for every later browser session, blocking the whole wave's
// verification): this registration MUST NOT run at module-eval time.
// Since content/statuses.ts statically imports behavior-bridge (C1 step-4
// patch), the content chunk can enter the cycle
//   statuses → behavior-bridge → building → world → generators → waves →
//   effects (this module)
// while behavior-bridge.ts is still mid-evaluation — its `let effectRunner`
// (behavior-bridge.ts L315) is in the TDZ then, and the assignment inside
// registerEffectRunner throws "Cannot access 'effectRunner' before
// initialization" ([boot] failed — observed 18:0x, rc_game_mindustry_content
// chunk). Deferring one microtask lands the registration after the whole
// module graph has evaluated; runEffect's default is a no-op until then, and
// nothing calls runEffect during boot (block behaviors only tick in-game), so
// the wiring is live before first use either way.
queueMicrotask(() => {
  registerEffectRunner((name, x, y, rotation, color) => {
    const fx = (Fx as Record<string, unknown>)[name];
    if (fx instanceof Effect) {
      const c = color !== undefined ? new Color().rgba8888(color >>> 0) : undefined;
      fx.at(x, y, rotation ?? 0, c as any);
    }
  });
});

// ===========================================================================
// local helpers used above
// ===========================================================================

/** Vec2.interpolate (used by unitSpirit/itemTransfer): lerp with interp. */
function lerpVec(v: Vec2, to: Vec2, t: number, interp: InterpFn): void {
  v.x = Mathf.lerp(v.x, to.x, interp(t));
  v.y = Mathf.lerp(v.y, to.y, interp(t));
}

/** Java: arc/math/Mathf.java L599-605 curve(f, offset) — LINEAR ramp (not smoothstep). */
function curve(f: number, offset: number): number {
  if (f < offset) return 0;
  return (f - offset) / (1 - offset);
}

/** Java Renderer.animateShields flag (default true; renderer wave can change). */
export const FxFlags = {
  animateShields: true,
};

// Wire building.ts's rubble-decal hook (leaf world/building-hooks.ts — see its
// header for the module-eval cycle rationale). Java: Effect.rubble
// (mindustry/entities/Effect.java L268-272) — building destroy leaves rubble.
// Safe at module eval: this module never imports world/building.ts.
BuildingFxHooks.rubble = (x, y, size) => {
  Effect.rubble(x, y, size);
};

// Wire building.ts's destroy-sound hooks (leaf world/building-hooks.ts).
// Java: BuildingComp.onDestroyed L1525-1543 — playDestroySound() + the
// conditional content sounds (raw, unscaled values):
//   explosiveness > 40 → blockExplodeExplosive[Alt] (50/50, RandomSound),
//   else flammability > 5 → blockExplodeFlammable;
//   power > 30000 → blockExplodeElectricBig, else power > 2000 → blockExplodeElectric.
// (The dynamicExplosion half of onDestroyed is wired in entities/fires.ts —
// this module must NOT statically import ./damage, that edge reorders the
// module graph and TDZ-crashes boot; fires.ts already imports damage.ts.)
BuildingFxHooks.destroySounds = (block, x, y, flammability, explosiveness, power) => {
  BuildingFxHooks.playDestroySound(block, x, y);

  if (explosiveness > 40) {
    playSound(Math.random() < 0.5 ? 'blockExplodeExplosive' : 'blockExplodeExplosiveAlt',
      x, y, block.destroySoundVolume, Mathf.random(block.destroyPitchMin, block.destroyPitchMax));
  } else if (flammability > 5) {
    playSound('blockExplodeFlammable',
      x, y, block.destroySoundVolume, Mathf.random(block.destroyPitchMin, block.destroyPitchMax));
  }

  if (power > 30000) {
    playSound('blockExplodeElectricBig',
      x, y, block.destroySoundVolume, Mathf.random(block.destroyPitchMin, block.destroyPitchMax));
  } else if (power > 2000) {
    playSound('blockExplodeElectric',
      x, y, block.destroySoundVolume, Mathf.random(block.destroyPitchMin, block.destroyPitchMax));
  }
};

// Java: BuildingComp.playDestroySound (L1543) — block.destroySound.at(tile,
// random(destroyPitchMin, destroyPitchMax), destroySoundVolume). Block.init
// (world/block.ts L1394-1395) resolves the size defaults blockExplode3 / 2 / 1
// (Block.java L1347-1353) and WallBlock.init the 2x2 blockExplodeWall override
// (Wall.java L73-74); the 1/2-size defaults are arc RandomSounds with the Alt
// variant (RandomSound.java — random pick per play).
BuildingFxHooks.playDestroySound = (block, x, y) => {
  let snd = block.destroySound;
  if (snd === 'blockExplode1' || snd === 'blockExplode2') {
    if (Math.random() < 0.5) snd += 'Alt';
  }
  playSound(snd, x, y, block.destroySoundVolume, Mathf.random(block.destroyPitchMin, block.destroyPitchMax));
};
