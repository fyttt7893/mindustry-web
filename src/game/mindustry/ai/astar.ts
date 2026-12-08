/**
 * astar.ts — port of mindustry/ai/Astar.java + mindustry/ai/PathfindQueue.java
 * (v159.7 @ c9686eb5).
 *
 * Astar is the tile A*-over-Dijkstra pathfinder used by map generation
 * (SpawnPathFilter carves core→spawn corridors) and available to mods; it is
 * SEPARATE from the flow-field Pathfinder (ai/pathfinder.ts) that drives unit
 * movement.
 *
 * PathfindQueue is the standalone int/weight binary-heap priority queue
 * (mindustry/ai/PathfindQueue.java) used by ControlPathfinder (not ported —
 * MP control pathfinding); it is ported here 1:1 so the ai/ package's leaf
 * utilities are complete and any future ControlPathfinder port can consume it.
 *
 * SOURCES:
 *   mindustry/core/src/mindustry/ai/Astar.java            (all, 104 lines)
 *   mindustry/core/src/mindustry/ai/PathfindQueue.java    (all, 145 lines)
 *
 * WEB-PORT NOTES:
 *  - Java's `PQueue<Tile>` (arc struct PQueue with a mutable comparator) is
 *    replaced by a local minimal binary heap with the same comparator
 *    (`costs[tile.array()] + dh.cost(...)`, Astar.java L44). Ordering
 *    semantics (min-heap, ties unspecified) match arc PQueue.
 *  - `Geometry.d4` / `Structs.inBounds` come from world/tile.ts (the port's
 *    arc.math.geom.Geometry subset).
 *  - Static state (`out`, `costs`, `rotations`) is kept module-local, like the
 *    Java statics — pathfind() is not re-entrant, same as Java.
 */
import { world } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import type { Tile } from '@/game/mindustry/world/tile';

// ---------------------------------------------------------------------------
// PathfindQueue (mindustry/ai/PathfindQueue.java)
// ---------------------------------------------------------------------------

/**
 * A priority queue of ints ordered by float weight — Java PathfindQueue
 * (L7-145): balanced binary heap, min-weight on top, exact same grow/sift
 * logic (L43-145).
 */
export class PathfindQueue {
  /** initial capacity 12 (Java default ctor L22-24). */
  queue: number[] = [];
  weights: number[] = [];
  size = 0;

  constructor(initialCapacity = 12) {
    this.queue = new Array<number>(initialCapacity);
    this.weights = new Array<number>(initialCapacity);
  }

  /** Java empty() L31-33. */
  empty(): boolean {
    return this.size === 0;
  }

  /** Java add(e, weight) L43-54 — always returns true. */
  add(e: number, weight: number): boolean {
    const i = this.size;
    if (i >= this.queue.length) this.growToSize(i + 1);
    this.size = i + 1;
    if (i === 0) {
      this.queue[0] = e;
      this.weights[0] = weight;
    } else {
      this.siftUp(i, e, weight);
    }
    return true;
  }

  /** Java peek() L60-62. */
  peek(): number {
    return this.size === 0 ? 0 : this.queue[0];
  }

  /** Java clear() L65-68. */
  clear(): void {
    this.size = 0;
  }

  /** Java poll() L73-80. */
  poll(): number {
    if (this.size === 0) return 0;
    const s = --this.size;
    const result = this.queue[0];
    const x = this.queue[s];
    if (s !== 0) this.siftDown(0, x, this.weights[s]);
    return result;
  }

  /** Java siftUp L88-99. */
  private siftUp(k: number, x: number, weight: number): void {
    let idx = k;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      const e = this.queue[parent];
      if (weight >= this.weights[parent]) break;
      this.queue[idx] = e;
      this.weights[idx] = this.weights[parent];
      idx = parent;
    }
    this.queue[idx] = x;
    this.weights[idx] = weight;
  }

  /** Java siftDown L107-123. */
  private siftDown(k: number, x: number, weight: number): void {
    let idx = k;
    const half = this.size >>> 1; // loop while a non-leaf
    while (idx < half) {
      let child = (idx << 1) + 1; // assume left child is least
      let c = this.queue[child];
      const right = child + 1;
      if (right < this.size && this.weights[child] > this.weights[right]) {
        c = this.queue[(child = right)];
      }
      if (weight <= this.weights[child]) break;
      this.queue[idx] = c;
      this.weights[idx] = this.weights[child];
      idx = child;
    }
    this.queue[idx] = x;
    this.weights[idx] = weight;
  }

  /** Java growToSize L129-145 — double when small, else +50%. */
  private growToSize(minCapacity: number): void {
    const oldCapacity = this.queue.length;
    let newCapacity = Math.trunc((oldCapacity < 64 ? (oldCapacity + 1) * 2 : oldCapacity * 1.5));
    if (newCapacity < minCapacity) newCapacity = minCapacity;
    const newQueue = new Array<number>(newCapacity);
    const newWeights = new Array<number>(newCapacity);
    for (let i = 0; i < this.size; i++) {
      newQueue[i] = this.queue[i];
      newWeights[i] = this.weights[i];
    }
    this.queue = newQueue;
    this.weights = newWeights;
  }
}

// ---------------------------------------------------------------------------
// Astar (mindustry/ai/Astar.java)
// ---------------------------------------------------------------------------

/** Java Astar.DistanceHeuristic (L93-95). */
export interface DistanceHeuristic {
  cost(x1: number, y1: number, x2: number, y2: number): number;
}

/** Java Astar.TileHeuristic (L97-103). */
export interface TileHeuristic {
  cost(tile: Tile): number;
  /** default cost(from, tile) = cost(tile) (Java default method L100-102). */
  costFrom?(from: Tile, tile: Tile): number;
}

/** Java Astar.manhattan (L14). */
export const manhattan: DistanceHeuristic = {
  cost(x1, y1, x2, y2) {
    return Math.abs(x1 - x2) + Math.abs(y1 - y2);
  },
};

/** Wraps a per-tile cost function as a TileHeuristic (Java lambda form). */
export function tileHeuristic(fn: (tile: Tile) => number): TileHeuristic {
  return { cost: fn };
}

/** Java static out (L16) — reused output Seq<Tile>. */
const out: Tile[] = [];

/** Minimal min-heap replacing arc PQueue<Tile> (see header note). */
class TileHeap {
  private items: Tile[] = [];
  private weights: number[] = [];
  size = 0;

  clear(): void { this.size = 0; }

  empty(): boolean { return this.size === 0; }

  add(t: Tile, weight: number): void {
    let i = this.size++;
    if (i >= this.items.length) {
      this.items.length = Math.max(this.items.length * 2, 16);
      this.weights.length = this.items.length;
    }
    // sift up (PathfindQueue.siftUp logic)
    while (i > 0) {
      const parent = (i - 1) >>> 1;
      if (weight >= this.weights[parent]) break;
      this.items[i] = this.items[parent];
      this.weights[i] = this.weights[parent];
      i = parent;
    }
    this.items[i] = t;
    this.weights[i] = weight;
  }

  poll(): Tile | null {
    if (this.size === 0) return null;
    const s = --this.size;
    const result = this.items[0];
    const x = this.items[s];
    const w = this.weights[s];
    if (s !== 0) {
      // sift down
      let idx = 0;
      const half = this.size >>> 1;
      while (idx < half) {
        let child = (idx << 1) + 1;
        if (child + 1 < this.size && this.weights[child] > this.weights[child + 1]) child++;
        if (w <= this.weights[child]) break;
        this.items[idx] = this.items[child];
        this.weights[idx] = this.weights[child];
        idx = child;
      }
      this.items[idx] = x;
      this.weights[idx] = w;
    }
    return result;
  }
}

const queue = new TileHeap();

/** Java static costs (L18). */
let costs: Float32Array | null = null;
/** Java static rotations (L19) — byte per tile. */
let rotations: Int8Array | null = null;

/** Java GridBits closed set — bit per tile. */
let closedBits: Uint8Array | null = null;
let closedW = 0;
let closedH = 0;

function closedSet(w: number, h: number): Uint8Array {
  if (closedBits === null || closedW !== w || closedH !== h) {
    closedBits = new Uint8Array(w * h);
    closedW = w;
    closedH = h;
  } else {
    closedBits.fill(0);
  }
  return closedBits;
}

/**
 * Java Astar.pathfind(from, to, th, passable) (L21-23) — Tile overload.
 */
export function pathfindTiles(from: Tile, to: Tile, th: TileHeuristic, passable: (t: Tile) => boolean): Tile[] {
  return pathfind(from.x, from.y, to.x, to.y, th, manhattan, passable);
}

/**
 * Java Astar.pathfind(startX, startY, endX, endY, th, passable) (L25-27).
 */
export function pathfind4(startX: number, startY: number, endX: number, endY: number, th: TileHeuristic, passable: (t: Tile) => boolean): Tile[] {
  return pathfind(startX, startY, endX, endY, th, manhattan, passable);
}

/**
 * Java Astar.pathfind(startX, startY, endX, endY, th, dh, passable) (L29-91):
 * A* over the tile grid with a closed bitset, d4 expansion and a
 * rotation-trail backtrack. Ported 1:1 (static state, `out` reuse, the same
 * "children are closed on add" semantics).
 */
export function pathfind(startX: number, startY: number, endX: number, endY: number, th: TileHeuristic, dh: DistanceHeuristic, passable: (t: Tile) => boolean): Tile[] {
  const tiles = world.tiles;

  const start = tiles.getn(startX, startY);
  const end = tiles.getn(endX, endY);

  const closed = closedSet(tiles.width, tiles.height);

  const w = tiles.width, h = tiles.height;
  if (costs === null || costs.length !== w * h) costs = new Float32Array(w * h);
  costs.fill(0);

  queue.clear();
  // Java L44: comparator = costs[a.array()] + dh.cost(a.x, a.y, end.x, end.y)
  queue.add(start, costs[start.array()] + dh.cost(start.x, start.y, end.x, end.y));
  if (rotations === null || rotations.length !== w * h) rotations = new Int8Array(w * h);

  let found = false;
  while (!queue.empty()) {
    const next = queue.poll()!;
    const baseCost = costs[next.array()];
    if (next === end) {
      found = true;
      break;
    }
    closed[next.y * w + next.x] = 1;
    for (const point of Geometry.d4) {
      const newx = next.x + point.x, newy = next.y + point.y;
      if (newx >= 0 && newy >= 0 && newx < w && newy < h) { // Structs.inBounds
        const child = tiles.getn(newx, newy);
        if (passable(child)) {
          const newCost = (th.costFrom?.(next, child) ?? th.cost(child)) + baseCost;
          if (!closed[child.y * w + child.x]) {
            closed[child.y * w + child.x] = 1;
            rotations[child.y * w + child.x] = child.relativeTo(next.x, next.y);
            costs[child.array()] = newCost;
            queue.add(child, newCost + dh.cost(child.x, child.y, end.x, end.y));
          }
        }
      }
    }
  }

  out.length = 0;

  if (!found) return out;

  let current = end;
  while (current !== start) {
    out.push(current);

    const rot = rotations[current.y * w + current.x];
    current = tiles.getn(current.x + Geometry.d4x[rot], current.y + Geometry.d4y[rot]);
  }

  out.reverse();

  return out;
}
