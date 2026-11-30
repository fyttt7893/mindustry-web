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
 *   - camera: drag rotates around the planet (xscale 9 / yscale 10, polar
 *     clamp 1..179°), wheel zoom clamped to planet.minZoom..maxZoom.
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
 * - Tech tree button is Java-style disabled (ResearchDialog not ported yet).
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
import { maps } from '@/game/mindustry/maps/maps';
import { GameMap } from '@/game/mindustry/maps/maps';
import { MapIO } from '@/game/mindustry/io/mapio';
import { Fi } from '@/game/arc/files/fi';
import { Styles, Pal } from './styles';
import { Icon, Iconc } from './icons';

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

/**
 * Tech-tree click handler (Java: ui.research.show()). The button is rendered
 * disabled (Java-disabled visual); this is only a defensive fallback — the
 * port's Button ignores clicks while disabled.
 */
function uiResearchMissing(): void {
  console.warn('[campaign] ResearchDialog is not ported (tech tree button is disabled)');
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

  constructor(readonly planet: CampaignPlanet, readonly tile: Ptile, readonly preset: PresetInfo | null) {
    this.id = tile.id;
    // Java Planet.updateSectorThreat: clamp(preset.difficulty / 10) for
    // requireUnlock presets; 0.3..1.2 procedural otherwise (fresh state: 0.5)
    this.threat = preset != null
      ? Mathf.clamp(preset.difficulty / 10, 0, 1)
      : 0.5;
  }

  readonly id: number;
  readonly threat: number;

  hasBase(): boolean { return false; }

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

class CampaignPlanet {
  readonly grid: PlanetGrid;
  readonly sectors: CampaignSector[] = [];
  readonly localizedName: string;

  constructor(
    readonly name: 'serpulo' | 'erekir',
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
  ) {
    this.grid = PlanetGrid.create(sectorSize);
    this.localizedName = bundleGet(`planet.${name}.name`, name);
    for (const tile of this.grid.tiles) {
      this.sectors.push(new CampaignSector(this, tile, presets[tile.id] ?? null));
    }
  }

  texture: TextureRegion | null = null;

  /** Java Planet.getStartSector(). */
  getStartSector(): CampaignSector { return this.sectors[this.startSector] ?? this.sectors[0]; }

  hasGrid(): boolean { return this.grid.tiles.length > 1; }
}

/** Pre-rendered planet textures (Java loads these for the select dialog). */
const planetTextures: Partial<Record<'serpulo' | 'erekir', TextureRegion>> = {};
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
    this.dragged((cx, cy) => {
      const pos = this.dialog.camPos;
      const upV = pos.angleTo(V3_Y);
      const xscale = 9, yscale = 10;
      const margin = 1;
      // scale X speed by polar coordinate
      const speed = 1 - Math.abs(upV - 90) / 90;
      pos.rotate(V3_Y, cx / xscale * speed);
      // clamp vertical rotation (port scene is y-down → negate the delta to
      // match Java's y-up drag semantics)
      let amount = -cy / yscale;
      amount = Mathf.clamp(upV + amount, margin, 180 - margin) - upV;
      const horiz = V3_Y.cpy().rotate(this.dialog.camDir(), 90);
      pos.rotate(horiz, amount);
    });
  }

  act(delta: number): void {
    super.act(delta);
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

  /** Camera-space → screen projection for a unit-sphere direction. */
  private project(v: V3, dir: V3, right: V3, up: V3, radius: number, cx: number, cy: number): { x: number; y: number } {
    return {
      x: cx + V3.dot(v, right) * radius,
      y: cy - V3.dot(v, up) * radius,
    };
  }

  draw(batch: SpriteBatch): void {
    void batch;
    const d = this.dialog;
    const planet = d.planet;
    if (planet == null) return;

    const w = this.width, h = this.height;
    if (w <= 0 || h <= 0) return;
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

    // ---- planet body (Java: procedural HexMesh; here the pre-rendered png)
    const prevColor = Draw.getColor().cpy();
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

    // ---- project the visible hemisphere
    this.projected.length = 0;
    for (const sector of planet.sectors) {
      const tile = sector.tile;
      if (V3.dot(tile.v, dir) <= 0.001) continue;
      const poly: number[] = [];
      let px = 0, py = 0;
      for (const corner of tile.corners) {
        const p = this.project(corner.v, dir, right, up, fillR, cx, cy);
        poly.push(p.x, p.y);
        px += p.x; py += p.y;
      }
      this.projected.push({ sector, poly, center: { x: px / tile.corners.length, y: py / tile.corners.length } });
    }

    // ---- Java PlanetDialog.renderSectors()
    for (const p of this.projected) {
      const sector = p.sector;
      if (sector === d.selected) continue;

      if (d.canSelect(sector) || sector.unlocked()) {
        // fresh save: start sector (alwaysUnlocked preset) → derelict pulse
        // (hasBase / enemyBase color branches need campaign saves)
        if (sector.preset != null && sector.preset.requireUnlock && sector.preset.alwaysUnlocked) {
          const pulse = Team.derelict.color.cpy().lerp(Color.white, Mathf.absin(Time.globalTime, 10, 1));
          const dest = pulse.mulFloat(0.8).aof(uiAlpha);
          drawSelectionOutline(p.poly, dest, 0.026 * fillR);
        }
      } else {
        // planets.fill(sec, shadowColor * uiAlpha, -0.001f)
        Draw.color(0, 0, 0, 0.7 * uiAlpha);
        fillPoly(p.poly);
      }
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

    Draw.color(prevColor);
    void OUTLINE_COLOR;
  }

  private findProjected(sector: CampaignSector): ProjectedSector | null {
    for (const p of this.projected) if (p.sector === sector) return p;
    return null;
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
    ),
  ];
}

const planets = createPlanets();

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

    // first-show campaign select (no bases anywhere on the port)
    this.shown(() => {
      if (Core.settings != null && !Core.settings.getBool('campaignselect', false)) {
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
    // Java: ui.research.show() — ResearchDialog (815 lines + the TechTree
    // content graph) is not ported yet. Honest Java-style disabled button
    // (grayed via TextButtonStyle.disabled) instead of a toast.
    const cell = this.buttons.button(bundleGet('techtree'), Icon.tree, () => {
      uiResearchMissing();
    }).size(200, 54).visible(() => this.mode === 'look').pad(2).bottom();
    cell.get()?.setDisabled(true);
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

  /** Java lookAt(sector) — point the camera at a sector tile. */
  lookAt(sector: CampaignSector): void {
    this.camPos.setv(sector.tile.v);
    this.clampZoom();
  }

  private clampZoom(): void {
    this.zoom = Mathf.clamp(this.zoom, this.planet.minZoom, this.planet.maxZoom);
  }

  /** Java canSelect(sector) — fresh-save rules (no bases/research). */
  canSelect(sector: CampaignSector): boolean {
    if (this.mode === 'select') return false; // (unused on this pass)
    // generator != null for both ported planets; no shields
    if (sector.hasBase() || sector.id === this.planet.startSector) return true;
    if (sector.preset != null && sector.preset.requireUnlock) {
      return sector.preset.alwaysUnlocked; // no tech tree yet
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

    // threat line (no base, not locked — the fresh-save start sector)
    if (!sector.hasBase()) {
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

    stable.row();

    // launch button (hasBase/locked/candidate branches all collapse for the
    // fresh start sector: canSelect → enabled "@sectors.launch")
    if (this.canSelect(sector)) {
      stable.button(bundleGet('sectors.launch'), Icon.play, () => this.playSelected())
        .growX().height(54).minWidth(170).padTop(4);
    }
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

    // locked check (isLocked): presets require an unlocked techNode on a
    // fresh save — only alwaysUnlocked presets are selectable here at all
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

  /** Java show() — reset view state, look at the last/start sector. */
  show(): Dialog {
    loadPlanetTextures(); // no-op when already loaded (or retry after GL boot)
    this.mode = 'look';
    this.selected = null;
    this.hoverSector = null;
    this.zoom = 1;
    this.zoomLerp = 1;
    this.uiAlpha = 1;
    this.rebuildButtons();
    this.updateSelected();
    this.lookAt(this.planet.getStartSector());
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
