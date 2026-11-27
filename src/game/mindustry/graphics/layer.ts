/**
 * layer.ts — port of mindustry.graphics.Layer + the z-sorted draw queue that
 * replaces Java's `Draw.sort(true)` + SpriteBatch sort mode.
 *
 * Java reference (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/graphics/Layer.java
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
    zEntries[i].fn();
  }
  zEntries.length = 0;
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
// Mathf.randomSeed family (deterministic; arc Random port via arc/util/time).
// effects.ts keeps its own private copies — these are the renderer's.
// ---------------------------------------------------------------------------

import { Rand } from '@/game/arc/util/math';

const seedRand = new Rand();

function seedOf(n: number): bigint {
  return BigInt(Math.trunc(n) | 0);
}

/** Mathf.randomSeed(seed, min, max) — float in min..max (tile variant pick). */
export function randomSeedMinMax(seed: number, min: number, max: number): number {
  seedRand.setSeed(seedOf(seed));
  return min + seedRand.nextFloat() * (max - min);
}

/** Mathf.randomSeed(seed, 0, max) truncated — Java int cast in Floor.variant(). */
export function randomSeedIndex(seed: number, max: number): number {
  if (max <= 0) return 0;
  return Math.trunc(randomSeedMinMax(seed, 0, max));
}

/** Mathf.randomSeed(seed, max) — float in 0..max. */
export function randomSeedMax(seed: number, max: number): number {
  seedRand.setSeed(seedOf(seed * 99999));
  return seedRand.nextFloat() * max;
}
