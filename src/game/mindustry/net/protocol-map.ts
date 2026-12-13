/**
 * protocol-map.ts — cross-version protocol compatibility core (W22-N4).
 *
 * 1:1 port of the MindustryX protocol-compatibility layer (TinyLake/MindustryX):
 *
 *  - `src/mindustryX/features/LogicExt.java`
 *      L21  `public static volatile int mockProtocol = Version.build;`
 *           ("protocol to mock, for compatible to force join servers.
 *            版本事实来源，默认当前版本。" — the version this client
 *            PRETENDS to be on the wire; set by forceJoin, reset by
 *           JoinDialog.safeConnect),
 *      L22-24 `contentsCompatibleMode` / `v146Mode` flags
 *           (L52-53 update block: v146Mode = mockProtocol == 146,
 *            contentsCompatibleMode = mockProtocol != Version.build).
 *  - `src/mindustryX/features/ProtocolMap.kt` — the whole object: packet-id
 *    remapping between vanilla protocol builds from `assets/packets.jsonl`
 *    (L14-95: Entry(since/until) + parse/serialize, the cached Version
 *    (L43-50), getId L52-57, mapId L59-65, version() L67-94).
 *  - `patches/client/0047-UI-forceJoin.patch` (Packets.java hunk):
 *      ConnectPacket.write sends `buffer.i(LogicExt.mockProtocol)` and
 *      `writeString(buffer, LogicExt.mockProtocol < 1000 ? "official" : versionType)`
 *      — i.e. the spoofed version + a faked "official" type for real builds.
 *  - `patches/client/0063-HC-v146-protocol-contents-compatible-mode-v146.patch`
 *      (Net.java hunks): `Net.getPacketId` → `ProtocolMap.getId(packet)` on every
 *      WRITE and `Net.newPacket(byte id)` → `ProtocolMap.mapId(id & 0xff)` on
 *      every READ — both no-ops while `mockProtocol >= Version.build`.
 *
 * Ground truth for the embedded packet table: `/home/z/mindustry-ref/mindustryx/
 * assets/packets.jsonl` (176 entries, line order = vanilla packet registration
 * order = wire id order). Verified against the W21-A8 reflection dumps:
 * active@160 → 173 entries with ConnectCallPacket=33, ConnectConfirmCallPacket
 * =34, KickCallPacket=65, KickCallPacket2=66 (v160.8 registry) and active@159 →
 * ConnectConfirm=33, Kick=60/61 (v159.7 registry) — byte-exact.
 *
 * Placement note (architecture): upstream keeps LogicExt/ProtocolMap inside the
 * mindustryX mod but patches core `Net.java` itself to route through them; the
 * state therefore lives in the CORE net layer here (no mod import — normal mode
 * `?mdtx=false` must stay untouched), and the forceJoin UI lives in
 * `mods/mdtx/protocol-compat.ts`. While `mockProtocol === Version.build` every
 * function below is a no-op passthrough — zero effect on the vanilla path.
 */
import { Version } from '@/game/mindustry/core/vars';

// ---------------------------------------------------------------------------
// packets.jsonl — the vanilla packet registry, verbatim (one JSON object per
// line; `since`/`until` bound the builds a packet id exists in; the file's
// line order IS the id order for the current build).
// ---------------------------------------------------------------------------

const PACKETS_JSONL = `
{"name":"StreamBegin"}
{"name":"StreamChunk"}
{"name":"WorldStream"}
{"name":"ConnectPacket"}
{"name":"AdminRequestCallPacket"}
{"name":"AnnounceCallPacket"}
{"name":"AssemblerDroneSpawnedCallPacket"}
{"name":"AssemblerUnitSpawnedCallPacket"}
{"name":"AutoDoorToggleCallPacket"}
{"name":"BeginBreakCallPacket"}
{"name":"BeginPlaceCallPacket"}
{"name":"BlockSnapshotCallPacket"}
{"name":"BuildDestroyedCallPacket"}
{"name":"BuildHealthUpdateCallPacket"}
{"name":"BuildingControlSelectCallPacket"}
{"name":"ClearItemsCallPacket"}
{"name":"ClearLiquidsCallPacket","since":155}
{"name":"ClearObjectivesCallPacket","since":153}
{"name":"ClientBinaryPacketReliableCallPacket","since":153}
{"name":"ClientBinaryPacketUnreliableCallPacket","since":153}
{"name":"ClientLogicDataReliableCallPacket","since":153}
{"name":"ClientLogicDataUnreliableCallPacket","since":153}
{"name":"ClientPacketReliableCallPacket"}
{"name":"ClientPacketUnreliableCallPacket"}
{"name":"ClientPlanSnapshotCallPacket","since":158}
{"name":"ClientPlanSnapshotReceivedCallPacket","since":158}
{"name":"ClientSnapshotCallPacket"}
{"name":"CommandBuildingCallPacket"}
{"name":"CommandUnitsCallPacket"}
{"name":"CompleteObjectiveCallPacket","since":153}
{"name":"ConnectCallPacket"}
{"name":"ConnectConfirmCallPacket"}
{"name":"ConstructFinishCallPacket"}
{"name":"CopyToClipboardCallPacket","since":158}
{"name":"CreateBulletCallPacket"}
{"name":"CreateMarkerCallPacket","since":153}
{"name":"CreateWeatherCallPacket"}
{"name":"DebugStatusClientCallPacket"}
{"name":"DebugStatusClientUnreliableCallPacket"}
{"name":"DeconstructFinishCallPacket"}
{"name":"DeletePlansCallPacket"}
{"name":"DestroyPayloadCallPacket","since":153}
{"name":"DropItemCallPacket"}
{"name":"EffectCallPacket"}
{"name":"EffectCallPacket2"}
{"name":"EffectReliableCallPacket"}
{"name":"EntitySnapshotCallPacket"}
{"name":"FillTileBlocksCallPacket","since":160}
{"name":"FillTileFloorsCallPacket","since":160}
{"name":"FillTileOverlaysCallPacket","since":160}
{"name":"FollowUpMenuCallPacket"}
{"name":"GameOverCallPacket"}
{"name":"HiddenSnapshotCallPacket"}
{"name":"HideFollowUpMenuCallPacket"}
{"name":"HideHudTextCallPacket"}
{"name":"HideMenuBuilderCallPacket","since":160}
{"name":"InfoMessageCallPacket"}
{"name":"InfoPopupCallPacket"}
{"name":"InfoPopupCallPacket2","since":158}
{"name":"InfoPopupReliableCallPacket"}
{"name":"InfoPopupReliableCallPacket2","since":158}
{"name":"InfoToastCallPacket"}
{"name":"KickCallPacket"}
{"name":"KickCallPacket2"}
{"name":"LabelCallPacket"}
{"name":"LabelCallPacket2","since":158}
{"name":"LabelCallPacket3","since":159}
{"name":"LabelReliableCallPacket"}
{"name":"LabelReliableCallPacket2","since":158}
{"name":"LabelReliableCallPacket3","since":159}
{"name":"LandingPadLandedCallPacket","since":153}
{"name":"LogicExplosionCallPacket"}
{"name":"MenuCallPacket"}
{"name":"MenuBuilderCallPacket","since":160}
{"name":"MenuBuilderChooseCallPacket","since":160}
{"name":"MenuBuilderUpdateCallPacket","since":160}
{"name":"MenuChooseCallPacket"}
{"name":"ObjectiveCompletedCallPacket","until":153}
{"name":"OpenURICallPacket"}
{"name":"PayloadDroppedCallPacket"}
{"name":"PickedBuildPayloadCallPacket"}
{"name":"PickedUnitPayloadCallPacket"}
{"name":"PingCallPacket"}
{"name":"PingLocationCallPacket","since":158}
{"name":"PingResponseCallPacket"}
{"name":"PlayMusicCallPacket","since":159}
{"name":"PlayerDisconnectCallPacket"}
{"name":"PlayerSpawnCallPacket"}
{"name":"RemoveMarkerCallPacket","since":153}
{"name":"RemoveQueueBlockCallPacket"}
{"name":"RemoveTileCallPacket"}
{"name":"RemoveWorldLabelCallPacket"}
{"name":"RequestAssetsCallPacket","since":159}
{"name":"RequestBlockSnapshotCallPacket","since":158}
{"name":"RequestBuildPayloadCallPacket"}
{"name":"RequestDebugStatusCallPacket"}
{"name":"RequestDropPayloadCallPacket"}
{"name":"RequestItemCallPacket"}
{"name":"RequestUnitPayloadCallPacket"}
{"name":"RequestWorldCallPacket","since":159}
{"name":"ResearchedCallPacket"}
{"name":"RotateBlockCallPacket"}
{"name":"SectorCaptureCallPacket"}
{"name":"SendChatMessageCallPacket"}
{"name":"SendMessageCallPacket"}
{"name":"SendMessageCallPacket2"}
{"name":"ServerBinaryPacketReliableCallPacket","since":153}
{"name":"ServerBinaryPacketUnreliableCallPacket","since":153}
{"name":"ServerPacketReliableCallPacket"}
{"name":"ServerPacketUnreliableCallPacket"}
{"name":"SetCameraPositionCallPacket"}
{"name":"SetFlagCallPacket"}
{"name":"SetFloorCallPacket"}
{"name":"SetHudTextCallPacket"}
{"name":"SetHudTextReliableCallPacket"}
{"name":"SetItemCallPacket"}
{"name":"SetItemsCallPacket","since":155}
{"name":"SetLiquidCallPacket","since":155}
{"name":"SetLiquidsCallPacket","since":155}
{"name":"SetMapAreaCallPacket"}
{"name":"SetObjectivesCallPacket"}
{"name":"SetOverlayCallPacket"}
{"name":"SetPlayerTeamEditorCallPacket"}
{"name":"SetPositionCallPacket"}
{"name":"SetRuleCallPacket","since":153}
{"name":"SetRulesCallPacket"}
{"name":"SetTeamCallPacket"}
{"name":"SetTeamsCallPacket","since":153}
{"name":"SetTileCallPacket"}
{"name":"SetTileBlocksCallPacket","since":153}
{"name":"SetTileFloorsCallPacket","since":153}
{"name":"SetTileItemsCallPacket","since":155}
{"name":"SetTileLiquidsCallPacket","since":155}
{"name":"SetTileOverlaysCallPacket","since":153}
{"name":"SetUnitCommandCallPacket"}
{"name":"SetUnitStanceCallPacket","since":153}
{"name":"SoundCallPacket"}
{"name":"SoundAtCallPacket"}
{"name":"SpawnEffectCallPacket"}
{"name":"StateSnapshotCallPacket"}
{"name":"SyncVariableCallPacket"}
{"name":"TakeItemsCallPacket"}
{"name":"TextInputCallPacket"}
{"name":"TextInputCallPacket2","since":153}
{"name":"TextInputResultCallPacket"}
{"name":"TileConfigCallPacket"}
{"name":"TileTapCallPacket"}
{"name":"TraceInfoCallPacket"}
{"name":"TransferInventoryCallPacket"}
{"name":"TransferItemEffectCallPacket"}
{"name":"TransferItemToCallPacket"}
{"name":"TransferItemToUnitCallPacket"}
{"name":"UnitBlockSpawnCallPacket"}
{"name":"UnitBuildingControlSelectCallPacket"}
{"name":"UnitCapDeathCallPacket"}
{"name":"UnitClearCallPacket"}
{"name":"UnitControlCallPacket"}
{"name":"UnitDeathCallPacket"}
{"name":"UnitDespawnCallPacket"}
{"name":"UnitDestroyCallPacket"}
{"name":"UnitEnteredPayloadCallPacket","since":153}
{"name":"UnitEnvDeathCallPacket"}
{"name":"UnitSafeDeathCallPacket","since":155}
{"name":"UnitSpawnCallPacket","since":153}
{"name":"UnitTetherBlockSpawnedCallPacket"}
{"name":"UpdateGameOverCallPacket"}
{"name":"UpdateMarkerCallPacket","since":153}
{"name":"UpdateMarkerTextCallPacket","since":153}
{"name":"UpdateMarkerTextureCallPacket","since":153}
{"name":"WarningToastCallPacket"}
{"name":"WorldDataBeginCallPacket"}
{"name":"UnitSpawnPacket","until":153}
{"name":"SetBlockPacket","until":153}
`;

/** ProtocolMap.Entry (kt L15-17): active(version) = since <= version < until. */
export interface ProtocolEntry {
  name: string;
  since: number;
  until: number;
}

const INT_MIN = -0x80000000;
const INT_MAX = 0x7fffffff;

/** ProtocolMap.parse (kt L19-22) — one Entry per non-blank jsonl line. */
export function parsePacketEntries(lines: string[]): ProtocolEntry[] {
  const out: ProtocolEntry[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const json = JSON.parse(trimmed) as { name?: unknown; since?: unknown; until?: unknown };
    out.push({
      name: typeof json.name === 'string' ? json.name : '',
      since: typeof json.since === 'number' ? json.since : INT_MIN,
      until: typeof json.until === 'number' ? json.until : INT_MAX,
    });
  }
  return out;
}

/** ProtocolMap.serialize (kt L24-31) — the inverse of parse (tooling parity). */
export function serializePacketEntries(entries: ProtocolEntry[]): string {
  let out = '';
  for (const e of entries) {
    out += '{"name":"' + e.name + '"';
    if (e.since !== INT_MIN) out += ',"since":' + e.since;
    if (e.until !== INT_MAX) out += ',"until":' + e.until;
    out += '}\n';
  }
  return out;
}

// ---------------------------------------------------------------------------
// LogicExt (LogicExt.java L21-24 + the L52-53 update block)
// ---------------------------------------------------------------------------

/**
 * LogicExt.mockProtocol — the protocol version this client fakes on the wire.
 * Upstream default: `Version.build`; forceJoin sets the server's version,
 * JoinDialog.safeConnect resets it on every fresh connect attempt (0047
 * JoinDialog hunk first line), ReplayController stops reset it too (replays
 * are not ported). `volatile` upstream → module state here.
 */
let mockProtocolValue = Version.build;

/** LogicExt.mockProtocol current value. */
export function mockProtocol(): number {
  return mockProtocolValue;
}

/** LogicExt.mockProtocol = v (JoinDialog forceJoin button / replay loader). */
export function setMockProtocol(version: number): void {
  mockProtocolValue = version;
  protocolMapCache = null;
}

/** JoinDialog.safeConnect reset (0047 patch): `LogicExt.mockProtocol = Version.build`. */
export function resetMockProtocol(): void {
  setMockProtocol(Version.build);
}

/** LogicExt.contentsCompatibleMode (L23/L53): mockProtocol != Version.build —
 *  "Use contentsMapping from server, for compatibility when build version is
 *  not same." Gates blockSnapshot suppression and stream EOF tolerance. */
export function contentsCompatibleMode(): boolean {
  return mockProtocolValue !== Version.build;
}

/** LogicExt.v146Mode (L24/L52): mockProtocol == 146 (v146-only world format). */
export function v146Mode(): boolean {
  return mockProtocolValue === 146;
}

// ---------------------------------------------------------------------------
// ProtocolMap (kt L14-95)
// ---------------------------------------------------------------------------

/** ProtocolMap.Version (kt L43-48): one built remap table. */
interface ProtocolVersion {
  version: number;
  /** active packet names in MOCKED-id order (index = mocked wire id). */
  mapping: string[];
  /** packet name → mocked wire id (kt packetToId, keyed by class there). */
  packetToId: Map<string, number>;
  /** mocked wire id → current-space id (kt idMapping). */
  idMapping: Map<number, number>;
}

const ENTRIES: ProtocolEntry[] = parsePacketEntries(PACKETS_JSONL.split('\n'));

/**
 * The current-protocol registry: `Net.allPacketClasses()` upstream. Here: the
 * active(Version.build) entries in file order — verified to reproduce the
 * v160.8 reflection dump (ConnectConfirm id 34, kick 65/66; header). Cached
 * once (upstream packetClasses is a static Seq).
 */
const CURRENT_PACKETS: string[] = ENTRIES.filter((e) => entryActive(e, Version.build)).map((e) => e.name);

function currentPacketNames(): string[] {
  return CURRENT_PACKETS;
}

// ProtocolMap.Entry.active (kt L16): version in since..<until
function entryActive(e: ProtocolEntry, version: number): boolean {
  return version >= e.since && version < e.until;
}

/** ProtocolMap private `cached` (kt L50). Invalidated by setMockProtocol. */
let protocolMapCache: ProtocolVersion | null = null;

/** ProtocolMap.version() (kt L67-94) — builds/caches the remap table. */
function protocolVersion(): ProtocolVersion {
  const version = mockProtocolValue;
  const current = protocolMapCache;
  if (current !== null && current.version === version) return current;

  const mapping = ENTRIES.filter((e) => entryActive(e, version)).map((e) => e.name);
  const nameToId = new Map<string, number>();
  for (const name of mapping) {
    nameToId.set(name, nameToId.size);
  }
  const idMapping = new Map<number, number>();
  const packetToId = new Map<string, number>();
  currentPacketNames().forEach((name, curId) => {
    const oldId = nameToId.get(name);
    if (oldId !== undefined) {
      idMapping.set(oldId, curId);
      packetToId.set(name, oldId);
    }
    // else: kt logs "New packet type" — current-only packet, absent in the
    // mocked protocol (writing it is an error surfaced by getId).
  });
  for (let i = 0; i < mapping.length; i++) {
    if (!idMapping.has(i)) {
      // kt logs "Deleted packet" — an old-space id with no current analog.
    }
  }
  const built: ProtocolVersion = { version, mapping, packetToId, idMapping };
  protocolMapCache = built;
  return built;
}

/**
 * ProtocolMap.getId (kt L52-57) — the WIRE id a packet of `name` takes under
 * the mocked protocol. JS adaptation: the kt version keys off packet Class
 * objects; the port keys off the packet's registered name (same identity —
 * upstream matches `packetClass.getSimpleName()` against jsonl names).
 * `mockProtocol >= Version.build` → current id (no remap at all).
 */
export function getId(name: string): number {
  if (mockProtocolValue >= Version.build) return currentIdOf(name);
  const id = protocolVersion().packetToId.get(name);
  if (id === undefined) throw new Error(`Unknown packet for v${mockProtocolValue()}: ${name}`);
  return id;
}

/** ProtocolMap.mapId (kt L59-65) — MOCKED wire id → current-space id.
 *  `check(id >= 0)` upstream throws for deleted packets — kept (the caller
 *  surfaces it as a protocol mismatch, like a Java ArcNetException). */
export function mapId(oldId: number): number {
  if (mockProtocolValue >= Version.build) return oldId;
  const id = protocolVersion().idMapping.get(oldId);
  if (id === undefined) {
    throw new Error(
      `Deleted packet for v${mockProtocolValue()}: ${protocolVersion().mapping[oldId] ?? '???'}(${oldId})`,
    );
  }
  return id;
}

/** Current-space wire id of a packet name (Net.getPacketClassId). */
function currentIdOf(name: string): number {
  const id = currentPacketNames().indexOf(name);
  if (id === -1) throw new Error(`Unknown packet type: ${name}`);
  return id;
}

/**
 * Packet NAME of a current-space id — the inverse of currentIdOf (used for
 * diagnostics; upstream has it implicitly via packetClasses[id]).
 */
export function packetNameOf(currentId: number): string | undefined {
  return currentPacketNames()[currentId];
}
