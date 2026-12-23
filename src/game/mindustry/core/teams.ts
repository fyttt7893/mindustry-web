/**
 * Teams — port of mindustry.game.Team + mindustry.game.Teams (v159.7).
 *
 * Team is an "enum" of 256 instances: ids 0-6 are the named teams
 * (derelict/sharded/crux/malis/green/blue/neoplastic); ids 7-255 are
 * procedurally colored placeholder teams generated from the fixed seed 8,
 * exactly like the Java static initializer (arc Rand / Mathf.random calls
 * reproduced in order, so colors match desktop v159.7).
 *
 * NOTE on module wiring: `Team.rules()` / `Team.data()` / `Team.active()` etc.
 * read the global GameState (Java: `state`). To avoid a runtime import cycle
 * (state.ts imports this module for the Teams class), the GameState singleton
 * is injected by state.ts via `bindGameState()` at module init.
 */
import { Color } from '@/game/arc/graphics/color';
import { Rand } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Core } from '@/game/core';
import { content, ContentType } from './content';
// Groups is runtime-import-safe here: entities/groups.ts intentionally has NO
// runtime imports (its Unit/Bullet deps are type-only), so this edge cannot
// create an import cycle (teams.ts ← state.ts loads first regardless).
import { Groups } from '@/game/mindustry/entities/groups';
import type { BuildingRef, PlayerRef, UnitRef } from './events';
import type { GameState, TeamRule } from './state';

/** arc.graphics.Color.HSVtoRGB — h in 0..360, s/v in 0..100, alpha 0..1. */
function hsvToRGB(h: number, s: number, v: number, alpha: number, out: Color): Color {
  if (h === 360) h = 359;
  h = Math.max(0, Math.min(360, h));
  s = Math.max(0, Math.min(100, s));
  v = Math.max(0, Math.min(100, v));
  s /= 100;
  v /= 100;
  h /= 60;
  const i = Math.floor(h);
  const f = h - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  let r: number, g: number, b: number;
  switch (i) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
  }
  out.set(r, g, b, out.a);
  out.a = alpha;
  return out;
}

/** arc Color.mul(float): multiplies rgb, clamped to 0..1. */
function mulColor(c: Color, value: number): Color {
  return c.set(Math.min(c.r * value, 1), Math.min(c.g * value, 1), Math.min(c.b * value, 1), c.a);
}

/** arc Color.rgba() — packed rgba8888 int (returned unsigned; Java int is signed). */
export function rgbaPacked(c: Color): number {
  return (((c.r * 255) << 24) | ((c.g * 255) << 16) | ((c.b * 255) << 8) | (c.a * 255)) >>> 0;
}

/** Hex string like arc Color.toString() (8 lowercase hex digits, no '#'). */
export function colorHex(c: Color): string {
  return rgbaPacked(c).toString(16).padStart(8, '0');
}

/** The GameState singleton, injected by state.ts (avoids a runtime import cycle). */
let stateRef: GameState | null = null;

/** Called by state.ts once the GameState singleton exists. */
export function bindGameState(s: GameState): void {
  stateRef = s;
}

function state(): GameState {
  if (stateRef === null) throw new Error('Team/Teams state access before bindGameState() (state.ts not loaded)');
  return stateRef;
}

export class Team {
  public readonly id: number;
  public readonly name: string;
  public readonly color: Color = new Color();
  public readonly palette: Color[] = [new Color(), new Color(), new Color()];
  public readonly palettei: number[] = [0, 0, 0];
  public ignoreUnitCap = false;
  public emoji = '';
  public hasPalette = false;

  /** All 256 registered teams (fully populated by the static initializer below). */
  public static readonly all: Team[] = new Array<Team>(256);
  /** The 6 base teams used in the editor. */
  public static readonly baseTeams: (Team | null)[] = new Array<Team | null>(6).fill(null);

  public static readonly derelict = new Team(0, 'derelict', new Color().setHex('4d4e58'));
  public static readonly sharded = new Team(
    1, 'sharded', new Color().setHex('ffd37f'),
    new Color().setHex('ffd37f'), new Color().setHex('eab678'), new Color().setHex('d4816b')
  );
  public static readonly crux = new Team(
    2, 'crux', new Color().setHex('f25555'),
    new Color().setHex('fc8e6c'), new Color().setHex('f25555'), new Color().setHex('a04553')
  );
  public static readonly malis = new Team(
    3, 'malis', new Color().setHex('a27ce5'),
    new Color().setHex('c7a4f5'), new Color().setHex('896fd6'), new Color().setHex('504cba')
  );
  //TODO temporarily no palettes for these teams (java comment).
  public static readonly green = new Team(4, 'green', new Color().setHex('54d67d'));
  public static readonly blue = new Team(5, 'blue', new Color().setHex('6c87fd'));
  /** Yes, it looks very similar to crux, you're not supposed to use this team for block regions anyway. */
  public static readonly neoplastic = new Team(6, 'neoplastic', new Color().setHex('e05438'));

  static {
    // Java static block: Mathf.rand.setSeed(8); 3 warmup random() calls, then
    // 249 procedurally colored teams; call order reproduced exactly
    // (h: random(), s: random(0.4, 1), v: random(0.6, 1)).
    const rand = new Rand(8n);
    for (let i = 0; i < 3; i++) rand.nextFloat();
    for (let i = 7; i < 256; i++) {
      const h = 360 * rand.nextFloat();
      const s = 100 * (0.4 + rand.nextFloat() * (1 - 0.4));
      const v = 100 * (0.6 + rand.nextFloat() * (1 - 0.6));
      const color = new Color();
      hsvToRGB(h, s, v, 1, color);
      new Team(i, `team#${i}`, color);
    }
    // Java then reseeds the shared Mathf.rand from a fresh Rand; our Mathf
    // uses Math.random, so there is no shared LCG state to reset.
    Team.neoplastic.ignoreUnitCap = true;
  }

  /** id lookup (Java: all[((byte)id) & 0xff]). */
  public static get(i: number): Team {
    return Team.all[i & 0xff];
  }

  /** name lookup; null when no such team exists. */
  public static byName(name: string): Team | null {
    for (const t of Team.all) {
      if (t !== undefined && t.name === name) return t;
    }
    return null;
  }

  protected constructor(id: number, name: string, color: Color, pal1?: Color, pal2?: Color, pal3?: Color) {
    this.name = name;
    this.color.setc(color);
    this.id = id;
    if (id < 6) Team.baseTeams[id] = this;
    Team.all[id] = this;
    if (pal1 !== undefined && pal2 !== undefined && pal3 !== undefined) {
      this.setPalette(pal1, pal2, pal3);
      this.color.setc(color);
    } else {
      this.setPalette(this.color);
    }
  }

  /** @return the team-specific rules. */
  public rules(): TeamRule {
    return state().rules.teams.get(this);
  }

  public data(): TeamData {
    return state().teams.get(this);
  }

  public core(): BuildingRef | null {
    return this.data().core();
  }

  /** @return whether this team has any buildings on this map; in waves mode, this is always true for the enemy team. */
  public active(): boolean {
    return state().teams.isActive(this);
  }

  /** @return whether this team has any active cores. Not the same as active()! */
  public isAlive(): boolean {
    return this.data().isAlive();
  }

  /** @return whether this team is supposed to be AI-controlled. */
  public isAI(): boolean {
    const st = state();
    return (st.rules.waves || st.rules.attackMode || st.isCampaign) && this !== st.rules.defaultTeam && !st.rules.pvp;
  }

  /** @return whether this team is solely comprised of AI (with no players possible). */
  public isOnlyAI(): boolean {
    return this.isAI() && this.data().players.length === 0;
  }

  /** @return whether this team needs a flow field for "dumb" wave pathfinding. */
  public needsFlowField(): boolean {
    return this.isAI() && !this.rules().rtsAi;
  }

  /** @return whether unit factories should be active, according to the game rule. */
  public activateUnitFactories(): boolean {
    return state().tick >= state().rules.unitActivationDelay(this);
  }

  public cores(): BuildingRef[] {
    return state().teams.cores(this);
  }

  public localized(): string {
    const key = `team.${this.name}.name`;
    const bundle = Core.bundle;
    return bundle && bundle.has(key) ? bundle.get(key) : this.name;
  }

  public coloredName(): string {
    return `${this.emoji}[#${colorHex(this.color)}]${this.localized()}[]`;
  }

  /** packed rgba8888 int of the team color (unsigned; Java int is signed). */
  public get colorPacked(): number {
    return rgbaPacked(this.color);
  }

  /** Specifies a 3-color team palette. */
  public setPalette(color: Color): void;
  public setPalette(pal1: Color, pal2: Color, pal3: Color): void;
  public setPalette(pal1: Color, pal2?: Color, pal3?: Color): void {
    if (pal2 === undefined || pal3 === undefined) {
      const c = pal1;
      this.setPalette(c, mulColor(c.cpy(), 0.75), mulColor(c.cpy(), 0.5));
      this.hasPalette = false;
      return;
    }
    this.color.setc(pal1);
    this.palette[0].setc(pal1);
    this.palette[1].setc(pal2);
    this.palette[2].setc(pal3);
    for (let i = 0; i < 3; i++) {
      this.palettei[i] = rgbaPacked(this.palette[i]);
    }
    this.hasPalette = true;
  }

  public compareTo(team: Team): number {
    return this.id < team.id ? -1 : this.id > team.id ? 1 : 0;
  }

  public toString(): string {
    return this.name;
  }
}

/** Represents a block made by this team that was destroyed somewhere on the map. */
export class BlockPlan {
  public x: number;
  public y: number;
  public rotation: number;
  public block: unknown;
  public config: unknown;
  public removed = false;

  constructor(x: number, y: number, rotation: number, block: unknown, config: unknown) {
    // Java fields are shorts.
    this.x = x & 0xffff;
    this.y = y & 0xffff;
    this.rotation = rotation & 0xffff;
    this.block = block;
    this.config = config;
  }
}

/** Per-team data (mindustry.game.Teams.TeamData). */
export class TeamData {
  public readonly team: Team;

  /** Handles building "bases". (BaseBuilderAI — later wave; placeholder.) */
  public buildAi: unknown = null;
  /** Handles RTS unit control. (RtsAI — later wave; placeholder.) */
  public rtsAi: unknown = null;

  /** private in Java; accessed by the enclosing Teams class (same file here). */
  public presentFlag = false;

  /** Enemies with cores or spawn points. */
  public coreEnemies: Team[] = [];
  /** Planned blocks for drones. This is usually only blocks that have been broken. */
  public plans: BlockPlan[] = [];
  /** List of live cores of this team. */
  public cores: BuildingRef[] = [];
  /** Last known live core of this team. */
  public lastCore: BuildingRef | null = null;
  /** Current unit cap. Do not modify externally.
   *
   * Java (v159.7) accumulates this field in BlockIndexer.addIndex (L614):
   * `data.unitCap += tile.block().unitCapModifier;` and subtracts it in
   * removeIndex (L216). Cores are the only vanilla blocks with a non-zero
   * unitCapModifier (CoreBlock ctor 10; content: shard 8 / foundation 16 /
   * nucleus 24 / bastion|citadel|acropolis 15), so the port derives it from
   * the live core list — identical values, and immune to the port's
   * world-load team-list rebuild (world.ts clears cores but not this).
   */
  public get unitCap(): number {
    let cap = 0;
    for (const core of this.cores) {
      cap += (core.block?.unitCapModifier ?? 0) as number;
    }
    return cap;
  }
  /** Total unit count. */
  public unitCount = 0;
  /** Counts for each type of unit. Do not access directly. */
  public typeCounts: number[] | null = null;
  /** Cached buildings by type. */
  public buildingTypes: Map<unknown, BuildingRef[]> = new Map();
  /** Units of this team. Updated each frame. */
  public units: UnitRef[] = [];
  /** Same as units, but players. */
  public players: PlayerRef[] = [];
  /** All buildings. Updated on team change / building addition or removal. */
  public buildings: BuildingRef[] = [];
  /** Units of this team by type. Updated each frame. */
  public unitsByType: (UnitRef[] | null)[] | null = null;

  constructor(team: Team) {
    this.team = team;
  }

  public getBuildings(block: unknown): BuildingRef[] {
    let res = this.buildingTypes.get(block);
    if (res === undefined) {
      res = [];
      this.buildingTypes.set(block, res);
    }
    return res;
  }

  public getCount(block: unknown): number {
    const res = this.buildingTypes.get(block);
    return res === undefined ? 0 : res.length;
  }

  /** Web-port convenience mirroring Rules.TeamRule.cheat for this team. */
  public get cheat(): boolean {
    return this.team.rules().cheat;
  }

  /** Web-port convenience: whether this team is AI-driven (rtsAi or buildAi). */
  public get ai(): boolean {
    const r = this.team.rules();
    return r.rtsAi || r.buildAi;
  }

  public getUnits(type: { id: number }): UnitRef[] | null {
    return this.unitCache(type);
  }

  public unitCache(type: { id: number }): UnitRef[] | null {
    if (this.unitsByType === null || this.unitsByType.length <= type.id || this.unitsByType[type.id] === null) return null;
    return this.unitsByType[type.id];
  }

  public updateCount(type: { id: number } | null, amount: number): void {
    if (type === null) return;
    this.unitCount = Math.max(amount + this.unitCount, 0);
    // Java sizes the array to content.units().size; here it grows to the max type id seen.
    if (this.typeCounts === null || this.typeCounts.length <= type.id) {
      const old = this.typeCounts;
      const next = new Array<number>(Math.max(old === null ? 0 : old.length, type.id + 1)).fill(0);
      if (old !== null) for (let i = 0; i < old.length; i++) next[i] = old[i];
      this.typeCounts = next;
    }
    this.typeCounts[type.id] = Math.max(amount + this.typeCounts[type.id], 0);
  }

  public countType(type: { id: number }): number {
    return this.typeCounts === null || this.typeCounts.length <= type.id ? 0 : this.typeCounts[type.id];
  }

  // -- clustered unit counts (v160.8 Teams.java; W20R-R7 handover) ----------

  /** Java: private IntIntMap clusteredCounts (v160.8 Teams.java L282). */
  private readonly clusteredCounts = new Map<number, number>();
  /** Java: private float lastClusterUpdateTimer = -100f (v160.8 Teams.java L283). */
  private lastClusterUpdateTimer = -100;
  /** Java: private static final float clusterChunkSize = 70f (v160.8 Teams.java L272). */
  private static readonly ClusterChunkSize = 70;

  /**
   * Java Teams.TeamData.getClustered (v160.8 Teams.java L477-490): the
   * approximate number of clustered GROUND units at a position — refreshed
   * from this team's live units list at most every 10 ticks ("clusters are
   * for artillery, which can't hit flying units" — flying units never
   * count). Consumed by UnitSorts.grouped (turret target preference,
   * v160.8 UnitSorts.java L19/L27-29) via turrets.ts findBestUnit.
   */
  public getClustered(x: number, y: number): number {
    // update based on ticks passed (no increment) — Java L479-488
    if (Time.time > this.lastClusterUpdateTimer + 10) {
      this.lastClusterUpdateTimer = Time.time;
      this.clusteredCounts.clear();
      for (const u of this.units) {
        // clusters are for artillery, which can't hit flying units
        if (!u.isFlying()) {
          const key = TeamData.clusterKey(u.x ?? 0, u.y ?? 0);
          this.clusteredCounts.set(key, (this.clusteredCounts.get(key) ?? 0) + 1);
        }
      }
    }
    return this.clusteredCounts.get(TeamData.clusterKey(x, y)) ?? 0;
  }

  /** Java Teams.TeamData.clusterKey (v160.8 Teams.java L492-494). */
  private static clusterKey(x: number, y: number): number {
    return ((Math.floor(x / TeamData.ClusterChunkSize) & 0xfff) << 12)
      | (Math.floor(y / TeamData.ClusterChunkSize) & 0xfff);
  }

  public active(): boolean {
    const st = state();
    return (
      (this.team === st.rules.waveTeam && st.rules.waves) ||
      this.cores.length > 0 ||
      this.buildings.length > 0 ||
      (this.team === Team.neoplastic && this.units.length > 0)
    );
  }

  public hasCore(): boolean {
    return this.cores.length > 0;
  }

  /** @return whether this team has any cores (standard team), or any hearts (neoplasm). */
  public isAlive(): boolean {
    return this.hasCore();
  }

  public noCores(): boolean {
    return this.cores.length === 0;
  }

  public core(): BuildingRef | null {
    return this.cores.length === 0 ? null : this.cores[0];
  }

  /** @return whether this team is controlled by the AI and builds bases. */
  public hasAI(): boolean {
    return this.team.rules().rtsAi || this.team.rules().buildAi;
  }

  public toString(): string {
    return `TeamData{cores=${this.cores.length}, team=${this.team}}`;
  }
}

/** Class for various team-based utilities (mindustry.game.Teams). */
export class Teams {
  /** Maps team IDs to team data. */
  private map: (TeamData | null)[] = new Array(256).fill(null);
  /** Active teams. */
  public active: TeamData[] = [];
  /** Teams with block or unit presence. */
  public present: TeamData[] = [];
  /** Current boss units. */
  public bosses: UnitRef[] = [];

  constructor() {
    this.active.push(this.get(Team.crux));
  }

  /** Returns team data by type, creating it on demand. */
  public get(team: Team): TeamData {
    const data = this.map[team.id];
    if (data !== null) {
      return data;
    }
    const created = new TeamData(team);
    this.map[team.id] = created;
    return created;
  }

  public getOrNull(team: Team): TeamData | null {
    return this.map[team.id] ?? null;
  }

  public playerCores(): BuildingRef[] {
    return this.get(state().rules.defaultTeam).cores;
  }

  /** Do not modify! */
  public cores(team: Team): BuildingRef[] {
    return this.get(team).cores;
  }

  /** Returns whether a team is active, e.g. whether it has any cores remaining. */
  public isActive(team: Team): boolean {
    return this.get(team).active();
  }

  public canInteract(team: Team, other: Team): boolean {
    return team === other || other === Team.derelict;
  }

  /** Do not modify. */
  public getActive(): TeamData[] {
    this.active = this.active.filter((t) => t.active());
    return this.active;
  }

  /** Convenience alias used across the port (teams with cores / presence). */
  public activeTeams(): TeamData[] {
    return this.getActive();
  }

  /** Iterates all currently-allocated team data (web-port convenience). */
  public each(handler: (data: TeamData) => void): void {
    for (const d of this.map) {
      if (d !== null) handler(d);
    }
  }

  /**
   * Web-port helper: whether two teams are hostile. Mindustry treats every
   * different team as an enemy (units/attacks check `team != other.team`);
   * derelict neutrality is handled by interaction rules (canInteract).
   */
  public isEnemy(a: Team, b: Team): boolean {
    return a !== b;
  }

  public updateActive(team: Team): void {
    const data = this.get(team);
    if (data.active() && !this.active.includes(data)) {
      this.active.push(data);
      this.updateEnemies();
    }
  }

  public registerCore(core: BuildingRef & { team: Team }): void {
    const data = this.get(core.team);
    if (!data.cores.includes(core)) {
      data.cores.push(core);
    }
    if (data.active() && !this.active.includes(data)) {
      this.active.push(data);
      this.updateEnemies();
    }
  }

  public unregisterCore(core: BuildingRef & { team: Team }): void {
    const data = this.get(core.team);
    const idx = data.cores.indexOf(core);
    if (idx !== -1) data.cores.splice(idx, 1);
    if (!data.active()) {
      const aidx = this.active.indexOf(data);
      if (aidx !== -1) this.active.splice(aidx, 1);
      this.updateEnemies();
    }
  }

  /**
   * Recomputes unit/building presence per team (Java Teams.updateTeamStats,
   * L181-250): clears the per-team caches, then REBUILDS them from the live
   * entity group — units list, unitsByType, unitCount/typeCounts (recursive
   * count(), carried payloads included), the wave-team boss list and the
   * present list. The Groups.player pass (Java L238-240) lives in
   * game/waves.ts updateTeamPlayerStats (teams.ts cannot import Vars —
   * vars.ts imports this module) and is called by logic right after this.
   *
   * W20R-F1 (R8 D1): the Groups.unit recount loop below was previously
   * missing, so unitCount/typeCounts stayed at 0 after the clear phase →
   * unit factory caps (countType, units.ts canCreate), UnitCountObjective
   * and the HUD unit bar all read 0.
   */
  public updateTeamStats(): void {
    const st = state();
    this.present.length = 0;
    this.bosses.length = 0;

    for (const t of Team.all) {
      if (t === undefined) continue;
      const data = this.get(t);
      data.presentFlag = data.buildings.length > 0;
      data.unitCount = 0;
      data.units.length = 0;
      data.players.length = 0;
      if (data.cores.length > 0) {
        data.lastCore = data.cores[0];
      }
      if (data.typeCounts !== null) {
        data.typeCounts.fill(0);
      }
      if (data.unitsByType !== null) {
        for (let i = 0; i < data.unitsByType.length; i++) {
          const seq = data.unitsByType[i];
          if (seq !== null) seq.length = 0;
        }
      }
    }

    // Java Teams.java L214-236 — the full per-frame recount ("TODO this is
    // slow and dumb").
    for (const unit of Groups.unit.all) {
      if (unit.type == null) continue; // Java L215
      const data = this.get(unit.team);
      // Java L217: data.tree().insert(unit) — the per-team unit quadtree;
      // the port's spatial index is Groups.unit's per-team buckets instead.
      data.units.push(unit); // Java L218
      data.presentFlag = true; // Java L219

      // Java L221-223: bosses are listed for the WAVE team only (W20R-F1 D4
      // — a boss status on a player unit no longer pollutes state.boss()).
      if (unit.team === st.rules.waveTeam && unit.isBoss()) {
        this.bosses.push(unit);
      }

      // Java L225-231: (re)size to content.units().size + lazy per-type list.
      if (data.unitsByType === null || data.unitsByType.length <= unit.type.id) {
        data.unitsByType = new Array<UnitRef[] | null>(content.byType(ContentType.unit).length).fill(null);
      }
      if (data.unitsByType[unit.type.id] === null) {
        data.unitsByType[unit.type.id] = [];
      }
      data.unitsByType[unit.type.id]!.push(unit); // Java L233

      this.countUnit(unit); // Java L235 → count() L168-179
    }

    // Java L238-240 (Groups.player pass): waves.ts updateTeamPlayerStats,
    // invoked by logic.update immediately after this method.

    // update presence of each team (Java L243-249).
    for (const t of Team.all) {
      if (t === undefined) continue;
      const data = this.get(t);
      if (data.presentFlag || data.active()) {
        this.present.push(data);
      }
    }
  }

  /**
   * Java Teams.java L168-179 — count(unit): +1 for the unit, then
   * recursively +1 for every unit it carries as payload (Payloadc.payloads
   * → UnitPayload.unit). Port units cannot carry payloads yet (Payloadc is a
   * later wave); the duck-typed read keeps this exact once they can.
   */
  private countUnit(unit: UnitRef): void {
    this.get(unit.team).updateCount(unit.type, 1);

    const payloads = (unit as { payloads?: unknown[] | null }).payloads;
    if (payloads != null) {
      for (let i = 0; i < payloads.length; i++) {
        const payload = payloads[i] as { unit?: UnitRef | null } | null;
        if (payload != null && payload.unit != null) {
          this.countUnit(payload.unit);
        }
      }
    }
  }

  private updateEnemies(): void {
    const st = state();
    if (st.rules.waves && !this.active.includes(st.teams.get(st.rules.waveTeam))) {
      this.active.push(st.teams.get(st.rules.waveTeam));
    }

    for (const data of this.active) {
      const enemies: Team[] = [];
      for (const other of this.active) {
        if (data.team !== other.team) {
          enemies.push(other.team);
        }
      }
      data.coreEnemies = enemies;
    }
  }

  public toString(): string {
    return `Teams{active=${this.active.length}}`;
  }
}

/** Current global Teams instance (GameState owns/recreates it; see state.ts). */
export let teams: Teams = new Teams();

/** Called by GameState whenever it (re)creates its Teams instance. */
export function setTeamsInstance(t: Teams): void {
  teams = t;
}
