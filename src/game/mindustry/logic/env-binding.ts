/**
 * env-binding.ts — wires the mlog logic runtime (logic/lexecutor.ts) to the
 * real game state (W10-A4a).
 *
 * Java equivalent: the static `Vars.logicVars` population
 * (mindustry/logic/GlobalVars.java L105-180: content constants + logicids.dat)
 * plus the implicit LExecutor→Vars access that Java gets for free through
 * static imports (`state`, `world`, `Groups`, `Call`, `ui`, `control.sound`,
 * `player`, `net`, `Core.bundle`, Fonts.logic). This port keeps the VM
 * decoupled behind the LogicEnv interface (logic/logic.ts L2259), so all those
 * statics are injected here:
 *
 *   initLogicEnv()  — idempotent; registers @content constants, loads
 *                     logicids.dat (async), installs the team provider and
 *                     valid-break provider, then calls setLogicEnv() with live
 *                     adapters over state/world/Groups/UI/audio. Called
 *                     lazily from the first processor tick
 *                     (LogicBuild.updateTile → tickLogicEnv) — no boot hook.
 *   tickLogicEnv()  — per-tick GlobalVars.update (Java: Logic.update →
 *                     logicVars.update(), core/Logic.java L538). Guarded on
 *                     state.updateId so it runs exactly once per game tick
 *                     regardless of how many processors tick.
 *
 * Documented deviations (missing subsystems on the port):
 *   - Fonts.logic does not exist; draw-print uses the default font metrics.
 *   - Sound ids: no Sounds.getSoundId() stable registry exists, so @sfx-* ids
 *     are assigned from the audio-manifest order (Java assigns by asset load
 *     order). `playsound @sfx-name` works; raw-int ids from Java saves may
 *     point at different sounds.
 *   - markers/markerFactory stay no-ops (no map-objective system yet).
 *   - Call.* remotes that need multiplayer run locally (singleplayer port).
 *   - findClosestOre is a full-map scan (no ore indexer); ulocate already
 *     throttles to once per 40 ticks per instruction (LocateCache +
 *     checkTargetTimer), so this stays cheap.
 */
import Core from '@/game/core';
import { Time } from '@/game/arc/util/time';
import { Mathf } from '@/game/arc/util/math';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Team, type TeamData } from '@/game/mindustry/core/teams';
import { world, World } from '@/game/mindustry/world/world';
import type { Tile } from '@/game/mindustry/world/tile';
import type { Building } from '@/game/mindustry/world/building';
import { Groups } from '@/game/mindustry/entities/groups';
import { getSound, getMusic, initAudioManifest, audio, type Sound, type Music } from '@/game/arc/audio/audio';
import { soundctl } from '@/game/mindustry/audio/soundctl';
import { waves } from '@/game/mindustry/game/waves';
import { UI } from '@/game/mindustry/ui/ui';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import type { StatusEffect } from '@/game/mindustry/type/types';
import { setValidBreakProvider, setLogicEnv, getLogicEnv } from './lexecutor';
import {
  logicVars, setTeamProvider, defaultFontMetrics, toDoubleBitsf, colorFromDouble,
  type BlockLike, type BuildingLike, type ContentLike, type LogicEnv, type LogicRules,
  type MarkersView, type MusicLike, type ObjectiveMarkerLike, type PlayerView, type SoundLike,
  type TeamDataLike, type TeamLike, type TileLike, type UnitLike, type UnitTypeLike,
} from './logic';

// ---------------------------------------------------------------------------
// tile adapter (real Tile exposes block/floor/overlay as properties; the VM's
// TileLike calls them as methods — Java Tile.block() etc.)
// ---------------------------------------------------------------------------

/** Tile → TileLike view for the logic VM. */
export function tileView(tile: Tile | null): TileLike | null {
  if (tile === null) return null;
  return {
    x: tile.x,
    y: tile.y,
    worldx: () => tile.worldx(),
    worldy: () => tile.worldy(),
    build: (tile.build ?? null) as unknown as BuildingLike | null,
    block: () => tile.block as unknown as BlockLike,
    floor: () => tile.floor as unknown as BlockLike,
    overlay: () => tile.overlay as unknown as BlockLike,
    team: () => tile.team() as TeamLike,
    setNet: (block: BlockLike, team: TeamLike, rotation: number) =>
      tile.setBlock(block as never, team as never, rotation),
    setFloorNet: (floor: BlockLike) => tile.setFloor(floor as never),
    setOverlayNet: (overlay: BlockLike) => tile.setOverlay(overlay as never),
  };
}

// ---------------------------------------------------------------------------
// rules adapter — LIVE view (getters/setters) over the real GameRules.
// bannedBlocks/bannedUnits are name-sets in the port but content-sets in Java;
// the bridge add/delete mutates the shared name set.
// ---------------------------------------------------------------------------

function nameSetBridge(real: Set<string>): Set<BlockLike> {
  const nameOf = (v: unknown): string => (typeof v === 'string' ? v : (v as BlockLike).name);
  return {
    has: (v: unknown) => real.has(nameOf(v)),
    add: (v: unknown) => { real.add(nameOf(v)); return nameSetBridge(real); },
    delete: (v: unknown) => real.delete(nameOf(v)),
    clear: () => real.clear(),
    get size() { return real.size; },
    [Symbol.iterator]: () => real[Symbol.iterator]() as never,
    entries: () => real.entries() as never,
    keys: () => real.keys() as never,
    values: () => real.values() as never,
    forEach: (cb: (v: BlockLike, k: BlockLike, s: Set<BlockLike>) => void) =>
      real.forEach((n) => cb(n as never, n as never, nameSetBridge(real))),
  } as unknown as Set<BlockLike>;
}

function liveRules(): LogicRules {
  const r = state.rules;
  return {
    get waveTimer() { return r.waveTimer; },
    set waveTimer(v) { r.waveTimer = v; },
    get waves() { return r.waves; },
    set waves(v) { r.waves = v; },
    get waveSending() { return r.waveSending; },
    set waveSending(v) { r.waveSending = v; },
    get attackMode() { return r.attackMode; },
    set attackMode(v) { r.attackMode = v; },
    get waveSpacing() { return r.waveSpacing; },
    set waveSpacing(v) { r.waveSpacing = v; },
    get enemyCoreBuildRadius() { return r.enemyCoreBuildRadius; },
    set enemyCoreBuildRadius(v) { r.enemyCoreBuildRadius = v; },
    get dropZoneRadius() { return r.dropZoneRadius; },
    set dropZoneRadius(v) { r.dropZoneRadius = v; },
    get unitCap() { return r.unitCap; },
    set unitCap(v) { r.unitCap = v; },
    get lighting() { return r.lighting; },
    set lighting(v) { r.lighting = v; },
    get canGameOver() { return r.canGameOver; },
    set canGameOver(v) { r.canGameOver = v; },
    get pauseDisabled() { return r.pauseDisabled; },
    set pauseDisabled(v) { r.pauseDisabled = v; },
    get musicVolume() { return r.musicVolume; },
    set musicVolume(v) { r.musicVolume = v; },
    get ambientLight() {
      // Java Rules.ambientLight is a Color; the logic VM sees packed double
      // bits (arc Color.toDoubleBits).
      const c = r.ambientLight;
      return toDoubleBitsf(c.r, c.g, c.b, c.a);
    },
    set ambientLight(v) {
      // Java SetRule: state.rules.ambientLight.fromDouble(value.num())
      // (LExecutor.java L1792 — arc Color.fromDouble unpacks the bits).
      const c = colorFromDouble(v);
      r.ambientLight.set(c.r, c.g, c.b, c.a);
    },
    get solarMultiplier() { return r.solarMultiplier; },
    set solarMultiplier(v) { r.solarMultiplier = v; },
    get dragMultiplier() { return r.dragMultiplier; },
    set dragMultiplier(v) { r.dragMultiplier = v; },
    get limitMapArea() { return r.limitMapArea; },
    set limitMapArea(v) { r.limitMapArea = v; },
    get limitX() { return r.limitX; },
    set limitX(v) { r.limitX = v; },
    get limitY() { return r.limitY; },
    set limitY(v) { r.limitY = v; },
    get limitWidth() { return r.limitWidth; },
    set limitWidth(v) { r.limitWidth = v; },
    get limitHeight() { return r.limitHeight; },
    set limitHeight(v) { r.limitHeight = v; },
    bannedBlocks: nameSetBridge(r.bannedBlocks as unknown as Set<string>),
    bannedUnits: nameSetBridge(r.bannedUnits as unknown as Set<string>) as unknown as Set<UnitTypeLike>,
    objectiveFlags: r.objectiveFlags,
    get mission() { return r.mission ?? undefined; },
    set mission(v) { r.mission = v ?? null; },
    get logicUnitControl() { return r.logicUnitControl; },
    set logicUnitControl(v) { r.logicUnitControl = v; },
    get logicUnitBuild() { return r.logicUnitBuild; },
    set logicUnitBuild(v) { r.logicUnitBuild = v; },
    get logicUnitDeconstruct() { return r.logicUnitDeconstruct; },
    set logicUnitDeconstruct(v) { r.logicUnitDeconstruct = v; },
    get allowLogicData() { return r.allowLogicData; },
    set allowLogicData(v) { r.allowLogicData = v; },
    get disableWorldProcessors() { return r.disableWorldProcessors; },
    set disableWorldProcessors(v) { r.disableWorldProcessors = v; },
    get allowEditWorldProcessors() { return r.allowEditWorldProcessors; },
    set allowEditWorldProcessors(v) { r.allowEditWorldProcessors = v; },
    spawns: r.spawns as unknown[],
    get defaultTeam() { return r.defaultTeam as TeamLike; },
  };
}

// ---------------------------------------------------------------------------
// team data adapter (TeamDataLike view over core/teams.ts TeamData)
// ---------------------------------------------------------------------------

function teamDataView(data: TeamData): TeamDataLike {
  return {
    team: data.team as TeamLike,
    units: data.units as unknown as UnitLike[],
    players: data.players.map((p) => ({ unit: () => ((p as unknown as { unit: unknown }).unit ?? null) as UnitLike | null })),
    cores: data.cores as unknown as BuildingLike[],
    buildings: data.buildings as unknown as BuildingLike[],
    unitCache: (type) => data.unitCache(type as never) as unknown as UnitLike[] | null,
    getBuildings: (block) => data.getBuildings(block) as unknown as BuildingLike[],
    rules: () => data.team.rules() as unknown as ReturnType<TeamDataLike['rules']>,
  } as unknown as TeamDataLike;
}

// ---------------------------------------------------------------------------
// UI announce/toast bookkeeping (Java ui.hasAnnouncement/hasToast check the
// scene for the announcement table; the port tracks lifetimes locally)
// ---------------------------------------------------------------------------

let announceUntil = 0;
let toastUntil = 0;

const uiHooks: LogicEnv['ui'] = {
  hasAnnouncement: () => Time.time < announceUntil,
  hasToast: () => Time.time < toastUntil,
  announce: (text, duration) => {
    UI.announce(text, duration);
    announceUntil = Time.time + duration * 60;
  },
  showToast: (text) => {
    UI.showInfoToast(text, 5);
    toastUntil = Time.time + 5 * 60;
  },
  showInfoToast: (text, duration) => {
    UI.showInfoToast(text, duration);
    toastUntil = Time.time + duration * 60;
  },
  // UI.formatIcons — no icon font markup expansion in the port; pass through
  // unchanged (documented gap; affects `message`/`print` icon markup only).
  formatIcons: (text) => text,
};

// ---------------------------------------------------------------------------
// sound registry (@sfx-* constants; Java assigns ids by asset load order)
// ---------------------------------------------------------------------------

const soundIds = new Map<string, number>();
const soundsById = new Map<number, Sound>();

function registerSoundConstants(names: string[]): void {
  let id = 0;
  soundIds.clear();
  soundsById.clear();
  for (const name of names) {
    soundIds.set(name, id);
    soundsById.set(id, getSound(name));
    logicVars.registerSound(name, id);
    id++;
  }
}

const soundsHook: LogicEnv['sounds'] = {
  getSound: (id) => {
    const s = soundsById.get(id);
    if (s !== undefined) return s as unknown as SoundLike;
    for (const [name, sid] of soundIds) {
      if (sid === id) {
        const lazy = getSound(name);
        soundsById.set(id, lazy);
        return lazy as unknown as SoundLike;
      }
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// audio / music
// ---------------------------------------------------------------------------

function musicName(m: Music | null): string | null {
  if (m === null) return null;
  const url = (m as { url?: string }).url ?? '';
  const base = url.split('/').pop() ?? '';
  return base.replace(/\.[a-z0-9]+$/i, '') || null;
}

const audioHook: LogicEnv['audio'] = {
  get sfxVolume() { return audio.soundVolume; },
  isPlaying: () => soundctl.isPlaying(),
  getCurrent: () => {
    const cur = soundctl.getCurrent();
    const name = musicName(cur);
    return name == null ? null : ({ name } as MusicLike);
  },
  playMusic: (music, interrupt) => {
    // Java SoundControl.play(music, interrupt) — interrupt silences the
    // current track; play() is protected on the port's impl.
    if (interrupt) soundctl.stop();
    const real = music?.name != null ? getMusic(music.name) : null;
    (soundctl as unknown as { play(m: Music | null): void }).play.call(soundctl, real);
  },
  findMusic: (name) => ({ name }) as MusicLike,
};

// ---------------------------------------------------------------------------
// player adapter
// ---------------------------------------------------------------------------

function playerView(): PlayerView {
  const p = Vars.player;
  return {
    locale: () => p.locale ?? 'en',
    unit: () => (p.unit ?? null) as UnitLike | null,
    name: () => p.name,
    team: () => p.team as TeamLike,
  };
}

// ---------------------------------------------------------------------------
// markers (no map-objectives system on the port — local no-op storage)
// ---------------------------------------------------------------------------

function localMarkers(): MarkersView {
  const map = new Map<number, ObjectiveMarkerLike>();
  return {
    get size() { return map.size; },
    has: (id) => map.has(id),
    get: (id) => map.get(id) ?? null,
    remove: (id) => { map.delete(id); },
    add: (id, m) => { map.set(id, m); },
  };
}
const markers = localMarkers();

// ---------------------------------------------------------------------------
// world / units / call hooks
// ---------------------------------------------------------------------------

const worldHook: LogicEnv['world'] = {
  width: () => world.width(),
  height: () => world.height(),
  tile: (x, y) => tileView(world.tile(x, y)),
  tileWorld: (x, y) => tileView(world.tileWorld(x, y)),
  build: (x, y) => (world.build(x, y) ?? null) as unknown as BuildingLike | null,
  buildWorld: (x, y) => (world.buildWorld(x, y) ?? null) as unknown as BuildingLike | null,
  // Java World.conv/unconv/toTile are STATIC (World.java) — the port keeps
  // them static on the World class too (world/world.ts L199-208); calling
  // them on the `world` singleton is a runtime TypeError.
  conv: (c) => World.conv(c),
  unconv: (c) => World.unconv(c),
  toTile: (c) => World.toTile(c),
  // Getter (not a plain value): this object literal is evaluated at module
  // init inside an import cycle (content/blocks → logicblocks → env-binding
  // → world/world), and reading `world` eagerly crashes with a TDZ
  // "Cannot access 'world' before initialization" on boot (W10-A4a follow-up).
  // Java World.tileSize is static; the port keeps it in Vars.tilesize.
  get tilesize() { return Vars.tilesize; },
  checkMapArea: (x, y, w, h) => world.checkMapArea(x, y, w, h),
};

/** Units.getCap (Units.java L119-128): wave team / disabled cap → MAX. */
function unitCap(team: TeamLike): number {
  if (state.rules.disableUnitCap || (team as Team).ignoreUnitCap ||
    ((team as Team) === state.rules.waveTeam && !state.rules.pvp)) {
    return Number.MAX_SAFE_INTEGER;
  }
  const data = state.teams.get(team as Team);
  return state.rules.unitCap + data.unitCap;
}

const unitsHook: LogicEnv['units'] = {
  nearby: (team, x, y, range) => {
    const out: UnitLike[] = [];
    for (const u of Groups.unit.bucket(team as Team)) {
      if (!u.dead && u.added && u.within(x, y, range)) {
        out.push(u as unknown as UnitLike);
      }
    }
    return out;
  },
  closest: (team, x, y, range, pred) => {
    let best: UnitLike | null = null;
    let bestDst = range * range;
    for (const u of Groups.unit.bucket(team as Team)) {
      if (u.dead || !u.added) continue;
      const d = Mathf.dst2(u.x, u.y, x, y);
      if (d <= bestDst && pred(u as unknown as UnitLike)) {
        bestDst = d;
        best = u as unknown as UnitLike;
      }
    }
    return best;
  },
  findDamagedTile: (team, x, y) => {
    // Java Units.findDamagedTile — nearest damaged building of the team.
    let best: BuildingLike | null = null;
    let bestDst = Infinity;
    for (const b of state.teams.get(team as Team).buildings) {
      if (b == null || !b.isValid() || b.health >= b.block!.health) continue;
      const bx = b.x ?? 0, by = b.y ?? 0;
      const d = (bx - x) * (bx - x) + (by - y) * (by - y);
      if (d < bestDst) {
        bestDst = d;
        best = b as unknown as BuildingLike;
      }
    }
    return best;
  },
  canCreate: (team, type) => {
    const t = type as { useUnitCap?: boolean; name: string };
    if (!t.useUnitCap) return true;
    const data = state.teams.get(team as Team);
    return data.countType(type as never) < unitCap(team) &&
      !state.rules.isBannedUnit(t.name);
  },
  findClosestOre: (unit, item) => {
    // Java indexer.findClosestOre — nearest ore tile of that item type.
    // Full-map scan; ulocate throttles calls to once per 40 ticks per
    // instruction (LocateCache + checkTargetTimer in the executor).
    const u = unit as unknown as { x: number; y: number };
    let best: Tile | null = null;
    let bestDst = Infinity;
    for (let y = 0; y < world.height(); y++) {
      for (let x = 0; x < world.width(); x++) {
        const tile = world.tile(x, y);
        if (tile !== null && tile.build === null && tile.overlayID !== 0 && tile.overlay.name === item.name) {
          const d = Mathf.dst2(tile.worldx(), tile.worldy(), u.x, u.y);
          if (d < bestDst) {
            bestDst = d;
            best = tile;
          }
        }
      }
    }
    return tileView(best);
  },
  getEnemyBuildings: (team, flag) => {
    const out: BuildingLike[] = [];
    for (const data of state.teams.getActive()) {
      if (data.team.id === (team as Team).id) continue;
      for (const b of data.buildings) {
        if ((b.block as unknown as { flags?: Set<unknown> }).flags?.has(flag)) {
          out.push(b as unknown as BuildingLike);
        }
      }
    }
    return out;
  },
  getFlaggedBuildings: (team, flag) => {
    const out: BuildingLike[] = [];
    for (const b of state.teams.get(team as Team).buildings) {
      if ((b.block as unknown as { flags?: Set<unknown> }).flags?.has(flag)) {
        out.push(b as unknown as BuildingLike);
      }
    }
    return out;
  },
  getSpawns: () => waves.getSpawns().map((t) => tileView(t) as TileLike),
  data: (team) => teamDataView(state.teams.get(team as Team)),
  present: () => state.teams.getActive().map(teamDataView),
  bulletsIntersect: () => { /* bullet quadtree query — unused by vanilla logic */ },
};

const callHook: LogicEnv['call'] = {
  payloadDropped: (unit, x, y) => {
    const u = unit as unknown as { dropPayload?(x: number, y: number): void };
    u.dropPayload?.(x, y);
  },
  pickedUnitPayload: (_unit, _result) => { /* payload units not ported (batch 2) */ },
  pickedBuildPayload: (_unit, _build, _whole) => { /* payload units not ported (batch 2) */ },
  unitBuildingControlSelect: (unit, build) => {
    const u = unit as unknown as { plans: unknown[] };
    if (u && Array.isArray(u.plans)) u.plans.length = 0;
    void build;
  },
  transferItemTo: (unit, item, amount, x, y, to) => {
    void x; void y;
    // Java Call.transferItemTo → to.handleItem(source, item)
    const b = to as unknown as { handleItem?(source: unknown, item: unknown): void };
    for (let i = 0; i < Math.max(1, amount); i++) b.handleItem?.(unit, item);
  },
  takeItems: (from, item, amount, to) => {
    const b = from as unknown as { items?: { get(i: unknown): number; remove(i: unknown, n: number): void } | null };
    if (b.items == null) return;
    const take = Math.min(b.items.get(item), amount);
    if (take <= 0) return;
    b.items.remove(item, take);
    const u = to as unknown as { stack?: { amount: number; item?: unknown } };
    if (u.stack) {
      u.stack.item = item;
      u.stack.amount = take;
    }
  },
  createWeather: (weather, intensity, duration, windX, windY) => {
    weather.instance().setLife(duration);
    void intensity; void windX; void windY;
  },
  setFlag: (flag, add) => {
    // Java Call.setFlag → state.rules.objectiveFlags
    if (add) state.rules.objectiveFlags.add(flag);
    else state.rules.objectiveFlags.delete(flag);
  },
  setMapArea: (x, y, w, h) => world.checkMapArea(x, y, w, h),
  logicExplosion: (team, x, y, radius, damage, air, ground, pierce, effect) => {
    // Java Call.logicExplosion → Damage.damage(...) — damage system hook
    const damageFn = (world as unknown as {
      damageCircle?(team: unknown, x: number, y: number, radius: number, damage: number, air?: boolean, ground?: boolean, pierce?: boolean): void;
    }).damageCircle;
    damageFn?.(team, x, y, radius, damage, air, ground, pierce);
    void effect;
  },
  syncVariable: (_building, _variable, _value) => { /* net sync — singleplayer */ },
  clientLogicDataReliable: () => { /* net only */ },
  clientLogicDataUnreliable: () => { /* net only */ },
};

// ---------------------------------------------------------------------------
// cutscene input state (Java control.input.logicCutscene + camera fields).
// The camera/input waves can read/write this object (see W10-A4a report).
// ---------------------------------------------------------------------------

export const logicCutsceneState = {
  active: false,
  panX: 0,
  panY: 0,
  panSpeed: 0.02,
  zoom: 0,
};

// ---------------------------------------------------------------------------
// init + per-tick
// ---------------------------------------------------------------------------

let initialized = false;
let lastUpdateId = -1;

/**
 * GlobalVars.init content registration (GlobalVars.java L105-135):
 * baseTeams, items, liquids, blocks (no item equivalent), units (not
 * internal), weathers, sounds — then logicids.dat.
 */
export function initLogicEnv(): void {
  if (initialized) return;
  initialized = true;

  // team constants (@sharded, @crux, @malis, ...)
  for (const team of Team.baseTeams) {
    if (team != null) logicVars.registerTeam(team.name, team as TeamLike);
  }

  // items + liquids
  for (const item of content.byType(ContentType.item) as unknown as ContentLike[]) {
    logicVars.registerContent(item.name, item);
  }
  for (const liquid of content.byType(ContentType.liquid) as unknown as ContentLike[]) {
    logicVars.registerContent(liquid.name, liquid);
  }

  // blocks — only register blocks that have no item equivalent (Java:
  // content.item(block.name) == null; skips e.g. sand)
  for (const block of content.byType(ContentType.block) as unknown as ContentLike[]) {
    if (content.getByName(ContentType.item, block.name) == null) {
      logicVars.registerContent(block.name, block);
    }
  }

  // units (skip internal) + weathers
  for (const unit of content.byType(ContentType.unit) as unknown as (ContentLike & { internal?: boolean })[]) {
    if (!unit.internal) logicVars.registerContent(unit.name, unit);
  }
  for (const weather of content.byType(ContentType.weather) as unknown as ContentLike[]) {
    logicVars.registerContent(weather.name, weather);
  }

  // team lookup (lookup-instruction team ids + teamById)
  setTeamProvider((id) => Team.get(id) as TeamLike);

  // valid-break provider (Build.validBreak — Build.java L317-320, used by
  // the privileged `setblock` destructible check)
  setValidBreakProvider((team, x, y) => {
    const tile = world.tile(x, y);
    const air = content.getByName(ContentType.block, 'air');
    return tile !== null && tile.block !== air &&
      tile.block.canBreak(tile) && (tile.breakable() || state.rules.allowEnvironmentDeconstruct) &&
      tile.interactable(team as Team);
  });

  // the live environment
  setLogicEnv(buildEnv());

  // async tail: logicids.dat + sound ids from the audio manifest
  void loadLogicIds();
  void initAudioManifest()
    .then((m) => registerSoundConstants(Object.keys(m.sounds)))
    .catch(() => { /* sound ids stay unregistered (silent playsound) */ });
}

async function loadLogicIds(): Promise<void> {
  try {
    const fi = Core.files?.internal('logicids.dat');
    if (fi == null || !(await fi.exists())) return;
    const bytes = await fi.readBytes();
    logicVars.loadLogicIds(bytes, {
      getByName: (ctype, name) => content.getByName(ctype as never, name) as ContentLike | null,
      countBy: (ctype) => content.byType(ctype as never).length,
    });
  } catch (e) {
    // Java: "don't crash?" (GlobalVars.java L182)
    console.warn('[logic] logicids.dat load failed:', e);
  }
}

function buildEnv(): LogicEnv {
  return {
    headless: false,
    time: {
      get delta() { return Time.delta; },
      get time() { return Time.time; },
      millis: () => Time.millis(),
      timeSinceMillis: (m) => Time.timeSinceMillis(m),
    },
    state: {
      get tick() { return state.tick; },
      get wave() { return state.wave; },
      get wavetime() { return state.wavetime; },
      get mapWidth() { return world.width(); },
      get mapHeight() { return world.height(); },
      rules: liveRules(),
      teams: { get present() { return state.teams.getActive().map(teamDataView); } },
      markers,
      mapLocales: { getProperty: () => null, containsProperty: () => false },
      data: {},
    },
    world: worldHook,
    net: { client: () => false, server: () => false, active: () => false },
    logicVars,
    font: defaultFontMetrics(),
    airBlock: (content.getByName(ContentType.block, 'air') ?? { name: 'air' }) as BlockLike,
    sounds: soundsHook,
    effects: { get: () => null }, // LogicFx registry — not ported (effect op no-ops)
    statusEffects: {
      get: (name) => (StatusEffects as unknown as Record<string, StatusEffect | undefined>)[name] ?? null,
    },
    audio: audioHook,
    ui: uiHooks,
    bundle: {
      has: (key) => Core.bundle?.has(key) ?? false,
      get: (key) => Core.bundle?.get(key) ?? key,
    },
    input: {
      get logicCutscene() { return logicCutsceneState.active; },
      get logicCamPan() { return { x: logicCutsceneState.panX, y: logicCutsceneState.panY }; },
      get logicCamSpeed() { return logicCutsceneState.panSpeed; },
      get logicCutsceneZoom() { return logicCutsceneState.zoom; },
    },
    call: callHook,
    units: unitsHook,
    logic: {
      skipWave: () => state.skipWave(),
      spawnEffect: (unit) => waves.spawnEffect(unit as never),
      spawnUnit: (group, x, y) => waves.spawnUnit(group as never, x, y),
    },
    markers,
    markerFactory: { get: () => null },
    player: playerView(),
    mobile: false,
  };
}

/**
 * Per-tick GlobalVars.update (Java: Logic.update → logicVars.update(),
 * core/Logic.java L538) — refreshes @tick/@time/@waveNumber/@waveTime/
 * @mapw/@maph and the client vars. Runs once per game tick (updateId guard)
 * before the first processor executes.
 */
export function tickLogicEnv(): void {
  initLogicEnv();
  if (state.updateId === lastUpdateId) return;
  lastUpdateId = state.updateId;
  logicVars.update(
    {
      get tick() { return state.tick; },
      get wave() { return state.wave; },
      get wavetime() { return state.wavetime; },
      get mapWidth() { return world.width(); },
      get mapHeight() { return world.height(); },
      rules: liveRules(),
      teams: { present: [] },
      markers,
      mapLocales: { getProperty: () => null, containsProperty: () => false },
      data: {},
    },
    { client: () => false, server: () => false, active: () => false },
    playerView(),
    false,
    { isPlaying: () => soundctl.isPlaying(), getCurrent: () => soundctl.getCurrent() as unknown as MusicLike | null },
  );
}

/** The live LogicEnv (initializes on first use). */
export function currentEnv(): LogicEnv {
  initLogicEnv();
  return getLogicEnv();
}
