/**
 * NetworkIO (net path) — mindustry.net.NetworkIO.loadWorld port (W17-A8).
 *
 * The multiplayer world stream (WorldStream id=2, zlib-inflated) is NOT a
 * .msav save: NetworkIO.writeWorld (NetworkIO.java L42-69) writes the same
 * reader chain as SaveVersion but WITHOUT the region wrappers and WITHOUT the
 * meta/entities regions. loadWorld (Java L71-106) reads it directly:
 *
 *   readDataPatches(stream, new SaveReadState(world.context))   // rules stay null here
 *   rules      = JsonIO.read(Rules, readUTF)                    // ← plain read, no readRules extras
 *   mapLocales = JsonIO.read(MapLocales, readUTF)               // stored raw (port gap)
 *   map        = new Map(readStringMap)
 *   wave i32, wavetime f32, tick f64, rand.seed0/seed1 i64
 *   player: i32 id + PlayerComp.read (rev 2 wire) + add()
 *   readContentHeader, readMap(ctx), readTeamBlocks, readMarkers, readCustomChunks
 *
 * PlayerComp rev 2 wire (annotations revisions/PlayerComp/2.json + TypeIO):
 *   [s revision][admin b][boosting b][color i32 rgba8888][lastCommand ub,255=null]
 *   [mouseX f][mouseY f][name: b1+writeUTF|b0][selectedBlock s16 -1=null]
 *   [selectedRotation i32][shooting b][team b][typing b]
 *   [unit: b 0=null/1=blockUnit(tile i32 pos)/2=unit(i32 id)][x f][y f]
 *
 * Port gaps (documented): the port Player has no x/y/mouse/typing fields —
 * x/y are stashed in `netViewPos` (consumed by the join flow to place the
 * camera, the Java analog being player.set + the camera-follow update);
 * mapLocales and the RNG seeds are consumed and discarded.
 */
import { ByteBuf, readUTFBytes } from '@/game/arc/util/io';
import { inflate } from '@/game/arc/util/deflate';
import { Time } from '@/game/arc/util/time';
import {
  SaveIO,
  SaveReadState,
  wrapBytes,
  readStringMap,
} from '@/game/mindustry/io/saveio';
import { content } from '@/game/mindustry/core/content';
import { GameRules, state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Groups } from '@/game/mindustry/entities/groups';
import { Team } from '@/game/mindustry/core/teams';
import { Color } from '@/game/arc/graphics/color';
import { world } from '@/game/mindustry/world/world';
import type { GameMapInfo } from '@/game/mindustry/core/state';

/** PlayerComp x/y from the last net world load (see header). */
export let netViewPos: { x: number; y: number } | null = null;

/** PlayerComp unit reference from the last net world load (type + id). */
export let netPlayerUnit: { type: number; id: number } | null = null;

/** Raw MapLocales JSON from the last net world load (unused by the port). */
export let netMapLocales: string = '{}';

function resetNetPlayerStash(): void {
  netViewPos = null;
  netPlayerUnit = null;
  netMapLocales = '{}';
}

/**
 * Reads one PlayerComp (rev 2) from the stream and applies it to Vars.player.
 * Byte-exact with PlayerComp.read + the TypeIO field writers the annotation
 * processor generates (EntityIO.java io() mapping).
 */
function readNetPlayer(stream: ByteBuf): void {
  const player = Vars.player;
  const revision = stream.readShort();
  if (revision !== 2) {
    throw new Error(`unsupported PlayerComp revision ${revision} (expected 2)`);
  }
  player.admin = stream.readBool(); // admin
  player.boosting = stream.readBool(); // boosting
  const colorPacked = stream.readInt() >>> 0; // color rgba8888
  player.color = new Color().rgba8888(colorPacked);
  stream.readByte(); // lastCommand (ub; 255 = null) — not ported
  stream.readFloat(); // mouseX — not ported
  stream.readFloat(); // mouseY — not ported
  const nameExists = stream.readByte(); // name: TypeIO.writeString
  if (nameExists !== 0) {
    player.name = readUTFBytes(stream);
  }
  stream.readShort(); // selectedBlock (s16, -1 = null) — not ported
  stream.readInt(); // selectedRotation — not ported
  stream.readBool(); // shooting — not ported
  player.team = Team.get(stream.readByte()); // team
  stream.readBool(); // typing — not ported
  const unitType = stream.readByte(); // unit: TypeIO.writeUnit
  const unitId = stream.readInt();
  if (unitType !== 0) netPlayerUnit = { type: unitType, id: unitId };
  const x = stream.readFloat();
  const y = stream.readFloat();
  netViewPos = { x, y };
}

/**
 * NetworkIO.loadWorld (Java L71-106) over the RAW (already inflated) world
 * bytes. Throws on any wire deviation — the caller maps that to the vanilla
 * "@error.mismatch" dialog exactly like Net.showError's LZ4/EOF branch.
 */
export function loadWorldFromBytes(raw: Uint8Array): void {
  resetNetPlayerStash();
  Time.clear(); // Java: Time.clear() at loadWorld start

  const stream = wrapBytes(raw);
  const saveState = new SaveReadState(world.context);
  const reader = SaveIO.getSaveWriter();

  try {
    // data patches first — rules can involve patched content (Java L74)
    reader.readDataPatches(stream, saveState);

    // rules: plain JsonIO read — NO SaveVersion.readRules sector logic here
    state.rules = GameRules.fromJson(readUTFBytes(stream));

    // mapLocales — stored raw (no MapLocales model in the port)
    netMapLocales = readUTFBytes(stream);

    // state.map = new Map(readStringMap)
    const tags = readStringMap(stream);
    const mapInfo: GameMapInfo = { name: tags.get('name') ?? 'Unknown', tags: Object.fromEntries(tags) };
    state.map = mapInfo;

    state.wave = stream.readInt();
    state.wavetime = stream.readFloat();
    state.tick = stream.readDouble();
    stream.readLong(); // GlobalVars.rand.seed0 — no global RNG in the port
    stream.readLong(); // GlobalVars.rand.seed1

    // player (Java: Groups.clear(); player.reset(); read; id; add())
    Groups.clear();
    const id = stream.readInt();
    readNetPlayer(stream);
    Vars.player.id = id;

    reader.readContentHeader(stream);
    reader.readMap(stream, world.context);
    reader.readTeamBlocks(stream);
    reader.readMarkers(stream);
    // v159.7 reference: readCustomChunks(stream) — writeWorld's net path calls
    // writeCustomChunks(stream, true) (net-filtered, NetworkIO.java L65).
    // Cross-revision tolerance (empirical, build-159.0 server): servers older
    // than the 159.7 revision write NOTHING after the markers region — a real
    // v159.7 client would hit EOFException here and error.mismatch out; the
    // port instead treats an exhausted stream as "0 custom chunks" so those
    // servers stay joinable (documented deviation, W17-A8).
    if (stream.remaining > 0) {
      reader.readCustomChunks(stream);
    }
  } finally {
    content.setTemporaryMapper(null);
  }
}

/**
 * NetworkIO.loadWorld(new InflaterInputStream(stream)) — the NetClient
 * WorldStream handler entry (NetClient.java L145-149): inflate (RFC1950 zlib,
 * same as FastDeflaterOutputStream output) then loadWorldFromBytes.
 */
export async function loadWorldFromZlib(zlibBytes: Uint8Array): Promise<void> {
  const raw = await inflate(zlibBytes);
  loadWorldFromBytes(raw);
}

/** Test/diagnostic hook reset (unused by the game flow). */
export function resetNetworkIOStash(): void {
  resetNetPlayerStash();
}

void netMapLocales;
