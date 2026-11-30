/**
 * LoadRenderer — 1:1 port of mindustry/graphics/LoadRenderer.java (v159.7),
 * plus the world-load driver that shows it while a map generates/loads.
 *
 * The renderer is the black "tech" loading screen: diamond matrix, the four
 * stenciled corner panels (asset text / system bars / frame times / planet
 * grid), the skewed progress chevron band and the `[[ content ]] <release
 * 159.7>` center text. Boot (WebLauncher) drives it with a virtual
 * AssetManager (BootAssets) whose queue mirrors ClientLauncher.setup().
 *
 * The world-load driver (`worldLoad`) re-uses the same screen for map loading
 * — Control.playMap → UI.loadAnd → world.loadMap in Java: the loading
 * fragment covers the screen while the world generates, showing progress
 * (LoadingFragment Bar text `NN%` + `@loading` label) and stage status
 * messages, then fades into the game the way LoadingFragment.hide() does
 * (fadeOut 0.5s ≈ FadeInFragment's 40-frame fade).
 *
 * Java sources mirrored:
 *   mindustry/graphics/LoadRenderer.java            (whole file, 1:1)
 *   mindustry/core/ClientLauncher.java L215-253     (loader.draw() in the app loop)
 *   mindustry/ui/fragments/LoadingFragment.java     (@loading label + Bar NN%)
 *   mindustry/core/UI.java L296-306                 (UI.loadAnd)
 *   mindustry/ui/fragments/FadeInFragment.java      (fade into the game)
 */
import { Core } from '@/game/core';
import { GL } from '@/game/arc/graphics/gl';
import { Draw, Fill, Lines, packColor } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { GlyphLayout, Align } from '@/game/arc/graphics/font';
import type { Font } from '@/game/arc/graphics/font';
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { Mathf, Scl } from '@/game/arc/util/math';
import { settings } from '@/game/arc/settings';
import { Element } from '@/game/arc/scene/element';
import type { InputProcessor } from '@/game/arc/input/input';
import { Version } from './vars';
import { bundle } from './bundles';
import { Fonts } from '@/game/mindustry/ui/ui';

const SIGNS = [-1, 1];

// ─────────────────────────────────────────────────────────────────────────────
// LoadRenderer statics (mindustry.graphics.LoadRenderer)
// ─────────────────────────────────────────────────────────────────────────────

/** Pal.accent (#ffd37f) — mindustry.graphics.Pal.accent. */
const PAL_ACCENT = new Color().setHex('#ffd37f');
/** Pal.breakInvalid (#d44b3d) — mindustry.graphics.Pal.breakInvalid. */
const PAL_BREAK_INVALID = new Color().setHex('#d44b3d');

/** arc Color.toString(): 8-digit lowercase rgba hex, (int)(255*c) truncation. */
export function colorHex8(c: Color): string {
  const v =
    (Math.trunc(255 * c.r) << 24) | (Math.trunc(255 * c.g) << 16) |
    (Math.trunc(255 * c.b) << 8) | Math.trunc(255 * c.a);
  let s = (v >>> 0).toString(16);
  while (s.length < 8) s = '0' + s;
  return s;
}

/** arc.util.Pack.longInt(x, y) — two ints packed into a (64-bit) long. */
function packLongInt(x: number, y: number): bigint {
  return ((BigInt(x) << 32n) | (BigInt(y) & 0xffffffffn)) & 0xffffffffffffffffn;
}

// arc.math.Rand is xorshift128+ (RandomXS128) seeded through murmurHash3 — it is
// NOT java.util.Random (which math.ts's Rand reproduces for other systems). The
// exact arc generator is ported here because LoadRenderer's panei-2 (frame times)
// and panei-3 (triangle fill) patterns must match desktop bit-for-bit.
const U64 = (1n << 64n) - 1n;

/** arc.math.Rand.murmurHash3(long). */
function murmurHash3(x: bigint): bigint {
  x &= U64;
  x ^= x >> 33n;
  x = (x * 0xff51afd7ed558ccdn) & U64;
  x ^= x >> 33n;
  x = (x * 0xc4ceb9fe1a85ec53n) & U64;
  x ^= x >> 33n;
  return x;
}

/** arc.math.Rand (xorshift128+), 64-bit exact via BigInt. */
class ArcRand {
  private s0 = 0n;
  private s1 = 0n;

  constructor(seed: bigint) {
    this.setSeed(seed);
  }

  /** Rand.setSeed(long): murmurHash3 chain; 0 maps to Long.MIN_VALUE. */
  setSeed(seed: bigint): void {
    const s0 = murmurHash3(seed === 0n ? 1n << 63n : seed & U64);
    this.s0 = s0;
    this.s1 = murmurHash3(s0);
  }

  /** Rand.nextLong(): xorshift128+ step. */
  nextLong(): bigint {
    let s1 = this.s0;
    const s0 = this.s1;
    this.s0 = s0;
    s1 ^= (s1 << 23n) & U64;
    this.s1 = (s1 ^ s0 ^ (s1 >> 17n) ^ (s0 >> 26n)) & U64;
    return (this.s1 + s0) & U64;
  }

  /** Rand.nextFloat(): (float)((nextLong() >>> 40) * (1 / 2^24)). */
  nextFloat(): number {
    return Number(this.nextLong() >> 40n) / (1 << 24);
  }
}

/** arc.math.Mathf.randomSeed(long): seedr.setSeed(seed * 99999); seedr.nextFloat(). */
function randomSeed(seed: bigint): number {
  return new ArcRand((seed * 99999n) & U64).nextFloat();
}

/** arc.math.WindowedMean — used for the frame-time panel. */
class WindowedMean {
  private readonly values: number[];
  private addedValues = 0;
  private lastValue = 0;
  private mean = 0;
  private dirty = true;

  constructor(windowSize: number) {
    this.values = new Array(windowSize).fill(0);
  }

  get(index: number): number {
    return this.values[Mathf.mod(index + this.lastValue, this.values.length)];
  }

  hasEnoughData(): boolean {
    return this.addedValues >= this.values.length;
  }

  add(value: number): void {
    if (this.addedValues < this.values.length) this.addedValues++;
    this.values[this.lastValue++] = value;
    if (this.lastValue > this.values.length - 1) this.lastValue = 0;
    this.dirty = true;
  }

  meanValue(): number {
    if (this.hasEnoughData()) {
      if (this.dirty) {
        let mean = 0;
        for (let i = 0; i < this.values.length; i++) mean += this.values[i];
        this.mean = mean / this.values.length;
        this.dirty = false;
      }
      return this.mean;
    }
    return 0;
  }

  get windowSize(): number {
    return this.values.length;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PlanetGrid (mindustry.graphics.g3d.PlanetGrid) — icosahedral geodesic grid.
// Only what MeshBuilder.buildPlanetGrid needs: tile corner outlines.
// ─────────────────────────────────────────────────────────────────────────────

interface Vec3 {
  x: number; y: number; z: number;
}

class PTile {
  tiles: PTile[] = [];
  corners: PlanetCorner[] = [];
  edges: PlanetEdge[] = [];
  v: Vec3 = { x: 0, y: 0, z: 0 };
  constructor(public readonly id: number, public readonly edgeCount: number) {
    this.tiles = new Array(edgeCount);
    this.corners = new Array(edgeCount);
    this.edges = new Array(edgeCount);
  }
}

class PlanetCorner {
  tiles: PTile[] = new Array(3);
  corners: PlanetCorner[] = new Array(3);
  edges: PlanetEdge[] = new Array(3);
  v: Vec3 = { x: 0, y: 0, z: 0 };
  constructor(public readonly id: number) {}
}

class PlanetEdge {
  tiles: PTile[] = new Array(2);
  corners: PlanetCorner[] = new Array(2);
  constructor(public readonly id: number) {}
}

interface PlanetGridData {
  size: number;
  tiles: PTile[];
  corners: PlanetCorner[];
  edges: PlanetEdge[];
}

const PG_X = -0.525731112119133606;
const PG_Z = -0.850650808352039932;

const PG_I_TILES: [number, number, number][] = [
  [-PG_X, 0, PG_Z], [PG_X, 0, PG_Z], [-PG_X, 0, -PG_Z], [PG_X, 0, -PG_Z],
  [0, PG_Z, PG_X], [0, PG_Z, -PG_X], [0, -PG_Z, PG_X], [0, -PG_Z, -PG_X],
  [PG_Z, PG_X, 0], [-PG_Z, PG_X, 0], [PG_Z, -PG_X, 0], [-PG_Z, -PG_X, 0],
];

const PG_I_TILES_P: number[][] = [
  [9, 4, 1, 6, 11], [4, 8, 10, 6, 0], [11, 7, 3, 5, 9], [2, 7, 10, 8, 5],
  [9, 5, 8, 1, 0], [2, 3, 8, 4, 9], [0, 1, 10, 7, 11], [11, 6, 10, 3, 2],
  [5, 3, 10, 1, 4], [2, 5, 4, 0, 11], [3, 7, 6, 1, 8], [7, 2, 9, 0, 6],
];

function v3Set(out: Vec3, v: Vec3): Vec3 {
  out.x = v.x; out.y = v.y; out.z = v.z;
  return out;
}
function v3Add(out: Vec3, v: Vec3): Vec3 {
  out.x += v.x; out.y += v.y; out.z += v.z;
  return out;
}
function v3Nor(out: Vec3): Vec3 {
  const len = Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z);
  if (len !== 0) { out.x /= len; out.y /= len; out.z /= len; }
  return out;
}

function pgPosTile(t: PTile, n: PTile | PlanetCorner | null): number {
  const arr = n instanceof PTile ? t.tiles : t.corners;
  for (let i = 0; i < t.edgeCount; i++) if (arr[i] === n) return i;
  return -1;
}
function pgPosCorner(c: PlanetCorner, n: PlanetCorner): number {
  for (let i = 0; i < 3; i++) if (c.corners[i] === n) return i;
  return -1;
}

function pgAddCorner(id: number, grid: PlanetGridData, t1: number, t2: number, t3: number): void {
  const c = grid.corners[id];
  const t = [grid.tiles[t1], grid.tiles[t2], grid.tiles[t3]];
  v3Set(c.v, t[0].v);
  v3Add(c.v, t[1].v);
  v3Add(c.v, t[2].v);
  v3Nor(c.v);
  for (let i = 0; i < 3; i++) {
    t[i].corners[pgPosTile(t[i], t[(i + 2) % 3])] = c;
    c.tiles[i] = t[i];
  }
}

function pgAddEdge(id: number, grid: PlanetGridData, t1: number, t2: number): void {
  const e = grid.edges[id];
  const t = [grid.tiles[t1], grid.tiles[t2]];
  const c = [
    grid.corners[t[0].corners[pgPosTile(t[0], t[1])]!.id],
    grid.corners[t[0].corners[(pgPosTile(t[0], t[1])! + 1) % t[0].edgeCount]!.id],
  ];
  for (let i = 0; i < 2; i++) {
    t[i].edges[pgPosTile(t[i], t[(i + 1) % 2])] = e;
    e.tiles[i] = t[i];
    c[i].edges[pgPosCorner(c[i], c[(i + 1) % 2])] = e;
    e.corners[i] = c[i];
  }
}

function pgInitialGrid(): PlanetGridData {
  const grid: PlanetGridData = {
    size: 0,
    tiles: Array.from({ length: 12 }, (_, i) => new PTile(i, i < 12 ? 5 : 6)),
    corners: Array.from({ length: 20 }, (_, i) => new PlanetCorner(i)),
    edges: Array.from({ length: 30 }, (_, i) => new PlanetEdge(i)),
  };

  for (const t of grid.tiles) {
    t.v = { x: PG_I_TILES[t.id][0], y: PG_I_TILES[t.id][1], z: PG_I_TILES[t.id][2] };
    for (let k = 0; k < 5; k++) t.tiles[k] = grid.tiles[PG_I_TILES_P[t.id][k]];
  }
  for (let i = 0; i < 5; i++) pgAddCorner(i, grid, 0, PG_I_TILES_P[0][(i + 4) % 5], PG_I_TILES_P[0][i]);
  for (let i = 0; i < 5; i++) pgAddCorner(i + 5, grid, 3, PG_I_TILES_P[3][(i + 4) % 5], PG_I_TILES_P[3][i]);
  pgAddCorner(10, grid, 10, 1, 8);
  pgAddCorner(11, grid, 1, 10, 6);
  pgAddCorner(12, grid, 6, 10, 7);
  pgAddCorner(13, grid, 6, 7, 11);
  pgAddCorner(14, grid, 11, 7, 2);
  pgAddCorner(15, grid, 11, 2, 9);
  pgAddCorner(16, grid, 9, 2, 5);
  pgAddCorner(17, grid, 9, 5, 4);
  pgAddCorner(18, grid, 4, 5, 8);
  pgAddCorner(19, grid, 4, 8, 1);

  // add corners to corners
  for (const c of grid.corners) {
    for (let k = 0; k < 3; k++) {
      c.corners[k] = c.tiles[k].corners[(pgPosTile(c.tiles[k], c) + 1) % 5]!;
    }
  }
  // new edges
  let nextEdge = 0;
  for (const t of grid.tiles) {
    for (let k = 0; k < 5; k++) {
      if (t.edges[k] == null) pgAddEdge(nextEdge++, grid, t.id, PG_I_TILES_P[t.id][k]);
    }
  }
  return grid;
}

function pgSubdividedGrid(prev: PlanetGridData): PlanetGridData {
  // Java: new PlanetGrid(size+1) → tiles[i] = new Ptile(i, i < 12 ? 5 : 6) over the
  // combined index space (old tiles first, then old corners as tiles).
  const grid: PlanetGridData = {
    size: prev.size + 1,
    tiles: Array.from({ length: prev.tiles.length + prev.corners.length }, (_, i) => new PTile(i, i < 12 ? 5 : 6)),
    corners: Array.from({ length: prev.corners.length * 3 }, (_, i) => new PlanetCorner(i)),
    edges: Array.from({ length: prev.edges.length * 3 }, (_, i) => new PlanetEdge(i)),
  };

  const prevTiles = prev.tiles.length;
  const prevCorners = prev.corners.length;

  // old tiles
  for (let i = 0; i < prevTiles; i++) {
    grid.tiles[i].v = { ...prev.tiles[i].v };
    for (let k = 0; k < grid.tiles[i].edgeCount; k++) {
      grid.tiles[i].tiles[k] = grid.tiles[prev.tiles[i].corners[k]!.id + prevTiles]!;
    }
  }
  // old corners become tiles
  for (let i = 0; i < prevCorners; i++) {
    const t = grid.tiles[i + prevTiles]!;
    t.v = { ...prev.corners[i].v };
    for (let k = 0; k < 3; k++) {
      t.tiles[2 * k] = grid.tiles[prev.corners[i].corners[k]!.id + prevTiles]!;
      t.tiles[2 * k + 1] = grid.tiles[prev.corners[i].tiles[k]!.id]!;
    }
  }
  // new corners
  let nextCorner = 0;
  for (const n of prev.tiles) {
    const t = grid.tiles[n.id]!;
    for (let k = 0; k < t.edgeCount; k++) {
      pgAddCorner(nextCorner, grid, t.id, t.tiles[(k + t.edgeCount - 1) % t.edgeCount]!.id, t.tiles[k]!.id);
      nextCorner++;
    }
  }
  // connect corners
  for (const c of grid.corners) {
    for (let k = 0; k < 3; k++) {
      c.corners[k] = c.tiles[k]!.corners[(pgPosTile(c.tiles[k]!, c) + 1) % c.tiles[k]!.edgeCount]!;
    }
  }
  // new edges
  let nextEdge = 0;
  for (const t of grid.tiles) {
    for (let k = 0; k < t.edgeCount; k++) {
      if (t.edges[k] == null) {
        pgAddEdge(nextEdge, grid, t.id, t.tiles[k]!.id);
        nextEdge++;
      }
    }
  }
  return grid;
}

function planetGridCreate(size: number): PlanetGridData {
  if (size === 0) return pgInitialGrid();
  return pgSubdividedGrid(planetGridCreate(size - 1));
}

/** MeshBuilder.buildPlanetGrid(grid, color, 1f) — flat [ax,ay,az,bx,by,bz] line list. */
function buildPlanetGridSegments(grid: PlanetGridData): number[] {
  const out: number[] = [];
  for (const tile of grid.tiles) {
    const c = tile.corners;
    for (let i = 0; i < c.length; i++) {
      const v1 = c[i]!.v;
      const v2 = c[(i + 1) % c.length]!.v;
      out.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Camera3D projection (arc.graphics.g3d.Camera3D + Mat3D.setToProjection/
// setToLookAt), specialized for LoadRenderer's fixed camera:
// position (2, 0, 2), lookAt (0,0,0), fov 42, near 1, far 100, up (0,1,0).
// ─────────────────────────────────────────────────────────────────────────────

const CAM_EYE: Vec3 = { x: 2, y: 0, z: 2 };
const CAM_FWD: Vec3 = { x: -Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 }; // normalized (0,0,0) - eye
const CAM_VEX: Vec3 = { x: Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 }; // fwd × up, normalized
const CAM_VEY: Vec3 = { x: 0, y: 1, z: 0 }; // vex × fwd

/** Projects a world point to viewport-local y-up pixels; null if behind the camera. */
function projectToViewport(
  px: number, py: number, pz: number,
  fd: number, aspect: number, vw: number, vh: number,
): { x: number; y: number } | null {
  const dx = px - CAM_EYE.x, dy = py - CAM_EYE.y, dz = pz - CAM_EYE.z;
  const xc = dx * CAM_VEX.x + dy * CAM_VEX.y + dz * CAM_VEX.z;
  const yc = dx * CAM_VEY.x + dy * CAM_VEY.y + dz * CAM_VEY.z;
  const zc = -(dx * CAM_FWD.x + dy * CAM_FWD.y + dz * CAM_FWD.z);
  const w = -zc; // clip.w = -z (view space z is negative in front)
  if (w <= 0.0001) return null;
  const ndcX = ((fd / aspect) * xc) / w;
  const ndcY = (fd * yc) / w;
  return { x: vw * (ndcX + 1) / 2, y: vh * (ndcY + 1) / 2 };
}

// ─────────────────────────────────────────────────────────────────────────────
// Convex clipping — replaces the GL stencil of LoadRenderer's four panels.
// Panel content is clipped to the (convex) panel quad via Sutherland–Hodgman
// and drawn as polygon fans; results are pixel-identical to the stencil.
// ─────────────────────────────────────────────────────────────────────────────

/** Sutherland–Hodgman clip of a subject polygon (flat xy) against a convex quad. */
function clipConvex(subject: number[], clip: number[]): number[] {
  let out = subject;
  const n = clip.length / 2;
  for (let i = 0; i < n; i++) {
    if (out.length < 4) return [];
    const x1 = clip[i * 2], y1 = clip[i * 2 + 1];
    const x2 = clip[((i + 1) % n) * 2], y2 = clip[((i + 1) % n) * 2 + 1];
    const ex = x2 - x1, ey = y2 - y1;
    const input = out;
    out = [];
    const count = input.length / 2;
    for (let j = 0; j < count; j++) {
      const px = input[j * 2], py = input[j * 2 + 1];
      const qx = input[((j + 1) % count) * 2], qy = input[((j + 1) % count) * 2 + 1];
      const pSide = ex * (py - y1) - ey * (px - x1);
      const qSide = ex * (qy - y1) - ey * (qx - x1);
      if (pSide >= 0) {
        out.push(px, py);
        if (qSide < 0) {
          const t = pSide / (pSide - qSide);
          out.push(px + (qx - px) * t, py + (qy - py) * t);
        }
      } else if (qSide >= 0) {
        const t = pSide / (pSide - qSide);
        out.push(px + (qx - px) * t, py + (qy - py) * t);
      }
    }
  }
  return out;
}

/** Fills a (already clipped, convex) polygon as a fan with the current color. */
function fillFan(poly: number[]): void {
  const n = poly.length / 2;
  for (let i = 1; i < n - 1; i++) {
    Fill.tri(poly[0], poly[1], poly[i * 2], poly[i * 2 + 1], poly[(i + 1) * 2], poly[(i + 1) * 2 + 1]);
  }
}

/**
 * Panel drawing context — all coordinates are Java-style y-up viewport-local
 * values; they are flipped to this port's y-down canvas space and clipped to
 * the panel quad, exactly like Draw.beginStencil/beginStenciled in LoadRenderer.
 */
class PanelClipper {
  /** panel quad in canvas (y-down) coordinates, convex, positive signed area */
  clip: number[];

  constructor(
    clip: number[],
    /** viewport height for the y flip (canvas y = h - y) */
    public readonly h: number,
  ) {
    // normalize winding to positive signed area so the side tests hold
    let area = 0;
    const n = clip.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += clip[i * 2] * clip[j * 2 + 1] - clip[j * 2] * clip[i * 2 + 1];
    }
    if (area < 0) {
      const rev: number[] = [];
      for (let i = n - 1; i >= 0; i--) rev.push(clip[i * 2], clip[i * 2 + 1]);
      this.clip = rev;
    } else {
      this.clip = clip;
    }
    // bbox for quick rejects
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (let i = 0; i < this.clip.length; i += 2) {
      minx = Math.min(minx, this.clip[i]);
      maxx = Math.max(maxx, this.clip[i]);
      miny = Math.min(miny, this.clip[i + 1]);
      maxy = Math.max(maxy, this.clip[i + 1]);
    }
    this.minX = minx; this.maxX = maxx; this.minY = miny; this.maxY = maxy;
  }

  private minX: number; private maxX: number; private minY: number; private maxY: number;

  /** point-in-clip-quad test (canvas coords) */
  inside(x: number, y: number): boolean {
    if (x < this.minX || x > this.maxX || y < this.minY || y > this.maxY) return false;
    const c = this.clip;
    const n = c.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if ((c[j * 2] - c[i * 2]) * (y - c[i * 2 + 1]) - (c[j * 2 + 1] - c[i * 2 + 1]) * (x - c[i * 2]) < 0) return false;
    }
    return true;
  }

  private toCanvas(pts: number[]): number[] {
    const out: number[] = new Array(pts.length);
    for (let i = 0; i < pts.length; i += 2) {
      out[i] = pts[i];
      out[i + 1] = this.h - pts[i + 1];
    }
    return out;
  }

  /** Fill.quad (Java y-up coords) clipped to the panel. */
  quad(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): void {
    fillFan(clipConvex(this.toCanvas([x1, y1, x2, y2, x3, y3, x4, y4]), this.clip));
  }

  /** Fill.rect / Fill.square — centered rect (Java coords). */
  rect(cx: number, cy: number, w: number, h: number): void {
    this.quad(cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2, cx + w / 2, cy + h / 2, cx - w / 2, cy + h / 2);
  }

  /** Fill.poly — regular polygon (Java coords; rotation mirrored for y-down). */
  poly(cx: number, cy: number, sides: number, radius: number, rotation = 0): void {
    const pts: number[] = [];
    const space = 360 / sides;
    for (let i = 0; i < sides; i++) {
      const a = space * i + rotation;
      pts.push(cx + radius * Mathf.cosDeg(a), cy + radius * Mathf.sinDeg(a));
    }
    fillFan(clipConvex(this.toCanvas(pts), this.clip));
  }

  /** Lines.line — capped thick line (Java coords), current color/stroke. */
  line(x1: number, y1: number, x2: number, y2: number): void {
    const stroke = Lines.getStroke();
    const hstroke = stroke / 2;
    const len = Mathf.dst(x1, y1, x2, y2);
    if (len === 0) return;
    const diffx = ((x2 - x1) / len) * hstroke, diffy = ((y2 - y1) / len) * hstroke;
    this.quad(
      x1 - diffx - diffy, y1 - diffy + diffx,
      x1 - diffx + diffy, y1 - diffy - diffx,
      x2 + diffx + diffy, y2 + diffy - diffx,
      x2 + diffx - diffy, y2 + diffy + diffx,
    );
  }

  /** Lines.circle (Java coords). */
  circle(cx: number, cy: number, rad: number): void {
    const sides = Lines.circleVertices(rad);
    const space = 360 / sides;
    let px = cx + rad, py = cy;
    for (let i = 1; i <= sides; i++) {
      const a = space * i;
      const nx = cx + rad * Mathf.cosDeg(a), ny = cy + rad * Mathf.sinDeg(a);
      this.line(px, py, nx, ny);
      px = nx; py = ny;
    }
  }

  /** Lines.rect / Lines.square outline — 4 stroked edges (Java coords). */
  rectOutline(x: number, y: number, width: number, height: number): void {
    const stroke = Lines.getStroke();
    // Lines.rect = 4 crects (top/bottom/left/right), y-up
    this.crect(x, y, width, stroke);
    this.crect(x, y + height, width, -stroke);
    this.crect(x + width, y, -stroke, height);
    this.crect(x, y, stroke, height);
  }

  /** Fill.crect — corner rect (Java coords). */
  crect(x: number, y: number, w: number, h: number): void {
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h);
  }

  /** Draws a laid-out text (Java y-up cap-line y) with per-glyph clipping. */
  text(font: Font, layout: GlyphLayout, x: number, y: number, base: Color): void {
    const d = font.data;
    const sx = d.scaleX, sy = d.scaleY;
    const batch = Draw.batch;
    if (!batch) return;
    let prev: ReturnType<Font['data']['getGlyph']> = null;
    let curLine = -1;
    const runColor = new Color();
    for (const run of layout.runs) {
      if (run.lineIndex !== curLine) {
        prev = null;
        curLine = run.lineIndex;
      }
      if (run.markup) {
        runColor.set(run.color.r, run.color.g, run.color.b, run.color.a * base.a);
      } else {
        runColor.set(base.r, base.g, base.b, base.a);
      }
      const packed = packColor(runColor.r, runColor.g, runColor.b, runColor.a);
      const lineCapY = this.h - y + run.y; // flip the block's cap line; run.y is the port's y-down line offset
      let pen = x + run.x;
      for (const ch of run.text) {
        const cp = ch.codePointAt(0)!;
        const g = d.getGlyph(cp);
        if (g == null) continue;
        if (prev == null) {
          pen += g.fixedWidth ? 0 : -g.xoffset * sx;
        } else {
          pen += prev.xadvance * sx;
        }
        if (g.texture != null && g.width > 0 && g.height > 0) {
          const gx = pen + g.xoffset * sx;
          const gy = lineCapY + g.yoffset * sy;
          const gw = g.width * sx, gh = g.height * sy;
          this.glyph(g, gx, gy, gw, gh, packed);
        }
        prev = g;
      }
    }
  }

  /** One glyph quad, clipped (canvas coords, y-down). */
  private glyph(g: NonNullable<ReturnType<Font['data']['getGlyph']>>, gx: number, gy: number, gw: number, gh: number, packed: number): void {
    // quick rejects
    if (gx > this.maxX || gx + gw < this.minX || gy > this.maxY || gy + gh < this.minY) return;
    const c0 = this.inside(gx, gy), c1 = this.inside(gx + gw, gy);
    const c2 = this.inside(gx + gw, gy + gh), c3 = this.inside(gx, gy + gh);
    const batch = Draw.batch!;
    if (c0 && c1 && c2 && c3) {
      batch.quadTex(g.texture!,
        gx, gy, gx, gy + gh, gx + gw, gy + gh, gx + gw, gy,
        g.u, g.v2, g.u, g.v, g.u2, g.v, g.u2, g.v2,
        packed, packed, packed, packed);
      return;
    }
    if (!c0 && !c1 && !c2 && !c3) {
      // fully outside is not necessarily true for convex clips — still clip
    }
    const poly = clipConvex([gx, gy, gx + gw, gy, gx + gw, gy + gh, gx, gy + gh], this.clip);
    const n = poly.length / 2;
    if (n < 3) return;
    // UV interpolation over the (rectangle) glyph quad
    const uv = (px: number, py: number): [number, number] => {
      const s = Mathf.clamp((px - gx) / gw, 0, 1);
      const t = Mathf.clamp((py - gy) / gh, 0, 1);
      return [g.u + s * (g.u2 - g.u), g.v2 + t * (g.v - g.v2)];
    };
    for (let i = 1; i < n - 1; i++) {
      const p0x = poly[0], p0y = poly[1];
      const p1x = poly[i * 2], p1y = poly[i * 2 + 1];
      const p2x = poly[(i + 1) * 2], p2y = poly[(i + 1) * 2 + 1];
      const [u0, v0] = uv(p0x, p0y);
      const [u1, v1] = uv(p1x, p1y);
      const [u2, v2] = uv(p2x, p2y);
      batch.quadTex(g.texture!,
        p0x, p0y, p1x, p1y, p2x, p2y, p2x, p2y,
        u0, v0, u1, v1, u2, v2, u2, v2,
        packed, packed, packed, packed);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// BootAssets — virtual arc AssetManager state mirroring ClientLauncher.setup()
// ─────────────────────────────────────────────────────────────────────────────

export interface LoadedAsset {
  name: string;
  type: string;
}

export class BootAssets {
  private readonly loaded: LoadedAsset[] = [];
  private total = 0;
  private count = 0;

  /** assets.getCurrentLoading() — file name of the asset being loaded, or "system". */
  current = 'system';
  /** assets.getProgress() — loaded / total. */
  progress = 0;

  get loadedCount(): number {
    return this.count;
  }

  /** AssetManager.load() — registers a pending asset. */
  queue(name: string, type: string): void {
    void name; void type;
    this.total++;
  }

  /** Marks an asset as loaded (increments getLoadedAssets()). */
  complete(name: string, type: string): void {
    this.loaded.push({ name, type });
    this.count++;
    this.progress = this.total > 0 ? this.count / this.total : 0;
  }

  /** assets.getAssetNames() in load order. */
  get names(): readonly LoadedAsset[] {
    return this.loaded;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// LoadRenderer — 1:1 port of mindustry.graphics.LoadRenderer
// ─────────────────────────────────────────────────────────────────────────────

/** LoadRenderer.Bar */
interface LoadBar {
  text: string;
  valid: () => boolean;
  value: () => number;
  red: () => boolean;
}

function detectOS(): 'windows' | 'linux' | 'mac' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Linux|X11/.test(ua)) return 'linux';
  return 'other';
}

function jsHeapMB(): number {
  const perf = performance as unknown as { memory?: { usedJSHeapSize?: number } };
  const bytes = perf.memory?.usedJSHeapSize;
  return typeof bytes === 'number' ? bytes / 1024 / 1024 : 80;
}

export class LoadRenderer {
  /** Color = new Color(Pal.accent).lerp(Color.black, 0.5f) */
  private readonly color = PAL_ACCENT.cpy().lerp(Color.black, 0.5);
  /** colorRed = Pal.breakInvalid.cpy().lerp(Color.black, 0.3f) */
  private readonly colorRed = PAL_BREAK_INVALID.cpy().lerp(Color.black, 0.3);
  private readonly red: string = '';
  private readonly orange: string = '';

  private readonly renderTimes = new WindowedMean(20);
  private lastFrameTime = 0;
  private lastLength = -1;
  private assetText = '';

  private readonly layout = new GlyphLayout();
  private readonly barLayout = new GlyphLayout();
  private readonly readyLayout = new GlyphLayout();

  /** MeshBuilder.buildPlanetGrid(PlanetGrid.create(2), colorRed, 1f) */
  private readonly gridSegments: number[];
  private readonly tmpLight = new Color();

  private readonly bars: LoadBar[];

  /** assets.isLoaded("tech") equivalent — set once fonts are built + on GL. */
  fontsReady = false;
  /** desktop always gets a stencil buffer; our geometric clipper always works. */
  private readonly renderStencil = true;

  /**
   * LoadingFragment-style status block drawn under the chevron band during
   * world load (null on boot — the desktop LoadRenderer never shows it):
   * line 1 = `@loading` label + Bar `NN%` text, line 2 = stage status message.
   * Java: mindustry/ui/fragments/LoadingFragment.java ("@loading", setProgress).
   */
  statusText: string | null = null;
  /** 0..1 progress for the status block's `NN%` (LoadingFragment.Bar text). */
  statusProgress = 0;
  /** Font for the status block — LoadingFragment uses the default font. */
  statusFont: Font | null = null;

  constructor(
    private readonly gl: GL,
    private readonly assets: BootAssets,
  ) {
    this.red = '[#' + colorHex8(this.colorRed) + ']';
    this.orange = '[#' + colorHex8(this.color) + ']';
    this.gridSegments = buildPlanetGridSegments(planetGridCreate(2));

    const os = detectOS();
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    let glMajor = 2, glMinor = 0;
    try {
      const v = this.gl.raw.getParameter(this.gl.raw.VERSION) as string;
      const m = /(\d+)\.(\d+)/.exec(v);
      if (m) { glMajor = parseInt(m[1], 10); glMinor = parseInt(m[2], 10); }
    } catch { /* keep defaults */ }
    const heap = jsHeapMB();

    this.bars = [
      { text: 's_proc#', valid: () => true, value: () => cores / 16, red: () => cores < 4 },
      { text: 'c_aprog', valid: () => true, value: () => this.assets.progress, red: () => false },
      { text: 'g_vtype', valid: () => true, value: () => 1, red: () => false },
      { text: 's_mem#', valid: () => true, value: () => heap / 200, red: () => heap > 110 },
      {
        text: 'v_ver#', valid: () => Version.build !== 0,
        value: () => (Version.build === -1 ? 0.3 : (Version.build - 103) / 10),
        red: () => Version.modifier !== 'release',
      },
      {
        text: 's_osv', valid: () => true,
        value: () => (os === 'windows' ? 0.35 : os === 'linux' ? 0.9 : os === 'mac' ? 0.5 : 0.2),
        red: () => os === 'mac',
      },
      // v_worlds#: control.saves is not initialized during loading (same as desktop)
      { text: 'v_worlds#', valid: () => false, value: () => 0, red: () => false },
      {
        text: 'c_datas#', valid: () => settings.keySize() > 0,
        value: () => settings.keySize() / 50,
        red: () => settings.keySize() > 20,
      },
      { text: 'v_alterc', valid: () => true, value: () => 1 / 6, red: () => false },
      {
        text: 'g_vcomp#', valid: () => true,
        value: () => (glMajor + glMinor / 10) / 4.6,
        red: () => !(glMajor > 3 || (glMajor === 3 && glMinor >= 2)),
      },
    ];
  }

  dispose(): void {
    // Java disposes the planet mesh + fx buffers; this port holds no GL resources.
  }

  /** Rebuilds the asset text (Java: when assets.getLoadedAssets() changes). */
  private rebuildAssetText(): void {
    const parts: string[] = [];
    for (const a of this.assets.names) {
      const isRed =
        a.name.toLowerCase().includes('mod') ||
        a.type.toLowerCase().includes('mod') ||
        a.name.includes('preview');
      parts.push(
        (isRed ? this.red : this.orange) +
        a.name.replace(/\//g, '::') +
        this.red + '::[]' +
        a.type + '\n',
      );
    }
    this.assetText = parts.join('');
  }

  draw(): void {
    const g = Core.graphics!;
    const raw = this.gl.raw;

    // frame time bookkeeping (Java: Time.timeSinceMillis)
    const now = Time.millis();
    if (this.lastFrameTime === 0) this.lastFrameTime = now;
    const timespace = Time.timeSinceMillis(this.lastFrameTime) / 1000;
    this.renderTimes.add(timespace);
    this.lastFrameTime = now;

    if (this.assets.loadedCount !== this.lastLength) {
      this.rebuildAssetText();
      this.lastLength = this.assets.loadedCount;
    }

    const canvas = raw.canvas as HTMLCanvasElement;
    const W = g.width, H = g.height;
    const dpr = W > 0 ? canvas.width / W : 1;

    // Core.graphics.clear(Color.black)
    raw.clearColor(0, 0, 0, 1);
    raw.clear(raw.COLOR_BUFFER_BIT | raw.DEPTH_BUFFER_BIT);

    let w = W, h = H;
    const s = Scl.scl;

    Draw.proj(0, 0, W, H);

    // light
    const lightVerts = 20;
    const lightRad = Math.max(w, h) * 0.6;
    const stroke = 5 * s;

    this.tmpLight.set(this.color.r, this.color.g, this.color.b, 0.15);
    Fill.light(w / 2, h / 2, lightVerts, lightRad, this.tmpLight, Color.clear);

    // square matrix
    Draw.colorLerp(PAL_ACCENT, Color.black, 0.9);
    Lines.stroke(stroke);

    const space = s * 60;
    const progress = this.assets.progress;
    const dotw = Math.trunc(w / space / 2) + 1;
    const doth = Math.trunc(h / space / 2) + 1;
    for (let cx = -dotw; cx <= dotw; cx++) {
      for (let cy = -doth; cy <= doth; cy++) {
        Lines.poly(cx * space + w / 2, cy * space + h / 2, 4, space / 2);
      }
    }

    Draw.flush();

    // ── aspect-1.94 viewport ────────────────────────────────────────────────
    const aspect = 1.94;
    const fitScale = Math.min(W / W, H / (W / aspect)); // Scaling.fit
    const sizeX = W * fitScale, sizeY = (W / aspect) * fitScale;
    let viewportX = Math.trunc(W / 2 - sizeX / 2);
    let viewportY = Math.trunc(H / 2 - sizeY / 2);
    let viewportW = Math.trunc(sizeX);
    let viewportH = Math.trunc(sizeY);
    if (H > W) { // portrait? no viewport
      viewportH = H;
      viewportW = W;
      viewportX = 0;
      viewportY = 0;
    }

    raw.viewport(
      viewportX * dpr, (H - viewportY - viewportH) * dpr,
      viewportW * dpr, viewportH * dpr,
    );
    Draw.proj(0, 0, viewportW, viewportH);

    w = viewportW;
    h = viewportH;

    // background text and indicator
    const rads = 110 * s;
    const rad = Math.min(Math.min(w, h) / 3.1, Math.min(w, h) / 2 - rads);
    const rad2 = rad + rads;
    const epad = 60 * s;
    const mpad = 100 * s;

    Draw.color(this.color);
    Lines.stroke(stroke);

    Lines.poly(w / 2, h / 2, 4, rad);
    Lines.poly(w / 2, h / 2, 4, rad2);

    const font = this.fontsReady ? Fonts.tech : null;
    if (font != null && this.renderStencil && rad > 0) {
      font.data.markupEnabled = true;

      let panei = 0;
      for (const sx of SIGNS) {
        for (const sy of SIGNS) {
          const y1 = h / 2 + sy * rad2, y2 = h / 2 + sy * 120;
          const floats: number[] = [];

          if (w > h) { // non-portrait
            floats.push(
              w / 2 + sx * mpad, y1,
              w / 2 + (w / 2 - epad) * sx, y1,
              w / 2 + (w / 2 - epad) * sx, y2,
              w / 2 + sx * mpad + sx * Math.abs(y2 - y1), y2,
            );
          } else { // portrait
            const py2 = h / 2 + (h / 2 - epad) * sy;
            const testval = sy < 0 ? Math.min(y2, y1) : Math.max(y2, y1);
            if (py2 * sy < testval * sy) continue;
            floats.push(
              w / 2 + sx * mpad, y1,
              w / 2 + sx * mpad, py2,
              Mathf.clamp(w / 2 + sx * (mpad + Math.abs(y2 - y1)), stroke / 2, w - stroke / 2), py2,
              Mathf.clamp(w / 2 + sx * (mpad + Math.abs(y2 - y1)), stroke / 2, w - stroke / 2), y2,
            );
          }

          let minx = Infinity, miny = Infinity, maxx = 0, maxy = 0;
          for (let i = 0; i < floats.length; i += 2) {
            minx = Math.min(floats[i], minx);
            miny = Math.min(floats[i + 1], miny);
            maxx = Math.max(floats[i], maxx);
            maxy = Math.max(floats[i + 1], maxy);
          }

          Draw.flush();

          // stencil: content clipped to the panel quad
          const clipCanvas: number[] = [];
          for (let i = 0; i < floats.length; i += 2) clipCanvas.push(floats[i], h - floats[i + 1]);
          const P = new PanelClipper(clipCanvas, h);

          const pad = 4;
          if (panei === 0) {
            // Java: markup `[]` resets to the font's color, which is Pal.accent
            // from frame 2 on (the previous draw() ends with font.setColor(Pal.accent)).
            this.layout.setText(font, this.assetText, 0, Align.left, PAL_ACCENT);
            const yTop = maxy - pad + Math.max(0, this.layout.height - (maxy - miny));
            P.text(font, this.layout, minx + pad, yTop, PAL_ACCENT);
          } else if (panei === 1) {
            const height = maxy - miny;
            const barpad = s * 8;
            const barsUsed = Math.min(Math.trunc((height - barpad) / (font.lineHeight * 1.4)), this.bars.length);
            if (barsUsed > 0) {
              const barspace = (height - barpad) / barsUsed;
              const barheight = barspace * 0.8;

              for (let i = 0; i < barsUsed; i++) {
                const bar = this.bars[i]!;
                if (!bar.valid()) continue;
                Draw.color(bar.red() ? this.colorRed : this.color);
                const y = maxy - i * barspace - barpad - barheight;
                const width = Mathf.clamp(bar.value(), 0, 1);
                const portraitFull = H > W;
                const baseWidth = portraitFull ? maxx - minx : (maxx - minx) - (maxy - y) - barpad * 2 - s * 4;
                const cx = minx + barpad, cy = y, topY = cy + barheight, botY = cy;

                P.rectOutline(cx, botY, barheight, barheight);

                P.quad(
                  cx + barheight, cy,
                  cx + barheight, topY,
                  cx + width * baseWidth + barheight, topY,
                  cx + width * baseWidth, botY,
                );

                Draw.color(Color.black);
                P.quad(
                  cx + width * baseWidth + barheight, topY,
                  cx + width * baseWidth, botY,
                  cx + baseWidth, botY,
                  cx + baseWidth + barheight, topY,
                );

                this.barLayout.setText(font, bar.text, 0, Align.left, Color.black);
                P.text(font, this.barLayout, cx + barheight * 1.5, botY + barheight / 2 + this.barLayout.height / 2, Color.black);
              }
            }
            Draw.color(this.color);
          } else if (panei === 2) {
            const barw = 30 * s;
            const barspace = 40 * s;
            const barpad = 10 * s;
            const nbars = Math.trunc(maxx - minx / barspace) + 1;
            const barmax = Math.trunc((maxy - miny) / barspace);

            for (let i = 0; i < nbars; i++) {
              const index = i % this.renderTimes.windowSize;
              const val = this.renderTimes.get(index);
              const scale = Mathf.clamp(
                !this.renderTimes.hasEnoughData() ? randomSeed(BigInt(i)) : val / this.renderTimes.meanValue() - 0.5,
                0, 1,
              );

              const dst = scale > 0.8 ? this.colorRed : this.color;
              Draw.color(dst);
              const barHeight = Math.max(Math.trunc(scale * barmax), 1);
              const cx = maxx - barw / 2 - barpad - i * barspace;
              for (let j = 0; j < barmax; j++) {
                if (j >= barHeight) {
                  Draw.colorLerp(this.color, Color.black, 0.7);
                } else {
                  Draw.color(dst);
                }
                P.rect(cx, miny + j * barspace + barw / 2 + barpad, barw, barw);
              }
            }
            Draw.color(this.color);
          } else if (panei === 3) {
            const vx = floats[6]!, vy = floats[7]!;
            const vw = maxx - vx, vh = maxy - vy;
            const cx = vx + vw / 2, cy = vy + vh / 2;
            const vpad = 30 * s;
            const vcont = Math.min(vw, vh);
            const vsize = vcont - vpad * 2;
            const rx = Math.trunc(vx + vw / 2 - vsize / 2);
            const ry = Math.trunc(vy + vh / 2 - vsize / 2);
            const rw = Math.trunc(vsize), rh = Math.trunc(vsize);

            const vrad = vsize / 2 + vpad;

            // planet + bars
            if (!(H > W)) {
              const text = '<<ready>>';
              this.readyLayout.setText(font, text, 0, Align.left, this.color);

              if (this.readyLayout.width * 1.5 < vw) {
                P.circle(cx, cy, vsize / 2);

                if (rw > 0 && rh > 0) {
                  this.drawPlanet(P, rx, ry, rw, rh);
                }

                // Java's mesh render (Shaders.mesh) does not touch Draw's color
                // state — restore `color` so the markers below are not drawn in
                // the planet's colorRed.
                Draw.color(this.color);

                const points = 4;
                for (let i = 0; i < points; i++) {
                  const ang = (i * 360) / points + 45;
                  P.poly(cx + vrad * Mathf.cosDeg(ang), cy + vrad * Mathf.sinDeg(ang), 3, 20 * s, -ang);
                }

                Draw.color(Color.black);
                P.rect(cx, cy, this.readyLayout.width + 14 * s, this.readyLayout.height + 14 * s);

                P.text(font, this.readyLayout, cx - this.readyLayout.width / 2, cy + this.readyLayout.height / 2, this.color);

                Draw.color(this.color);

                P.rectOutline(cx - vcont / 2, cy - vcont / 2, vcont, vcont);

                P.line(vx, vy, vx, vy + vh);

                const pspace = 70 * s;
                const pcount = Math.trunc(vh / pspace / 2) + 2;
                const pw = (vw - vcont) / 2;
                const slope = pw / 2;

                // side bars for planet
                for (const i of SIGNS) {
                  const px = cx + i * (vcont / 2 + pw / 2);
                  const xleft = px - pw / 2, xright = px + pw / 2;

                  for (let j = -2; j < pcount * 2; j++) {
                    const py = vy + j * pspace * 2;
                    const ybot = py - slope, ytop = py + slope;
                    P.quad(
                      xleft, ybot,
                      xleft, ybot + pspace,
                      xright, ytop + pspace,
                      xright, ytop,
                    );
                  }
                }
              } else {
                // X
                P.line(vx, vy, vx + vw, vy + vh);
                P.line(vx, vy + vh, vx + vw, vy);
              }
            }

            // fill the triangle with some stuff
            const trispace = 70 * s, tpad = 5 * s;
            const tris = Math.trunc(vh / trispace) + 1;
            for (let tx = 0; tx < tris; tx++) {
              for (let ty = 0; ty < tris; ty++) {
                const trix = vx - trispace / 2 - trispace * tx - tpad;
                const triy = vy + vh - trispace / 2 - trispace * ty - tpad;

                Draw.color(
                  randomSeed(packLongInt(tx + 91, ty + 55)) < 0.5 * (1 - progress)
                    ? this.colorRed : this.color,
                );
                P.rect(trix, triy, trispace / 2.5 * 2, trispace / 2.5 * 2);
                Draw.color(Color.black);
                P.rect(trix, triy, (trispace / 2.5 / Math.SQRT2) * 2, (trispace / 2.5 / Math.SQRT2) * 2);
              }
            }
            Draw.color(this.color);
          }

          Draw.flush();
          Lines.polyline(P.clip, P.clip.length, true);
          panei++;
        }
      }
    }

    // middle display always has correct ratio, ignores viewport
    Draw.flush();
    raw.viewport(0, 0, canvas.width, canvas.height);
    Draw.proj(0, 0, W, H);
    w = W;
    h = H;

    const bspace = s * 100;
    const bsize = s * 80;
    const bars = Math.trunc(w / bspace / 2) + 1;
    const pscale = 1 / bars;
    const barScale = 1.5;

    Draw.color(Color.black);
    Fill.rect(w / 2, h / 2, w, bsize * barScale);
    Lines.stroke(stroke);
    Draw.color(this.color);
    // Java: Lines.rect(0, h/2 - bsize*barScale/2, w, bsize*barScale, 10, 0) — symmetric about h/2
    Lines.rect(0, h / 2 - (bsize * barScale) / 2, w, bsize * barScale, 10, 0);

    for (let i = 1; i < bars; i++) {
      const cx = i * bspace;
      const fract = 1 - (i - 1) / (bars - 1);
      const alpha = progress >= fract ? 1 : Mathf.clamp((pscale - (fract - progress)) / pscale, 0, 1);
      Draw.colorLerp(Color.black, this.color, alpha);

      for (const dir of SIGNS) {
        const width = bsize / 1.7;
        const skew = bsize / 2;

        const v = w / 2 + cx * dir - width / 2;
        // Java (y-up): rects(v + dir*skew, h/2, w, bsize/2, -dir*skew) puts each
        // half-band's skewed edge on the CENTER row. Fill.rects shifts its y+h
        // edge by +skew in both coordinate systems, so flipping to y-down (which
        // swaps which screen half each call covers) must also swap the x offset
        // and skew sign between the two calls — otherwise the chevrons mirror.
        Fill.rects(v, h / 2 - bsize / 2, width, bsize / 2, dir * skew);
        Fill.rects(v + dir * skew, h / 2, width, bsize / 2, -dir * skew);
      }
    }

    // centerpiece has different rendering
    const cFract = 1 - -1 / (bars - 1);
    const cAlpha = progress >= cFract ? 1 : Mathf.clamp((pscale - (cFract - progress)) / pscale, 0, 1);
    Draw.colorLerp(Color.black, this.color, cAlpha);
    Fill.squareRot(w / 2, h / 2, bsize / 3, 45);

    if (font != null) {
      const name = this.assets.current.toLowerCase();
      const key =
        name.includes('script') ? 'scripts'
          : name.includes('content') ? 'content'
            : name.includes('mod') ? 'mods'
              : name.includes('msav') || name.includes('maps') ? 'map'
                : name.includes('ogg') || name.includes('mp3') ? 'sound'
                  : name.includes('png') ? 'image'
                    : 'system';

      font.data.markupEnabled = true;
      font.color.set(PAL_ACCENT.r, PAL_ACCENT.g, PAL_ACCENT.b, PAL_ACCENT.a);
      const text =
        this.red + '[[[[ ' + key + ' ]]\n' +
        this.orange + '<' + Version.modifier + '  ' +
        (Version.build === 0 ? '[init]' : Version.buildString()) + '>';
      font.draw(text, w / 2, h - (h / 2 + 110 * s), PAL_ACCENT, Align.center);
    }

    // ── world-load status block (LoadingFragment role; null on boot) ──────────
    // Java: LoadingFragment.build() — "@loading" label between warning bars,
    // Bar text ((int)(progress * 100) + "%"); drawn here under the chevron band
    // in the default font (Styles.outlineLabel → Fonts.def).
    if (this.statusText != null) {
      const sfont = this.statusFont ?? Fonts.def;
      if (sfont != null) {
        sfont.data.markupEnabled = true;
        const label = bundle.has('loading') ? bundle.get('loading') : 'Loading...';
        const pct = Math.trunc(Mathf.clamp(this.statusProgress, 0, 1) * 100) + '%';
        // Java y-up rows below the band (h/2 - 110s is the band's lower edge):
        // status message at h/2 - 150s, label + percent at h/2 - 185s.
        sfont.draw(this.statusText, w / 2, h - (h / 2 - 150 * s), this.color, Align.center);
        sfont.draw(label + '  ' + pct, w / 2, h - (h / 2 - 185 * s), PAL_ACCENT, Align.center);
      }
    }

    Draw.flush();
  }

  /** Renders the planet grid wireframe (Shaders.mesh + Gl.lines in Java). */
  private drawPlanet(P: PanelClipper, rx: number, ry: number, rw: number, rh: number): void {
    Draw.color(this.colorRed);
    const fd = 1 / Math.tan(((42 * Math.PI) / 180) / 2);
    const aspect = rw / rh;
    const segs = this.gridSegments;
    for (let i = 0; i < segs.length; i += 6) {
      const p1 = projectToViewport(segs[i]!, segs[i + 1]!, segs[i + 2]!, fd, aspect, rw, rh);
      const p2 = projectToViewport(segs[i + 3]!, segs[i + 4]!, segs[i + 5]!, fd, aspect, rw, rh);
      if (p1 == null || p2 == null) continue;
      // sub-viewport → panel viewport coords
      P.line(rx + p1.x, ry + p1.y, rx + p2.x, ry + p2.y);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// FadeInFragment — port of mindustry.ui.fragments.FadeInFragment
// (black overlay fading out over 40 frames, built with the UI on ClientLoad)
// ─────────────────────────────────────────────────────────────────────────────

const FADE_IN_DURATION = 40;

export class FadeInElement extends Element {
  private time = 0;

  constructor() {
    super();
    this.setFillParent(true);
    this.touchable = 'disabled';
  }

  draw(_batch: SpriteBatch): void {
    void _batch;
    const g = Core.graphics;
    if (!g) return;
    Draw.color(0, 0, 0, Mathf.clamp(1 - this.time, 0, 1));
    Fill.crect(0, 0, g.width, g.height);
    Draw.color();
  }

  act(delta: number): void {
    void delta;
    super.act(delta);
    this.time += 1 / FADE_IN_DURATION;
    if (this.time > 1) this.remove();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// World-load overlay — the Control.playMap → UI.loadAnd → world.loadMap role
// (mindustry/core/Control.java L396-431, mindustry/core/UI.java L296-306).
//
// Java wraps the whole map-load body in `ui.loadAnd()`: the loading fragment
// covers the screen (touchable), the body runs 7 frames later, then the
// fragment hides with a 0.5s fade. This port shows the full LoadRenderer
// screen instead, driven by staged progress:
//   - each stage is a virtual AssetManager entry (assets.getCurrentLoading()
//     → the `[[ map ]]` center text; the asset-list pane lists the stages),
//   - progress creeps toward the running stage's target while it awaits —
//     exactly how assets.getProgress() advances during boot loading,
//   - the LoadingFragment's `@loading` label + Bar `NN%` text + a stage
//     status message are drawn under the chevron band,
//   - on finish the screen fades out via FadeInFragment (LoadingFragment's
//     fadeOut(0.5f) reveal).
// The main render loop calls worldLoad.renderFrame() every frame after the
// scene (ClientLauncher.update()'s `loader.draw()` position).
// ─────────────────────────────────────────────────────────────────────────────

export interface WorldLoadStage {
  /**
   * Virtual asset-manager name for the stage — drives assets.getCurrentLoading()
   * (the `[[ key ]]` center text: 'maps/x.msav' → "map") and the asset-list pane.
   */
  key: string;
  /** LoadingFragment-style status message shown under the chevron band. */
  status: string;
  /** The stage body (Java: the matching part of the loadAnd runnable). */
  run: () => void | Promise<void>;
}

/** Resolves after the next animation frame (or 100ms if the tab is hidden). */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => finish());
    }
    setTimeout(finish, 100);
  });
}

class WorldLoad {
  private loader: LoadRenderer | null = null;
  private assets: BootAssets | null = null;
  private stageTarget = 0;

  /** Whether the loading screen is up (the main render loop asks this). */
  get active(): boolean {
    return this.loader !== null;
  }

  /** Per-frame draw from the main render loop (after the scene draw). */
  renderFrame(): void {
    const loader = this.loader;
    const assets = this.assets;
    if (loader == null || assets == null) return;
    // Creep progress toward the running stage's target — mirrors
    // assets.getProgress() advancing as AssetManager.update() completes work.
    if (assets.progress < this.stageTarget) {
      assets.progress = Math.min(assets.progress + (this.stageTarget - assets.progress) * 0.06, this.stageTarget);
    }
    loader.statusProgress = assets.progress;
    try {
      loader.draw();
    } catch (e) {
      Log.err('worldload', `loading screen frame failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  /**
   * Runs the load `stages` under the LoadRenderer screen.
   * UI.loadAnd(): fragment up → (7f delay) → body → hide with fade.
   */
  async run(stages: WorldLoadStage[]): Promise<void> {
    if (stages.length === 0) return;
    if (this.loader != null) {
      // re-entrant call (a load started during a load): run without a
      // second overlay — the outer one keeps covering the screen.
      for (const s of stages) await s.run();
      return;
    }
    const graphics = Core.graphics;
    if (graphics == null || Draw.batch == null || Fonts.tech == null) {
      // no GL/fonts yet (early boot): plain run, no animation
      for (const s of stages) await s.run();
      return;
    }

    const gl = new GL(graphics.getGL());
    const assets = new BootAssets();
    for (const s of stages) assets.queue(s.key, 'WorldLoad');
    const loader = new LoadRenderer(gl, assets);
    loader.fontsReady = true;
    loader.statusFont = Fonts.def ?? Fonts.tech;
    this.assets = assets;
    this.loader = loader;

    // Block scene input while the loading screen is up (Java LoadingFragment:
    // t.touchable = Touchable.enabled over the whole screen).
    const input = Core.input as unknown as {
      getProcessor?: () => InputProcessor | null;
      setProcessor?: (p: InputProcessor | null) => void;
    } | null;
    const savedProcessor = input?.getProcessor?.call(input) ?? null;
    input?.setProcessor?.call(input, null);

    try {
      // Time.runTask(7f, ...): the fragment is visible for ~7 frames before
      // the load body starts — give the screen ≥2 frames at progress 0.
      const first = stages[0]!;
      assets.current = first.key;
      loader.statusText = first.status;
      this.stageTarget = 1 / stages.length;
      await nextPaint();
      await nextPaint();

      for (let i = 0; i < stages.length; i++) {
        const stage = stages[i]!;
        assets.current = stage.key;
        loader.statusText = stage.status;
        this.stageTarget = (i + 1) / stages.length;
        await stage.run();
        assets.complete(stage.key, 'WorldLoad');
        await nextPaint(); // ≥1 frame per stage so the chevron band advances
      }

      this.stageTarget = 1;
      assets.progress = 1;
      loader.statusProgress = 1;
      await nextPaint();
      await nextPaint();
    } finally {
      this.loader = null;
      this.assets = null;
      input?.setProcessor?.call(input, savedProcessor);
      // LoadingFragment.hide(): fadeOut(0.5f) — reveal the game through the
      // FadeInFragment's 40-frame black fade.
      const scene = Core.scene;
      if (scene != null) scene.add(new FadeInElement());
    }
  }
}

/** The world-load loading screen singleton (ui.loadAnd role). */
export const worldLoad = new WorldLoad();
