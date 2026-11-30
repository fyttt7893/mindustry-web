/**
 * Maps registry — port of mindustry.maps.{Maps, Map} (v159.7).
 *
 * - Built-in (non-custom) maps come from the bundled assets under `maps/`
 *   (default/, serpulo/, erekir/ + serpulo/hidden sector maps — 114 total per
 *   the asset manifest). DEVIATION from Java: the desktop client only lists
 *   the 18 `maps/default/*` maps in the custom-game dialog and loads campaign
 *   sector maps on demand via loadInternalMap; this port loads all manifest
 *   maps up front (meta only) so the campaign + dialogs can use them, and
 *   exposes `builtInMaps()` for the Java default list.
 * - Custom maps live in Vars.customMapDirectory (IndexedDB 'maps/').
 * - Previews are Pixmaps generated lazily via MapIO.generatePreview (Java
 *   caches PNGs under previews/; this port caches in memory).
 */
import { Fi } from '@/game/arc/files/fi';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Core } from '@/game/core';
import {
  Env,
  GameRules,
  Gamemode,
  apply as applyGamemode,
  parseArcJson,
  valid as gamemodeValid,
} from '@/game/mindustry/core/state';
import { Vars, platform } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { MapIO } from '@/game/mindustry/io/mapio';
import { saveRegistry } from '@/game/mindustry/io/saveio';
import type { MapCreateInfo } from '@/game/mindustry/io/mapio';

/** Strings.stripColors — removes [..] color markup. */
function stripColors(s: string): string {
  return s.replace(/\[[^[\]]*\]/g, '');
}

/** Strings.sanitizeFilename (arc): keeps word chars, dash, space, dot. */
function sanitizeFilename(name: string): string {
  return name.replace(/[^\w- .]/g, '');
}

/** Java Maps.defaultMapNames — the built-in map list (filenames only). */
const defaultMapNames = [
  'maze', 'fortress', 'labyrinth', 'islands', 'tendrils', 'caldera', 'wasteland', 'shattered',
  'fork', 'triad', 'mudFlats', 'moltenLake', 'archipelago', 'debrisField', 'domain', 'veins',
  'glacier', 'passage',
];

/** Java Maps.pvpMaps — default maps tagged as PvP. */
const pvpMaps = ['veins', 'glacier', 'passage'];

// ===========================================================================
// Map
// ===========================================================================

/** A map — port of mindustry.maps.Map. */
export class GameMap implements ComparableMap {
  /** Whether this is a custom map. */
  readonly custom: boolean;
  /** Metadata: name/author/description/rules/genfilters/... */
  readonly tags: Map<string, string>;
  /** Base file of this map. */
  readonly fi: Fi | null;
  /** Save format version. */
  readonly version: number;
  /** Whether this map is managed (workshop). */
  workshop = false;
  /** Map width/height. */
  width: number;
  height: number;
  /** Preview pixmap (lazily generated; null until requested). */
  preview: Pixmap | null = null;
  /** Build that this map was created in. -1 = unknown. */
  build: number;
  /** All teams with cores present on this map. */
  teams = new Set<number>();
  /** Number of enemy spawns on this map. */
  spawns = 0;
  /** Stable id for UI lists (file path, or generated). */
  readonly id: string;

  constructor(fi: Fi | null, width: number, height: number, tags: Map<string, string>, custom: boolean, version = -1, build = -1) {
    this.custom = custom;
    this.tags = tags;
    this.fi = fi;
    this.width = width;
    this.height = height;
    this.version = version;
    this.build = build;
    this.id = fi !== null ? fi.path() : `virtual:${tags.get('name') ?? 'unknown'}`;
  }

  /** Wraps MapIO.createMap data. */
  static fromInfo(info: MapCreateInfo): GameMap {
    return new GameMap(info.fi, info.width, info.height, info.tags, info.custom, info.version, info.build);
  }

  name(): string {
    return this.tag('name');
  }

  author(): string {
    return this.tag('author');
  }

  description(): string {
    return this.tag('description');
  }

  plainName(): string {
    return stripColors(this.name());
  }

  plainAuthor(): string {
    return stripColors(this.author());
  }

  plainDescription(): string {
    return stripColors(this.description());
  }

  tag(name: string): string {
    return this.hasTag(name) ? (this.tags.get(name) as string) : this.unknown();
  }

  private unknown(): string {
    const bundle = Core.bundle;
    return bundle !== null && bundle.has('unknown') ? bundle.get('unknown') : 'unknown';
  }

  hasTag(name: string): boolean {
    const v = this.tags.get(name);
    return v !== undefined && v.trim().length > 0;
  }

  /** Map.rules() — map rule overrides over a fresh Rules. */
  rules(): GameRules {
    return this.rulesBase(new GameRules());
  }

  /** Map.rules(base) — map rule JSON overlaid onto `base`. */
  rulesBase(base: GameRules): GameRules {
    try {
      const json = GameRules.fromJson(this.tags.get('rules') ?? '{}');
      const raw = parseArcJson(this.tags.get('rules') ?? '{}');
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        // Java JsonIO.read(base, str): overwrite only fields present in the JSON
        for (const key of Object.keys(raw as Record<string, unknown>)) {
          (base as unknown as Record<string, unknown>)[key] = (json as unknown as Record<string, unknown>)[key];
        }
      }
      this.postProcessRules(base);
      return base;
    } catch (e) {
      console.error('[maps] error reading map rules', e);
      return new GameRules();
    }
  }

  private postProcessRules(result: GameRules): void {
    // replace the default serpulo env with erekir
    if (result.planet === 'serpulo' && result.hasEnv(Env.scorching)) {
      result.planet = 'erekir';
    }
    if (!result.planet) result.planet = 'serpulo';
    if (result.spawns.length === 0) {
      result.spawns = new GameRules().spawns;
    }
  }

  /** Map.applyRules — mode defaults with map-specific overrides. */
  applyRules(mode: Gamemode): GameRules {
    const out = new GameRules();
    applyGamemode(mode, out);
    return this.rulesBase(out);
  }

  compareTo(map: GameMap): number {
    const work = -Number(this.workshop) - -Number(map.workshop);
    if (work !== 0) return work;
    const type = -Number(this.custom) - -Number(map.custom);
    if (type !== 0) return type;
    // Java: Boolean.compare(Gamemode.pvp.valid(this), Gamemode.pvp.valid(map))
    const modes =
      Number(gamemodeValid(Gamemode.pvp, { spawns: this.spawns, teams: this.teams.size })) -
      Number(gamemodeValid(Gamemode.pvp, { spawns: map.spawns, teams: map.teams.size }));
    if (modes !== 0) return modes;
    const a = this.plainName();
    const b = map.plainName();
    return a < b ? -1 : a > b ? 1 : 0;
  }

  toString(): string {
    return `Map{file='${this.fi !== null ? this.fi.path() : 'none'}'}`;
  }
}

interface ComparableMap {
  compareTo(other: GameMap): number;
}

// ===========================================================================
// Maps
// ===========================================================================

/** Map shuffle mode (Maps.ShuffleMode). */
export enum ShuffleMode {
  none,
  all,
  custom,
  builtin,
}

/** Maps.MapProvider — custom next-map source (overrides shuffle mode). */
export type MapProvider = (mode: Gamemode, previous: GameMap | null) => GameMap | null;

export class Maps {
  /** All maps (built-in + custom). */
  all: GameMap[] = [];

  private shuffleMode: ShuffleMode = ShuffleMode.all;
  private nextMapOverride: GameMap | null = null;
  private mapProvider: MapProvider | null = null;
  private previewPromises = new Map<GameMap, Promise<Pixmap>>();

  constructor() {
    // wire the save loader's map-name lookup (SaveVersion.readMeta)
    saveRegistry.byName = (name: string) => {
      const found = this.byName(name);
      return found === null ? null : { name: found.name(), tags: Object.fromEntries(found.tags) };
    };
  }

  getShuffleMode(): ShuffleMode {
    return this.shuffleMode;
  }

  setShuffleMode(mode: ShuffleMode): void {
    this.shuffleMode = mode;
  }

  setNextMapOverride(map: GameMap | null): void {
    this.nextMapOverride = map;
  }

  /** Maps.setMapProvider — overrides shuffle mode with a custom provider. */
  setMapProvider(provider: MapProvider | null): void {
    this.mapProvider = provider;
  }

  /** Returns the next shuffled map for a mode (Maps.getNextMap). */
  getNextMap(mode: Gamemode, previous: GameMap | null): GameMap | null {
    if (this.nextMapOverride !== null) {
      const next = this.nextMapOverride;
      this.nextMapOverride = null;
      return next;
    }
    if (this.mapProvider !== null) {
      return this.mapProvider(mode, previous);
    }
    // Java ShuffleMode pools: all = default + custom, custom falls back to
    // defaultMaps() when empty, builtin = defaultMaps().
    const pool =
      this.shuffleMode === ShuffleMode.custom
        ? this.customMaps().length > 0
          ? this.customMaps()
          : this.defaultMaps()
        : this.shuffleMode === ShuffleMode.builtin
          ? this.defaultMaps()
          : this.shuffleMode === ShuffleMode.all
            ? [...this.defaultMaps(), ...this.customMaps()]
            : [];
    if (pool.length === 0) return null;
    // shuffle + first valid that isn't the previous map
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.find((m) => (m !== previous || pool.length === 1) && Maps.valid(mode, m)) ?? null;
  }

  /** ShuffleMode.valid — map valid for a gamemode (pvp tags on default maps). */
  static valid(mode: Gamemode, map: GameMap): boolean {
    const pvp =
      !map.custom && map.fi !== null && pvpMaps.includes(map.fi.nameWithoutExtension());
    if (mode === Gamemode.survival || mode === Gamemode.attack || mode === Gamemode.sandbox) return !pvp;
    if (mode === Gamemode.pvp) return map.custom || pvp;
    return true;
  }

  /** Only custom maps. */
  customMaps(): GameMap[] {
    return this.all.filter((m) => m.custom);
  }

  /** All non-custom maps (defaults + campaign sector maps). */
  defaultMaps(): GameMap[] {
    return this.all.filter((m) => !m.custom);
  }

  /** The Java built-in list (maps/default/*). */
  builtInMaps(): GameMap[] {
    return this.all.filter((m) => !m.custom && m.fi !== null && m.fi.parent().path() === 'maps/default');
  }

  byName(name: string): GameMap | null {
    return this.all.find((m) => m.name() === name) ?? null;
  }

  byId(id: string): GameMap | null {
    return this.all.find((m) => m.id === id) ?? null;
  }

  /** Maps filtered by a tag value (e.g. planet). */
  byTag(key: string, value: string): GameMap[] {
    return this.all.filter((m) => m.tags.get(key) === value);
  }

  /** Load all maps (built-in then custom). */
  async load(): Promise<void> {
    this.all.length = 0;
    await this.loadDefaultMaps();
    await this.loadCustomMaps();
    this.sortMaps();
  }

  /**
   * Loads every .msav under the internal `maps/` asset directory
   * (default/, serpulo/, erekir/ incl. hidden sector maps — 114 files in
   * v159.7). Meta region only.
   *
   * Robustness: files load through a bounded-parallel worker pool (8 at a
   * time — GameMap.fromInfo + MapIO.createMap share no mutable state, and Fi
   * reads are independent fetches) with a per-file timeout; one stalled
   * request must never freeze the whole boot (a hung sequential loop here
   * once left the loading splash over the menu forever).
   */
  async loadDefaultMaps(): Promise<void> {
    const root = Core.files !== null ? Core.files.internal('maps') : new Fi('maps', 'internal');
    const files: Fi[] = [];
    await this.collectMsavFiles(root, files);

    const loadOne = async (file: Fi): Promise<void> => {
      try {
        const info = await Promise.race([
          MapIO.createMap(file, false),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('map meta read timed out')), 20_000)),
        ]);
        const map = GameMap.fromInfo(info);
        if (map.name().length === 0) throw new Error('Map name cannot be empty');
        this.all.push(map);
      } catch (e) {
        console.error(`[maps] Failed to load built-in map '${file.path()}'`, e);
      }
    };

    // bounded parallelism (Java loads these through the AssetManager, which
    // also runs several at once; ordering does not matter — sortMaps() runs
    // after the whole set is in)
    const CONCURRENCY = 8;
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < files.length) {
        const file = files[next]!;
        next++;
        await loadOne(file);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  }

  private async collectMsavFiles(dir: Fi, out: Fi[]): Promise<void> {
    let children: Fi[];
    try {
      children = await dir.list();
    } catch {
      return;
    }
    for (const child of children) {
      if (await child.isDirectory()) {
        await this.collectMsavFiles(child, out);
      } else if (child.extEquals('msav')) {
        out.push(child);
      }
    }
  }

  /** Loads custom maps from the local maps/ directory. */
  async loadCustomMaps(): Promise<void> {
    const dir = Vars.customMapDirectory;
    if (!(await dir.exists())) return;
    const children = await dir.list();
    for (const file of children) {
      if (!file.extEquals('msav')) continue;
      try {
        const map = GameMap.fromInfo(await MapIO.createMap(file, true));
        if (map.name().length === 0) throw new Error('Map name cannot be empty');
        this.all.push(map);
      } catch (e) {
        console.error(`[maps] Failed to load custom map '${file.path()}'`, e);
      }
    }
  }

  async reload(): Promise<void> {
    this.previewPromises.clear();
    await this.load();
  }

  /** Maps.loadInternalMap — loads a zone/sector map by name (not added to the list). */
  async loadInternalMap(name: string): Promise<GameMap> {
    const file = (Core.files !== null ? Core.files.internal('maps') : new Fi('maps', 'internal')).child(`${name}.msav`);
    return GameMap.fromInfo(await MapIO.createMap(file, false));
  }

  /** Sorts all maps (Map.compareTo order). */
  sortMaps(): void {
    this.all.sort((a, b) => a.compareTo(b));
  }

  /**
   * Generates (and caches) a map's preview pixmap.
   *
   * First-time generations are SERIALIZED through a shared promise chain:
   * MapIO.generatePreviewData mutates the global content temporary mapper
   * (setTemporaryMapper ↔ finally-clear) across awaits, so concurrent
   * generations corrupt each other's content-id mapping → misaligned chunk
   * reads → DataView out-of-bounds. (Java is unaffected: its preview path
   * is fully synchronous per map.)
   */
  getPreview(map: GameMap): Promise<Pixmap> {
    let promise = this.previewPromises.get(map);
    if (promise === undefined) {
      promise = this.previewQueue.then(() => MapIO.generatePreviewData(map)).then((result) => {
        map.spawns = result.spawns;
        for (const t of result.teams) map.teams.add(t);
        map.preview = result.pixmap;
        return result.pixmap;
      });
      // keep the queue usable even when a generation fails
      this.previewQueue = promise.then(() => undefined, () => undefined);
      this.previewPromises.set(map, promise);
    }
    return promise;
  }

  /** Serializes first-time preview generations (see getPreview). */
  private previewQueue: Promise<void> = Promise.resolve();

  /**
   * Maps.saveMap — saves the current world as a custom map with the given
   * tags and returns it.
   */
  async saveMap(baseTags: Map<string, string>): Promise<GameMap> {
    const tags = new Map(baseTags);
    const name = tags.get('name');
    if (name === undefined) throw new Error("Can't save a map with no name. How did this happen?");

    // find map with the same exact display name
    const other = this.all.find((m) => m.name() === name) ?? null;
    let file: Fi;
    if (other !== null) {
      this.previewPromises.delete(other);
      this.all.splice(this.all.indexOf(other), 1);
      file = other.fi as Fi;
    } else {
      file = await this.findFile(name);
    }

    const map = new GameMap(file, world.width(), world.height(), tags, true);
    await MapIO.writeMap(file, map.tags, true);

    // count cores + spawns for mode validation
    map.teams.clear();
    map.spawns = 0;
    for (let x = 0; x < map.width; x++) {
      for (let y = 0; y < map.height; y++) {
        const tile = world.rawTile(x, y);
        if (tile.block.name.startsWith('core-')) map.teams.add(tile.getTeamID());
        if (tile.overlay.name === 'spawn') map.spawns++;
      }
    }

    this.all.push(map);
    this.sortMaps();
    return map;
  }

  /** Maps.importMap — imports map bytes/file into the custom map directory. */
  async importMap(file: File | Fi): Promise<GameMap> {
    const bytes = file instanceof Fi ? await file.readBytes() : new Uint8Array(await file.arrayBuffer());
    const name = file instanceof Fi ? file.name() : file.name;
    const dest = await this.findFile(name);
    await dest.writeBytes(bytes);

    let map: GameMap;
    try {
      map = GameMap.fromInfo(await MapIO.createMap(dest, true));
      if (map.name().length === 0) throw new Error('Map name cannot be empty');
      // validate the map fully by generating its preview (fills spawns/teams)
      await this.getPreview(map);
    } catch (e) {
      // failed to load: remove the file again
      await dest.delete().catch(() => undefined);
      throw e;
    }

    this.all.push(map);
    this.sortMaps();
    return map;
  }

  /** Exports a map as a download (platform.shareFile). */
  async exportMap(map: GameMap, filename?: string): Promise<void> {
    if (map.fi === null) throw new Error('Cannot export a map with no file');
    const bytes = await map.fi.readBytes();
    platform.shareFile({ name: filename ?? map.fi.name(), bytes });
  }

  /** Maps.removeMap — removes a custom map completely. */
  async removeMap(map: GameMap): Promise<void> {
    this.previewPromises.delete(map);
    this.all.splice(this.all.indexOf(map), 1);
    if (map.fi !== null) await map.fi.delete().catch(() => undefined);
  }

  /** Maps.findFile — finds a free filename in the custom map directory. */
  private async findFile(unsanitizedName: string): Promise<Fi> {
    let name = sanitizeFilename(unsanitizedName);
    if (name.length === 0) name = 'blank';

    let result: Fi | null = null;
    let index = 0;
    while (result === null || (await result.exists())) {
      result = Vars.customMapDirectory.child(name + (index === 0 ? '' : `_${index}`) + '.' + Vars.mapExtension);
      index++;
    }
    return result;
  }
}

/** The global Maps singleton (Vars.maps). */
export const maps = new Maps();
