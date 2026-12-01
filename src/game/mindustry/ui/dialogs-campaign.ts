/**
 * dialogs-campaign.ts — PlanetDialog port (v159.7), FUNCTIONAL-BASIC pass.
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/PlanetDialog.java
 *   - full-screen `super("", Styles.fullDialog)` dialog, margin(0), a stack of:
 *     mainView (planet render) / mode-label table / buttons (back … sectorTop
 *     … tech tree) / planet-selection table (top-left scroll pane + campaign
 *     difficulty button) / expandTable (top-right sector list — only when a
 *     base exists).
 *   - rebuildButtons()/addBack()/addTech(): 200x54 bottom buttons.
 *   - updateSelected(): sectorTop (black6) — "[accent]<name>", rename button,
 *     accent divider, threat line and the "@sectors.launch" play button
 *     (growX/54f, Icon.play, disabled when locked / no launch candidate).
 *   - first-show "@campaign.select" dialog (serpulo/erekir planet images +
 *     description label + OK) when settings lacks "campaignselect" and no
 *     planet has a base — exactly the fresh-install state of this port.
 *     Java PlanetDialog.java L182-223: it opens ON TOP of this dialog with
 *     the SUN solar system behind it (L189 state.planet = Planets.sun — no
 *     sector grid/sectorTop underneath); OK switches to the chosen planet,
 *     looks at + selects its start sector, and hides only the select dialog.
 *     The select dialog owns its own closing; ESC does nothing while it is
 *     up (modal swallows keys — Java has no closeOnBack on it).
 *   - camera: drag rotates around the planet (xscale 9 / yscale 10, polar
 *     clamp 1..179°), wheel zoom clamped to planet.minZoom..maxZoom; the
 *     planet slowly spins on its own axis (Java Planet.getRotation —
 *     rotateTime 24*60s; erekir is tidally locked to its orbit).
 *   - sector grid: wireframe in outlineColor with a mouse highlight
 *     (MeshBuilder.buildPlanetGrid + Shaders.planetGrid), ownership colors
 *     (Team.sharded/crux/derelict chain, PlanetDialog.renderSectors
 *     L451-500), launch arcs (renderOverProjections L503-513).
 *
 * Web-port substitutions (no 3D renderer on this pass):
 * - PlanetRenderer (HexMesh + shaders + bloom + skybox) is replaced by an
 *   orthographic 2D projection of the REAL PlanetGrid: mindustry's
 *   icosahedral geodesic grid (PlanetGrid.java) is ported 1:1 below, and
 *   sector tiles are projected front-on from the camera direction. Sector
 *   fills use Java's exact colors (shadowColor 0,0,0,0.7; selectable start
 *   sector = Team.derelict pulsed toward white; hover = accent 0.5; selected
 *   = accent stroke) at the outlineRad 1.17 shell radius, like Java's fills.
 * - The planet sphere itself is drawn from the pre-rendered
 *   sprites/planets/<name>.png (Java uses these same textures for the
 *   campaign-select buttons; the in-game sphere is procedural HexMesh).
 * - Sector presets are the vanilla tables: serpulo.json sector map +
 *   SectorPresets.java difficulties (erekir has explicit sector ids);
 *   only the alwaysUnlocked start sector (Ground Zero / The Onset) is
 *   selectable — identical to a fresh Java install (no bases, no research).
 * - Launch ("@sectors.launch") really launches the sector (W8-I1b): the
 *   web equivalent of control.playSector — the bundled preset sector map
 *   (maps/<planet>/<preset>.msav — the very file Java's FileMapGenerator
 *   reads) is loaded through startGame with rules.sector stamped and the
 *   campaign rules (difficulty) applied. Sector saves/bases are not ported:
 *   every launch starts a fresh sector (Java behavior for an unsaved sector).
 * - "@campaign.difficulty" opens the CampaignRulesDialog port (difficulty +
 *   per-planet checks, persisted to settings "<planet>-campaign-rules").
 * - Tech tree button shows a placeholder note (ResearchDialog not ported yet
 *   — W9-T2 will wire the real tree).
 * - Sector rename works in-memory.
 * - Not ported (noted for the campaign wave): 3D planet meshes, atmosphere,
 *   skybox, sector saves/bases/invasions, tech-tree gating of preset sectors,
 *   planet spin (getRotation), interplanetary launch mode, SectorSelectDialog,
 *   sector icons on tiles, the planet "act()" preset flyovers.
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { Label, TextField, TextButton, Button, ButtonGroup, ScrollPane } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { Element, Align } from '@/game/arc/scene/element';
import { Vec2 } from '@/game/arc/util/math';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { KeyCode } from '@/game/arc/input/input';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Team } from '@/game/mindustry/core/teams';
import { state, Gamemode } from '@/game/mindustry/core/state';
import { ContentType, content } from '@/game/mindustry/core/content';
import type { SectorPreset } from '@/game/mindustry/type/types';
import { maps } from '@/game/mindustry/maps/maps';
import { GameMap } from '@/game/mindustry/maps/maps';
import { MapIO } from '@/game/mindustry/io/mapio';
import { Fi } from '@/game/arc/files/fi';
import { Styles, Pal } from './styles';
import { Icon, Iconc } from './icons';
import { showResearchDialog } from './dialogs-techtree';

// ---------------------------------------------------------------------------
// localized text helpers (local copies — this module must not import ui.ts)
// ---------------------------------------------------------------------------

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  return b.has(key) ? b.get(key) : (def ?? key);
}

/** Local UI.showInfo — centered text + OK. */
function showInfo(info: string): void {
  const dialog = new Dialog('');
  const cell = dialog.cont.margin(15).add(info).width(400).wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.button(bundleGet('ok'), () => dialog.hide()).size(110, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

/** Local UI.showTextInput (desktop branch). */
function showTextInput(titleText: string, text: string, textLength: number, def: string, confirmed: (text: string) => void): void {
  const dialog = new Dialog(titleText);
  dialog.cont.margin(30).add(text).padRight(6);
  const field = new TextField(def);
  field.setMaxLength(textLength);
  dialog.cont.add(field).size(330, 50).padTop(8);
  dialog.cont.row();
  dialog.cont.button(bundleGet('cancel'), () => dialog.hide()).size(120, 54).pad(4);
  dialog.cont.button(bundleGet('ok'), () => {
    dialog.hide();
    confirmed(field.getText());
  }).size(120, 54).pad(4);
  dialog.closeOnBack();
  dialog.show();
}


/** Fading toast at the top of the screen (UI.showInfoFade shape). */
function showInfoFade(info: string, duration = 5): void {
  const table = new Table();
  table.touchable = 'disabled';
  table.setFillParent(true);
  let life = duration;
  table.update(() => {
    life -= Time.delta / 60;
    table.color.a = Mathf.clamp(life / (duration * 0.15), 0, 1);
    if (life <= 0) table.remove();
  });
  const cell = table.top().add(info);
  const label = cell.get();
  if (label instanceof Label) label.setStyle(Styles.outlineLabel);
  cell.padTop(10);
  Core.scene?.add(table);
}

/** arc Table.button(text, image, style, clicked) — typed-overload helper. */
function textIconButton(
  table: Table, text: string, image: Drawable, style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: Drawable, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

// ---------------------------------------------------------------------------
// Vec3 (arc.math.geom.Vec3 subset used by PlanetGrid/camera math)
// ---------------------------------------------------------------------------

class V3 {
  constructor(public x = 0, public y = 0, public z = 0) {}

  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  setv(o: V3): this { return this.set(o.x, o.y, o.z); }
  cpy(): V3 { return new V3(this.x, this.y, this.z); }
  add(o: V3): this { this.x += o.x; this.y += o.y; this.z += o.z; return this; }
  len(): number { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  nor(): this { const l = this.len(); if (l !== 0) { this.x /= l; this.y /= l; this.z /= l; } return this; }
  scl(s: number): this { this.x *= s; this.y *= s; this.z *= s; return this; }
  dst(o: V3): number { return Math.sqrt((this.x - o.x) ** 2 + (this.y - o.y) ** 2 + (this.z - o.z) ** 2); }

  /** arc Vec3.setLength. */
  setLength(len: number): this {
    const l = this.len();
    return l === 0 ? this : this.scl(len / l);
  }

  static dot(a: V3, b: V3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
  static cross(a: V3, b: V3, out: V3): V3 {
    return out.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }

  /** arc Vec3.angle(Vec3) — degrees between the two vectors. */
  angleTo(o: V3): number {
    const d = V3.dot(this, o) / (this.len() * o.len());
    return Math.acos(Mathf.clamp(d, -1, 1)) * Mathf.degRad;
  }

  /** arc Vec3.rotate(axis, degrees) — Rodrigues rotation (axis must be unit). */
  rotate(axis: V3, deg: number): this {
    const rad = deg * Mathf.radiansDeg;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const kx = axis.x, ky = axis.y, kz = axis.z;
    const cx = ky * this.z - kz * this.y;
    const cy = kz * this.x - kx * this.z;
    const cz = kx * this.y - ky * this.x;
    const dot = kx * this.x + ky * this.y + kz * this.z;
    const nx = this.x * cos + cx * sin + kx * dot * (1 - cos);
    const ny = this.y * cos + cy * sin + ky * dot * (1 - cos);
    const nz = this.z * cos + cz * sin + kz * dot * (1 - cos);
    return this.set(nx, ny, nz);
  }
}

const V3_Y = new V3(0, 1, 0);

// ---------------------------------------------------------------------------
// ArcRand — exact port of arc.math.Rand (xorshift128+) so Mathf.randomSeed
// parity holds for the planet orbit offsets (arc/math/Rand.java)
// ---------------------------------------------------------------------------

class ArcRand {
  private seed0 = 0n;
  private seed1 = 0n;

  private static wrap(x: bigint): bigint { return BigInt.asIntN(64, x); }

  /** Java >>> (unsigned right shift on a 64-bit long). */
  private static ushr(x: bigint, n: bigint): bigint {
    return ArcRand.wrap(BigInt.asUintN(64, x) >> n);
  }

  /** Java Rand.murmurHash3. */
  private static murmurHash3(x: bigint): bigint {
    x = ArcRand.wrap(x);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    x = ArcRand.wrap(x * 0xff51afd7ed558ccdn);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    x = ArcRand.wrap(x * 0xc4ceb9fe1a85ec53n);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    return x;
  }

  setSeed(seed: bigint): void {
    const s = seed === 0n ? -9223372036854775808n : seed; // Long.MIN_VALUE
    const seed0 = ArcRand.murmurHash3(s);
    this.seed0 = seed0;
    this.seed1 = ArcRand.murmurHash3(seed0);
  }

  /** Java Rand.nextLong (xorshift128+). */
  nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = ArcRand.wrap(s1 ^ ArcRand.wrap(s1 << 23n));
    this.seed1 = ArcRand.wrap(s1 ^ s0 ^ ArcRand.ushr(s1, 17n) ^ ArcRand.ushr(s0, 26n));
    return ArcRand.wrap(this.seed1 + s0);
  }

  /** Java Rand.nextFloat: (float)((nextLong() >>> 40) * (1.0 / (1 << 24))). */
  nextFloat(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }
}

/** arc Mathf.randomSeed(seed, max) (Mathf.java L316-319). */
function randomSeedMax(seed: number, max: number): number {
  const r = new ArcRand();
  r.setSeed(BigInt(seed) * 99999n);
  return r.nextFloat() * max;
}

// ---------------------------------------------------------------------------
// Starfield — Java PlanetRenderer skybox (CubemapMesh "cubemaps/stars/",
// PlanetRenderer.java L38). The cubemap asset is not shipped on the web
// port, so a fixed seeded set of star directions is used instead; a skybox
// sits at infinity, so projecting the directions is equivalent.
// ---------------------------------------------------------------------------

interface Star {
  /** direction on the unit sphere. */
  v: V3;
  size: number;
  alpha: number;
}

const STARFIELD: Star[] = (() => {
  // any fixed seed stands in for the "8kmfuix03fw" cubemap seed
  const rand = new ArcRand();
  rand.setSeed(0x57a45eedn);
  const out: Star[] = [];
  for (let i = 0; i < 150; i++) {
    // uniform sphere distribution: z = 2u-1, θ = 2πv
    const z = rand.nextFloat() * 2 - 1;
    const th = rand.nextFloat() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    out.push({
      v: new V3(r * Math.cos(th), z, r * Math.sin(th)),
      size: 0.7 + rand.nextFloat() * rand.nextFloat() * 1.9,
      alpha: 0.2 + rand.nextFloat() * 0.65,
    });
  }
  return out;
})();

// ---------------------------------------------------------------------------
// PlanetGrid — 1:1 port of mindustry.graphics.g3d.PlanetGrid (geodesic grid)
// ---------------------------------------------------------------------------

class Ptile {
  static readonly empty = new Ptile(0, 0);
  id: number;
  edgeCount: number;
  tiles: Ptile[];
  corners: Corner[];
  edges: Edge[];
  v = new V3();

  constructor(id: number, edgeCount: number) {
    this.id = id;
    this.edgeCount = edgeCount;
    this.tiles = new Array<Ptile>(edgeCount);
    this.corners = new Array<Corner>(edgeCount);
    this.edges = new Array<Edge>(edgeCount);
  }
}

class Corner {
  id: number;
  tiles: Ptile[] = new Array<Ptile>(3);
  corners: Corner[] = new Array<Corner>(3);
  edges: Edge[] = new Array<Edge>(3);
  v = new V3();
  constructor(id: number) { this.id = id; }
}

class Edge {
  id: number;
  tiles: Ptile[] = new Array<Ptile>(2);
  corners: Corner[] = new Array<Corner>(2);
  constructor(id: number) { this.id = id; }
}

const GRID_CACHE: (PlanetGrid | null)[] = new Array(10).fill(null);

class PlanetGrid {
  size: number;
  tiles: Ptile[];
  corners: Corner[];
  edges: Edge[];

  protected constructor(size: number) {
    this.size = size;
    this.tiles = new Array(PlanetGrid.tileCount(size));
    for (let i = 0; i < this.tiles.length; i++) this.tiles[i] = new Ptile(i, i < 12 ? 5 : 6);
    this.corners = new Array(PlanetGrid.cornerCount(size));
    for (let i = 0; i < this.corners.length; i++) this.corners[i] = new Corner(i);
    this.edges = new Array(PlanetGrid.edgeCount(size));
    for (let i = 0; i < this.edges.length; i++) this.edges[i] = new Edge(i);
  }

  static tileCount(size: number): number { return 10 * 3 ** size + 2; }
  static cornerCount(size: number): number { return 20 * 3 ** size; }
  static edgeCount(size: number): number { return 30 * 3 ** size; }

  static create(size: number): PlanetGrid {
    if (size < GRID_CACHE.length && GRID_CACHE[size] != null) return GRID_CACHE[size]!;
    const result = size === 0 ? PlanetGrid.initialGrid() : PlanetGrid.subdividedGrid(PlanetGrid.create(size - 1));
    if (size < GRID_CACHE.length) GRID_CACHE[size] = result;
    return result;
  }

  /** Shared empty grid for gridless planets (Java: Planet.grid == null —
   *  e.g. Planets.sun is built with the 3-arg ctor). hasGrid() → false. */
  static readonly empty: PlanetGrid = PlanetGrid.makeEmpty();

  private static makeEmpty(): PlanetGrid {
    const grid = new PlanetGrid(0);
    grid.tiles = [];
    grid.corners = [];
    grid.edges = [];
    return grid;
  }

  /** Java PlanetGrid.initialGrid() — icosahedron tables copied verbatim. */
  private static initialGrid(): PlanetGrid {
    const gx = -0.525731112119133606;
    const gz = -0.850650808352039932;

    const iTiles: Array<[number, number, number]> = [
      [-gx, 0, gz], [gx, 0, gz], [-gx, 0, -gz], [gx, 0, -gz],
      [0, gz, gx], [0, gz, -gx], [0, -gz, gx], [0, -gz, -gx],
      [gz, gx, 0], [-gz, gx, 0], [gz, -gx, 0], [-gz, -gx, 0],
    ];
    const iTilesP = [
      [9, 4, 1, 6, 11], [4, 8, 10, 6, 0], [11, 7, 3, 5, 9], [2, 7, 10, 8, 5],
      [9, 5, 8, 1, 0], [2, 3, 8, 4, 9], [0, 1, 10, 7, 11], [11, 6, 10, 3, 2],
      [5, 3, 10, 1, 4], [2, 5, 4, 0, 11], [3, 7, 6, 1, 8], [7, 2, 9, 0, 6],
    ];

    const grid = new PlanetGrid(0);
    for (const t of grid.tiles) t.v.set(...iTiles[t.id]);
    for (let t = 0; t < grid.tiles.length; t++) {
      for (let k = 0; k < 5; k++) grid.tiles[t].tiles[k] = grid.tiles[iTilesP[t][k]];
    }
    for (let i = 0; i < 5; i++) PlanetGrid.addCorner(i, grid, 0, iTilesP[0][(i + 4) % 5], iTilesP[0][i]);
    for (let i = 0; i < 5; i++) PlanetGrid.addCorner(i + 5, grid, 3, iTilesP[3][(i + 4) % 5], iTilesP[3][i]);
    PlanetGrid.addCorner(10, grid, 10, 1, 8);
    PlanetGrid.addCorner(11, grid, 1, 10, 6);
    PlanetGrid.addCorner(12, grid, 6, 10, 7);
    PlanetGrid.addCorner(13, grid, 6, 7, 11);
    PlanetGrid.addCorner(14, grid, 11, 7, 2);
    PlanetGrid.addCorner(15, grid, 11, 2, 9);
    PlanetGrid.addCorner(16, grid, 9, 2, 5);
    PlanetGrid.addCorner(17, grid, 9, 5, 4);
    PlanetGrid.addCorner(18, grid, 4, 5, 8);
    PlanetGrid.addCorner(19, grid, 4, 8, 1);

    // corners to corners
    for (const c of grid.corners) {
      for (let k = 0; k < 3; k++) {
        c.corners[k] = c.tiles[k].corners[(PlanetGrid.posTC(c.tiles[k], c) + 1) % 5]!;
      }
    }
    // new edges
    let nextEdge = 0;
    for (const t of grid.tiles) {
      for (let k = 0; k < 5; k++) {
        if (t.edges[k] == null) PlanetGrid.addEdge(nextEdge++, grid, t.id, iTilesP[t.id][k]);
      }
    }
    return grid;
  }

  /** Java PlanetGrid.subdividedGrid(). */
  private static subdividedGrid(prev: PlanetGrid): PlanetGrid {
    const grid = new PlanetGrid(prev.size + 1);
    const prevTiles = prev.tiles.length;
    const prevCorners = prev.corners.length;

    // old tiles
    for (let i = 0; i < prevTiles; i++) {
      grid.tiles[i].v.setv(prev.tiles[i].v);
      for (let k = 0; k < grid.tiles[i].edgeCount; k++) {
        grid.tiles[i].tiles[k] = grid.tiles[prev.tiles[i].corners[k]!.id + prevTiles]!;
      }
    }
    // old corners become tiles
    for (let i = 0; i < prevCorners; i++) {
      grid.tiles[i + prevTiles].v.setv(prev.corners[i].v);
      for (let k = 0; k < 3; k++) {
        grid.tiles[i + prevTiles].tiles[2 * k] = grid.tiles[prev.corners[i].corners[k]!.id + prevTiles]!;
        grid.tiles[i + prevTiles].tiles[2 * k + 1] = grid.tiles[prev.corners[i].tiles[k]!.id]!;
      }
    }
    // new corners
    let nextCorner = 0;
    for (const n of prev.tiles) {
      const t = grid.tiles[n.id]!;
      for (let k = 0; k < t.edgeCount; k++) {
        PlanetGrid.addCorner(nextCorner, grid, t.id, t.tiles[(k + t.edgeCount - 1) % t.edgeCount]!.id, t.tiles[k]!.id);
        nextCorner++;
      }
    }
    // connect corners
    for (const c of grid.corners) {
      for (let k = 0; k < 3; k++) {
        c.corners[k] = c.tiles[k].corners[(PlanetGrid.posTC(c.tiles[k], c) + 1) % c.tiles[k].edgeCount]!;
      }
    }
    // new edges
    let nextEdge = 0;
    for (const t of grid.tiles) {
      for (let k = 0; k < t.edgeCount; k++) {
        if (t.edges[k] == null) {
          PlanetGrid.addEdge(nextEdge, grid, t.id, t.tiles[k]!.id);
          nextEdge++;
        }
      }
    }
    return grid;
  }

  private static addCorner(id: number, grid: PlanetGrid, t1: number, t2: number, t3: number): void {
    const c = grid.corners[id]!;
    const t = [grid.tiles[t1]!, grid.tiles[t2]!, grid.tiles[t3]!];
    c.v.setv(t[0].v).add(t[1].v).add(t[2].v).nor();
    for (let i = 0; i < 3; i++) {
      t[i].corners[PlanetGrid.posTT(t[i], t[(i + 2) % 3]!)] = c;
      c.tiles[i] = t[i];
    }
  }

  private static addEdge(id: number, grid: PlanetGrid, t1: number, t2: number): void {
    const e = grid.edges[id]!;
    const t = [grid.tiles[t1]!, grid.tiles[t2]!];
    const c = [
      grid.corners[t[0].corners[PlanetGrid.posTT(t[0], t[1])]!.id]!,
      grid.corners[t[0].corners[(PlanetGrid.posTT(t[0], t[1]) + 1) % t[0].edgeCount]!.id]!,
    ];
    for (let i = 0; i < 2; i++) {
      t[i].edges[PlanetGrid.posTT(t[i], t[(i + 1) % 2]!)] = e;
      e.tiles[i] = t[i];
      c[i].edges[PlanetGrid.posCE(c[i], c[(i + 1) % 2]!)] = e;
      e.corners[i] = c[i];
    }
  }

  private static posTT(t: Ptile, n: Ptile): number {
    for (let i = 0; i < t.edgeCount; i++) if (t.tiles[i] === n) return i;
    return -1;
  }

  private static posTC(t: Ptile, c: Corner): number {
    for (let i = 0; i < t.edgeCount; i++) if (t.corners[i] === c) return i;
    return -1;
  }

  private static posCE(c: Corner, n: Corner): number {
    for (let i = 0; i < 3; i++) if (c.corners[i] === n) return i;
    return -1;
  }
}

// ---------------------------------------------------------------------------
// Planet / Sector model (vanilla v159.7 data)
// ---------------------------------------------------------------------------

interface PresetInfo {
  name: string;
  difficulty: number;
  alwaysUnlocked: boolean;
  requireUnlock: boolean;
}

/**
 * Java SectorPreset captureWave values (core/assets: SectorPresets.java) — 0
 * (unset) means the sector counts as an enemy base on an unsaved sector
 * (Java Sector.hasEnemyBase, Sector.java L144-146).
 */
const PRESET_CAPTURE_WAVE: Record<string, number> = {
  // serpulo
  groundZero: 10, testingGrounds: 33, frozenForest: 15, biomassFacility: 20,
  taintedWoods: 33, crateredBattleground: 20, ruinousShores: 30, facility32m: 25,
  windsweptIslands: 30, stainedMountains: 30, coastline: 30, weatheredChannels: 40,
  sunkenPier: 50, tarFields: 40, impact0078: 45, desolateRift: 18, nuclearComplex: 50,
  // erekir
  intersect: 9, ravine: 24, crevice: 46, karst: 10,
};

/**
 * Java TechTree preset parents (SerpuloTechTree.java L450-451: groundZero →
 * frozenForest; ErekirTechTree.java L377-378: onset → aegis). PlanetDialog
 * canSelect (L429-432) allows presets whose techNode.parent content is
 * unlocked — on a fresh save that is exactly these two sectors.
 */
const PRESET_TECH_PARENTS: Record<string, string> = {
  frozenForest: 'groundZero',
  aegis: 'onset',
};

/**
 * serpulo presets — sector ids from core/assets/planets/serpulo.json,
 * difficulties from SectorPresets.java (+ SectorSubmissions late presets).
 */
const SERPULO_PRESETS: Record<number, PresetInfo> = {
  97: { name: 'windsweptIslands', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  223: { name: 'stainedMountains', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  166: { name: 'weatheredChannels', difficulty: 9, alwaysUnlocked: false, requireUnlock: true },
  213: { name: 'extractionOutpost', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  164: { name: 'coastline', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  165: { name: 'navalFortress', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  86: { name: 'frontier', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  173: { name: 'sunkenPier', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  170: { name: 'groundZero', difficulty: 1, alwaysUnlocked: true, requireUnlock: true },
  143: { name: 'mycelialBastion', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  219: { name: 'crateredBattleground', difficulty: 2, alwaysUnlocked: false, requireUnlock: true },
  65: { name: 'facility32m', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  75: { name: 'atolls', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  142: { name: 'overgrowth', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  169: { name: 'testingGrounds', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  64: { name: 'frozenForest', difficulty: 2, alwaysUnlocked: false, requireUnlock: true },
  204: { name: 'littoralShipyard', difficulty: 9, alwaysUnlocked: false, requireUnlock: true },
  98: { name: 'saltFlats', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  145: { name: 'taintedWoods', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  85: { name: 'infestedCanyons', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  271: { name: 'desolateRift', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  228: { name: 'nuclearComplex', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  41: { name: 'ruinousShores', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  217: { name: 'planetaryTerminal', difficulty: 10, alwaysUnlocked: false, requireUnlock: true },
  266: { name: 'impact0078', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  214: { name: 'perilousHarbor', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  95: { name: 'fallenVessel', difficulty: 8, alwaysUnlocked: false, requireUnlock: false },
  221: { name: 'fungalPass', difficulty: 2, alwaysUnlocked: false, requireUnlock: true },
  99: { name: 'tarFields', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  23: { name: 'biomassFacility', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  264: { name: 'geothermalStronghold', difficulty: 10, alwaysUnlocked: false, requireUnlock: false },
  54: { name: 'cruxscape', difficulty: 10, alwaysUnlocked: false, requireUnlock: false },
};

/** erekir presets — SectorPresets.java (explicit sector ids). */
const EREKIR_PRESETS: Record<number, PresetInfo> = {
  10: { name: 'onset', difficulty: 1, alwaysUnlocked: true, requireUnlock: true },
  88: { name: 'aegis', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  41: { name: 'lake', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  36: { name: 'intersect', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  14: { name: 'atlas', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  19: { name: 'split', difficulty: 2, alwaysUnlocked: false, requireUnlock: true },
  29: { name: 'basin', difficulty: 6, alwaysUnlocked: false, requireUnlock: true },
  25: { name: 'marsh', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  30: { name: 'peaks', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  39: { name: 'ravine', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  43: { name: 'caldera-erekir', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  18: { name: 'stronghold', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  3: { name: 'crevice', difficulty: 6, alwaysUnlocked: false, requireUnlock: true },
  58: { name: 'siege', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  37: { name: 'crossroads', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  5: { name: 'karst', difficulty: 9, alwaysUnlocked: false, requireUnlock: true },
  12: { name: 'origin', difficulty: 10, alwaysUnlocked: false, requireUnlock: true },
};

class CampaignSector {
  /** Java Sector.info.name (rename persists in-session only). */
  customName: string | null = null;

  /** Java SectorPreset.captureWave (resolved from PRESET_CAPTURE_WAVE). */
  readonly captureWave: number;

  constructor(readonly planet: CampaignPlanet, readonly tile: Ptile, readonly preset: PresetInfo | null) {
    this.id = tile.id;
    this.captureWave = preset != null ? (PRESET_CAPTURE_WAVE[preset.name] ?? 0) : 0;
    // Java Planet.updateSectorThreat: clamp(preset.difficulty / 10) for
    // requireUnlock presets; 0.3..1.2 procedural otherwise (fresh state: 0.5)
    this.threat = preset != null
      ? Mathf.clamp(preset.difficulty / 10, 0, 1)
      : 0.5;
  }

  readonly id: number;
  readonly threat: number;

  hasBase(): boolean { return false; }

  /** Java Sector.hasEnemyBase (Sector.java L144-146): procedural attack
   *  sectors (generateEnemyBase — serpulo.json attackSectors, not shipped on
   *  the web port) or presets with captureWave == 0 on an unsaved sector.
   *  The save clause is always true here (no campaign saves). */
  hasEnemyBase(): boolean {
    return (this.preset != null && this.captureWave === 0);
  }

  /** Java Sector.unlocked(). */
  unlocked(): boolean { return this.preset != null && this.preset.alwaysUnlocked; }

  /** Java Sector.name(). */
  name(): string {
    if (this.preset != null && this.customName == null
      && (this.preset.requireUnlock /* || preset.showHidden */)) {
      return bundleGet(`sector.${this.preset.name}.name`, this.preset.name);
    }
    return this.customName == null ? String(this.id) : this.customName;
  }

  /** Java Sector.displayThreat(). */
  displayThreat(): string {
    const step = 0.25;
    const threats = ['low', 'medium', 'high', 'extreme', 'eradication'];
    const color = Color.white.cpy().lerp(Color.scarlet, Math.round(this.threat / step) * step);
    return `[#${color.toString().slice(1)}]${bundleGet(`threat.${threats[Math.min(Math.trunc(this.threat / step), threats.length - 1)]}`)}`;
  }
}

/** Extra renderer data for a CampaignPlanet (Java Planet fields). */
interface PlanetRenderInfo {
  /** Java content planet id (Planets.load order) — spin offset seed. */
  contentId: number;
  /** Java Planet.rotateTime (Planet.java L77; both ported planets use the default). */
  rotateTime?: number;
  /** Java Planet.tidalLock (Planets.java — erekir). */
  tidalLock?: boolean;
  /** Java Planet.atmosphereColor hex (Planets.java L52/L130). */
  atmosphereColor: string;
  /** Java Planet.atmosphereRadIn/RadOut (Planets.java L55-56/L133-134). */
  atmosphereRadIn?: number;
  atmosphereRadOut?: number;
}

class CampaignPlanet {
  readonly grid: PlanetGrid;
  readonly sectors: CampaignSector[] = [];

  /** Java Planet.getRotation (Planet.java L355-363) — own-axis spin in
   *  degrees. The mesh AND the sector grid render in this rotated frame
   * (Planet.getTransform), so the planet appears to slowly rotate when idle;
   * lookAt/project compensate with the inverse. */
  readonly rotateTime: number;
  readonly tidalLock: boolean;
  readonly contentId: number;
  readonly atmosphereColor: Color;
  readonly atmosphereRadIn: number;
  readonly atmosphereRadOut: number;
  /** Java Planet.hasAtmosphere (Planet.java L113). */
  readonly hasAtmosphere = true;

  /** Presets selectable on a fresh save (Java canSelect tech-parent rule,
   *  PlanetDialog.java L429-432 — parent content unlocked = alwaysUnlocked). */
  readonly selectablePresets: Set<string> = new Set();

  constructor(
    readonly name: 'serpulo' | 'erekir' | 'sun',
    readonly sectorSize: number,
    readonly startSector: number,
    readonly presets: Record<number, PresetInfo>,
    readonly allowLaunchToNumbered: boolean,
    readonly allowCampaignRules: boolean,
    readonly minZoom: number,
    readonly maxZoom: number,
    readonly iconColor: Color,
    /** Java Planet.allowSectorInvasion (Planets.java — serpulo only). */
    readonly allowSectorInvasion: boolean,
    /** Java Planet.showRtsAIRule (Planets.java — serpulo only). */
    readonly showRtsAIRule: boolean,
    /** Java Planet.clearSectorOnLose (Planets.java — erekir). */
    readonly clearSectorOnLose: boolean,
    /** Java Planet.radius (sun = 4f; grid planets render at unit radius). */
    readonly radius = 1,
    /** gridless planets (the sun) use PlanetGrid.empty — Java grid == null. */
    gridless = false,
    renderInfo?: PlanetRenderInfo,
  ) {
    this.grid = gridless ? PlanetGrid.empty : PlanetGrid.create(sectorSize);
    for (const tile of this.grid.tiles) {
      this.sectors.push(new CampaignSector(this, tile, presets[tile.id] ?? null));
    }
    this.rotateTime = renderInfo?.rotateTime ?? 24 * 60;
    this.tidalLock = renderInfo?.tidalLock ?? false;
    this.contentId = renderInfo?.contentId ?? 0;
    this.atmosphereColor = new Color().setHex(renderInfo?.atmosphereColor ?? 'ffffff');
    this.atmosphereRadIn = renderInfo?.atmosphereRadIn ?? 0.02;
    this.atmosphereRadOut = renderInfo?.atmosphereRadOut ?? 0.3;
    for (const preset of Object.values(presets)) {
      if (preset.alwaysUnlocked) this.selectablePresets.add(preset.name);
      const parent = PRESET_TECH_PARENTS[preset.name];
      if (parent != null && presets[parent]?.alwaysUnlocked) this.selectablePresets.add(preset.name);
    }
  }

  texture: TextureRegion | null = null;

  /** Lazy lookup (Java Planet extends UnlockableContent → localizedName from bundle at
   * content init, AFTER bundle load). This wrapper is constructed at module-init time,
   * before loadBundles() runs, so the name must resolve lazily — not in the ctor.
   * W9-A5: was a ctor-captured field → raw "serpulo"/"erekir" on the planet buttons. */
  get localizedName(): string {
    return bundleGet(`planet.${this.name}.name`, this.name);
  }

  /** Java Planet.getStartSector(). */
  getStartSector(): CampaignSector { return this.sectors[this.startSector] ?? this.sectors[0]; }

  hasGrid(): boolean { return this.grid.tiles.length > 1; }

  /**
   * Java Planet.getRotation (Planet.java L355-363): own-axis rotation in
   * degrees from universe time. Tidally locked planets face their parent
   * (erekir → -orbitAngle + 90); others spin once per rotateTime (24 min)
   * with a per-id random offset (Mathf.randomSeed(id+1, 360)).
   */
  getRotation(): number {
    const seconds = Time.millis() / 1000;
    if (this.tidalLock) {
      const child = SUN_CHILDREN.find((c) => c.name === this.name);
      // no orbit data → static (never happens for the ported planets)
      return child != null ? (360 - sunOrbitAngle(child, seconds) + 90) % 360 : 0;
    }
    const offset = randomSeedMax(this.contentId + 1, 360);
    return (offset + seconds / (this.rotateTime / 360)) % 360;
  }
}

/** Pre-rendered planet textures (Java loads these for the select dialog). */
const planetTextures: Partial<Record<string, TextureRegion>> = {};
let planetTexturesRequested = false;

function loadPlanetTextures(): void {
  const gl = Draw.batch?.gl;
  if (gl == null) return; // retried on later calls (e.g. dialog show)
  if (planetTexturesRequested) return;
  planetTexturesRequested = true;
  for (const name of ['serpulo', 'erekir'] as const) {
    void fetch(`/assets/sprites/planets/${name}.png`)
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (blob == null) return;
        const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
        const tex = Texture.fromImage(gl.raw, bmp);
        bmp.close();
        const region = new TextureRegion();
        region.texture = tex;
        region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
        region.width = tex.width; region.height = tex.height;
        planetTextures[name] = region;
        for (const planet of planets) {
          if (planet.name === name) planet.texture = region;
        }
      })
      .catch(() => { /* texture stays null — fallback circle is drawn */ });
  }
}

/** PlanetRenderer color constants. */
const OUTLINE_COLOR = Pal.accent.cpy().aof(1);
const HOVER_COLOR = Pal.accent.cpy().aof(0.5);
const BORDER_COLOR = Pal.accent.cpy().aof(0.3);
const SHADOW_COLOR = new Color(0, 0, 0, 0.7);
/** PlanetRenderer.outlineRad — the sector grid shell radius multiplier. */
const OUTLINE_RAD = 1.17;

// ---------------------------------------------------------------------------
// planet view element (mainView — Java: anonymous Element with draw())
// ---------------------------------------------------------------------------

interface ProjectedSector {
  sector: CampaignSector;
  /** flat [x,y, x,y, ...] polygon at the outline shell radius. */
  poly: number[];
  center: { x: number; y: number };
}

class PlanetView extends Element {
  /** projected geometry of the visible hemisphere (recomputed each frame). */
  projected: ProjectedSector[] = [];

  constructor(private readonly dialog: PlanetDialogImpl) {
    super();
    this.touchable = 'enabled';

    // Java PlanetDialog tap: select hovered (when canSelect), double-tap plays
    this.clicked(() => {
      const local = this.stageToLocalCoordinates(new Vec2(Core.input?.mouseX ?? 0, Core.input?.mouseY ?? 0));
      const hit = this.pick(local.x, local.y);
      if (hit != null && this.dialog.canSelect(hit)) {
        if (this.dialog.hoverSector === hit && this.dialog.selected === hit) {
          this.dialog.playSelected();
        } else {
          this.dialog.selectSector(hit);
        }
      }
    });

    // Java PlanetDialog.dragged() — rotate camera around the planet
    // (PlanetDialog.java L114-138). NOTE: arc Vec3.rotate(axis, deg) applies
    // R(-deg) (verified from Mat.setToRotation column-major math) while this
    // port's V3.rotate applies R(+deg), so the arc-sign is negated here to
    // match Java exactly: dragging right moves the surface right (grab feel).
    this.dragged((cx, cy) => {
      const pos = this.dialog.camPos;
      const upV = pos.angleTo(V3_Y);
      const xscale = 9, yscale = 10;
      const margin = 1;
      // scale X speed by polar coordinate
      const speed = 1 - Math.abs(upV - 90) / 90;
      pos.rotate(V3_Y, -cx / xscale * speed);
      // clamp vertical rotation (port scene is y-down → negate the delta to
      // match Java's y-up drag semantics)
      let amount = -cy / yscale;
      amount = Mathf.clamp(upV + amount, margin, 180 - margin) - upV;
      const horiz = V3_Y.cpy().rotate(this.dialog.camDir(), -90);
      pos.rotate(horiz, -amount);
    });
  }

  act(delta: number): void {
    super.act(delta);

    // Java mainView.act() (PlanetDialog.java L673-676): keep scroll focus on
    // this dialog so the wheel zooms the planet, unless a ScrollPane is
    // currently hovered (the planet list).
    const scene = Core.scene;
    if (scene != null && this.dialog.isShown() && scene.getDialog() === this.dialog) {
      let el: Element | null = scene.getHoverElement();
      let inPane = false;
      while (el != null) {
        if (el instanceof ScrollPane) { inPane = true; break; }
        el = el.parent;
      }
      if (!inPane) scene.setScrollFocus(this.dialog);
    }

    // hover pick (Java: hovered = planet.getSector(cam.getMouseRay()))
    const input = Core.input;
    if (input != null && this.dialog.isShown() && this.width > 0) {
      const local = this.stageToLocalCoordinates(new Vec2(input.mouseX, input.mouseY));
      this.dialog.hoverSector = this.pick(local.x, local.y);
    }
  }

  /** Point-in-polygon hit test over the projected front hemisphere. */
  pick(x: number, y: number): CampaignSector | null {
    for (const p of this.projected) {
      if (pointInPoly(x, y, p.poly)) return p.sector;
    }
    return null;
  }

  /** Camera-space → screen projection for a planet-LOCAL direction: applies
   *  the planet spin (Java: everything renders inside getTransform() =
   *  rotate(Y, getRotation()), Planet.java L406-408) then the ortho basis. */
  private project(v: V3, spin: number, dir: V3, right: V3, up: V3, radius: number, cx: number, cy: number): { x: number; y: number } {
    this.projTmp.setv(v).rotate(V3_Y, spin);
    return {
      x: cx + V3.dot(this.projTmp, right) * radius,
      y: cy - V3.dot(this.projTmp, up) * radius,
    };
  }

  // scratch vectors (per-frame rotation math — no allocation churn)
  private readonly projTmp = new V3();
  private readonly edgeA = new V3();
  private readonly edgeB = new V3();
  private readonly edgeMid = new V3();
  private readonly mouseDir = new V3();

  draw(batch: SpriteBatch): void {
    void batch;
    const d = this.dialog;
    const planet = d.planet;
    if (planet == null) return;

    const w = this.width, h = this.height;
    if (w <= 0 || h <= 0) return;

    // Java PlanetRenderer.renderTransparent (PlanetRenderer.java L157-159):
    // sector rendering requires hasGrid() — a gridless planet (the sun) only
    // shows the solar system (sun + orbit rings + children).
    if (!planet.hasGrid()) {
      this.drawSolarSystem();
      return;
    }

    const cx = this.x + w / 2;
    const cy = this.y + h / 2;

    // Java: camPos.setLength((radius + camRadius) * 4 + (zoom-1) * radius * 2)
    const camDist = 4 + (d.zoomLerp - 1) * 2;
    const R = (h * 0.9) / camDist;
    const fillR = R * OUTLINE_RAD;

    const dir = d.camDir();
    let right = V3.cross(V3_Y, dir, new V3()).nor();
    if (!Number.isFinite(right.x) || right.len() < 0.001) right = new V3(1, 0, 0);
    const up = V3.cross(dir, right, new V3());

    const uiAlpha = d.uiAlpha;
    // Java Planet.getRotation — the whole grid renders in the spun frame
    // (the subtle idle auto-rotation: one revolution per rotateTime = 24 min)
    const spin = planet.getRotation();

    const prevColor = Draw.getColor().cpy();

    // ---- starfield backdrop (Java: CubemapMesh skybox "cubemaps/stars/",
    //      PlanetRenderer.render L88-102 — drawn first with depth mask off)
    this.drawStars(dir, right, up, cx, cy, Math.max(w, h) * 0.75);

    // ---- planet body (Java: procedural HexMesh; here the pre-rendered png)
    if (planet.texture != null) {
      Draw.color(Color.white);
      Draw.rect(planet.texture, cx, cy, R * 2, R * 2);
    } else {
      Draw.color(0.1, 0.1, 0.12, 1);
      Fill.circle(cx, cy, R);
      Draw.color(0.25, 0.25, 0.3, 1);
      Lines.stroke(2);
      Lines.circle(cx, cy, R);
    }

    // ---- project the visible hemisphere (spin-rotated like Java's transform)
    this.projected.length = 0;
    for (const sector of planet.sectors) {
      const tile = sector.tile;
      this.projTmp.setv(tile.v).rotate(V3_Y, spin);
      if (V3.dot(this.projTmp, dir) <= 0.001) continue;
      const poly: number[] = [];
      let px = 0, py = 0;
      for (const corner of tile.corners) {
        const p = this.project(corner.v, spin, dir, right, up, fillR, cx, cy);
        poly.push(p.x, p.y);
        px += p.x; py += p.y;
      }
      this.projected.push({ sector, poly, center: { x: px / tile.corners.length, y: py / tile.corners.length } });
    }

    // ---- sector fills + ownership colors (Java PlanetDialog.renderSectors,
    //      PlanetDialog.java L451-500: shadow fill for non-selectable sectors,
    //      drawSelection band in the team/derelict/gray/crux color otherwise)
    for (const p of this.projected) {
      const sector = p.sector;
      if (sector === d.selected) continue;

      if (d.canSelect(sector) || sector.unlocked()) {
        // L459-465 ownership color chain
        let color: Color | null;
        if (sector.hasBase()) {
          color = Team.sharded.color.cpy().lerp(Team.crux.color, sector.hasEnemyBase() ? 0.5 : 0);
        } else if (sector.preset != null && sector.preset.requireUnlock) {
          color = sector.preset.alwaysUnlocked // preset.unlocked() on a fresh save
            ? Team.derelict.color.cpy().lerp(Color.white, Mathf.absin(Time.globalTime, 10, 1))
            : Color.gray.cpy();
        } else if (sector.hasEnemyBase()) {
          color = Team.crux.color.cpy();
        } else {
          color = null;
        }
        if (color != null) {
          const destColor = color.mulFloat(0.8).aof(uiAlpha);
          drawSelectionOutline(p.poly, destColor, 0.026 * fillR);
        }
      } else {
        // planets.fill(sec, shadowColor * uiAlpha, -0.001f)
        Draw.color(0, 0, 0, 0.7 * uiAlpha);
        fillPoly(p.poly);
      }
    }

    // ---- sector grid wireframe (Java Planet.renderSectors L626-637: the
    //      gridMesh — MeshBuilder.buildPlanetGrid(grid, outlineColor,
    //      outlineRad·radius) — drawn as lines AFTER the fills, brightened
    //      near the mouse by Shaders.planetGrid's u_mouse uniform)
    if (uiAlpha > 0.01) {
      const hovered = d.hoverSector;
      const hasMouse = hovered != null;
      if (hasMouse) this.mouseDir.setv(hovered.tile.v).rotate(V3_Y, spin).nor();
      Lines.stroke(Math.max(1, 0.008 * R));
      for (const edge of planet.grid.edges) {
        this.edgeA.setv(edge.corners[0]!.v).rotate(V3_Y, spin);
        this.edgeB.setv(edge.corners[1]!.v).rotate(V3_Y, spin);
        if (V3.dot(this.edgeA, dir) <= 0.01 || V3.dot(this.edgeB, dir) <= 0.01) continue;
        let alpha = 0.13;
        if (hasMouse) {
          // planetGrid shader approximation: lines brighten toward u_mouse
          this.edgeMid.setv(this.edgeA).add(this.edgeB).nor();
          const ang = this.edgeMid.angleTo(this.mouseDir);
          alpha += 0.55 * Math.max(0, 1 - ang / 40);
        }
        Draw.color(OUTLINE_COLOR.r, OUTLINE_COLOR.g, OUTLINE_COLOR.b, alpha * uiAlpha);
        Lines.line(
          cx + V3.dot(this.edgeA, right) * fillR, cy - V3.dot(this.edgeA, up) * fillR,
          cx + V3.dot(this.edgeB, right) * fillR, cy - V3.dot(this.edgeB, up) * fillR,
        );
      }
    }

    // ---- atmosphere rim (Java Planet.drawAtmosphere, Planet.java L537-553:
    //      additive fresnel shell between radius·(1+atmosphereRadIn) and
    //      radius·(1+atmosphereRadOut) in atmosphereColor — approximated
    //      with additive ring bands)
    if (planet.hasAtmosphere) {
      const atm = planet.atmosphereColor;
      const inner = R * (1 + planet.atmosphereRadIn);
      const outer = R * (1 + planet.atmosphereRadOut);
      const bands = 10;
      const bandW = (outer - inner) / bands;
      Draw.batch?.setBlendFunc(0x0302, 0x0001); // SRC_ALPHA, ONE — additive
      Lines.stroke(bandW + 0.75);
      for (let i = 0; i < bands; i++) {
        const t = (i + 0.5) / bands;
        Draw.color(atm.r, atm.g, atm.b, 0.22 * (1 - t) * (1 - t));
        Lines.circle(cx, cy, inner + bandW * (i + 0.5));
      }
      Draw.batch?.blend(); // Blending.normal
    }

    // ---- hover (fill + borders)
    const hovered = d.hoverSector;
    if (hovered != null && hovered !== d.selected) {
      const p = this.findProjected(hovered);
      if (p != null) {
        Draw.color(HOVER_COLOR.r, HOVER_COLOR.g, HOVER_COLOR.b, HOVER_COLOR.a * uiAlpha);
        fillPoly(p.poly);
        drawBorders(p.poly, BORDER_COLOR, uiAlpha, fillR - R);
      }
    }

    // ---- selected (stroke + borders)
    const selected = d.selected;
    if (selected != null) {
      const p = this.findProjected(selected);
      if (p != null) {
        drawSelectionOutline(p.poly, OUTLINE_COLOR.cpy().aof(uiAlpha), 0.04 * fillR);
        drawBorders(p.poly, BORDER_COLOR, uiAlpha, fillR - R);
      }
    }

    // ---- preset icons on unlocked tiles (Java renderProjections, iw = 16)
    const iw = 64 / 4;
    for (const p of this.projected) {
      const preset = p.sector.preset;
      if (preset == null) continue;
      const showIcon = preset.alwaysUnlocked && preset.requireUnlock;
      if (!showIcon) continue;
      const region = Core.atlas?.opt(`sector-${preset.name}`);
      if (region == null) continue;
      Draw.color(Color.white, uiAlpha);
      Draw.rect(region, p.center.x, p.center.y, iw, iw * region.height / region.width);
    }

    // ---- launch link arcs (Java PlanetDialog.renderOverProjections,
    //      L503-513: arc from the launcher sector to the hovered/selected
    //      one when it has no base — on this port the launcher is the
    //      persisted last-played sector of the planet)
    {
      const hoverOrSelect = d.hoverSector ?? d.selected;
      if (hoverOrSelect != null && !hoverOrSelect.hasBase() && d.canSelect(hoverOrSelect)) {
        const launchFrom = this.findLauncher(hoverOrSelect);
        if (launchFrom != null && hoverOrSelect !== launchFrom) {
          this.drawLaunchArc(launchFrom.tile.v, hoverOrSelect.tile.v, spin, right, up, cx, cy, R);
        }
      }
    }

    Draw.color(prevColor);
  }

  /**
   * Java PlanetDialog.findLauncher (PlanetDialog.java L437-444), fresh-save
   * branch: the launch sector is the last-played sector of this planet
   * (Java: Vars.state.getSector() while a campaign game runs; the port has
   * no in-game planet map, so the persisted "<planet>-last-sector" is the
   * equivalent).
   */
  private findLauncher(to: CampaignSector): CampaignSector | null {
    const d = this.dialog;
    if (to.planet !== d.planet) return null;
    const last = d.getLastSector();
    return last === to ? null : last;
  }

  /**
   * Java Planet.drawArcLine (Planet.java L663-690): quadratic bezier from a
   * to b lifted off the surface (higher when on opposite sides), with the
   * animated from→to color lerp of PlanetRenderer.drawArcLine (L186-188).
   */
  private drawLaunchArc(a: V3, b: V3, spin: number, right: V3, up: V3, cx: number, cy: number, scale: number): void {
    const from = Pal.accent.cpy();
    const to = Pal.accent.cpy().aof(0);
    // increase curve height when on opposite side of planet
    const dot = 1 - (V3.dot(a.cpy().nor(), b.cpy().nor()) + 1) / 2;
    const avg = b.cpy().add(a).scl(0.5);
    avg.setLength(1 * (1 + 1) + dot * 1.35); // radius·(1+length) + dot·1.35
    const p0 = a.cpy().setLength(OUTLINE_RAD);
    const p2 = b.cpy().setLength(OUTLINE_RAD);

    const pointCount = 25;
    let px = 0, py = 0;
    Lines.stroke(Math.max(1.4, 0.006 * scale));
    for (let i = 0; i <= pointCount; i++) {
      const f = i / pointCount;
      const u = 1 - f;
      // arc Bezier.bz3.valueAt: quadratic bezier
      const vx = u * u * p0.x + 2 * u * f * avg.x + f * f * p2.x;
      const vy = u * u * p0.y + 2 * u * f * avg.y + f * f * p2.y;
      const vz = u * u * p0.z + 2 * u * f * avg.z + f * f * p2.z;
      this.projTmp.set(vx, vy, vz).rotate(V3_Y, spin);
      const x = cx + V3.dot(this.projTmp, right) * scale;
      const y = cy - V3.dot(this.projTmp, up) * scale;
      if (i > 0) {
        // Tmp.c1.set(from).lerp(to, (f + Time.globalTime / timeScale) % 1f)
        Draw.color(from.cpy().lerp(to, (f + Time.globalTime / 80) % 1));
        Lines.line(px, py, x, y);
      }
      px = x; py = y;
    }
  }

  /**
   * Java skybox stars (PlanetRenderer.java L38: CubemapMesh(new
   * Cubemap("cubemaps/stars/"))): the cubemap asset is not shipped on the
   * web port, so a fixed seeded set of star directions is drawn as small
   * dots. A skybox sits at infinity — only directions matter — so the stars
   * pan correctly when the camera rotates.
   */
  private drawStars(dir: V3, right: V3, up: V3, cx: number, cy: number, dist: number): void {
    for (const star of STARFIELD) {
      if (V3.dot(star.v, dir) <= 0.02) continue; // behind the camera
      const x = cx + V3.dot(star.v, right) * dist;
      const y = cy - V3.dot(star.v, up) * dist;
      if (x < -4 || y < -4 || x > this.width + 4 || y > this.height + 4) continue;
      Draw.color(1, 1, 1, star.alpha);
      Fill.circle(x, y, star.size);
    }
  }

  private findProjected(sector: CampaignSector): ProjectedSector | null {
    for (const p of this.projected) if (p.sector === sector) return p;
    return null;
  }

  /**
   * Java PlanetRenderer.render with planet == Planets.sun (the backdrop of
   * the first-run "@campaign.select" dialog): sun glow at the origin
   * (SunMesh + bloom, approximated with layered circles), Pal.gray orbit
   * rings (PlanetRenderer.renderOrbit) and the child planets on their
   * XZ-plane orbits (renderPlanet recursion). Perspective is approximated
   * orthographically like the grid view; points behind the camera are culled.
   */
  private drawSolarSystem(): void {
    const d = this.dialog;
    const w = this.width, h = this.height;
    if (w <= 0 || h <= 0) return;
    const cx = this.x + w / 2;
    const cy = this.y + h / 2;

    // Java: camPos.setLength((radius + camRadius) * camLength
    //                           + (zoom-1) * (radius + camRadius) * 2)
    const camDist = SUN_RADIUS * 4 + (d.zoomLerp - 1) * SUN_RADIUS * 2;
    const scale = (h * 0.9) / camDist; // px per world unit (grid-branch shape)

    const dir = d.camDir();
    let right = V3.cross(V3_Y, dir, new V3()).nor();
    if (!Number.isFinite(right.x) || right.len() < 0.001) right = new V3(1, 0, 0);
    const up = V3.cross(dir, right, new V3());

    const seconds = Time.millis() / 1000;
    const prevColor = Draw.getColor().cpy();

    // ---- starfield backdrop (Java skybox — see drawStars)
    this.drawStars(dir, right, up, cx, cy, Math.max(w, h) * 0.75);

    // ---- sun body (Java SunMesh colors, Planets.java L29-41): a solid core
    // with a soft bloom halo (bloom itself is not portable). W9-A4a
    // cross-request: the halo is drawn additively and brighter/larger so the
    // sun reads through behind the first-run select dialog.
    const R = SUN_RADIUS * scale;
    Draw.batch?.setBlendFunc(0x0302, 0x0001); // SRC_ALPHA, ONE — additive
    const haloSteps = 10;
    for (let i = 0; i < haloSteps; i++) {
      const t = i / haloSteps; // 0 = outer halo … 1 = body edge
      Draw.color(SUN_COLORS[0]!.cpy().aof((0.1 + t * 0.5) * (1 - t * 0.45)));
      Fill.circle(cx, cy, R * (0.8 + 0.65 * (1 - t)));
    }
    Draw.batch?.blend();
    const coreSteps = 8;
    for (let i = 0; i < coreSteps; i++) {
      const t = i / coreSteps; // 0 = body edge … 1 = core
      Draw.color(SUN_COLORS[1]!.cpy().lerp(SUN_COLORS[SUN_COLORS.length - 1]!, t));
      Fill.circle(cx, cy, R * (0.85 - 0.55 * t));
    }

    // ---- orbit rings (Java PlanetRenderer.renderOrbit — Pal.gray line loops)
    if (d.uiAlpha > 0.02) {
      Draw.color(Pal.gray.r, Pal.gray.g, Pal.gray.b, d.uiAlpha);
      Lines.stroke(1);
      for (const child of SUN_CHILDREN) {
        if (!child.visible || child.orbitRadius <= 0) continue;
        const center = child.parentName != null
          ? sunChildWorldPos(SUN_CHILDREN.find((c) => c.name === child.parentName)!, seconds, new V3())
          : new V3();
        let run: number[] = [];
        const flush = (): void => {
          if (run.length >= 4) Lines.polyline(run, run.length, false);
          run = [];
        };
        const segs = 72;
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * 360 * Mathf.radiansDeg;
          const px = center.x + Math.cos(a) * child.orbitRadius;
          const pz = center.z + Math.sin(a) * child.orbitRadius;
          // V3.dot((px, 0, pz), dir) — cull segments behind the camera
          if (px * dir.x + pz * dir.z > camDist * 0.9) { flush(); continue; }
          run.push(cx + (px * right.x + pz * right.z) * scale,
            cy - (px * up.x + pz * up.z) * scale);
        }
        flush();
      }
    }

    // ---- child planets (Java PlanetRenderer.renderPlanet recursion)
    for (const child of SUN_CHILDREN) {
      if (!child.visible) continue;
      const pos = sunChildWorldPos(child, seconds, new V3());
      if (V3.dot(pos, dir) > camDist * 0.9) continue; // behind the camera
      const x = cx + V3.dot(pos, right) * scale;
      const y = cy - V3.dot(pos, up) * scale;
      const r = Math.max(child.radius * scale, 2.5);
      const tex = planetTextures[child.name];
      if (tex != null) {
        Draw.color(Color.white);
        Draw.rect(tex, x, y, r * 2, r * 2);
      } else {
        Draw.color(child.color);
        Fill.circle(x, y, r);
      }
    }

    Draw.color(prevColor);
  }
}

function pointInPoly(x: number, y: number, poly: number[]): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], yi = poly[i * 2 + 1];
    const xj = poly[j * 2], yj = poly[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function fillPoly(poly: number[]): void {
  Fill.polyBegin();
  for (let i = 0; i < poly.length; i += 2) Fill.polyPoint(poly[i], poly[i + 1]);
  Fill.polyEnd();
}

/** Java Planet.drawSelection — bright stroke band around the tile edge. */
function drawSelectionOutline(poly: number[], color: Color, stroke: number): void {
  Draw.color(color);
  Lines.stroke(Math.max(1, stroke));
  Lines.polyline(poly, poly.length, true);
}

/** Java Planet.drawBorders — pulsing rim between planet and shell radius. */
function drawBorders(poly: number[], base: Color, alpha: number, width: number): void {
  const color = base.cpy();
  color.a = (base.a + 0.3 + Mathf.absin(Time.globalTime, 5, 0.3)) * alpha;
  Draw.color(color);
  Lines.stroke(Math.max(1, width));
  Lines.polyline(poly, poly.length, true);
}

// ---------------------------------------------------------------------------
// the planet list (Java: Planets.serpulo/erekir + sun solar system)
// ---------------------------------------------------------------------------

function createPlanets(): CampaignPlanet[] {
  return [
    new CampaignPlanet(
      'serpulo', 3, 170, SERPULO_PRESETS,
      true, // allowLaunchToNumbered
      true, // allowCampaignRules (Java Planet ctor: isVanilla → true)
      0.5, 2,
      new Color().setHex('7d4dff'),
      true, // allowSectorInvasion (Planets.java L137)
      true, // showRtsAIRule (Planets.java L148)
      false, // clearSectorOnLose
      1,
      false,
      // content id 5 (Planets.load order); atmosphere 3c1b8f / 0.02 / 0.3
      // (Planets.java L130-134); rotateTime = default 24*60s
      { contentId: 5, atmosphereColor: '3c1b8f' },
    ),
    new CampaignPlanet(
      'erekir', 2, 10, EREKIR_PRESETS,
      false, // allowLaunchToNumbered
      true, // allowCampaignRules (Java Planet ctor: isVanilla → true)
      0.5, 2,
      new Color().setHex('ff9266'),
      false, // allowSectorInvasion
      false, // showRtsAIRule
      true, // clearSectorOnLose (Planets.java L65)
      1,
      false,
      // content id 1; tidalLock = true (Planets.java L57); atmosphere f07218
      // / 0.02 / 0.3 (Planets.java L52-56)
      { contentId: 1, tidalLock: true, atmosphereColor: 'f07218' },
    ),
  ];
}

const planets = createPlanets();

// ---------------------------------------------------------------------------
// the sun + solar system (Java Planets.sun — backdrop of the first-run
// "@campaign.select" dialog; PlanetDialog.java L189 state.planet = Planets.sun)
// ---------------------------------------------------------------------------

/** Java Planets.sun radius = 4f (Planets.java L29). */
const SUN_RADIUS = 4;
/** Java SunMesh palette (Planets.java L33-41, outer → inner). */
const SUN_COLORS = ['ff7a38', 'ff9638', 'ffc64c', 'ffc64c', 'ffe371', 'f4ee8e']
  .map((h) => new Color().setHex(h));

interface SunChild {
  name: string;
  /** Java Planet.radius (asteroids 0.12f). */
  radius: number;
  /** Java Planet.orbitRadius — exact ctor-formula results (see map below). */
  orbitRadius: number;
  /** Java Planet.orbitTime = pow(orbitRadius, 1.5f) * 1000. */
  orbitTime: number;
  /** Java Planet.orbitOffset = Mathf.randomSeed(id + 1, 360). */
  orbitOffset: number;
  /** Java Planet.visible (tantros = false). */
  visible: boolean;
  color: Color;
  /** Java Planet.parent (gier orbits erekir). */
  parentName: string | null;
}

/** Java planet content ids — the Planets.load() construction order. */
const SUN_CHILD_IDS: Record<string, number> = {
  sun: 0, erekir: 1, gier: 2, notva: 3, tantros: 4, serpulo: 5, verilus: 6,
};

/**
 * Sun children with the exact Java orbit radii — Planet ctor
 * orbitRadius = parent.totalRadius + parent.orbitSpacing + totalRadius in
 * Planets.load() order (sun orbitSpacing 12; erekir 2 after its initializer
 * block; each ctor updates the parent's totalRadius with the child radius
 * *before* later initializers grow it):
 * erekir 4+12+1=17, gier 3.6+2+0.12=5.72 (around erekir),
 * notva 18+12+0.12=30.12, tantros 30.24+12+1=43.24,
 * serpulo 44.24+12+1=57.24, verilus 58.24+12+0.12=70.36.
 */
const SUN_CHILDREN: SunChild[] = ([
  { name: 'erekir', radius: 1, orbitRadius: 17, visible: true, color: 'ff9266', parentName: null },
  { name: 'gier', radius: 0.12, orbitRadius: 5.72, visible: true, color: '8a97a8', parentName: 'erekir' },
  { name: 'notva', radius: 0.12, orbitRadius: 30.12, visible: true, color: '97a8b5', parentName: null },
  { name: 'tantros', radius: 1, orbitRadius: 43.24, visible: false, color: '597be3', parentName: null },
  { name: 'serpulo', radius: 1, orbitRadius: 57.24, visible: true, color: '7d4dff', parentName: null },
  { name: 'verilus', radius: 0.12, orbitRadius: 70.36, visible: true, color: 'a8b5c2', parentName: null },
] as Array<Omit<SunChild, 'orbitTime' | 'orbitOffset' | 'color'> & { color: string }>)
  .map((c) => ({
    ...c,
    color: new Color().setHex(c.color),
    orbitTime: Math.pow(c.orbitRadius, 1.5) * 1000,
    orbitOffset: randomSeedMax(SUN_CHILD_IDS[c.name] + 1, 360),
  }));

/**
 * Java Planet.getWorldPosition for sun children (Planet.addParentOffset:
 * Angles.trns in the XZ plane). Universe time is the port's wall clock —
 * orbit periods are pow(r,1.5)*1000s (erekir ≈ 19h), so the deviation is
 * imperceptible.
 */
function sunChildWorldPos(child: SunChild, seconds: number, out: V3): V3 {
  const rad = sunOrbitAngle(child, seconds) * Mathf.radiansDeg;
  out.set(child.orbitRadius * Math.cos(rad), 0, child.orbitRadius * Math.sin(rad));
  if (child.parentName != null) {
    const parent = SUN_CHILDREN.find((c) => c.name === child.parentName);
    if (parent != null) out.add(sunChildWorldPos(parent, seconds, new V3()));
  }
  return out;
}

/** Java Planet.getOrbitAngle (Planet.java L350-352) for a sun child. */
function sunOrbitAngle(child: SunChild, seconds: number): number {
  return (child.orbitOffset + seconds / (child.orbitTime / 360)) % 360;
}

/**
 * Java Planets.sun — gridless (radius 4, no sectors → hasGrid() false): the
 * solar-system view shown behind the first-run campaign-select dialog.
 */
const sun = new CampaignPlanet('sun', -1, -1, {}, false, false, 0.5, 2,
  new Color().setHex('ff7a38'), false, false, false, SUN_RADIUS, true);

// ---------------------------------------------------------------------------
// CampaignRules + CampaignRulesDialog — 1:1 ports of
// mindustry.game.CampaignRules.java + ui/dialogs/CampaignRulesDialog.java
// ---------------------------------------------------------------------------

/** Java mindustry.game.CampaignRules (fields the dialog edits). */
interface CampaignRules {
  /** Java Difficulty ordinal: 0 casual … 4 eradication. */
  difficulty: number;
  fog: boolean;
  hideSpawns: boolean;
  sectorInvasion: boolean;
  randomWaveAI: boolean;
  rtsAI: boolean;
  clearSectorOnLose: boolean;
  pauseDisabled: boolean;
}

/** Java mindustry.game.Difficulty — per-difficulty multipliers. */
const DIFFICULTIES: ReadonlyArray<{ name: string; enemyHealth: number; enemySpawn: number; waveTime: number }> = [
  { name: 'casual', enemyHealth: 0.5, enemySpawn: 0.5, waveTime: 2 },
  { name: 'easy', enemyHealth: 1, enemySpawn: 0.75, waveTime: 1.5 },
  { name: 'normal', enemyHealth: 1, enemySpawn: 1, waveTime: 1 },
  { name: 'hard', enemyHealth: 1.25, enemySpawn: 1.5, waveTime: 0.8 },
  { name: 'eradication', enemyHealth: 1.5, enemySpawn: 2, waveTime: 0.6 },
];

/** Local Core.bundle.format ("{n}" placeholders). */
function bundleFormatLocal(key: string, args: (string | number)[]): string {
  let text = bundleGet(key, key);
  args.forEach((arg, i) => { text = text.replace(`{${i}}`, String(arg)); });
  return text;
}

/** Java Difficulty.percentStat / percentStatNeg. */
function percentStat(val: number, negativeGood: boolean): string {
  const pct = Math.trunc(val * 100 - 100);
  const tag = pct > 0 === negativeGood ? 'negstat' : 'stat';
  return `[${tag}]${pct > 0 ? '+' : ''}${pct}%[]`;
}

/** Java Difficulty.info() — the button tooltip. */
function difficultyInfo(d: (typeof DIFFICULTIES)[number]): string {
  const res: string[] = [];
  if (d.enemyHealth !== 1) res.push(bundleFormatLocal('difficulty.enemyHealthMultiplier', [percentStat(d.enemyHealth, false)]));
  if (d.enemySpawn !== 1) res.push(bundleFormatLocal('difficulty.enemySpawnMultiplier', [percentStat(d.enemySpawn, false)]));
  if (d.waveTime !== 1) res.push(bundleFormatLocal('difficulty.waveTimeMultiplier', [percentStat(d.waveTime, true)]));
  return res.length === 0 ? bundleGet('difficulty.nomodifiers') : res.join('\n');
}

/** Planet.saveRules/loadRules settings key (Planet.java L252/L256). */
function campaignRulesKey(planet: CampaignPlanet): string {
  return `${planet.name}-campaign-rules`;
}

function loadCampaignRules(planet: CampaignPlanet): CampaignRules {
  const def: CampaignRules = {
    difficulty: 2, // Difficulty.normal
    fog: false,
    hideSpawns: false,
    sectorInvasion: false,
    randomWaveAI: false,
    rtsAI: false,
    clearSectorOnLose: false,
    pauseDisabled: false,
  };
  if (Core.settings == null) return def;
  return { ...def, ...Core.settings.getJson<Partial<CampaignRules>>(campaignRulesKey(planet), {}) };
}

function saveCampaignRules(planet: CampaignPlanet, rules: CampaignRules): void {
  Core.settings?.putJson(campaignRulesKey(planet), rules);
}

/**
 * Java CampaignRules.apply(planet, rules) (CampaignRules.java L24-49) on the
 * port's GameRules. (legacyLaunchPads is not ported.)
 */
function applyCampaignRules(planet: CampaignPlanet, rules: import('@/game/mindustry/core/state').GameRules): void {
  const cr = loadCampaignRules(planet);
  const diff = DIFFICULTIES[cr.difficulty] ?? DIFFICULTIES[2]!;
  rules.fog = cr.fog;
  rules.staticFog = cr.fog;
  rules.hideSpawns = cr.hideSpawns;
  rules.randomWaveAI = cr.randomWaveAI;
  rules.pauseDisabled = cr.pauseDisabled;
  rules.objectiveTimerMultiplier = diff.waveTime;
  const wave = rules.teams.get(rules.waveTeam);
  wave.blockHealthMultiplier = diff.enemyHealth;
  wave.unitHealthMultiplier = diff.enemyHealth;
  wave.unitCostMultiplier = 1 / diff.enemySpawn;
  wave.unitBuildSpeedMultiplier = diff.enemySpawn;
  if (planet.showRtsAIRule) {
    // if attackMode becomes false (waves enabled), turn off RTS AI (Java)
    const enabled = cr.rtsAI && rules.attackMode;
    wave.rtsAi = enabled;
    wave.rtsMaxSquad = 15;
  }
}

/** CampaignRulesDialog — 1:1 port (105-line Java class). */
class CampaignRulesDialogImpl extends BaseDialog {
  private planet: CampaignPlanet | null = null;
  private rules: CampaignRules | null = null;

  constructor() {
    super(bundleGet('campaign.difficulty'), Styles.defaultDialog ?? undefined);
    this.addCloseButton();

    this.shown(() => this.rebuild());

    // Java hidden(): planet.saveRules() + apply to the live game when the
    // currently played sector belongs to this planet
    this.hidden(() => {
      const planet = this.planet;
      if (planet != null && this.rules != null) {
        saveCampaignRules(planet, this.rules);
        if (state.isGame && state.hasSector() && state.getPlanet() === planet.name) {
          applyCampaignRules(planet, state.rules);
        }
      }
    });
  }

  /** Java show(Planet). */
  showRules(planet: CampaignPlanet): void {
    this.planet = planet;
    this.show();
  }

  private rebuild(): void {
    const planet = this.planet;
    if (planet == null) return;
    const rules = loadCampaignRules(planet);
    this.rules = rules;

    this.cont.clearChildren();
    this.cont.top();

    this.cont.pane((inner) => {
      inner.top().left().defaults().fillX().left().pad(5);

      // difficulty button group (Java: Tex.button table + ButtonGroup)
      inner.table(Styles.button, (t) => {
        t.margin(10);
        const group = new ButtonGroup<Button>();
        const style = Styles.flatTogglet as TextButtonStyle;
        t.defaults().size(140, 50);

        DIFFICULTIES.forEach((d, i) => {
          const cell = t.button(bundleGet(`difficulty.${d.name}`, d.name), style, () => {
            rules.difficulty = i;
          });
          cell.update((b) => b.setChecked(rules.difficulty === i));
          cell.tooltip(difficultyInfo(d));
          group.add(cell.get());
          // Java: two columns in portrait; the port is desktop (landscape)
        });
      }).left().row();

      // Java check(key, cons, prov) rows
      const check = (key: string, prov: () => boolean, cons: (b: boolean) => void): void => {
        const cell = inner.check(bundleGet(key), prov(), (b) => cons(b));
        cell.get()?.left();
        inner.row();
      };

      if (planet.allowSectorInvasion) {
        check('rules.invasions', () => rules.sectorInvasion, (b) => { rules.sectorInvasion = b; });
      }
      check('rules.fog', () => rules.fog, (b) => { rules.fog = b; });
      check('rules.hidespawns', () => rules.hideSpawns, (b) => { rules.hideSpawns = b; });
      check('rules.randomwaveai', () => rules.randomWaveAI, (b) => { rules.randomWaveAI = b; });
      check('rules.pauseDisabled', () => rules.pauseDisabled, (b) => { rules.pauseDisabled = b; });
      if (planet.showRtsAIRule) {
        check('rules.rtsai.campaign', () => rules.rtsAI, (b) => { rules.rtsAI = b; });
      }
      if (!planet.clearSectorOnLose) {
        check('rules.clearsectoronloss', () => rules.clearSectorOnLose, (b) => { rules.clearSectorOnLose = b; });
      }
    }).growY();
  }
}

let campaignRulesDialogInstance: CampaignRulesDialogImpl | null = null;

function campaignRulesDialog(): CampaignRulesDialogImpl {
  if (campaignRulesDialogInstance == null) campaignRulesDialogInstance = new CampaignRulesDialogImpl();
  return campaignRulesDialogInstance;
}

// ---------------------------------------------------------------------------
// PlanetDialog
// ---------------------------------------------------------------------------

type PlanetMode = 'look' | 'select' | 'planetLaunch';

class PlanetDialogImpl extends BaseDialog {
  planet: CampaignPlanet = planets[0];
  zoom = 1;
  zoomLerp = 1;
  uiAlpha = 1;
  selected: CampaignSector | null = null;
  hoverSector: CampaignSector | null = null;
  mode: PlanetMode = 'look';

  /** unit camera direction (Java state.camPos, normalized). */
  camPos = new V3(0, 0, 1);

  readonly sectorTop = new Table();
  private readonly expandTable = new Table();
  private readonly hoverLabel = new Label('');
  private mainView: PlanetView | null = null;

  constructor() {
    // Java: super("", Styles.fullDialog)
    super('', Styles.fullDialog ?? undefined);

    // Java: state.planet = settings "lastplanet" default serpulo
    const last = Core.settings?.getString('lastplanet', 'serpulo') ?? 'serpulo';
    const found = planets.find((p) => p.name === last);
    this.planet = found ?? planets[0];

    loadPlanetTextures();

    this.hoverLabel.setStyle(Styles.outlineLabel);
    this.hoverLabel.setAlignment(Align.center);

    // Java InputListener: escape/back → deselect, else hide
    this.keyDown((key) => {
      if (key === KeyCode.escape || key === KeyCode.back) {
        if (this.selected != null) {
          this.selectSector(null);
        } else {
          Core.app?.post(() => this.hide());
        }
      }
    });

    // Java: scrolled → zoom
    this.scrolled((amountY) => {
      this.zoom = Mathf.clamp(this.zoom + amountY / 10, this.planet.minZoom, this.planet.maxZoom);
    });

    this.rebuildButtons();
    this.resized(() => this.rebuildButtons());

    this.shown(() => this.setup());

    // Java PlanetDialog.java L182-223 — first show: the "@campaign.select"
    // BaseDialog opens ON TOP of this dialog (app.post(diag::show)), and the
    // view underneath switches to the SUN solar system (L189
    // state.planet = Planets.sun — no sector grid/sectorTop behind the modal).
    // The select dialog owns its own closing; ESC does nothing while it is up
    // (the modal swallows keys; Java has no closeOnBack on it).
    this.shown(() => {
      if (Core.settings != null && !Core.settings.getBool('campaignselect', false)) {
        this.planet = sun;
        Core.app?.post(() => this.showCampaignSelect());
      }
    });

    this.setup();
  }

  /** normalized camera direction */
  camDir(): V3 { return this.camPos.cpy().nor(); }

  // -- buttons row (Java rebuildButtons/addBack/addTech) ---------------------

  rebuildButtons(): void {
    this.buttons.clearChildren();
    this.buttons.bottom();

    // landscape (desktop) layout
    this.addBack();
    this.buttons.add().growX();
    this.buttons.add(this.sectorTop).minWidth(230);
    this.buttons.add().growX();
    this.addTech();
  }

  private addBack(): void {
    this.buttons.button(bundleGet('back'), Icon.left, () => this.hide())
      .size(200, 54).pad(2).bottom();
  }

  private addTech(): void {
    // Java addTech(): ui.research.show() — the ResearchDialog (W9-T2), with
    // this dialog's planet as the preferred tree (Java reads
    // ui.planet.state.planet in ResearchDialog.shown()).
    this.buttons.button(bundleGet('techtree'), Icon.tree, () => {
      showResearchDialog(this.planet.name);
    }).size(200, 54).visible(() => this.mode === 'look').pad(2).bottom();
  }

  // -- layout (Java setup) ---------------------------------------------------

  setup(): void {
    this.clearChildren();
    this.margin(0);

    const view = new PlanetView(this);
    this.mainView = view;

    // info text (mode label — empty in look mode)
    const infoTable = new Table();
    infoTable.touchable = 'disabled';
    infoTable.top();
    const infoCell = infoTable.label(() =>
      this.mode === 'select' ? bundleGet('sectors.select')
        : this.mode === 'planetLaunch' ? bundleGet('sectors.launchselect')
          : '');
    const infoLabel = infoCell.get();
    if (infoLabel instanceof Label) {
      infoLabel.setStyle(Styles.outlineLabel);
      infoLabel.setColor(Pal.accent.cpy());
    }

    // planet selection (top left)
    const planetSelect = new Table();
    planetSelect.top().left();
    const pane = new ScrollPane(null, Styles.smallPane);
    planetSelect.add(pane).colspan(2).row();
    planetSelect.button(bundleGet('campaign.difficulty'), Icon.bookSmall, () => {
      // Java: ui.campaignRules.show(planet) — CampaignRulesDialog (W8-I1b)
      campaignRulesDialog().showRules(this.planet);
    }).margin(12).size(208, 40).padTop(12).visible(() => this.planet.allowCampaignRules && this.mode !== 'planetLaunch').row();
    planetSelect.add().height(64); // padding for close button

    const starsTable = new Table(Styles.black);
    pane.setWidget(starsTable);
    pane.setScrollingDisabled(true, false);

    // one star (sun) with the two selectable planets
    const planetTable = new Table();
    planetTable.margin(4);
    starsTable.add(planetTable).left().row();
    for (const planet of planets) {
      const icon = Icon.icons.get(`${planet.name}Small`) ?? Icon.icons.get('planetSmall') ?? Icon.planet;
      const cell = textIconButton(planetTable, planet.localizedName, icon, Styles.flatTogglet as TextButtonStyle, () => {
        this.viewPlanet(planet);
      }).width(200).height(40).update((bb) => bb.setChecked(this.planet === planet));
      cell.get()?.marginLeft(10);
      const button = cell.get();
      if (button != null) {
        const children = button.getChildren();
        if (children.length > 1) children[1].setColor(planet.iconColor);
        button.setColor(planet.iconColor);
      }
      planetTable.background(Styles.pane).row();
    }

    // expandTable (sector notifications — only with bases; empty here)
    this.expandTable.clearChildren();
    this.expandTable.setVisible(false);

    // Java: planet selection table visible unless in select mode
    planetSelect.setVisible(() => this.mode !== 'select');

    this.stack(
      view,
      infoTable,
      this.buttons,
      planetSelect,
      this.expandTable,
    ).grow();

    this.updateSelected();
  }

  /** Java viewPlanet(). */
  viewPlanet(planet: CampaignPlanet): void {
    if (this.planet !== planet) {
      this.selected = null;
      this.planet = planet;
      this.zoom = Mathf.clamp(this.zoom, planet.minZoom, planet.maxZoom);
      this.updateSelected();
      Core.settings?.putString('lastplanet', planet.name);
    }
  }

  /** Java lookAt(sector) (PlanetDialog.java L395-403 → Planet.lookAt,
   *  Planet.java L692-694): the camera direction is the tile direction
   *  rotated into the world frame — i.e. compensated for the planet spin so
   *  the sector is centered at this instant (it keeps drifting afterwards,
   *  exactly like Java). */
  lookAt(sector: CampaignSector): void {
    this.camPos.setv(sector.tile.v).rotate(V3_Y, this.planet.getRotation());
    this.clampZoom();
  }

  /** Java Planet.getLastSector (Planet.java L312-317): null when the planet
   *  has no sectors (the sun); defaults to the start sector otherwise. */
  getLastSector(): CampaignSector | null {
    if (this.planet.sectors.length === 0) return null;
    const def = Core.settings?.getInt(`${this.planet.name}-last-sector`, this.planet.startSector)
      ?? this.planet.startSector;
    return this.planet.sectors[Math.min(def, this.planet.sectors.length - 1)] ?? null;
  }

  private clampZoom(): void {
    this.zoom = Mathf.clamp(this.zoom, this.planet.minZoom, this.planet.maxZoom);
  }

  /** Java canSelect(sector) (PlanetDialog.java L414-435) — fresh-save rules
   *  (no bases/research; preset tech-parent gating via selectablePresets). */
  canSelect(sector: CampaignSector): boolean {
    if (this.mode === 'select') return false; // (unused on this pass)
    // generator != null for both ported planets; no shields
    if (sector.hasBase() || sector.id === this.planet.startSector) return true;
    if (sector.preset != null && sector.preset.requireUnlock) {
      // Java: preset.unlocked() || node == null || node.parent == null
      //       || node.parent.content.unlocked()
      return this.planet.selectablePresets.has(sector.preset.name);
    }
    return this.planet.allowLaunchToNumbered && sector.hasBase(); // no bases → false
  }

  /** Java selectSector(sector). */
  selectSector(sector: CampaignSector | null): void {
    this.selected = sector;
    this.updateSelected();
  }

  /** Java updateSelected() — the sectorTop info panel. */
  updateSelected(): void {
    const stable = this.sectorTop;
    const sector = this.selected;

    if (sector == null) {
      stable.clearChildren();
      stable.setVisible(false);
      return;
    }
    stable.setVisible(true);
    stable.clearChildren();
    stable.background(Styles.black6);

    // title row: name + rename (icon-change button omitted — gap)
    stable.table((title) => {
      title.add(`[accent]${sector.name()}`).padLeft(3);
      if (sector.preset == null || !sector.preset.requireUnlock) {
        title.add().growX();
        title.button(Icon.pencilSmall, Styles.clearNonei, () => {
          showTextInput(bundleGet('sectors.rename'), bundleGet('name'), 32, sector.name(), (v) => {
            sector.customName = v;
            this.updateSelected();
          });
        }).size(40).padLeft(4);
      }
    }).row();

    stable.image(Styles.whiteui, Pal.accent).fillX().height(3).pad(3).row();

    // threat line / locked objectives (Java L1284-1300: locked sectors show
    // the "@complete" tech objectives instead of the threat)
    const locked = this.isLocked(sector);
    if (locked) {
      stable.table((r) => {
        r.add(bundleGet('complete')).colspan(2).left();
        r.row();
        // Objectives.SectorComplete.display (Objectives.java L80-82):
        // "Capture <parent preset>" — the dominant first objective
        const parentName = PRESET_TECH_PARENTS[sector.preset!.name];
        if (parentName != null) {
          r.add(`> ${bundleFormatLocal('requirement.capture', [bundleGet(`sector.${parentName}.name`, parentName)])}`)
            .color(Color.lightGray.cpy()).left();
          r.row();
        }
      }).row();
    } else if (!sector.hasBase()) {
      stable.add(`${bundleGet('sectors.threat')} [accent]${sector.displayThreat()}`).row();
    }

    // task spec: show the sector description from the bundle
    if (sector.preset != null) {
      const descKey = `sector.${sector.preset.name}.description`;
      if (Core.bundle != null && Core.bundle.has(descKey)) {
        const cell = stable.add(Core.bundle.get(descKey)).growX().wrap().padTop(4);
        (cell.get() as Label).setColor(Color.lightGray);
        stable.row();
      }
    }

    // Java L1307-1309: enemy-base line
    if (!sector.hasBase() && sector.hasEnemyBase()) {
      stable.add(bundleGet('sectors.enemybase')).row();
    }

    stable.row();

    // launch button (Java L1328-1348: locked → "@locked" + lock icon,
    // disabled; the fresh start sector gets the plain launch button)
    if ((sector.hasBase() && this.mode === 'look') || this.canSelect(sector)
      || (sector.preset != null && sector.preset.alwaysUnlocked)) {
      stable.button(
        locked ? bundleGet('locked') : bundleGet('sectors.launch'),
        locked ? Icon.lock : Icon.play,
        () => this.playSelected(),
      ).growX().height(54).minWidth(170).padTop(4).disabled(locked);
    }
  }

  /** Java PlanetDialog.isLocked (PlanetDialog.java L1360-1362): preset not
   *  unlocked, no base, tech node exists (always for requireUnlock presets). */
  isLocked(sector: CampaignSector): boolean {
    return sector.preset != null && !sector.preset.alwaysUnlocked && !sector.hasBase();
  }

  /**
   * Java playSelected() (PlanetDialog.java L1368-1452) — fresh-save branch:
   * no bases anywhere → no launcher → free launch via control.playSector.
   */
  playSelected(): void {
    const sector = this.selected;
    if (sector == null) return;

    // Java: sector.isBeingPlayed() → already at this sector, just hide
    if (state.isGame && state.rules.sector === `${this.planet.name}-${sector.id}`) {
      this.hide();
      return;
    }

    // locked check (Java playSelected L1379-1381: locked requireUnlock
    // presets with a tech node cannot be launched)
    if (sector.preset != null && sector.preset.requireUnlock && this.isLocked(sector)) {
      return;
    }
    void this.launchSector(sector);
  }

  /**
   * control.playSector web equivalent (Control.java L427/L567 playNewSector):
   * loads the preset sector's bundled map (Java SectorPreset →
   * FileMapGenerator("<name>", preset) reads maps/<planet>/<name>.msav — the
   * same asset files), stamps state.rules.sector + campaign rules, and starts
   * the game through the shared startGame loading pipeline. Deviations (no
   * campaign-save system on the port): every launch starts a fresh sector,
   * and there is no core-launch animation/loadout (free launch).
   */
  private async launchSector(sector: CampaignSector): Promise<void> {
    const planet = sector.planet;
    const preset = sector.preset;

    if (preset == null) {
      // numbered sector: Java world.loadSector generates it with the planet
      // generator (World.java L265-296) — not ported; Java throws "Sector …
      // has no generator or preset defined" in the equivalent situation.
      showInfo(bundleGet('sector.nopreset', `[accent]${sector.name()}[white] — sector generation is not available on the web port (no planet generator).`));
      return;
    }

    try {
      const { startGame } = await import('@/game/mindustry/core/game');

      // maps/<planet>/<preset>.msav — the SectorPreset map file (FileMapGenerator)
      const path = `maps/${planet.name}/${preset.name}.msav`;
      let map = maps.all.find((m) => m.fi !== null && m.fi.path() === path) ?? null;
      if (map == null) {
        const root = Core.files !== null ? Core.files.internal('maps') : new Fi('maps', 'internal');
        map = GameMap.fromInfo(await MapIO.createMap(root.child(`${planet.name}/${preset.name}.msav`), false));
      }

      // rules: map tag rules overlaid on survival defaults (map.rules())
      const rules = map.applyRules(Gamemode.survival);
      // planet ruleSetter (Planets.java serpulo L141-147)
      rules.waveTeam = Team.crux;
      rules.placeRangeCheck = false;
      rules.derelictRepair = true;
      rules.coreDestroyClear = true;
      // SectorPreset.rules for the start sectors: waves + timer always on
      rules.waves = true;
      rules.waveTimer = true;
      // campaign difficulty (CampaignRules.apply — Planet.applyRules path)
      applyCampaignRules(planet, rules);
      // Sector identity (World.setSectorRules: state.rules.sector = sector;
      // the port encodes sectors as "planetName-sectorId" — state.ts L1023)
      rules.sector = `${planet.name}-${sector.id}`;
      // SectorPreset.rules consumer (SectorPreset.java L22): rules.winWave =
      // captureWave — surviving to captureWave captures the campaign sector
      // (W9-T1: WinEvent → research.captureSector). The registered content
      // preset carries captureWave (content/planets.ts).
      {
        const reg = content.getByName<SectorPreset>(ContentType.sector, preset.name);
        if (reg !== null && reg.captureWave > 0) rules.winWave = reg.captureWave;
      }

      // Java sector.planet.setLastSector(sector) (Planet.java L466)
      Core.settings?.putInt(`${planet.name}-last-sector`, sector.id);

      this.hide();
      await startGame(map, { rules, mode: Gamemode.survival });
    } catch (e) {
      // Java maps.tryCatchMapError → ui.showException("@editor.errorload", …)
      console.error('[campaign] sector launch failed', e);
      showInfo(`${bundleGet('editor.errorload', 'Error loading file.')}\n[gray]${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Java first-show "@campaign.select" dialog. */
  showCampaignSelect(): void {
    const dialog = new BaseDialog(bundleGet('campaign.select'), Styles.defaultDialog ?? undefined);

    const selected: Array<CampaignPlanet | null> = [null];
    const group = new ButtonGroup<Button>();
    group.setMinCheckCount(0);

    const choices = planets; // [serpulo, erekir] — Java Planet[] choices
    for (const planet of choices) {
      const tex = planetTextures[planet.name] ?? planet.texture;
      dialog.cont.button((b) => {
        b.top();
        b.add(planet.localizedName).color(Pal.accent.cpy());
        const nameCell = b.getCells()[b.getCells().length - 1];
        const nameLabel = nameCell.get();
        if (nameLabel instanceof Label) nameLabel.setStyle(Styles.outlineLabel);
        b.row();
        if (tex != null) {
          b.image(new TextureRegionDrawable(tex), Color.white).grow().scaling('fit');
        }
      }, Styles.togglet as TextButtonStyle, () => {
        selected[0] = planet;
      }).size(320).group(group);
    }

    dialog.cont.row();
    const descCell = dialog.cont.label(() => selected[0] == null
      ? bundleGet('campaign.none')
      : bundleGet(`campaign.${selected[0]!.name}`))
      .labelAlign(Align.center).width(440).wrap().colspan(2);
    const descLabel = descCell.get();
    if (descLabel instanceof Label) descLabel.setStyle(Styles.outlineLabel);

    dialog.buttons.button(bundleGet('ok'), Icon.ok, () => {
      if (selected[0] == null) return;
      this.planet = selected[0];
      this.lookAt(this.planet.getStartSector());
      this.selectSector(this.planet.getStartSector());
      Core.settings?.putBool('campaignselect', true);
      dialog.hide();
    }).size(300, 64).disabled(() => selected[0] == null);

    dialog.show();
  }

  /** Java show() — reset view state, look at the last sector (PlanetDialog.java
   *  L238-291: zoom/uiAlpha reset, selected/hover cleared, lookAt only when a
   *  last sector exists — on a fresh install the select listener switches the
   *  view to the sun instead). */
  show(): Dialog {
    loadPlanetTextures(); // no-op when already loaded (or retry after GL boot)
    this.mode = 'look';
    this.selected = null;
    this.hoverSector = null;
    this.zoom = 1;
    this.zoomLerp = 1;
    // Java PlanetDialog.show() L247: state.uiAlpha = 0f — the sector grid /
    // orbit rings / hover label fade IN from transparent (act() lerps toward 1).
    this.uiAlpha = 0;
    this.rebuildButtons();
    this.updateSelected();
    const last = this.getLastSector();
    if (last != null) this.lookAt(last);
    return super.show();
  }

  act(delta: number): void {
    super.act(delta);

    // Java act(): state.zoom = lerpDelta(state.zoom, zoom, 0.4)
    this.zoomLerp = Mathf.lerpDelta(this.zoomLerp, this.zoom, 0.4);
    // uiAlpha = lerpDelta(uiAlpha, num(zoom < 1.9), 0.1)
    this.uiAlpha = Mathf.lerpDelta(this.uiAlpha, this.zoomLerp < 1.9 ? 1 : 0, 0.1);

    // hover label (Java act() hoverLabel block)
    const view = this.mainView;
    if (view != null && this.hoverSector != null && this.planet.hasGrid()) {
      const p = view.projected.find((pr) => pr.sector === this.hoverSector);
      if (p != null) {
        this.addChild(this.hoverLabel);
        this.hoverLabel.toFront();
        this.hoverLabel.touchable = 'disabled';
        this.hoverLabel.color.a = this.uiAlpha;
        this.hoverLabel.setPosition(p.center.x, p.center.y, Align.center);

        let text = '';
        if (!this.canSelect(this.hoverSector)) {
          // Java: no label for numbered sectors on planets that disallow them
          if (this.hoverSector.preset != null || this.planet.allowLaunchToNumbered) {
            text = `[gray]${String.fromCharCode(Iconc.codes.get('lock') ?? 0)} ${bundleGet('locked')}`;
          }
        } else {
          text = `[accent][[ [white]${this.hoverSector.name()}[accent] ]`;
        }
        this.hoverLabel.setText(text);
        this.hoverLabel.invalidateHierarchy();
      }
    } else {
      this.hoverLabel.remove();
    }
  }
}

let campaignInstance: PlanetDialogImpl | null = null;

/** The PlanetDialog factory (ui.campaign — PlanetDialog.java). */
export function campaignDialog(): BaseDialog {
  if (campaignInstance == null) campaignInstance = new PlanetDialogImpl();
  return campaignInstance;
}

/** The ported planets (for the later campaign wave). */
export { planets as campaignPlanets, PlanetGrid, CampaignPlanet, CampaignSector };
