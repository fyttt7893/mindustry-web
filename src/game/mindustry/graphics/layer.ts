/**
 * layer.ts — port of mindustry.graphics.Layer + the z-sorted draw queue that
 * replaces Java's `Draw.sort(true)` + SpriteBatch sort mode, plus the renderer's
 * copies of the arc `Mathf.randomSeed` family (EXACT arc.math.Rand port).
 *
 * Java reference (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/graphics/Layer.java
 *   arc/arc-core/src/arc/math/Rand.java        (xorshift128+ — see below)
 *   arc/arc-core/src/arc/math/Mathf.java       (randomSeed overloads)
 *
 * Our SpriteBatch port (arc/graphics/batch.ts) has NO sort mode — `Draw.z()` /
 * `Batch.z()` are tracked no-ops, exactly like arc's base Batch. Java Mindustry
 * enables sorting in Renderer.draw() (`Draw.sort(true)`), so every `Draw.draw(z,
 * runnable)` / `Draw.z(z)` call is effectively deferred and executed in layer
 * order. This module reproduces that for the passes the renderer wave owns:
 *
 *   drawZ(Layer.blockBuilding, () => { ... })   // queue at a layer
 *   flushZ()                                    // stable-sort by z, run, clear
 *
 * Stable sort keeps insertion order between equal z values (Java's SpriteBatch
 * sort is a stable insertion sort for the same key).
 *
 * NOTE for other waves: units/bullets/effects are NOT routed through this queue
 * — the renderer orders those passes explicitly (ground units < bullets <
 * effects < flying units, per Layer values). Use drawZ only for inter-block
 * layering (construction stages, turret heat, additive overlays).
 *
 * ─── randomSeed family (R-E fix) ─────────────────────────────────────────────
 * The arc Rand is xorshift128+ (NOT java.util.Random — the shared
 * arc/util/math.ts Rand is the LCG used by save IO). Java picks floor/block
 * SPRITE VARIANTS with `Mathf.randomSeed(pos, 0, max-1)` — the INT overload,
 * which is INCLUSIVE and discards one nextInt() when max is a power of two:
 *
 *   static int randomSeed(long seed, int min, int max){
 *       seedr.setSeed(seed);
 *       if(isPowerOfTwo(max)) seedr.nextInt();
 *       return seedr.nextInt(max - min + 1) + min;
 *   }
 *
 * The previous port here used the float overload → `randomSeedIndex(pos, 2)`
 * could never return 2, so 3-variant floors (stone/darksand/crater-stone/...)
 * rendered with 2 of 3 sprites — one root cause of the "uniform floor" bug.
 * The helpers below are now bit-exact with arc (BigInt 64-bit semantics).
 */

/** mindustry.graphics.Layer — 1:1 constant values (ORDER CRITICAL). */
export const Layer = {
  /** min layer */
  min: -11,

  /** background, which may be planets or an image or nothing at all */
  background: -10,

  /** floor tiles */
  floor: 0,

  /** scorch marks on the floor */
  scorch: 10,

  /** things such as spent casings or rubble */
  debris: 20,

  /** stuff under blocks, like connections of conveyors/conduits */
  blockUnder: 29.5,

  /** base block layer - most blocks go here */
  block: 30,

  /** layer for cracks over blocks, batched to prevent excessive texture swaps */
  blockCracks: 30 + 0.1,

  /** some blocks need to draw stuff after cracks */
  blockAfterCracks: 30 + 0.2,

  /** informal layer used for additive blending overlay, grouped together to reduce draw calls */
  blockAdditive: 31,

  /** props such as boulders */
  blockProp: 32,

  /** things drawn over blocks (intermediate layer) */
  blockOver: 35,

  /** blocks currently in progress *shaders used* */
  blockBuilding: 40,

  /** turrets */
  turret: 50,

  /** special layer for turret additive blending heat stuff */
  turretHeat: 50.1,

  /** ground units */
  groundUnit: 60,

  /** power lines */
  power: 70,

  /** certain multi-legged units */
  legUnit: 75,

  /** darkness over block clusters */
  darkness: 80,

  /** building plans */
  plans: 85,

  /** flying units (low altitude) */
  flyingUnitLow: 90,

  /** bullets *bloom begin* */
  bullet: 100,

  /** effects *bloom end* */
  effect: 110,

  /** flying units */
  flyingUnit: 115,

  /** overlaid UI, like block config guides */
  overlayUI: 120,

  /** build beam effects */
  buildBeam: 122,

  /** shield effects */
  shields: 125,

  /** weather effects, e.g. rain and snow */
  weather: 130,

  /** light rendering *shaders used* */
  light: 140,

  /** names of players in the game */
  playerName: 150,

  /** fog of war effect, if applicable */
  fogOfWar: 155,

  /** space effects, currently only the land and launch effects */
  space: 160,

  /** the end of all layers */
  end: 200,

  /** things after pixelation - used for text */
  endPixeled: 210,

  /** max layer */
  max: 220,
} as const;

export type LayerName = keyof typeof Layer;

/**
 * mindustry.graphics.BuildingCacheLayer (BuildingCacheLayer.java L3-22) —
 * the replay z of drawCached buildings' SpriteCaches:
 *   under  = Layer.block - 0.5 = 29.5  (conduits, ducts — Conduit.java L57,
 *                                       Duct.java L54-55)
 *   normal = Layer.block        = 30   (junctions, duct-routers — Block.java
 *                                       L239 default)
 * Java BlockRenderer.drawBlocks (BlockRenderer.java L674-706) replays each
 * cache layer via `Draw.draw(BuildingCacheLayer.layers[layer], ...)` in the
 * single z-sorted batch, so `under` content always sorts below every z=30
 * block sprite. W21-A1: the port's under pre-pass (blockrenderer.
 * queueBuildingUnderPass) queues drawCached() at this z.
 */
export const BuildingCacheLayer = {
  under: Layer.block - 0.5,
  normal: Layer.block,
} as const;

// ---------------------------------------------------------------------------
// z-sorted draw queue (Draw.sort replacement — see module header)
// ---------------------------------------------------------------------------

interface ZEntry {
  z: number;
  seq: number;
  fn: () => void;
}

const zEntries: ZEntry[] = [];
let zSeq = 0;

/**
 * Queue a runnable at a layer (Java `Draw.draw(z, runnable)` with sort enabled).
 * Runnables execute at the next `flushZ()` in ascending z order.
 */
export function drawZ(z: number, fn: () => void): void {
  zEntries.push({ z, seq: zSeq++, fn });
}

/** Stable-sort queued runnables by layer and execute them (Java sort flush). */
export function flushZ(): void {
  if (zEntries.length === 0) return;
  zEntries.sort((a, b) => a.z - b.z || a.seq - b.seq);
  // iterate by index: runnables may queue more draws (executed next flush, like Java)
  for (let i = 0; i < zEntries.length; i++) {
    try {
      zEntries[i].fn();
    } catch (e) {
      // W15-P2 (W15-F1 Remaining #1): a throwing queued draw must not wedge
      // the queue — the clear below stays unconditional either way.
      console.error('flushZ', e);
    }
  }
  zEntries.length = 0;
}

/**
 * Run (and remove) queued runnables with z < upTo, ordered by (z, insertion),
 * keeping the rest queued for a later flushZ/flushZUpTo — the layer.ts
 * analogue of blockrenderer's flushStaticZ boundary flush (W10-F8c's
 * "boundary flushes" TODO; W14-FOG2 G3 uses it at Layer.fogOfWar so the
 * queued build beams (122)/shields (125)/weather (130) draw UNDER the fog and
 * the launch sprite (160) stays above it).
 */
export function flushZUpTo(upTo: number): void {
  if (zEntries.length === 0) return;
  zEntries.sort((a, b) => a.z - b.z || a.seq - b.seq);
  let run = 0;
  // iterate by index: runnables may queue more draws (executed next flush, like Java)
  while (run < zEntries.length && zEntries[run]!.z < upTo) {
    try {
      zEntries[run]!.fn();
    } catch (e) {
      // W15-P2 (W15-F1 Remaining #1): log + continue so the splice below
      // still removes the entry (a throw would re-run it every frame).
      console.error('flushZ', e);
    }
    run++;
  }
  if (run === 0) return;
  zEntries.splice(0, run);
}

/** Drop all queued runnables without running them (world unload). */
export function clearZ(): void {
  zEntries.length = 0;
}

/** Number of currently queued runnables (diagnostics/tests). */
export function queuedZ(): number {
  return zEntries.length;
}

// ---------------------------------------------------------------------------
// arc.math.Rand — exact xorshift128+ port (BigInt for true 64-bit semantics).
// Used ONLY by the seeded helpers below (world-gen / save IO use their own).
// ---------------------------------------------------------------------------

const U64 = (1n << 64n) - 1n;

/** Java long -> JS number for small results. */
function longToNumber(v: bigint): number {
  return Number(v);
}

/** arc Rand.murmurHash3 (64-bit finalizer, signed long arithmetic). */
function murmurHash3(x: bigint): bigint {
  let h = BigInt.asIntN(64, x);
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xff51afd7ed558ccdn));
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h * 0xc4ceb9fe1a85ec53n));
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  return h;
}

/** arc.math.Rand (xorshift128+). */
class ArcRand {
  private seed0 = 0n;
  private seed1 = 0n;

  /** Rand.setSeed(long) — murmur-hashed initial state. */
  setSeed(seed: bigint): void {
    const s = seed === 0n ? 0x8000000000000000n : seed; // Long.MIN_VALUE
    const s0 = murmurHash3(s);
    this.seed0 = s0;
    this.seed1 = murmurHash3(s0);
  }

  setState(seed0: bigint, seed1: bigint): void {
    this.seed0 = seed0;
    this.seed1 = seed1;
  }

  /** Rand.nextLong — xorshift128+ step; result is a SIGNED 64-bit long. */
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
    return longToNumber(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }
}

const seedRand = new ArcRand();

/** Java long cast of a JS number seed (Point2.pack results sign-extend). */
function seedOf(n: number): bigint {
  return BigInt(Math.trunc(n) | 0);
}

/** Mathf.isPowerOfTwo(int). */
function isPowerOfTwo(value: number): boolean {
  return value !== 0 && (value & (value - 1)) === 0;
}

/**
 * Mathf.randomSeed(seed, min, max) — the INT overload (INCLUSIVE range, one
 * discarded nextInt() when max is a power of two). Java callers:
 * Floor.variant / Block.drawBase variant picks.
 */
export function randomSeedInt(seed: number, min: number, max: number): number {
  seedRand.setSeed(seedOf(seed));
  if (isPowerOfTwo(max)) seedRand.nextInt();
  return seedRand.nextIntBound(max - min + 1) + min;
}

/**
 * Mathf.randomSeed(seed, min, max) — the FLOAT overload:
 * `min + nextFloat() * (max - min)` (no power-of-two discard).
 */
export function randomSeedMinMax(seed: number, min: number, max: number): number {
  seedRand.setSeed(seedOf(seed));
  return min + seedRand.nextFloat() * (max - min);
}

/**
 * Mathf.randomSeed(seed, 0, max) truncated — Java `int` cast in Floor.variant()
 * and Block.drawBase (INT overload). Bit-exact with randomSeedInt(seed, 0, max).
 */
export function randomSeedIndex(seed: number, max: number): number {
  if (max <= 0) return 0;
  return randomSeedInt(seed, 0, max);
}

/** Mathf.randomSeed(seed, max) — `setSeed(seed * 99999); nextFloat() * max`. */
export function randomSeedMax(seed: number, max: number): number {
  seedRand.setSeed(BigInt.asIntN(64, seedOf(seed) * 99999n));
  return seedRand.nextFloat() * max;
}

/** Mathf.randomSeed(seed) — `setSeed(seed * 99999); nextFloat()`. */
export function randomSeedFloat(seed: number): number {
  return randomSeedMax(seed, 1);
}

/** Mathf.randomSeedRange(seed, range) — `range * (nextFloat() - 0.5) * 2`. */
export function randomSeedRange(seed: number, range: number): number {
  seedRand.setSeed(BigInt.asIntN(64, seedOf(seed) * 99999n));
  return range * (seedRand.nextFloat() - 0.5) * 2;
}
