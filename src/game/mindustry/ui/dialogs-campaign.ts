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
 * Web-port substitutions:
 * - The 3D planet renderer is the REAL pipeline now (graphics/planet3d.ts —
 *   HexMesh meshes + planet/clouds/atmosphere/planetGrid shaders + stars
 *   cubemap skybox + orbit rings + sector fills/borders/arcs/icons through
 *   VertexBatch3D/PlaneBatch3D). Only bloom is omitted (planet3d header).
 * - Sector presets are the vanilla tables: serpulo.json sector map +
 *   SectorPresets.java difficulties (erekir has explicit sector ids);
 *   only the alwaysUnlocked start sector (Ground Zero / The Onset) is
 *   selectable — identical to a fresh Java install (no bases, no research).
 * - Launch ("@sectors.launch") really launches the sector (W8-I1b): the
 *   web equivalent of control.playSector — the bundled preset sector map
 *   (maps/<planet>/<preset>.msav — the very file Java's FileMapGenerator
 *   reads) is loaded through startGame with rules.sector stamped and the
 *   campaign rules (difficulty + per-planet ruleSetter) applied. Sector
 *   saves/bases are not ported: every launch starts a fresh sector (Java
 *   behavior for an unsaved sector).
 * - "@campaign.difficulty" opens the CampaignRulesDialog port (difficulty +
 *   per-planet checks, persisted to settings "<planet>-campaign-rules").
 * - Sector rename works in-memory.
 * - Not ported: sector saves/bases/invasions, interplanetary launch mode,
 *   SectorSelectDialog, the planet "act()" preset flyovers, bloom.
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { Label, TextField, TextButton, Button, ButtonGroup, ScrollPane } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { Element, Align, ClickListener } from '@/game/arc/scene/element';
import { Vec2 } from '@/game/arc/util/math';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { KeyCode } from '@/game/arc/input/input';
import { Color } from '@/game/arc/graphics/color';
import { Draw } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Team } from '@/game/mindustry/core/teams';
import { state, State, Gamemode, GameRules } from '@/game/mindustry/core/state';
import { TechTree, contentUnlocked, unlockContent, hasSectorBase, parseSectorKey, presetHasBase } from '@/game/mindustry/game/research';
import { ContentType, content } from '@/game/mindustry/core/content';
import { SectorPreset } from '@/game/mindustry/type/types';
import type { Planet } from '@/game/mindustry/type/types';
import { maps } from '@/game/mindustry/maps/maps';
import { GameMap } from '@/game/mindustry/maps/maps';
import { MapIO } from '@/game/mindustry/io/mapio';
import { Fi } from '@/game/arc/files/fi';
import { Styles, Pal } from './styles';
import { Icon, Iconc, getUnicodeStr } from './icons';
import { showResearchDialog } from './dialogs-techtree';
import {
  PlanetGrid, Ptile, type SectorLike, type Planet3D, PlanetParams3D, PlanetRenderer3D,
  solarSystem, registerSectors, type PlanetInterfaceRenderer3D,
} from '@/game/mindustry/graphics/planet3d';
import { Vec3, V3_Y } from '@/game/arc/graphics/camera3d';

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
  fallenVessel: 70, // Java SectorSubmissions.java L85-90
  // NOTE saltFlats has NO captureWave (SectorPresets.java L32-34 sets only
  // difficulty 5) — it is an ATTACK preset (captureWave 0 → hasEnemyBase
  // true, red enemy-base sector in vanilla). W12-R2 R4 asserted captureWave 50
  // + difficulty 8 — both wrong; reverted.
  // erekir
  intersect: 9, ravine: 24, crevice: 46, karst: 10,
};

/**
 * serpulo.json attackSectors (Planet.getData, Planet.java L477-491): sector
 * ids that get Sector.generateEnemyBase = true — procedural enemy bases. On
 * a fresh save these drive the red crux emissive glow + enemy-base
 * structures on the planet surface (SerpuloPlanetGenerator
 * .getBlock/getEmissiveColor, planet3d.ts serpuloMesher) and count as enemy
 * bases in Sector.hasEnemyBase. (Java additionally attaches hidden
 * "sector-serpulo-<id>" presets here via SectorSubmissions.registerSectors —
 * requireUnlock=false, so fresh-save behavior is identical; not modeled.)
 */
const SERPULO_ATTACK_SECTORS: ReadonlySet<number> = new Set([
  0, 6, 13, 16, 19, 20, 24, 27, 30, 47, 55, 66, 67, 69, 76, 92, 94, 111, 116,
  127, 133, 161, 162, 176, 180, 185, 191, 192, 197, 200, 207, 225, 230, 240,
  242, 243, 244, 245, 246, 247, 248, 254, 259, 263, 265,
]);

/**
 * Java TechTree preset parents (SerpuloTechTree.java L450-451: groundZero →
 * frozenForest; ErekirTechTree.java L377-378: onset → aegis). Used ONLY for
 * the locked-sector objectives display + lock icons — NOT for canSelect:
 * Java's tech-parent clause (PlanetDialog.java L429-432) also requires
 * `preset.sector.hasBase()` on the parent SectorPreset, which is false on a
 * fresh save (W11-R6 D2 — frozenForest/aegis are NOT selectable until the
 * parent sector is captured).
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
  98: { name: 'saltFlats', difficulty: 5, alwaysUnlocked: false, requireUnlock: true }, // Java SectorPresets.java L32-34 (difficulty 5, attack preset — no captureWave)
  145: { name: 'taintedWoods', difficulty: 5, alwaysUnlocked: false, requireUnlock: true },
  85: { name: 'infestedCanyons', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  271: { name: 'desolateRift', difficulty: 8, alwaysUnlocked: false, requireUnlock: true },
  228: { name: 'nuclearComplex', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  41: { name: 'ruinousShores', difficulty: 3, alwaysUnlocked: false, requireUnlock: true },
  217: { name: 'planetaryTerminal', difficulty: 10, alwaysUnlocked: false, requireUnlock: true },
  266: { name: 'impact0078', difficulty: 7, alwaysUnlocked: false, requireUnlock: true },
  214: { name: 'perilousHarbor', difficulty: 4, alwaysUnlocked: false, requireUnlock: true },
  // fallenVessel: ctor sector=-1 BUT serpulo.json presets map remaps it to 95
  // (SectorPreset.initialize, SectorPreset.java L88-100: data.presets.get(name,
  // fallback) — the json overrides the -1). W12-R2 R7 missed the json remap;
  // restored. requireUnlock=false, difficulty extreme=8, captureWave 70.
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

/** The campaign's sector (Java Sector — fresh-save subset + SectorLike for the 3D renderer). */
class CampaignSector implements SectorLike {
  /** Java Sector.info.name (rename persists in-session only). */
  customName: string | null = null;

  /** Java SectorPreset.captureWave (resolved from PRESET_CAPTURE_WAVE). */
  readonly captureWave: number;

  /** Java Sector.generateEnemyBase — set by Planet.getData (Planet.java
   *  L478-488) for serpulo.json attackSectors. */
  readonly generateEnemyBase: boolean;

  constructor(readonly planet: CampaignPlanet, readonly tile: Ptile, readonly preset: PresetInfo | null) {
    this.id = tile.id;
    this.generateEnemyBase = planet.name === 'serpulo' && SERPULO_ATTACK_SECTORS.has(tile.id);
    this.captureWave = preset != null ? (PRESET_CAPTURE_WAVE[preset.name] ?? 0) : 0;
    // Java Planet.updateSectorThreat: clamp(preset.difficulty / 10) for
    // requireUnlock presets; 0.3..1.2 procedural otherwise (fresh state: 0.5)
    this.threat = preset != null
      ? Mathf.clamp(preset.difficulty / 10, 0, 1)
      : 0.5;
  }

  readonly id: number;
  readonly threat: number;

  /** Java Sector.hasBase (Sector.java L135-137): an active save with a core,
   *  EXCLUDING the currently-played sector while game-over. Port analog: the
   *  persisted sector-base flag (PlayEvent write / loss removal, research.ts)
   *  for other sectors; the sector being played counts while its core lives. */
  hasBase(): boolean {
    const cur = parseSectorKey(state.rules.sector);
    if (cur !== null && cur.planet === this.planet.name && cur.id === this.id) {
      return state.isGame && !state.gameOver;
    }
    return hasSectorBase(this.planet.name, this.id);
  }

  /** The registered SectorPreset content for this sector's preset (null when
   *  the name is not in the registry). */
  presetContent(): SectorPreset | null {
    return this.preset != null ? content.getByName<SectorPreset>(ContentType.sector, this.preset.name) : null;
  }

  /** Java Sector.hasEnemyBase (Sector.java L144-146):
   *  ((generateEnemyBase && preset == null) || (preset != null &&
   *  preset.captureWave == 0)) && (save == null || info.attack || !hasBase())
   *  — the save clause is always true here (no campaign saves). */
  hasEnemyBase(): boolean {
    return (this.generateEnemyBase && this.preset == null)
      || (this.preset != null && this.captureWave === 0);
  }

  /** Java Sector.isCaptured (fresh-save subset: nothing is captured). */
  isCaptured(): boolean { return false; }

  /** SectorLike.hasPreset. */
  hasPreset(): boolean { return this.preset != null; }

  /** SectorLike.presetDifficulty. */
  presetDifficulty(): number { return this.preset?.difficulty ?? 0; }

  /** Java Sector.unlocked() (Sector.java L89-91): hasBase() || (preset != null
   *  && preset.alwaysUnlocked). */
  unlocked(): boolean {
    return this.hasBase() || (this.preset != null && this.preset.alwaysUnlocked);
  }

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

  /** The 3D renderer node (graphics/planet3d.ts Planet3D) — assigned lazily
   *  by ensureSolarSystem() once the GL renderer exists. */
  node: Planet3D | null = null;

  /** Presets selectable on a fresh save (Java canSelect, PlanetDialog.java
   *  L429-432 — alwaysUnlocked presets only: the tech-parent clause also
   *  requires the parent preset's sector to hasBase()). */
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
  ) {
    this.grid = gridless ? PlanetGrid.empty : PlanetGrid.create(sectorSize);
    for (const tile of this.grid.tiles) {
      this.sectors.push(new CampaignSector(this, tile, presets[tile.id] ?? null));
    }
    for (const preset of Object.values(presets)) {
      // Fresh-save record of alwaysUnlocked presets; the DYNAMIC canSelect
      // (PlanetDialog.java L426-432, see PlanetDialog.canSelect below) reads
      // the live content-unlock + sector-base state instead.
      if (preset.alwaysUnlocked) this.selectablePresets.add(preset.name);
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

  /** Java Planet.getRotation — delegated to the 3D node (universe-time driven:
   *  tidal lock for erekir, random-seeded spin otherwise). */
  getRotation(): number {
    return this.node?.getRotation() ?? 0;
  }

  /** Wire this planet to its Planet3D node + register the sectors. */
  attachNode(node: Planet3D): void {
    this.node = node;
    registerSectors(node, this.sectors);
    node.startSector = this.startSector;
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

// ---------------------------------------------------------------------------
// planet view element (mainView — Java: the anonymous Element whose draw()
// calls planets.render(state); PlanetDialog.java L625-719)
// ---------------------------------------------------------------------------

class PlanetView extends Element {
  constructor(private readonly dialog: PlanetDialogImpl) {
    super();
    this.touchable = 'enabled';

    // Java mainView ElementGestureListener.tap (PlanetDialog.java L630-644):
    // double-tap (count == 2) on the already-selected sector plays it — a
    // single stray click after selecting must NOT launch (W12-R2 R9). Tap
    // counting = the port's ClickListener (arc GestureDetector semantics,
    // 0.4s interval). In the sun view, tapping a planet sphere switches to it
    // (the dialog's ElementGestureListener.tap L168-176 → viewPlanet(hovered,
    // false) — no count gate there).
    const dlg = this.dialog;
    this.addListener(new class extends ClickListener {
      clicked(): void {
        const d = dlg;
        if (d.planet.node == null) return;
        if (!d.planet.node.hasGrid()) {
          const hoverPlanet = d.getHoverPlanet();
          const target = hoverPlanet == null ? null : d.planetForNode(hoverPlanet);
          if (target != null) d.viewPlanet(target);
          return;
        }
        const hit = d.hoverSector;
        // Java L633: selected == hovered && count == 2 && canPlaySector
        if (hit != null && d.selected === hit && this.getTapCount() === 2 && d.canPlaySector(hit)) {
          d.playSelected();
        }
        // Java L637-641: select when canSelect; updateSelected whenever a
        // sector is selected
        if (hit != null && d.canSelect(hit)) {
          d.selectSector(hit);
        } else if (d.selected != null) {
          d.updateSelected();
        }
      }
    }());

    // Java PlanetDialog.dragged() (PlanetDialog.java L114-138) — EXACT math,
    // arc-exact Vec3.rotate (R(−deg), camera3d.ts). The port's drag delta y is
    // y-down while arc's is y-up, so cy is negated once here (the ONLY y-flip
    // on the input path; pick rays flip at getMouseRay).
    this.dragged((cx, cy) => {
      const d = this.dialog;
      // no multitouch drag
      if ((Core.input?.getTouchesCount() ?? 0) > 1) return;
      const pos = d.params.camPos;
      const upV = pos.angleTo(V3_Y);
      const xscale = 9, yscale = 10;
      const margin = 1;
      // scale X speed depending on polar coordinate
      const speed = 1 - Math.abs(upV - 90) / 90;
      pos.rotate(d.params.camUp, cx / xscale * speed);
      // prevent user from scrolling all the way up and glitching it out
      let amount = -cy / yscale;
      amount = Mathf.clamp(upV + amount, margin, 180 - margin) - upV;
      pos.rotate(DRAG_TMP.setv(d.params.camUp).rotate(d.params.camDir, 90), amount);
    });
  }

  act(delta: number): void {
    super.act(delta);
    const d = this.dialog;
    if (!d.isShown()) return;

    // Java mainView.act() (PlanetDialog.java L673-676): keep scroll focus on
    // this dialog so the wheel zooms the planet, unless a ScrollPane is
    // currently hovered (the planet list).
    const scene = Core.scene;
    if (scene != null && scene.getDialog() === d) {
      let el: Element | null = scene.getHoverElement();
      let inPane = false;
      while (el != null) {
        if (el instanceof ScrollPane) { inPane = true; break; }
        el = el.parent;
      }
      if (!inPane) scene.setScrollFocus(d);
    }

    // Java PlanetDialog.act() hover pick (L1006-1007):
    // hovered = planet.getSector(cam.getMouseRay(), outlineRad * radius)
    const input = Core.input;
    const r3d = d.renderer3d;
    if (input != null && r3d != null && this.width > 0) {
      r3d.mouseX = input.mouseX;
      r3d.mouseY = input.mouseY;
      if (d.planet.node != null && d.planet.node.hasGrid()) {
        d.hoverSector = d.planet.node.getSector(r3d.getMouseRay(), OUTLINE_RAD * d.planet.node.radius) as CampaignSector | null;
      } else {
        d.hoverSector = null;
      }
    }
  }

  /** mainView.draw() → planets.render(state) (PlanetDialog.java L716-718). */
  draw(_batch: SpriteBatch): void {
    this.dialog.render3d();
  }
}

/** dragged() scratch axis. */
const DRAG_TMP = new Vec3();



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
    ),
  ];
}

const planets = createPlanets();

// ---------------------------------------------------------------------------
// the sun + solar system (Java Planets.sun — backdrop of the first-run
// "@campaign.select" dialog; PlanetDialog.java L189 state.planet = Planets.sun)
// ---------------------------------------------------------------------------
/**
 * Java Planets.sun — gridless (radius 4, no sectors → hasGrid() false): the
 * solar-system view shown behind the first-run campaign-select dialog. The
 * 3D model (sun mesh, orbit rings, NoiseMesh asteroids) lives in
 * planet3d.ts's solarSystem(); this wrapper only carries dialog UI state.
 */
const sun = new CampaignPlanet('sun', -1, -1, {}, false, false, 0.5, 2,
  new Color().setHex('ff7a38'), false, false, false, 4, true);

/** ensure the GL renderer + solar system exist, and wire the CampaignPlanets. */
function ensureSolarSystem(): PlanetRenderer3D {
  if (renderer3dInstance == null) {
    const gl = Core.graphics?.getGL();
    if (gl == null) throw new Error('campaign: no WebGL2 context for the planet renderer');
    renderer3dInstance = new PlanetRenderer3D(gl);
    const sys = solarSystem(renderer3dInstance);
    planets[0].attachNode(sys.serpulo);
    planets[1].attachNode(sys.erekir);
    sun.node = sys.sun;
  }
  return renderer3dInstance;
}

let renderer3dInstance: PlanetRenderer3D | null = null;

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

/** Java Difficulty.percentStat (Difficulty.java L40-43): positive = BAD →
 *  red [negstat] (enemy health/spawn multipliers). W12-R9: the old unified
 *  helper's ternary was inverted — higher enemy stats showed green and higher
 *  wave time showed red (Java has the exact opposite on both). */
function percentStat(val: number): string {
  const pct = Math.trunc(val * 100 - 100);
  return (pct > 0 ? '[negstat]+' : '[stat]') + `${pct}%[]`;
}

/** Java Difficulty.percentStatNeg (Difficulty.java L44-47): positive = GOOD →
 *  green [stat] (wave-time multiplier — more time between waves). */
function percentStatNeg(val: number): string {
  const pct = Math.trunc(val * 100 - 100);
  return (pct > 0 ? '[stat]+' : '[negstat]') + `${pct}%[]`;
}

/** Java Difficulty.info() — the button tooltip. */
function difficultyInfo(d: (typeof DIFFICULTIES)[number]): string {
  const res: string[] = [];
  if (d.enemyHealth !== 1) res.push(bundleFormatLocal('difficulty.enemyHealthMultiplier', [percentStat(d.enemyHealth)]));
  if (d.enemySpawn !== 1) res.push(bundleFormatLocal('difficulty.enemySpawnMultiplier', [percentStat(d.enemySpawn)]));
  if (d.waveTime !== 1) res.push(bundleFormatLocal('difficulty.waveTimeMultiplier', [percentStatNeg(d.waveTime)]));
  return res.length === 0 ? bundleGet('difficulty.nomodifiers') : res.join('\n');
}

/** Planet.saveRules/loadRules settings key (Planet.java L252/L256). */
function campaignRulesKey(planet: CampaignPlanet): string {
  return `${planet.name}-campaign-rules`;
}

function loadCampaignRules(planet: CampaignPlanet): CampaignRules {
  // Defaults = CampaignRules.java L10-20, overlaid with the planet's
  // campaignRuleDefaults (Planet.applyDefaultRules, Planet.java L308-310):
  // erekir sets fog + rtsAI true (Planets.java L85-87) — without this the
  // applyCampaignRules call after the ruleSetter stomps erekir's fog back OFF
  // (W11-R6 D3). Serpulo keeps the all-false defaults (Planets.java L120-160).
  const def: CampaignRules = {
    difficulty: 2, // Difficulty.normal
    fog: planet.name === 'erekir',
    hideSpawns: false,
    sectorInvasion: false,
    randomWaveAI: false,
    rtsAI: planet.name === 'erekir',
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
  // Java Logic.play/runWave read the planet campaign difficulty multipliers
  // live; the port caches them on state (W12-A7c D6/D7a).
  state.campaignWaveTimeMultiplier = diff.waveTime;
  state.campaignEnemySpawnMultiplier = diff.enemySpawn;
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

class PlanetDialogImpl extends BaseDialog implements PlanetInterfaceRenderer3D {
  planet: CampaignPlanet = planets[0];
  zoom = 1;
  /** Java state.zoom (the lerped render zoom). */
  zoomLerp = 1;
  /** Java state.uiAlpha. */
  uiAlpha = 1;
  selected: CampaignSector | null = null;
  hoverSector: CampaignSector | null = null;
  mode: PlanetMode = 'look';

  /** Java state (PlanetParams) — created with the renderer on demand. */
  params: PlanetParams3D = new PlanetParams3D(null as unknown as Planet3D);
  /** The PlanetRenderer (Java `planets`); created on first show. */
  renderer3d: PlanetRenderer3D | null = null;

  readonly sectorTop = new Table();
  private readonly expandTable = new Table();
  private readonly hoverLabel = new Label('');
  private mainView: PlanetView | null = null;
  /** W12-F3 P1/D5: BaseDialog.java L27-39 wasPaused capture — the planet
   *  dialog must not resume a game that was already paused before it opened. */
  private wasPaused = false;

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

    // Java PlanetDialog.java L83: shouldPause = true — BaseDialog.java L27-39
    // (W12-F3 P1/D5, same shape as dialogs-techtree.ts D2): pause on show
    // capturing wasPaused; resume on hide only when the game was not already
    // paused.
    this.shown(() => {
      if (state.isGame) { this.wasPaused = state.isPaused; state.set(State.paused); }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
    });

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

  /** Java viewPlanet(planet, false) (PlanetDialog.java L887-904). */
  viewPlanet(planet: CampaignPlanet): void {
    if (this.planet !== planet) {
      this.selected = null;
      this.planet = planet;
      this.clampZoom();
      this.updateSelected();
      Core.settings?.putString('lastplanet', planet.name);
    }
  }

  /** Java lookAt(sector) (PlanetDialog.java L395-403 → Planet.lookAt,
   *  Planet.java L692-694): camPos = tile.v.rotate(Y, -getRotation()) with
   *  arc-exact rotate — compensated for the planet spin so the sector is
   *  centered at this instant (it keeps drifting afterwards, exactly like
   *  Java). */
  lookAt(sector: CampaignSector): void {
    this.planet.node?.lookAt(sector, this.params.camPos);
    this.clampZoom();
  }

  /** Java PlanetDialog.getHoverPlanet (PlanetDialog.java L868-885): the
   *  planet sphere hit by the pick ray (nearest to the camera), selectable
   *  only. Used for the sun-view "tap a planet to view it" behavior. */
  getHoverPlanet(): Planet3D | null {
    const r3d = this.renderer3d;
    if (r3d == null) return null;
    let hoverPlanet: Planet3D | null = null;
    let nearest = Infinity;
    for (const node of solarSystem(r3d).all) {
      if (!node.visible) continue;
      const ray = r3d.getMouseRay();
      const hit = node.intersect(ray, OUTLINE_RAD * node.radius);
      if (hit != null && this.selectablePlanet(node) && hit.dst(ray.origin) < nearest) {
        nearest = hit.dst(ray.origin);
        hoverPlanet = node;
      }
    }
    return hoverPlanet;
  }

  /** The CampaignPlanet wrapping a Planet3D node (null for asteroids/sun). */
  planetForNode(node: Planet3D): CampaignPlanet | null {
    for (const p of planets) if (p.node === node) return p;
    return null;
  }

  /** Java PlanetDialog.selectable (PlanetDialog.java L607-612) — look mode. */
  private selectablePlanet(node: Planet3D): boolean {
    if (node === sun.node) return false; // the sun itself is not selectable
    return node === this.planet.node
      || (node.isLandable() && (node === planets[0].node || node === planets[1].node));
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

  /** Java canSelect(sector) (PlanetDialog.java L414-435). */
  canSelect(sector: CampaignSector): boolean {
    if (this.mode === 'select') return false; // (unused on this pass)
    // generator != null for both ported planets; no shields
    if (sector.hasBase() || sector.id === this.planet.startSector) return true;
    if (sector.preset != null && sector.preset.requireUnlock) {
      // Java L426-432: preset.unlocked() || node == null || node.parent == null
      // || (node.parent.content.unlocked() && (parent is not a preset sector
      // || the parent preset's sector hasBase())). Landing on a sector is
      // unlocked by capturing its tech-tree PARENT; researching the preset's
      // own node only clears isLocked (the launch button).
      const reg = sector.presetContent();
      const node = reg != null ? TechTree.node(reg) : null;
      return (
        (reg != null && contentUnlocked(reg)) || node == null || node.parent == null
        || (contentUnlocked(node.parent.content)
          && (!(node.parent.content instanceof SectorPreset) || presetHasBase(node.parent.content.name)))
      );
    }
    // Java: PlanetGenerator.allowLanding (PlanetGenerator.java L54-57) —
    // allowLaunchToNumbered && (hasBase || near().contains(Sector::hasBase)).
    // hasBase is dead here (L1131 already returned true), so the ADJACENCY
    // term is what unlocks serpulo's numbered expansion sectors next to
    // captured bases. (mode is never planetLaunch in the port — no
    // allowAcceleratorLanding branch.)
    return this.planet.allowLaunchToNumbered && (sector.hasBase() || this.nearHasBase(sector));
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
    // Java updateSelected L1195: keep the panel centered across rebuilds
    const panelX = stable.getX(Align.center), panelY = stable.getY(Align.center);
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

    // Java L1307-1309: enemy-base line
    if (!sector.hasBase() && sector.hasEnemyBase()) {
      stable.add(bundleGet('sectors.enemybase')).row();
    }

    stable.row();

    // launch button (Java L1328-1348: label chain select/resume/go/locked/
    // nolaunchcandidate/launch; disabled when locked || no launch candidate)
    if ((sector.hasBase() && this.mode === 'look') || this.canSelect(sector)
      || (sector.preset != null && sector.preset.alwaysUnlocked)) {
      const noCandidate = this.hasNoCandidate(sector);
      const label = this.mode === 'select' ? bundleGet('sectors.select')
        : this.isBeingPlayed(sector) ? bundleGet('sectors.resume')
        : sector.hasBase() ? bundleGet('sectors.go')
        : locked ? bundleGet('locked')
        : noCandidate ? bundleGet('sectors.nolaunchcandidate')
        : bundleGet('sectors.launch');
      stable.button(
        label,
        locked ? Icon.lock : Icon.play,
        () => this.playSelected(),
      ).growX().height(54).minWidth(170).padTop(4).disabled(locked || noCandidate);
    }

    // Java L1350-1352: pack + restore the stored center position
    stable.pack();
    stable.setPosition(panelX, panelY, Align.center);
    stable.act(0);
  }

  /** Java PlanetDialog.isLocked (PlanetDialog.java L1360-1362): preset not
   *  unlocked (locked() ≡ !contentUnlocked — researching the preset's tech
   *  node clears this), no base, and a tech node exists (none → never locked). */
  isLocked(sector: CampaignSector): boolean {
    if (sector.preset == null) return false;
    const reg = sector.presetContent();
    if (reg == null) return false;
    return !contentUnlocked(reg) && !sector.hasBase() && TechTree.node(reg) != null;
  }

  /** Java PlanetDialog.hasNoCandidate (L1354-1356). */
  hasNoCandidate(sector: CampaignSector): boolean {
    return sector !== this.planet.getStartSector() && !sector.hasBase() && this.findLauncher(sector) == null;
  }

  /** Java PlanetDialog.canPlaySector (L1364-1366). */
  canPlaySector(sector: CampaignSector): boolean {
    return !this.isLocked(sector) && !this.hasNoCandidate(sector);
  }

  /** Java Sector.isBeingPlayed — the port's sector encoding is
   *  "planetName-sectorId" (state.ts); no gameOver/net on this port. */
  isBeingPlayed(sector: CampaignSector): boolean {
    return state.isGame && state.rules.sector === `${sector.planet.name}-${sector.id}`;
  }

  /**
   * Java playSelected() (PlanetDialog.java L1368-1452) — fresh-save branch:
   * no bases anywhere → no launcher → free launch via control.playSector.
   */
  playSelected(): void {
    const sector = this.selected;
    if (sector == null) return;

    // Java: sector.isBeingPlayed() → already at this sector, just hide
    if (this.isBeingPlayed(sector)) {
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

      // rules: map tag rules on a FRESH Rules base — Java campaign launches
      // never apply a Gamemode preset (map.rules() → rulesBase(new Rules()));
      // applyRules(survival) wrongly forced waves=true on The Onset (skip-wave
      // button + risk of spawning the dormant Serpulo wave list).
      // Java: PlanetDialog.LaunchSector → map.rules(); port: W11-A7d routed patch.
      const rules = map.rulesBase(new GameRules());
      // planet ruleSetter (Planet.applyRules → Planets.java L74-84/L141-147).
      // W11-D2: erekir MUST use its own setter (malis wave team, fog, no
      // derelictRepair) — the old port hardcoded Serpulo's for both planets.
      rules.placeRangeCheck = false;
      rules.coreDestroyClear = true;
      if (planet.name === 'erekir') {
        // Planets.java erekir ruleSetter L74-84
        rules.waveTeam = Team.malis;
        rules.hideSpawns = false;
        rules.fog = true;
        rules.staticFog = true;
        rules.lighting = false;
        rules.onlyDepositCore = true;
      } else {
        // Planets.java serpulo ruleSetter L141-147
        rules.waveTeam = Team.crux;
        rules.hideSpawns = true;
        rules.derelictRepair = true;
      }
      // campaign difficulty (CampaignRules.apply — Planet.applyRules path)
      applyCampaignRules(planet, rules);
      // Sector identity (World.setSectorRules: state.rules.sector = sector;
      // the port encodes sectors as "planetName-sectorId" — state.ts L1023)
      rules.sector = `${planet.name}-${sector.id}`;
      // Java World.setSectorRules (World.java L324, runs on every sector
      // load): state.rules.cloudColor = sector.planet.landCloudColor — drives
      // the clouds drawn over the core during the launch/landing cutscene
      // (CoreBlock.drawLaunch, W14-A3).
      {
        const cplanet = content.getByName<Planet>(ContentType.planet, planet.name);
        if (cplanet !== null) rules.cloudColor.setc(cplanet.landCloudColor);
      }
      // SectorPreset.rules consumer (SectorPreset.java L22): rules.winWave =
      // captureWave — surviving to captureWave captures the campaign sector
      // (W9-T1: WinEvent → research.captureSector). The registered content
      // preset carries captureWave (content/planets.ts).
      {
        const reg = content.getByName<SectorPreset>(ContentType.sector, preset.name);
        if (reg !== null && reg.captureWave > 0) rules.winWave = reg.captureWave;
        // Java Control.playSector L442-444 — quietUnlock the preset on every
        // launch (landing on GZ quietly unlocks "groundZero", feeding the
        // tech-tree OnSector objectives + canSelect's parent clause).
        if (reg != null) unlockContent(reg, { quiet: true });
      }

      // Java sector.planet.setLastSector(sector) (Planet.java L466)
      Core.settings?.putInt(`${planet.name}-last-sector`, sector.id);

      this.hide();
      // W14-A3: Java PlanetDialog.playSelected L1418-1436 — launching from a
      // played sector plays the core LAUNCH cutscene first (renderer
      // .showLaunch(core) 5 ticks after the dialog hides; the destination
      // sector loads launchDuration-8 ticks later, under the fade-to-black).
      // beginLaunchSequence falls straight through to the load when there is
      // no core / skipcoreanimation (Java: "just... go there").
      const { beginLaunchSequence } = await import('@/game/mindustry/game/launchanim');
      await new Promise<void>((resolve) => {
        beginLaunchSequence(() => {
          void startGame(map, { rules, mode: Gamemode.survival }).then(resolve, resolve);
        });
      });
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
    // Java: planets/state available from here on
    this.renderer3d = ensureSolarSystem();
    this.mode = 'look';
    this.selected = null;
    this.hoverSector = null;
    this.zoom = 1;
    this.zoomLerp = 1;
    // Java show() L262 sets state.uiAlpha = 0f, but the shown-listener
    // setup() (L617) then sets state.uiAlpha = 1f BEFORE the first frame —
    // the grid/rings appear instantly (R6-D5; port used to fade in ~0.5s).
    this.uiAlpha = 1;
    this.rebuildButtons();
    this.updateSelected();
    const last = this.getLastSector();
    if (last != null) this.lookAt(last);
    return super.show();
  }

  act(delta: number): void {
    super.act(delta);

    // Java act() L1022-1023: state.zoom = lerpDelta(state.zoom, zoom, 0.4);
    // state.uiAlpha = lerpDelta(state.uiAlpha, num(zoom < 1.9), 0.1)
    this.zoomLerp = Mathf.lerpDelta(this.zoomLerp, this.zoom, 0.4);
    this.uiAlpha = Mathf.lerpDelta(this.uiAlpha, this.zoomLerp < 1.9 ? 1 : 0, 0.1);

    // hover label (Java act() hoverLabel block, PlanetDialog.java L953-980)
    const node = this.planet.node;
    const r3d = this.renderer3d;
    if (r3d != null && node != null && this.hoverSector != null && node.hasGrid()) {
      this.addChild(this.hoverLabel);
      this.hoverLabel.toFront();
      this.hoverLabel.touchable = 'disabled';
      this.hoverLabel.color.a = this.uiAlpha;
      // Java: pos = planet.project(hovered, cam) — arc scene is y-up, the
      // port scene is y-down → flip the projected y at this boundary.
      const pos = node.project(this.hoverSector, r3d.cam, LABEL_POS);
      const h = Core.graphics?.height ?? 0;
      this.hoverLabel.setPosition(pos.x, h - pos.y, Align.center);

      let text = '';
      if (!this.canSelect(this.hoverSector)) {
        // Java act() L962-972: no label for numbered sectors on planets that
        // disallow them; planetLaunch → gray cancel icon; otherwise the
        // generator's getLockedText (R6-D6 — was a bare "🔒 locked" for all).
        if (this.hoverSector.preset != null || this.planet.allowLaunchToNumbered) {
          if (this.mode === 'planetLaunch') {
            text = `[gray]${String.fromCharCode(Iconc.codes.get('cancel') ?? 0)}`;
          } else if (this.mode !== 'select') { // generator != null on both ported planets
            text = this.getLockedText(this.hoverSector);
          }
        }
      } else {
        text = `[accent][[ [white]${this.hoverSector.name()}[accent] ]`;
      }
      this.hoverLabel.setText(text);
      this.hoverLabel.invalidateHierarchy();
    } else {
      this.hoverLabel.remove();
    }
  }

  // -- the 3D render (mainView.draw → planets.render(state)) -----------------

  /** Render the 3D planet scene for this dialog's state. */
  render3d(): void {
    const r3d = (this.renderer3d ??= ensureSolarSystem());
    const node = this.planet.node;
    if (node == null) return;
    const params = this.params;
    params.planet = node;
    params.zoom = this.zoomLerp;
    params.uiAlpha = this.uiAlpha;
    params.drawUi = true;
    params.drawSkybox = true;
    params.renderer = this;
    r3d.render(params);
  }

  /** Java PlanetDialog.renderSectors (PlanetDialog.java L451-500) — called
   *  from Planet.renderSectors with batch.proj already planet-transformed. */
  renderSectors(planet: Planet3D): void {
    const r3d = this.renderer3d;
    if (r3d == null) return;
    const uiAlpha = this.uiAlpha;

    if (uiAlpha > 0.01) {
      for (const sec of planet.sectors) {
        if (sec === this.selected) continue;

        if (this.canSelect(sec as CampaignSector) || (sec as CampaignSector).unlocked()) {
          // L459-465 ownership color chain (Tmp.c1-style scratch — Java keeps
          // this allocation-free; ~350 sectors × 2 Color allocs/frame before, R6-D10)
          let color: Color | null;
          if (sec.hasBase()) {
            color = TMP_C_SECTOR.setc(Team.sharded.color).lerp(Team.crux.color, sec.hasEnemyBase() ? 0.5 : 0);
          } else if (sec.hasPreset() && (sec as CampaignSector).preset!.requireUnlock) {
            // Java: sec.preset.unlocked() — the preset CONTENT unlock state
            // (researched / alwaysUnlocked), not Sector.unlocked().
            const preg = (sec as CampaignSector).presetContent();
            color = preg != null && contentUnlocked(preg)
              ? TMP_C_SECTOR.setc(Team.derelict.color).lerp(Color.white, Mathf.absin(Time.time, 10, 1))
              : TMP_C_SECTOR.setc(Color.gray);
          } else if (sec.hasEnemyBase()) {
            color = TMP_C_SECTOR.setc(Team.crux.color);
          } else {
            color = null;
          }
          if (color != null) {
            // Tmp.c1.set(color).mul(0.8f).a(uiAlpha) — rgb × 0.8, a = uiAlpha
            const destColor = TMP_C_DEST.setc(color).mulFloat(0.8).aof(uiAlpha);
            r3d.drawSelectionStyled(sec, destColor.abgrPacked(), 0.026, -0.001);
          }
        } else {
          // planets.fill(sec, shadowColor × uiAlpha, -0.001f)
          const fill = TMP_C_SECTOR.set(0, 0, 0, 0.7 * uiAlpha);
          r3d.fill(sec, fill.abgrPacked(), -0.001);
        }
      }
    }

    // L481-485: the currently-played sector fill (port: rules.sector matches)
    if (state.isGame && state.hasSector()) {
      const current = planet.sectors.find((s) => `${this.planet.name}-${s.tile.id}` === state.rules.sector);
      if (current != null) {
        // hoverColor.write(Tmp.c1).mulA(uiAlpha)
        const fill = TMP_C_SECTOR.setc(HOVER_COLOR).aof(HOVER_COLOR.a * uiAlpha);
        r3d.fill(current, fill.abgrPacked(), -0.001);
      }
    }

    // L487-491 hover: fill + borders (Java has NO hovered != selected guard —
    // the hover overlay is drawn under the selection for it too; R6-D7)
    const hovered = this.hoverSector;
    if (hovered != null) {
      const fill = TMP_C_SECTOR.setc(HOVER_COLOR).aof(HOVER_COLOR.a * uiAlpha);
      r3d.fill(hovered, fill.abgrPacked(), -0.003);
      r3d.drawBorders(hovered, BORDER_COLOR, uiAlpha);
    }

    // L493-497 selected: selection band + borders
    const selected = this.selected;
    if (selected != null) {
      r3d.drawSelection(selected, uiAlpha);
      r3d.drawBorders(selected, BORDER_COLOR, uiAlpha);
    }

    r3d.batch.flush(r3d.gl.TRIANGLES);
  }

  /** Java PlanetDialog.renderOverProjections (PlanetDialog.java L502-546). */
  renderOverProjections(planet: Planet3D): void {
    const r3d = this.renderer3d;
    if (r3d == null) return;

    // L503-513: launch link arc from the launcher to the hovered/selected
    // sector — on this port the launcher is the persisted last-played sector
    const hoverOrSelect = this.hoverSector ?? this.selected;
    const launchFrom = hoverOrSelect != null && !hoverOrSelect.hasBase() ? this.findLauncher(hoverOrSelect) : null;
    if (hoverOrSelect != null && !hoverOrSelect.hasBase() && launchFrom != null && hoverOrSelect !== launchFrom
      && this.canSelect(hoverOrSelect)) {
      r3d.drawArcLine(planet, launchFrom.tile.v, hoverOrSelect.tile.v);
    }
  }

  /** Java PlanetDialog.renderProjections (PlanetDialog.java L548-605) — the
   *  sector icon planes. */
  renderProjections(planet: Planet3D): void {
    const r3d = this.renderer3d;
    if (r3d == null) return;
    const iw = 64 / 4; // Java: float iw = 64f/4f

    for (const sec of planet.sectors) {
      if (sec === this.hoverSector) continue;
      const csec = sec as CampaignSector;
      // Java icon chain (L553-560), fresh-save subset
      const preficon = csec.preset != null && csec.preset.requireUnlock && csec.unlocked()
        ? presetIcon(csec.preset.name) : null;
      const icon = preficon ?? (
        csec.preset != null && csec.preset.requireUnlock && !csec.unlocked() && PRESET_TECH_PARENTS[csec.preset.name] != null
          ? largeIcon('lock') : null
      );
      if (icon == null) continue;
      // Draw.color(color, state.uiAlpha) — scratch color (the drawPlane
      // callback runs synchronously, so the packed value is consumed now)
      r3d.drawPlane(sec, (projector) => {
        projector.draw(icon, -iw / 2, -(iw * icon.height / icon.width) / 2, iw, iw * icon.height / icon.width,
          TMP_C_SECTOR.set(1, 1, 1, this.uiAlpha).abgrPacked());
      });
    }

    // L586-602: hovered icon plane (pulsing white/accent)
    const hovered = this.hoverSector;
    if (hovered != null && this.uiAlpha > 0.01) {
      const icon = hovered.preset != null && hovered.preset.requireUnlock && hovered.unlocked()
        ? presetIcon(hovered.preset.name) : null;
      if (icon != null) {
        // Draw.color(white, accent, absin(5f, 1f)); Draw.alpha(uiAlpha)
        const mix = TMP_C_SECTOR.setc(Color.white).lerp(Pal.accent, Mathf.absin(5, 1)).aof(this.uiAlpha);
        r3d.drawPlane(hovered, (projector) => {
          projector.draw(icon, -iw / 2, -(iw * icon.height / icon.width) / 2, iw, iw * icon.height / icon.width, mix.abgrPacked());
        });
      }
    }
  }

  /**
   * Java PlanetDialog.findLauncher (PlanetDialog.java L437-444), fresh-save
   * branch: the launch sector is the last-played sector of this planet.
   */
  private findLauncher(to: CampaignSector): CampaignSector | null {
    if (to.planet !== this.planet) return null;
    const last = this.getLastSector();
    return last === to ? null : last;
  }

  /** PlanetGenerator.getLockedText (PlanetGenerator.java L46-48) with the
   *  SerpuloPlanetGenerator override (L113-124): base text is "🔒 locked";
   *  serpulo numbered sectors next to a captured base show "✘ 🏠 core
   *  foundation required" instead (never on this port's fresh-save state —
   *  hasBase() is always false; the isShielded branch is dropped: no shields). */
  private getLockedText(hovered: CampaignSector): string {
    if (hovered.planet.name === 'serpulo'
      && (hovered.preset == null || !hovered.preset.requireUnlock)
      && this.nearHasBase(hovered)) {
      return `[red]${String.fromCharCode(Iconc.codes.get('cancel') ?? 0)}[]${getUnicodeStr('coreFoundation')}${bundleGet('sector.foundationrequired')}`;
    }
    return `[gray]${String.fromCharCode(Iconc.codes.get('lock') ?? 0)} ${bundleGet('locked')}`;
  }

  /** Sector.near().contains(Sector::hasBase) — adjacent PlanetGrid tiles. */
  private nearHasBase(sector: CampaignSector): boolean {
    for (const t of sector.tile.tiles) {
      if (t != null && sector.planet.sectors[t.id]?.hasBase()) return true;
    }
    return false;
  }
}

/** hoverLabel/project scratch. */
const LABEL_POS = new Vec3();

/** Tmp.c1/Tmp.c2-style scratch colors (Java PlanetDialog.renderSectors
 *  renders ~350 sectors/frame allocation-free; R6-D10). */
const TMP_C_SECTOR = new Color();
const TMP_C_DEST = new Color();

/** Java SectorPreset.uiIcon — atlas "sector-<name>" (fallback: terrain icon). */
function presetIcon(name: string): TextureRegion | null {
  const atlas = Core.atlas;
  const found = atlas?.opt(`sector-${name}`);
  if (found != null) return found;
  return largeIcon('terrain');
}

/** Java Fonts.getLargeIcon (Fonts.java L125-133): the iconLarge glyph as a
 *  texture region (port glyph UVs already follow the region convention). */
const largeIconCache = new Map<string, TextureRegion | null>();
function largeIcon(name: string): TextureRegion | null {
  if (largeIconCache.has(name)) return largeIconCache.get(name) ?? null;
  let region: TextureRegion | null = null;
  const code = Iconc.codes.get(name);
  if (code != null) {
    const font = Core.fonts?.get('iconLarge');
    // lazy font: getGlyph alone never rasterizes (W12-R1 MED) — force the
    // glyph to exist, else lock/warning/terrain icons return null forever
    font?.ensureGlyphs(String.fromCharCode(code));
    const glyph = font?.data.getGlyph(code) ?? null;
    if (glyph != null && glyph.texture != null) {
      const r = new TextureRegion();
      r.texture = glyph.texture;
      r.u = glyph.u; r.v = glyph.v; r.u2 = glyph.u2; r.v2 = glyph.v2;
      r.width = glyph.width; r.height = glyph.height;
      region = r;
    }
  }
  if (region == null) region = Core.atlas?.opt(name) ?? null;
  if (region != null) largeIconCache.set(name, region); // cache only hits (fonts init lazily)
  return region;
}

let campaignInstance: PlanetDialogImpl | null = null;

/** The PlanetDialog factory (ui.campaign — PlanetDialog.java). */
export function campaignDialog(): BaseDialog {
  if (campaignInstance == null) campaignInstance = new PlanetDialogImpl();
  return campaignInstance;
}

/** The ported planets (for the later campaign wave). */
export { planets as campaignPlanets, PlanetGrid, CampaignPlanet, CampaignSector };
