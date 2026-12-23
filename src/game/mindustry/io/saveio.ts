/**
 * SaveIO — port of mindustry.io.{SaveIO, SaveFileReader, SaveVersion} plus the
 * v13 version class (mindustry.io.versions.Save13) from Mindustry v159.7.
 *
 * FILE FORMAT (verified byte-exact against real v159.7 assets):
 *   file          = zlib("MSAV" + int32 version + SaveVersion payload)
 *   SaveVersion   = region("meta") [v>=12: region("patches")] region("content")
 *                   region("map") region("entities") [v>=8: region("markers")]
 *                   region("custom")
 *   region        = int32 length + payload bytes
 *   meta          = StringMap (short size + (utf key, utf value)*)
 *   patches (v13) = int32 patchFormatVersion(2) + int32 assetCount(0 when none)
 *   content       = byte mappableCount + (byte contentTypeOrdinal, short count,
 *                   utf names...)*
 *   map           = short width, short height, floor/overlay RLE pass,
 *                   block pass with optional building chunks
 *   entities      = short customIdMapCount + (short id, utf name)*,
 *                   teamBlocks, world entities
 *   markers       = UBJson map ("{}" = 0x7B 0x7D when empty)
 *   custom        = int32 chunkCount + (utf name + int32-length chunk)*
 *                  (W14-FOG2 G6: "static-fog-data" — fogControl's RLE
 *                  per-team discovered bits, FogControl.java L440-512)
 *
 * Deviations from Java (documented):
 * - All IO is synchronous over in-memory ByteBufs; the zlib wrap (deflate/
 *   inflate via CompressionStream) is async at the SaveIO API boundary.
 * - Chunks are read by copying their bytes into a bounded buffer instead of
 *   sharing the stream (over-reads become impossible; under-reads in regions
 *   are still detected, matching Java's counter check).
 * - World entities (units/bullets) are serialized through the
 *   `WorldEntityIO` hook, implemented by ./entityio.ts (registered at module
 *   init here). Bullets are a port extension — desktop never saves them
 *   (BulletComp is @EntityDef(serialize=false)) — and the port's single Unit
 *   class uses two port-reserved classIds (254/255) instead of desktop's
 *   per-unit-type generated entities; see entityio.ts for the full story.
 * - Duplicate entity ids are detected per class id: the port has independent
 *   unit/bullet id counters (desktop one global), so ids only collide
 *   meaningfully within one entity kind.
 * - Markers are always written empty ("{}") and discarded on load.
 * - Custom chunks: the registry (addCustomChunk) is Java-verbatim; the port
 *   registers its one builtin chunk ("static-fog-data") from
 *   renderer.initGL instead of the data layer's module init, to avoid the
 *   saveio ↔ fogcontrol ↔ world module cycle (Java registers in FogControl's
 *   constructor, FogControl.java L97).
 * - MapMarkers/UBJson, campaign sector info, data patches (asset embedding)
 *   and control groups are not tracked; defaults matching the Java "empty"
 *   output are written instead.
 */
import {
  ByteBuf,
  Reads,
  Writes,
  readUTFBytes,
  writeUTFBytes,
} from '@/game/arc/util/io';
import { deflate, inflate } from '@/game/arc/util/deflate';
import { Fi } from '@/game/arc/files/fi';
import { Time } from '@/game/arc/util/time';
import {
  Content,
  ContentType,
  ContentTypeAll,
  MappableContent,
  content,
} from '@/game/mindustry/core/content';
import { Vars, Version } from '@/game/mindustry/core/vars';
import {
  GameMapInfo,
  GameRules,
  GameStats,
  parseArcJson,
  state,
  Env,
} from '@/game/mindustry/core/state';
import { Planets } from '@/game/mindustry/content/planets';
import type { Planet } from '@/game/mindustry/type/types';
import { Events, SaveLoadEvent, SaveWriteEvent } from '@/game/mindustry/core/events';
import { WorldContext, world } from '@/game/mindustry/world/world';
import { Point2 } from '@/game/mindustry/world/tile';
import { BlockPlan, Team } from '@/game/mindustry/core/teams';
import type { Block } from '@/game/mindustry/world/block';
import { writeObject, readObject } from './typeio';
import { entityIO } from './entityio';
// W17-R3: v1-3 world-reader format bodies (function-level import — this module
// and ./legacy-saves reference each other only inside function/method bodies,
// same pattern as the saveio ↔ entityio pair).
import { readLegacyMap, readLegacyEntities as legacyReadLegacyEntities, readSave3TeamPlans } from './legacy-saves';

// ===========================================================================
// SaveFileReader — fallback names + chunk/region/string-map IO
// ===========================================================================

/** Legacy block name -> modern name (SaveFileReader.fallback, full table). */
/**
 * Last parsed `viewpos` from a map/save meta region (Java SaveVersion L168-171
 * sets player+camera from it). Consumed by inputhandler.begin() — W12-R7 D1.
 */
export let lastViewPos: { x: number; y: number } | null = null;

export const fallback = new Map<string, string>([
  ['dart-mech-pad', 'legacy-mech-pad'],
  ['dart-ship-pad', 'legacy-mech-pad'],
  ['javelin-ship-pad', 'legacy-mech-pad'],
  ['trident-ship-pad', 'legacy-mech-pad'],
  ['glaive-ship-pad', 'legacy-mech-pad'],
  ['alpha-mech-pad', 'legacy-mech-pad'],
  ['tau-mech-pad', 'legacy-mech-pad'],
  ['omega-mech-pad', 'legacy-mech-pad'],
  ['delta-mech-pad', 'legacy-mech-pad'],

  ['draug-factory', 'legacy-unit-factory'],
  ['spirit-factory', 'legacy-unit-factory'],
  ['phantom-factory', 'legacy-unit-factory'],
  ['wraith-factory', 'legacy-unit-factory'],
  ['ghoul-factory', 'legacy-unit-factory-air'],
  ['revenant-factory', 'legacy-unit-factory-air'],
  ['dagger-factory', 'legacy-unit-factory'],
  ['crawler-factory', 'legacy-unit-factory'],
  ['titan-factory', 'legacy-unit-factory-ground'],
  ['fortress-factory', 'legacy-unit-factory-ground'],

  ['mass-conveyor', 'payload-conveyor'],
  ['vestige', 'scepter'],
  ['turbine-generator', 'steam-generator'],

  ['rocks', 'stone-wall'],
  ['sporerocks', 'spore-wall'],
  ['icerocks', 'ice-wall'],
  ['dunerocks', 'dune-wall'],
  ['sandrocks', 'sand-wall'],
  ['shalerocks', 'shale-wall'],
  ['snowrocks', 'snow-wall'],
  ['saltrocks', 'salt-wall'],
  ['dirtwall', 'dirt-wall'],

  ['ignarock', 'basalt'],
  ['holostone', 'dacite'],
  ['holostone-wall', 'dacite-wall'],
  ['rock', 'boulder'],
  ['snowrock', 'snow-boulder'],
  ['cliffs', 'stone-wall'],
  ['craters', 'crater-stone'],
  ['deepwater', 'deep-water'],
  ['water', 'shallow-water'],
  ['sand', 'sand-floor'],
  ['slag', 'molten-slag'],

  ['cryofluidmixer', 'cryofluid-mixer'],
  ['block-forge', 'constructor'],
  ['block-unloader', 'payload-unloader'],
  ['block-loader', 'payload-loader'],
  ['thermal-pump', 'impulse-pump'],
  ['alloy-smelter', 'surge-smelter'],
  ['steam-vent', 'rhyolite-vent'],
  ['fabricator', 'tank-fabricator'],
  ['basic-reconstructor', 'refabricator'],
]);

/** SaveFileReader.modContentNameMap. */
export const modContentNameMap = new Map<string, string>([
  ['craters', 'crater-stone'],
  ['deepwater', 'deep-water'],
  ['water', 'shallow-water'],
  ['slag', 'molten-slag'],
]);

export function mapFallback(name: string): string {
  return fallback.get(name) ?? name;
}

/** Wraps existing bytes in a ByteBuf positioned at 0 (io.ts has no wrap API). */
export function wrapBytes(bytes: Uint8Array): ByteBuf {
  const buf = new ByteBuf(bytes.length || 1);
  buf.writeBytes(bytes);
  return buf;
}

/** SaveFileReader.writeChunk — int length prefix + buffered payload. */
export function writeChunk(output: ByteBuf, runner: (writes: Writes) => void): void {
  const buffer = new ByteBuf(256);
  runner(new Writes(buffer));
  const bytes = buffer.bytes;
  output.writeInt(bytes.length);
  output.writeBytes(bytes);
}

/** SaveFileReader.readChunk — the runner reads from a bounded copy. */
export function readChunk(input: ByteBuf, runner: (data: ByteBuf, length: number) => void): number {
  const length = input.readInt();
  runner(wrapBytes(input.readBytes(length)), length);
  return length;
}

/** SaveFileReader.readChunkReads — chunk as a Reads view. */
export function readChunkReads(input: ByteBuf, runner: (reads: Reads, length: number) => void): number {
  return readChunk(input, (data, length) => runner(new Reads(data), length));
}

/** SaveFileReader.skipChunk. */
export function skipChunk(input: ByteBuf): number {
  const length = input.readInt();
  input.pos += length;
  return length;
}

/** SaveFileReader.writeStringMap. */
export function writeStringMap(stream: ByteBuf, map: Map<string, string>): void {
  stream.writeShort(map.size);
  for (const [key, value] of map) {
    writeUTFBytes(stream, key);
    writeUTFBytes(stream, value);
  }
}

/** SaveFileReader.readStringMap. */
export function readStringMap(stream: ByteBuf): Map<string, string> {
  const map = new Map<string, string>();
  const size = stream.readShort();
  for (let i = 0; i < size; i++) {
    map.set(readUTFBytes(stream), readUTFBytes(stream));
  }
  return map;
}

/** SaveFileReader.writeRegion. */
export function writeRegion(name: string, stream: ByteBuf, cons: (out: ByteBuf) => void): void {
  try {
    writeChunk(stream, (writes) => cons(writes.output));
  } catch (e) {
    throw new Error(`Error writing region "${name}": ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * SaveFileReader.readRegion. The consumer receives the region payload in a
 * bounded buffer and must consume all of it (mirrors Java's counter check).
 */
export function readRegion(name: string, stream: ByteBuf, cons: (input: ByteBuf, length: number) => void): number {
  let length = 0;
  try {
    length = readChunk(stream, (input, len) => {
      cons(input, len);
      if (input.remaining !== 0) {
        throw new Error(`read length mismatch. Expected: ${len}; Actual: ${len - input.remaining}`);
      }
    });
  } catch (e) {
    throw new Error(`Error reading region "${name}": ${e instanceof Error ? e.message : String(e)}`);
  }
  return length;
}

// ---------------------------------------------------------------------------
// custom chunks (W14-FOG2 G6 — Java SaveVersion.customChunks / CustomChunk)
// ---------------------------------------------------------------------------

/**
 * mindustry.io.SaveFileReader.CustomChunk — payload codec for a named chunk
 * inside the "custom" region (int count + [utf name + int-length-prefixed
 * payload]*). Registered via {@link addCustomChunk}; Java's FogControl
 * implements exactly this surface for "static-fog-data" (FogControl.java
 * L440-512).
 */
export interface CustomSaveChunk {
  /** Java CustomChunk.shouldWrite — chunks can opt out per save. */
  shouldWrite(): boolean;
  /** Java CustomChunk.write(DataOutput) — Writes is the port's DataOutput. */
  write(stream: Writes): void;
  /** Java CustomChunk.read(DataInput) — Reads is the port's DataInput. */
  read(stream: Reads): void;
}

/** Java SaveVersion.customChunks (OrderedMap — insertion ordered, put replaces). */
const customChunks = new Map<string, CustomSaveChunk>();

/**
 * Java SaveVersion.addCustomChunk(name, chunk) (SaveVersion.java L39-41) —
 * "mostly used for mods that need to save extra data". The port's builtin
 * registrant: fogControl's "static-fog-data" (wired in renderer.initGL).
 */
export function addCustomChunk(name: string, chunk: CustomSaveChunk): void {
  customChunks.set(name, chunk);
}

// ===========================================================================
// value formatting (Java String.valueOf semantics for meta tags)
// ===========================================================================

/** Java Float.toString / Double.toString: integral values always get ".0". */
export function javaFloatString(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const s = String(v);
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.0`;
}

function stringMapGet(map: Map<string, string>, key: string, def: string): string {
  const v = map.get(key);
  return v === undefined ? def : v;
}

// ===========================================================================
// entity IO hooks (entities wave)
// ===========================================================================

/** One serializable world entity (units etc; Java Entityc.serialize()). */
export interface SaveEntityWriter {
  classId(): number;
  id(): number;
  beforeWrite(): void;
  write(write: Writes): void;
}

/** Entity reader/creator: reads one entity body (classId + id already consumed). */
export type SaveEntityReader = (id: number, read: Reads) => void;

/** Registered by the entities wave (Groups + EntityMapping stand-in). */
export interface WorldEntityIO {
  /** Java EntityMapping.idMap: classId -> reader (null = unknown/skip). */
  idMap: (SaveEntityReader | null)[];
  /** Java EntityMapping.map(name): custom name -> reader. */
  mapByName(name: string): SaveEntityReader | null;
  /** Entities to write, in Java order (Groups.all serialize() then Groups.unit). */
  entities(): SaveEntityWriter[];
  /** Resets per-load state; called at the top of readWorldEntities. */
  beginRead(): void;
  /** Java Entityc.afterReadAll over all groups. */
  afterReadAll(): void;
}

let worldEntityIO: WorldEntityIO | null = null;

/** Entities wave entry point: registers unit/bullet/puddle save IO. */
export function registerWorldEntityIO(io: WorldEntityIO): void {
  worldEntityIO = io;
}

/**
 * Java SaveVersion.readWorldEntities L517-519: Groups.build.each(afterReadAll)
 * — buildings (processors) defer their code re-assembly until every other
 * building exists; afterReadAll triggers it (LogicBuild.afterReadAll →
 * checkReadCode). Duck-typed: the Building base class has no override.
 */
function afterReadAllBuildings(): void {
  for (const build of world.builds()) {
    (build as { afterReadAll?: () => void }).afterReadAll?.();
  }
}

// The port's entity IO (units + bullets, io/entityio.ts) is active as soon as
// this module loads — the same self-registration pattern maps.ts uses for
// saveRegistry.byName.
registerWorldEntityIO(entityIO);

// ===========================================================================
// SaveVersion
// ===========================================================================

export interface SaveOptions {
  embedAssets: boolean;
  extraTags: Map<string, string> | null;
}

export function defaultSaveOptions(): SaveOptions {
  return { embedAssets: false, extraTags: null };
}

/** SaveReadState. */
export class SaveReadState {
  ruleString: string | null = null;
  /** Java saveState.context.getSector() (FileMapGenerator's FilterContext
   *  returns the preset sector): the port has no sector-carrying context, so
   *  loadBytes stashes the launch-assigned state.rules.sector here (across the
   *  Logic.reset) — SaveVersion.java L199-204 restores it in readRules. */
  sector: string | null = null;
  constructor(public context: WorldContext) {}
}

/** Names from a save's content header that failed to resolve (diagnostics). */
export const unresolvedContentNames: { type: number; name: string }[] = [];

/**
 * Planet.applyRules(rules, customGame=false) (Planet.java L295-306) for the
 * port's string sector encoding ("planetName-sectorId"): ruleSetter, then
 * rules.attributes reset to the planet defaults, env and planet id. Java's
 * L303-305 CampaignRules.apply tail (fog/difficulty multipliers) is applied by
 * the launch path instead (dialogs-campaign applyCampaignRules on the final
 * rules object — ui/ is not importable from io/ without a cycle), so it is
 * not re-run here; the ruleSetter part is idempotent and matches what Java
 * re-applies at readRules time.
 */
function applySectorPlanetRules(rules: GameRules, sector: string): void {
  const idx = sector.lastIndexOf('-');
  const planetName = idx === -1 ? sector : sector.substring(0, idx);
  const planet = (Planets as unknown as Record<string, Planet | null>)[planetName] ?? null;
  if (planet == null) return;
  planet.ruleSetter(rules);
  rules.attributes.clear();
  rules.attributes.add(planet.defaultAttributes);
  rules.env = planet.defaultEnv;
  rules.planet = planet.name;
}

/** DataPatcher.patchFormatVersion. */
export const patchFormatVersion = 2;

/** Total playtime tracking for the meta tag (control.saves stand-in). */
let playtimeAccumMs = 0;
export function addPlaytime(ms: number): void {
  playtimeAccumMs += ms;
}
export function getTotalPlaytime(): number {
  return playtimeAccumMs;
}

export abstract class SaveVersion {
  constructor(public readonly version: number) {}

  /** SaveVersion.getMeta — reads the meta region only. */
  getMeta(stream: ByteBuf): Map<string, string> {
    stream.readInt(); // length of data, doesn't matter here
    return readStringMap(stream);
  }

  read(stream: ByteBuf, saveState: SaveReadState): void {
    readRegion('meta', stream, (input) => this.readMeta(input, saveState));
    if (this.version >= 12) readRegion('patches', stream, (input) => this.readDataPatches(input, saveState));

    try {
      readRegion('content', stream, (input) => this.readContentHeader(input));
      readRegion('map', stream, (input) => this.readMap(input, saveState.context));
      readRegion('entities', stream, (input) => this.readEntities(input));
      if (this.version >= 8) readRegion('markers', stream, (input) => this.readMarkers(input));
      readRegion('custom', stream, (input) => this.readCustomChunks(input));
    } finally {
      content.setTemporaryMapper(null);
    }
  }

  write(stream: ByteBuf, options: SaveOptions): void {
    writeRegion('meta', stream, (out) => this.writeMeta(out, options.extraTags));
    writeRegion('patches', stream, (out) => this.writeDataPatches(out, options.embedAssets));
    writeRegion('content', stream, (out) => this.writeContentHeader(out));
    writeRegion('map', stream, (out) => this.writeMap(out));
    writeRegion('entities', stream, (out) => this.writeEntities(out));
    writeRegion('markers', stream, (out) => this.writeMarkers(out));
    writeRegion('custom', stream, (out) => this.writeCustomChunks(out, false));
  }

  // -------------------------------------------------------------------
  // meta
  // -------------------------------------------------------------------

  writeMeta(stream: ByteBuf, tags: Map<string, string> | null): void {
    const result = new Map<string, string>();
    if (tags !== null) for (const [k, v] of tags) result.set(k, v);

    // Java: result.merge(StringMap.of(...)) — these keys overwrite extraTags.
    const playerUnit = Vars.player.unit as { x?: number; y?: number } | null;
    const viewx = playerUnit !== null && typeof playerUnit.x === 'number' ? playerUnit.x : 0;
    const viewy = playerUnit !== null && typeof playerUnit.y === 'number' ? playerUnit.y : 0;

    result.set('saved', String(Time.millis()));
    result.set('playtime', String(getTotalPlaytime()));
    result.set('build', String(Version.build));
    result.set('mapname', state.map.name);
    result.set('wave', String(state.wave));
    result.set('tick', javaFloatString(state.tick));
    result.set('wavetime', javaFloatString(state.wavetime));
    result.set('stats', state.stats.toJson());
    result.set('rules', state.rules.toJson());
    result.set('sectorPreset', ''); // no campaign sector in this port yet
    result.set('locales', '{}');
    result.set('mods', '[]');
    result.set('controlGroups', 'null'); // no control groups (headless/control == null path)
    result.set('width', String(world.width()));
    result.set('height', String(world.height()));
    result.set('viewpos', `(${javaFloatString(viewx)},${javaFloatString(viewy)})`);
    result.set('controlledType', 'null');
    result.set('nocores', String(state.rules.defaultTeam.cores().length === 0));
    result.set('playerteam', String(Vars.player.team.id));
    result.set('hasExternalAssets', 'false');

    writeStringMap(stream, result);
  }

  readMeta(stream: ByteBuf, saveState: SaveReadState): void {
    const map = readStringMap(stream);

    state.wave = parseInt(stringMapGet(map, 'wave', '0'), 10) || 0;
    state.wavetime = parseFloat(stringMapGet(map, 'wavetime', String(state.rules.waveSpacing))) || 0;
    state.tick = parseFloat(stringMapGet(map, 'tick', '0')) || 0;
    state.stats = GameStats.fromJson(stringMapGet(map, 'stats', '{}'));

    saveState.ruleString = stringMapGet(map, 'rules', '{}');
    if (this.version < 13) {
      this.readRules(saveState);
    }

    // W12-R7 D1: Java SaveVersion.java L168-171 restores viewpos into the
    // player position + camera on load. The port's Player carries no
    // position, so the parsed value is stashed here and consumed by
    // inputhandler.begin() (camera + player-unit spawn).
    lastViewPos = null;
    const viewposStr = stringMapGet(map, 'viewpos', '(0,0)');
    const vm = /^\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)$/.exec(viewposStr);
    if (vm != null) {
      const vx = parseFloat(vm[1]!), vy = parseFloat(vm[2]!);
      if (vx !== 0 || vy !== 0) lastViewPos = { x: vx, y: vy };
    }

    // controlledType / playerteam / controlGroups are client-only input
    // state; the web port re-derives them after load.

    const mapname = stringMapGet(map, 'mapname', 'Unknown');
    const found = saveRegistry.byName(mapname);
    state.map = found ?? { name: mapname === '' ? 'Unknown' : mapname, tags: {} };
  }

  readRules(saveState: SaveReadState): void {
    if (saveState.ruleString === null) return;
    state.rules = GameRules.fromJson(saveState.ruleString);
    if (state.rules.spawns.length === 0) {
      state.rules.spawns = new GameRules().spawns;
    }
    // Java SaveVersion.java L199-204: the context sector is restored onto the
    // freshly-read rules (the rules tag has no sector — Sector is not
    // JSON-serializable in Java), then the planet rules are re-applied. The
    // port's sector sources: the launch stash (campaign map load — the context
    // analog) or, when resuming one of this port's own saves, the sector the
    // save's rules JSON carried (Java: SaveSlot.load's makeSectorContext).
    const sector = saveState.sector ?? state.rules.sector;
    if (sector !== null) {
      state.rules.sector = sector;
      applySectorPlanetRules(state.rules, sector);
    }
    // Java SaveVersion.java L206-209: replace the default serpulo env with erekir
    if (state.rules.planet === 'serpulo' && (state.rules.env & Env.scorching) !== 0) {
      state.rules.planet = 'erekir';
    }
  }

  // -------------------------------------------------------------------
  // data patches
  // -------------------------------------------------------------------

  writeDataPatches(stream: ByteBuf, _forceEmbed: boolean): void {
    stream.writeInt(patchFormatVersion);
    stream.writeInt(0); // no assets
  }

  /** v13 asset patches: typeId, path, embedded?; embedded = int len + bytes, else 32-byte hash. */
  readDataPatches(stream: ByteBuf, saveState: SaveReadState): void {
    stream.readInt(); // version - ignored
    const total = stream.readInt();
    for (let i = 0; i < total; i++) {
      const typeId = stream.readByte();
      if (typeId >= 6) throw new Error(`Invalid asset type ID: ${typeId}`);
      readUTFBytes(stream); // path
      const embedded = stream.readBool();
      if (embedded) {
        const len = stream.readInt();
        stream.pos += len;
      } else {
        stream.pos += 32; // sha256
      }
    }
    // patches applied to content are not supported; rules can be read now
    this.readRules(saveState);
  }

  // -------------------------------------------------------------------
  // content header
  // -------------------------------------------------------------------

  readContentHeader(stream: ByteBuf): void {
    // Java SaveVersion.java L628: `int mapped = stream.readUnsignedByte()`
    // (W26 b/ub split). Also maps ContentType.all[readByte()] at L633 — that
    // one is a SIGNED byte per Java (content-type ids are small positives).
    const mapped = stream.readUByte();

    const map: Content[][] = [];
    unresolvedContentNames.length = 0;

    for (let i = 0; i < mapped; i++) {
      const type = ContentTypeAll[stream.readByte()];
      const total = stream.readShort();
      const arr: Content[] = new Array(total);
      const defaults = content.byType(type);
      for (let j = 0; j < total; j++) {
        const name = readUTFBytes(stream);
        // fallback only for blocks
        const resolved = content.getByName<Content>(
          type,
          type === ContentType.block ? mapFallback(name) : name
        );
        if (resolved !== null) {
          arr[j] = resolved;
        } else {
          // Java: null entry -> getByID falls back to id-0 content of the type
          arr[j] = defaults[0];
          unresolvedContentNames.push({ type, name });
        }
      }
      map[type] = arr;
    }

    content.setTemporaryMapper(map);
  }

  writeContentHeader(stream: ByteBuf): void {
    let mappable = 0;
    for (const type of ContentTypeAll) {
      const arr = content.byType(type);
      if (arr.length > 0 && arr[0] instanceof MappableContent) mappable++;
    }

    stream.writeByte(mappable);
    for (const type of ContentTypeAll) {
      const arr = content.byType(type);
      if (arr.length > 0 && arr[0] instanceof MappableContent) {
        stream.writeByte(arr[0].contentType);
        stream.writeShort(arr.length);
        for (const c of arr) {
          writeUTFBytes(stream, (c as MappableContent).name);
        }
      }
    }
  }

  // -------------------------------------------------------------------
  // map (tiles)
  // -------------------------------------------------------------------

  writeMap(stream: ByteBuf): void {
    const width = world.width();
    const height = world.height();
    const n = width * height;

    // write world size
    stream.writeShort(width);
    stream.writeShort(height);

    // floor + overlay RLE
    for (let i = 0; i < n; i++) {
      const tile = world.tiles.geti(i);
      stream.writeShort(tile.floorID);
      stream.writeShort(tile.overlayID);
      let consecutives = 0;

      for (let j = i + 1; j < n && consecutives < 255; j++) {
        const nextTile = world.rawTile(j % width, Math.trunc(j / width));
        if (nextTile.floorID !== tile.floorID || nextTile.overlayID !== tile.overlayID) break;
        consecutives++;
      }

      stream.writeByte(consecutives);
      i += consecutives;
    }

    // blocks
    for (let i = 0; i < n; i++) {
      const tile = world.tiles.geti(i);
      stream.writeShort(tile.blockID);

      const savedata = tile.shouldSaveData();

      // bit 1 = building, bit 3 = savedata
      const packed = (tile.build !== null ? 1 : 0) | (savedata ? 4 : 0);
      stream.writeByte(packed);

      if (savedata) {
        // the 'extra data' format: 7 bytes of tile data
        stream.writeByte(tile.data);
        stream.writeByte(tile.floorData);
        stream.writeByte(tile.overlayData);
        stream.writeInt(tile.extraData);
      }

      // only write the entity for multiblocks once - in the center
      if (tile.build !== null) {
        if (tile.isCenter()) {
          stream.writeBool(true);
          const build = tile.build;
          writeChunk(stream, (out) => {
            out.b(build.version());
            build.writeAll(out);
          });
        } else {
          stream.writeBool(false);
        }
      } else if (!savedata) {
        // consecutive non-entity blocks without custom data
        let consecutives = 0;
        for (let j = i + 1; j < n && consecutives < 255; j++) {
          const nextTile = world.rawTile(j % width, Math.trunc(j / width));
          if (nextTile.blockID !== tile.blockID || savedata !== nextTile.shouldSaveData()) break;
          consecutives++;
        }
        stream.writeByte(consecutives);
        i += consecutives;
      }
    }
  }

  readMap(stream: ByteBuf, context: WorldContext): void {
    const width = stream.readUShort();
    const height = stream.readUShort();
    const n = width * height;

    const generating = context.isGenerating();
    if (!generating) context.begin();
    try {
      context.resize(width, height);

      // read floor and create tiles first
      for (let i = 0; i < n; i++) {
        const x = i % width;
        const y = Math.trunc(i / width);
        let floorid = stream.readShort();
        const oreid = stream.readShort();
        // Java SaveVersion.java L308 / ShortChunkSaveVersion.java L65: floor
        // pass consecutives = readUnsignedByte (W26 b/ub split).
        const consecutives = stream.readUByte();
        if (content.get<Block>(ContentType.block, floorid) === airBlock()) {
          const stone = content.getByName<Block>(ContentType.block, 'stone');
          if (stone !== null) floorid = stone.id;
        }

        context.create(x, y, floorid, oreid, 0);

        for (let j = i + 1; j < i + 1 + consecutives; j++) {
          context.create(j % width, Math.trunc(j / width), floorid, oreid, 0);
        }

        i += consecutives;
      }

      // read blocks
      for (let i = 0; i < n; i++) {
        let block = content.get<Block>(ContentType.block, stream.readShort());
        const tile = context.tile(i);
        if (block === undefined) block = airBlock();
        let isCenter = true;
        const packedCheck = stream.readByte();
        const hadEntity = (packedCheck & 1) !== 0;
        const hadData = (packedCheck & 4) !== 0;

        let data = 0;
        let floorData = 0;
        let overlayData = 0;
        let extraData = 0;

        if (hadData) {
          data = stream.readByte();
          floorData = stream.readByte();
          overlayData = stream.readByte();
          extraData = stream.readInt();
        }

        if (hadEntity) {
          isCenter = stream.readBool();
        }

        // set block only if this is the center; otherwise, it's handled elsewhere
        if (isCenter) {
          tile.setBlock(block);
          if (tile.build !== null) tile.build.enabled = true;
        }

        // must be assigned after setBlock, because that can reset data
        if (hadData) {
          tile.data = data;
          tile.floorData = floorData;
          tile.overlayData = overlayData;
          tile.extraData = extraData;
          context.onReadTileData?.();
        }

        if (hadEntity) {
          if (isCenter) {
            // only read entity for center blocks
            if (block.hasBuilding()) {
              try {
                readChunkReads(stream, (input) => {
                  const revision = input.b();
                  tile.build!.readAll(input, revision);
                });
              } catch (e) {
                throw new Error(`Failed to read tile entity of block: ${block.name}: ${(e as Error).message}`);
              }
            } else {
              // skip the entity region, as the entity and its IO code are now gone
              skipChunk(stream);
            }

            // Java: SaveVersion.java L376 — fired after each center building.
            context.onReadBuilding?.();
          }
        } else if (!hadData) {
          // never read consecutive blocks if there's data
          // Java SaveVersion.java L308 / ShortChunkSaveVersion.java L65: floor
        // pass consecutives = readUnsignedByte (W26 b/ub split).
        const consecutives = stream.readUByte();
          for (let j = i + 1; j < i + 1 + consecutives; j++) {
            context.tile(j).setBlock(block);
          }
          i += consecutives;
        }
      }
    } finally {
      if (!generating) context.end();
    }
  }

  // -------------------------------------------------------------------
  // entities
  // -------------------------------------------------------------------

  writeEntities(stream: ByteBuf): void {
    this.writeEntityMapping(stream);
    this.writeTeamBlocks(stream);
    this.writeWorldEntities(stream);
  }

  writeEntityMapping(stream: ByteBuf): void {
    // EntityMapping.customIdMap is empty without mods
    stream.writeShort(0);
  }

  writeTeamBlocks(stream: ByteBuf): void {
    // write team data with entities
    const data = [...state.teams.getActive()];
    if (!data.some((d) => d.team === Team.sharded)) {
      data.push(Team.sharded.data());
    }

    const writes = new Writes(stream);

    stream.writeInt(data.length);
    for (const team of data) {
      stream.writeInt(team.team.id);
      stream.writeInt(team.plans.length);
      for (const plan of team.plans) {
        stream.writeShort(plan.x);
        stream.writeShort(plan.y);
        stream.writeShort(plan.rotation);
        stream.writeShort((plan.block as Block).id);
        writeObject(writes, plan.config);
      }
    }
  }

  writeWorldEntities(stream: ByteBuf): void {
    const entities = worldEntityIO ? worldEntityIO.entities() : [];
    stream.writeInt(entities.length);

    for (const entity of entities) {
      writeChunk(stream, (out) => {
        out.b(entity.classId());
        out.i(entity.id());
        entity.beforeWrite();
        entity.write(out);
      });
    }
  }

  readEntities(stream: ByteBuf): void {
    const mapping = this.readEntityMapping(stream);
    this.readTeamBlocks(stream);
    this.readWorldEntities(stream, mapping);
  }

  readEntityMapping(stream: ByteBuf): (SaveEntityReader | null)[] {
    // copy the base id map for further mutation (custom mappings applied below)
    const mapping: (SaveEntityReader | null)[] = worldEntityIO ? [...worldEntityIO.idMap] : [];

    const amount = stream.readShort();
    for (let i = 0; i < amount; i++) {
      const id = stream.readShort();
      const name = readUTFBytes(stream);
      mapping[id] = worldEntityIO ? worldEntityIO.mapByName(name) : null;
    }

    return mapping;
  }

  readTeamBlocks(stream: ByteBuf): void {
    const teamc = stream.readInt();
    const reads = new Reads(stream);

    for (let i = 0; i < teamc; i++) {
      const team = Team.get(stream.readInt());
      const data = team.data();
      const blocks = stream.readInt();
      data.plans.length = 0;

      const set = new Set<number>();
      for (let j = 0; j < blocks; j++) {
        const x = stream.readShort();
        const y = stream.readShort();
        const rot = stream.readShort();
        const bid = stream.readShort();
        const obj = readObject(reads);
        // cannot have two plans in the same position
        if (!set.has(Point2.pack(x, y))) {
          set.add(Point2.pack(x, y));
          data.plans.push(new BlockPlan(x, y, rot, content.get<Block>(ContentType.block, bid), obj));
        }
      }
    }
  }

  readWorldEntities(stream: ByteBuf, mapping: (SaveEntityReader | null)[]): void {
    // Java: SaveVersion.java L484-520 — reset per-load remap state so a failed
    // load can't leak stale entity ids into the next one (entityio.beginRead).
    worldEntityIO?.beginRead();

    const used = new Set<number>();

    const amount = stream.readInt();
    for (let j = 0; j < amount; j++) {
      readChunkReads(stream, (input, len) => {
        // Java SaveVersion.java L502: `int typeid = in.ub()` — UNSIGNED byte
        // (W26: b() is signed 1:1 now; entity typeids can exceed 127).
        const typeid = input.ub();
        const reader = mapping[typeid];
        if (reader === null || reader === undefined) {
          input.bytes(len - 1);
          return;
        }
        const id = input.i();
        reader(id, input);
        if (used.has(id)) {
          // duplicate entity id: reader is expected to reassign (Java warns + reassigns)
          console.warn(`[save] Duplicate entity ID in save: ${id}`);
        }
        used.add(id);
      });
    }

    afterReadAllBuildings();
    worldEntityIO?.afterReadAll();
  }

  // -------------------------------------------------------------------
  // markers / custom chunks
  // -------------------------------------------------------------------

  writeMarkers(stream: ByteBuf): void {
    // MapMarkers always empty in this port: UBJson "{}"
    stream.writeByte(0x7b);
    stream.writeByte(0x7d);
  }

  readMarkers(stream: ByteBuf): void {
    // markers are UBJson; discarded — skip the rest of the region
    stream.pos = stream.length;
  }

  /**
   * Java SaveVersion.customChunks + addCustomChunk (SaveVersion.java L31-41,
   * CustomChunk = SaveFileReader.CustomChunk). Registered chunks ride in the
   * "custom" region; unknown names are skipped on load (Java readCustomChunks
   * L100-111). W14-FOG2 G6: "static-fog-data" (fogControl) registers from
   * renderer.initGL — late, to avoid the saveio ↔ fogcontrol ↔ world module
   * cycle (Java registers in FogControl's constructor, L97).
   */
  writeCustomChunks(stream: ByteBuf, _net: boolean): void {
    // Java: chunks = customChunks.orderedKeys().select(shouldWrite() && ...)
    let count = 0;
    for (const chunk of customChunks.values()) {
      if (chunk.shouldWrite()) count++;
    }
    stream.writeInt(count);
    for (const [name, chunk] of customChunks) {
      if (!chunk.shouldWrite()) continue;
      writeUTFBytes(stream, name);
      // Java: writeChunk(stream, writes -> chunk.write(writes.output))
      writeChunk(stream, (writes) => chunk.write(writes));
    }
  }

  readCustomChunks(stream: ByteBuf): void {
    const amount = stream.readInt();
    for (let i = 0; i < amount; i++) {
      const name = readUTFBytes(stream);
      const chunk = customChunks.get(name);
      if (chunk !== undefined) {
        // Java: readChunk(stream, chunk::read) — bounded payload copy
        readChunkReads(stream, (reads) => chunk.read(reads));
      } else {
        skipChunk(stream);
      }
    }
  }
}

// ===========================================================================
// version classes
// ===========================================================================

/** SaveFileReader.readLegacyShortChunk / skipLegacyShortChunk (v<=9 chunks). */
export function readLegacyShortChunk(input: ByteBuf, runner: (reads: Reads, length: number) => void): number {
  const length = input.readUShort();
  runner(new Reads(wrapBytes(input.readBytes(length))), length);
  return length;
}

export function skipLegacyShortChunk(input: ByteBuf): number {
  const length = input.readUShort();
  input.pos += length;
  return length;
}

/**
 * ShortChunkSaveVersion (v4-9): building/entity chunks use 2-byte lengths and
 * tile data uses the legacy bit-2 (1 byte) format alongside the new bit-3 one.
 */
export class ShortChunkSaveVersion extends SaveVersion {
  constructor(version: number) {
    super(version);
  }

  override readMap(stream: ByteBuf, context: WorldContext): void {
    const width = stream.readUShort();
    const height = stream.readUShort();
    const n = width * height;

    const generating = context.isGenerating();
    if (!generating) context.begin();
    try {
      context.resize(width, height);

      // floor pass (same as modern)
      for (let i = 0; i < n; i++) {
        const x = i % width;
        const y = Math.trunc(i / width);
        let floorid = stream.readShort();
        const oreid = stream.readShort();
        // Java SaveVersion.java L308 / ShortChunkSaveVersion.java L65: floor
        // pass consecutives = readUnsignedByte (W26 b/ub split).
        const consecutives = stream.readUByte();
        if (content.get<Block>(ContentType.block, floorid) === airBlock()) {
          const stone = content.getByName<Block>(ContentType.block, 'stone');
          if (stone !== null) floorid = stone.id;
        }
        context.create(x, y, floorid, oreid, 0);
        for (let j = i + 1; j < i + 1 + consecutives; j++) {
          context.create(j % width, Math.trunc(j / width), floorid, oreid, 0);
        }
        i += consecutives;
      }

      // block pass (old + new data formats, short entity chunks)
      for (let i = 0; i < n; i++) {
        let block = content.get<Block>(ContentType.block, stream.readShort());
        const tile = context.tile(i);
        if (block === undefined) block = airBlock();
        let isCenter = true;
        const packedCheck = stream.readByte();
        const hadEntity = (packedCheck & 1) !== 0;
        // old data format (bit 2): 1 byte only when no building; new (bit 3): 7 bytes
        const hadDataOld = (packedCheck & 2) !== 0;
        const hadDataNew = (packedCheck & 4) !== 0;

        let data = 0;
        let floorData = 0;
        let overlayData = 0;
        let extraData = 0;
        if (hadDataNew) {
          data = stream.readByte();
          floorData = stream.readByte();
          overlayData = stream.readByte();
          extraData = stream.readInt();
        }

        if (hadEntity) {
          isCenter = stream.readBool();
        }

        if (isCenter) {
          tile.setBlock(block);
          if (tile.build !== null) tile.build.enabled = true;
        }

        if (hadDataNew) {
          tile.data = data;
          tile.floorData = floorData;
          tile.overlayData = overlayData;
          tile.extraData = extraData;
          context.onReadTileData?.();
        }

        if (hadEntity) {
          if (isCenter) {
            if (block.hasBuilding()) {
              try {
                readLegacyShortChunk(stream, (input) => {
                  const revision = input.b();
                  tile.build!.readAll(input, revision);
                });
              } catch (e) {
                throw new Error(`Failed to read tile entity of block: ${block.name}: ${(e as Error).message}`);
              }
            } else {
              skipLegacyShortChunk(stream);
            }

            // Java: ShortChunkSaveVersion.java L134 — fired after each center building.
            context.onReadBuilding?.();
          }
        } else if (hadDataOld || hadDataNew) {
          if (hadDataOld) {
            // the old data format only existed without a building: 1 byte
            tile.setBlock(block);
            tile.data = stream.readByte();
          }
        } else {
          // Java SaveVersion.java L308 / ShortChunkSaveVersion.java L65: floor
        // pass consecutives = readUnsignedByte (W26 b/ub split).
        const consecutives = stream.readUByte();
          for (let j = i + 1; j < i + 1 + consecutives; j++) {
            context.tile(j).setBlock(block);
          }
          i += consecutives;
        }
      }
    } finally {
      if (!generating) context.end();
    }
  }

  override readWorldEntities(stream: ByteBuf, mapping: (SaveEntityReader | null)[]): void {
    worldEntityIO?.beginRead(); // reset per-load remap state (see base class)

    const used = new Set<number>();
    const amount = stream.readInt();
    for (let j = 0; j < amount; j++) {
      readLegacyShortChunk(stream, (input, len) => {
        // Java LegacyIO/SaveVersion entity typeid — unsigned byte (W26 b/ub split).
        const typeid = input.ub();
        const reader = mapping[typeid];
        if (reader === null || reader === undefined) {
          input.bytes(len - 1);
          return;
        }
        const id = input.i();
        reader(id, input);
        used.add(id);
      });
    }
    afterReadAllBuildings();
    worldEntityIO?.afterReadAll();
  }
}

/**
 * LegacyRegionSaveVersion (v4-6): region order meta/content/map/entities,
 * no markers, no custom chunks.
 */
export class LegacyRegionSaveVersion extends ShortChunkSaveVersion {
  constructor(version: number) {
    super(version);
  }

  override read(stream: ByteBuf, saveState: SaveReadState): void {
    readRegion('meta', stream, (input) => this.readMeta(input, saveState));
    readRegion('content', stream, (input) => this.readContentHeader(input));

    try {
      readRegion('map', stream, (input) => this.readMap(input, saveState.context));
      readRegion('entities', stream, (input) => this.readEntities(input));
    } finally {
      content.setTemporaryMapper(null);
    }
  }
}

/** LegacySaveVersion2 (v4-5): world entities without entity IDs. */
export class LegacySaveVersion2 extends LegacyRegionSaveVersion {
  constructor(version: number) {
    super(version);
  }

  override readWorldEntities(stream: ByteBuf, mapping: (SaveEntityReader | null)[]): void {
    worldEntityIO?.beginRead(); // reset per-load remap state (see base class)

    const amount = stream.readInt();
    for (let j = 0; j < amount; j++) {
      readLegacyShortChunk(stream, (input, len) => {
        // Java LegacyIO/SaveVersion entity typeid — unsigned byte (W26 b/ub split).
        const typeid = input.ub();
        const reader = mapping[typeid];
        if (reader === null || reader === undefined) {
          input.bytes(len - 1);
          return;
        }
        reader(-1, input); // no entity id in this format
      });
    }
    afterReadAllBuildings();
    worldEntityIO?.afterReadAll();
  }
}

/** v4 — entities without entity id mappings. */
export class Save4 extends LegacySaveVersion2 {
  constructor() {
    super(4);
  }

  override readEntities(stream: ByteBuf): void {
    this.readTeamBlocks(stream);
    this.readWorldEntities(stream, []);
  }
}

/** v5 — legacy world entities without entity IDs. */
export class Save5 extends LegacySaveVersion2 {
  constructor() {
    super(5);
  }
}

/** v6 — no custom chunk data. */
export class Save6 extends LegacyRegionSaveVersion {
  constructor() {
    super(6);
  }
}

/** v7 — short chunks, no markers region. */
export class Save7 extends ShortChunkSaveVersion {
  constructor() {
    super(7);
  }
}

/** v8 — adds the markers region (base read handles it via version >= 8). */
export class Save8 extends ShortChunkSaveVersion {
  constructor() {
    super(8);
  }
}

/** v9 — new 7-byte tile data; last short-chunk version. */
export class Save9 extends ShortChunkSaveVersion {
  constructor() {
    super(9);
  }
}

/** v10 — 4-byte chunk lengths for everything. */
export class Save10 extends SaveVersion {
  constructor() {
    super(10);
  }
}

/** v13 — current version (new asset-based data patch system). */
export class Save13 extends SaveVersion {
  constructor() {
    super(13);
  }
}

/** v12 — data patches before content, legacy patch format. */
export class Save12 extends SaveVersion {
  constructor() {
    super(12);
  }

  override readDataPatches(stream: ByteBuf, _saveState: SaveReadState): void {
    stream.readInt(); // version - ignored
    const patchAmount = stream.readInt();
    for (let i = 0; i < patchAmount; i++) {
      const len = stream.readInt();
      stream.pos += len;
    }
    const imageAmount = stream.readInt();
    for (let i = 0; i < imageAmount; i++) {
      readUTFBytes(stream); // name
      stream.readShort(); // width (ignored)
      stream.readShort(); // height (ignored)
      const len = stream.readInt();
      stream.pos += len;
    }
  }
}

/** v11 — patches AFTER the content header, simplified string-only patches. */
export class Save11 extends SaveVersion {
  constructor() {
    super(11);
  }

  override read(stream: ByteBuf, saveState: SaveReadState): void {
    readRegion('meta', stream, (input) => this.readMeta(input, saveState));
    readRegion('content', stream, (input) => this.readContentHeader(input));

    try {
      readRegion('patches', stream, (input) => this.readDataPatches(input, saveState));
      readRegion('map', stream, (input) => this.readMap(input, saveState.context));
      readRegion('entities', stream, (input) => this.readEntities(input));
      readRegion('markers', stream, (input) => this.readMarkers(input));
      readRegion('custom', stream, (input) => this.readCustomChunks(input));
    } finally {
      content.setTemporaryMapper(null);
    }
  }

  override readDataPatches(stream: ByteBuf, _saveState: SaveReadState): void {
    const amount = stream.readByte();
    for (let i = 0; i < amount; i++) {
      const len = stream.readInt();
      stream.pos += len;
    }
  }
}

// ===========================================================================
// hooks (maps registry wiring — avoids circular imports)
// ===========================================================================

/** Set by maps/maps.ts so save loads can resolve the played map by name. */
export const saveRegistry = {
  byName(_name: string): GameMapInfo | null {
    return null;
  },
};

// ===========================================================================
// SaveIO
// ===========================================================================

/** Save format header. */
export const saveHeader = new Uint8Array([0x4d, 0x53, 0x41, 0x56]); // "MSAV"

// W17-R3: LegacySaveVersion (v1-3 base) + Save1/2/3 world readers.
// Java: mindustry/io/versions/LegacySaveVersion.java (class L12-16; the v1-3
// map/entities format bodies live in ./legacy-saves — W17-R3 new file, so
// this stays the single owner of the version-class graph), Save1.java,
// Save2.java, Save3.java. Previously these were meta-only stubs (W15-P1);
// with the readers ported, old bundled maps (canyon.msav v2) are playable.
// Java: mindustry/io/versions/LegacySaveVersion.java L12-16
export class LegacySaveVersion extends LegacyRegionSaveVersion {
  constructor(version: number) {
    super(version);
  }

  /** Java: LegacySaveVersion.java L19-105 — v1-3 map region (no packedCheck
   * byte; legacy Building#read() chunks). Body in ./legacy-saves. */
  override readMap(stream: ByteBuf, context: WorldContext): void {
    readLegacyMap(stream, context);
  }

  /** Java: LegacySaveVersion.java L107-117 — skip legacy entity groups. */
  readLegacyEntities(stream: ByteBuf): void {
    legacyReadLegacyEntities(stream);
  }
}

/** v1 — legacy groups only. Java: Save1.java L12-15. */
export class Save1 extends LegacySaveVersion {
  constructor() { super(1); }

  override readEntities(stream: ByteBuf): void {
    this.readLegacyEntities(stream);
  }
}

/** v2 — identical to v1. Java: Save2.java L12-15. */
export class Save2 extends LegacySaveVersion {
  constructor() { super(2); }

  override readEntities(stream: ByteBuf): void {
    this.readLegacyEntities(stream);
  }
}

/** v3 — team plans (raw int config) + legacy groups. Java: Save3.java L17-29. */
export class Save3 extends LegacySaveVersion {
  constructor() { super(3); }

  override readEntities(stream: ByteBuf): void {
    readSave3TeamPlans(stream);
    this.readLegacyEntities(stream);
  }
}

export const versionArray: SaveVersion[] = [
  new Save1(), new Save2(), new Save3(),
  new Save4(), new Save5(), new Save6(), new Save7(), new Save8(), new Save9(),
  new Save10(), new Save11(), new Save12(), new Save13(),
];
export const versions = new Map<number, SaveVersion>(versionArray.map((v) => [v.version, v]));

/** Parsed save metadata (SaveIO.SaveMeta). */
export interface SaveMeta {
  version: number;
  build: number;
  saved: number;
  playtime: number;
  mapName: string;
  wave: number;
  rules: GameRules;
  tags: Map<string, string>;
  mods: string[];
}

function parseSaveMeta(version: number, tags: Map<string, string>): SaveMeta {
  const g = (k: string, d: string): string => stringMapGet(tags, k, d);
  return {
    version,
    build: parseInt(g('build', '-1'), 10) || -1,
    saved: parseInt(g('saved', '0'), 10) || 0,
    playtime: parseInt(g('playtime', '0'), 10) || 0,
    mapName: g('mapname', ''),
    wave: parseInt(g('wave', '0'), 10) || 0,
    rules: GameRules.fromJson(g('rules', '{}')),
    tags,
    mods: readMods(g('mods', '[]')),
  };
}

function readMods(str: string): string[] {
  try {
    const parsed = parseArcJson(str);
    return Array.isArray(parsed) ? (parsed as unknown[]).map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

/** The air block (id 0), resolved lazily; throws when no blocks are registered. */
let airBlockCached: Block | null = null;
function airBlock(): Block {
  if (airBlockCached === null) {
    const air = content.getByName<Block>(ContentType.block, 'air') ?? content.get<Block>(ContentType.block, 0);
    if (air === undefined || air === null) {
      throw new Error('SaveIO: no air block registered (content/blocks.ts must register "air" first)');
    }
    airBlockCached = air;
  }
  return airBlockCached;
}

export const SaveIO = {
  /** Current writer version (versionArray.peek()). */
  getSaveWriter(): SaveVersion {
    return versionArray[versionArray.length - 1];
  },

  getSaveWriterFor(version: number): SaveVersion | null {
    return versions.get(version) ?? null;
  },

  /** Saves the current world + state to the file (with backup rotation). */
  async save(fi: Fi, options: SaveOptions = defaultSaveOptions()): Promise<void> {
    const exists = await fi.exists();
    if (exists) await fi.moveTo(this.backupFileFor(fi));
    try {
      await this.write(fi, options);
    } catch (e) {
      if (exists) await this.backupFileFor(fi).moveTo(fi);
      throw e;
    }
  },

  /** Serializes the current world + state into the file (no backup). */
  async write(fi: Fi, options: SaveOptions): Promise<void> {
    const bytes = await this.writeBytes(options);
    await fi.writeBytes(bytes);
  },

  /** Produces the complete deflated .msav byte stream. */
  async writeBytes(options: SaveOptions): Promise<Uint8Array> {
    Events.fire(new SaveWriteEvent());
    const ver = this.getSaveWriter();

    const stream = new ByteBuf(1 << 16);
    stream.writeBytes(saveHeader);
    stream.writeInt(ver.version);
    ver.write(stream, options);

    return deflate(stream.bytes);
  },

  /** Loads a save into the world (falls back to the -backup sibling). */
  async load(fi: Fi, context: WorldContext = world.context): Promise<void> {
    try {
      await this.loadBytes(await fi.readBytes(), context);
    } catch (e) {
      const backup = this.backupFileFor(fi);
      if (await backup.exists()) {
        await this.loadBytes(await backup.readBytes(), context);
      } else {
        throw e;
      }
    }
  },

  /** Loads from raw (deflated) save bytes. */
  async loadBytes(raw: Uint8Array, context: WorldContext): Promise<void> {
    try {
      // Logic.reset() — clears previous game state before reading. The launch
      // pipeline (game.ts 'system' stage) assigns the final campaign rules —
      // incl. rules.sector — BEFORE the load (Java World.setSectorRules #1,
      // World.java L265-297); state.reset() replaces state.rules, so the
      // sector is stashed on the read state and restored by readRules (Java:
      // the context's getSector() — SaveVersion.java L199-204).
      const prevSector = state.rules.sector;
      state.reset();

      const data = await inflate(raw);
      const stream = wrapBytes(data);
      this.readHeader(stream);
      const version = stream.readInt();
      const ver = versions.get(version);
      if (ver === undefined) {
        throw new Error(`Unknown save version: ${version}. Are you trying to load a save from a newer version?`);
      }

      const saveState = new SaveReadState(context);
      saveState.sector = prevSector;
      ver.read(stream, saveState);
      Events.fire(new SaveLoadEvent(context.isMap?.() ?? false));
    } finally {
      world.setGenerating(false);
      content.setTemporaryMapper(null);
    }
  },

  /** Reads only the meta region of a save (with backup fallback). */
  async loadMeta(fi: Fi): Promise<SaveMeta> {
    try {
      return await this.getMetaFromBytes(await fi.readBytes());
    } catch (e) {
      const backup = this.backupFileFor(fi);
      if (await backup.exists()) {
        return this.getMetaFromBytes(await backup.readBytes());
      }
      throw e;
    }
  },

  async getMetaFromBytes(raw: Uint8Array): Promise<SaveMeta> {
    const data = await inflate(raw);
    const stream = wrapBytes(data);
    this.readHeader(stream);
    const version = stream.readInt();
    const ver = versions.get(version);
    if (ver === undefined) {
      throw new Error(`Unknown save version: ${version}. Are you trying to load a save from a newer version?`);
    }
    return parseSaveMeta(version, ver.getMeta(stream));
  },

  /** Whether the file is a valid, readable save. */
  async isSaveFile(fi: Fi): Promise<boolean> {
    if (!fi.extEquals('msav')) return false;
    try {
      await this.loadMeta(fi);
      return true;
    } catch {
      return false;
    }
  },

  /** saveDirectory.child(slot + "." + saveExtension). */
  fileFor(slot: number): Fi {
    return Vars.saveDirectory.child(`${slot}.${Vars.saveExtension}`);
  },

  backupFileFor(fi: Fi): Fi {
    return fi.sibling(`${fi.name()}-backup.${fi.extension()}`);
  },

  readHeader(stream: ByteBuf): void {
    const bytes = stream.readBytes(saveHeader.length);
    for (let i = 0; i < saveHeader.length; i++) {
      if (bytes[i] !== saveHeader[i]) {
        throw new Error(`Incorrect header! Expecting: M,S,A,V; Actual: ${Array.from(bytes).join(',')}`);
      }
    }
  },
};
