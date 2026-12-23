/**
 * remote-registry.ts — dynamic registration + transparent passthrough for
 * Java-mod custom @Remote network packets (W27-B3).
 *
 * Java reference (v160.8, line-level):
 *  - `@Remote` annotation: annotations/src/main/java/mindustry/annotations/
 *    Annotations.java L232-253 — `targets` (Loc; who may INVOKE the method:
 *    server = server→client, client = client→server, both), `variants`
 *    (one/all player targeting, server-side only), `called` (Loc; where the
 *    method ALSO runs locally), `forward` (server re-broadcasts a client's
 *    invocation to the other clients), `unreliable` (UDP instead of TCP),
 *    `priority` (low/normal/high).
 *  - Annotation processor: annotations/.../remote/RemoteProcess.java L24-73
 *    (validation: targets≠none; client-invoked methods MUST have Player as
 *    param 0; packet class name = capitalize(method)+"CallPacket", collision
 *    counter 2,3…, L53-58) and remote/CallGenerator.java:
 *      · makeWriter L108-153 — per-param `WRITE.b/s/i/l/f/d/bool` for
 *        primitives, TypeIO serializers otherwise; param 0 is SKIPPED on the
 *        wire when `!where.isServer` (the caller player is implicit), and for
 *        `where == both` the player param is written only by the SERVER /
 *        read only by the CLIENT (writePlayerSkipCheck L128-150 / L187-217).
 *      · makeReader L156-221 — `read(READ, LENGTH)` stashes the raw payload
 *        (`DATA = READ.b(LENGTH)`); `handled()` re-buffers BAIS and parses.
 *      · writeCallMethod L224-349 — local call when `called` matches (or net
 *        inactive), then `if(checkString(where))` gates the actual
 *        `net.send(packet, !unreliable)`.
 *      · writeHandleMethod L359-394 — receive handler: client runs the
 *        method body; server resolves `con.player` for the implicit param 0
 *        and may forward (L388-391).
 *  - Packet id allocation: core/src/mindustry/net/Net.java L46-57 — static
 *    block registers StreamBegin(0), StreamChunk(1), WorldStream(2),
 *    ConnectPacket(3), AssetRequirementStream(4), AssetStream(5),
 *    TextureStream(6), then `Call.registerPackets()` (the 166 generated
 *    @Remote packets, ids 7..172 in v160.8 — 173 entries total, W21-A8
 *    reflection dump, see packet-io.ts header). `registerPacket` (L60-67)
 *    assigns `packetProvs.size` — mods that carry generated CallPacket
 *    classes register AFTER the core set at runtime. Ids are ONE BYTE
 *    (getPacketId→byte L73-77, newPacket `id & 0xff` L79-81) — the dynamic
 *    segment is therefore 173..255 (83 slots).
 *  - Receive direction gating: CallGenerator L59-66 `allow(server)`: a
 *    targets=server packet is allowed only on the CLIENT, targets=client
 *    only on the SERVER, targets=both on both (Packet.allow default true,
 *    Packet.java L25-27; checked in ArcNetProvider.PacketSerializer.read
 *    L512-513).
 *  - Client receive priority queueing: Net.handleClientReceived L284-334 —
 *    `clientLoaded || priorityHigh` → dispatch now; `normal` → queued until
 *    setClientLoaded; `low` → dropped while unloaded. Priorities are ints
 *    low=0/normal=1/high=2 (Packet.java L16-20).
 *  - TypeIO wire formats (core/src/mindustry/io/TypeIO.java): writeString
 *    L1241-1248 ([b 1][u16 len][modified-UTF-8] / [b 0] null), writeEntity
 *    L554-560 (i32 id, -1 null), writeBuilding L562-564 (i32 pos), writeBlock
 *    L578-585 (s16 id, -1 null), writeItem L1214-1221, writeLiquid L1197-1203,
 *    writeUnitType L1142-1148, writeEffect L1150-1156 (s16 write / us read —
 *    upstream quirk mirrored), writeBulletType L1206-1211, writeTeam L1126-1132
 *    (b id, 0 null), writeColor L1158-1160 (i32 rgba), writeBytes L1280-1286
 *    (s16 len + raw).
 *
 * Port integration: net-client.ts routes unknown packet ids here (W27-B3 hook
 * in handleFrame) and wires the transport context (setRemoteNetContext) —
 * the registry itself is transport-agnostic and headless-safe, so the B4 JVM
 * interpreter drives mod Call invocations through invokeRemote() and B5 can
 * drive route/encode/decode directly. Serialization uses arc/util/io.ts
 * Writes/Reads (b() is SIGNED, W26 fix — Java Reads.b() semantics).
 *
 * Documented deviations (full list in agent-ctx/pipeline/W27-B3-REMOTE.md):
 *  - Unknown/unregistered packet ids are dropped GRACEFULLY (log) instead of
 *    Java's IndexOutOfBounds→ArcNetException connection error; the port
 *    already discards unported in-world packets the same way.
 *  - `unreliable` packets are sent over TCP (the bridge relays UDP datagrams
 *    only for the arc handshake/keepalive; arc UDP game-packet framing is
 *    future work). The flag is kept on the declaration + passed to the
 *    transport context.
 *  - `forward`/`variants` are declaration metadata (server-side hosting is
 *    not implemented in the browser port).
 */

import { ByteBuf, Reads, Writes } from '@/game/arc/util/io';
import { Log } from '@/game/arc/util/struct';

// ---------------------------------------------------------------------------
// @Remote annotation semantics (Annotations.java L184-253)
// ---------------------------------------------------------------------------

/** Loc — who may invoke / where it runs locally (Annotations.java L194-211). */
export type RemoteLoc = 'server' | 'client' | 'both' | 'none';

/** Variant — one/all player targeting for server-invoked methods (L213-227). */
export type RemoteVariant = 'one' | 'all' | 'both';

/** PacketPriority ordinal order (Annotations.java L184-191). */
export type RemotePriority = 'low' | 'normal' | 'high';

/** Packet priority ints (Packet.java L16-20). */
export const REMOTE_PRIORITY_LOW = 0;
export const REMOTE_PRIORITY_NORMAL = 1;
export const REMOTE_PRIORITY_HIGH = 2;

/**
 * Parameter wire types. Decoded values are WIRE-LEVEL (numbers / strings /
 * booleans / bigint / Uint8Array), not resolved game objects — Java's
 * readEntity/readBlock resolve against Groups/content, which is the job of
 * the caller (B4 interpreter shim / mod handler), not the registry.
 */
export type RemoteParamType =
  | 'boolean' | 'byte' | 'short' | 'int' | 'long' | 'float' | 'double'
  /** TypeIO.writeString — [b exists][u16 len][modified-UTF-8]. */
  | 'string'
  /** TypeIO.writeEntity — i32 id, -1 = null. Also used for Player params. */
  | 'entity'
  /** Implicit caller-player slot (targets=client/both param 0). Never on the wire from this side. */
  | 'player'
  /** TypeIO.writePosEntity — i32 id. */
  | 'posEntity'
  /** TypeIO.writeBuilding — i32 tile pos. */
  | 'building'
  /** TypeIO.writeBlock — s16 id, -1 = null. */
  | 'block'
  /** TypeIO.writeItem — s16 id, -1 = null. */
  | 'item'
  /** TypeIO.writeLiquid — s16 id, -1 = null. */
  | 'liquid'
  /** TypeIO.writeUnitType — s16 id. */
  | 'unitType'
  /** TypeIO.writeEffect — s16 id (read is unsigned, upstream quirk). */
  | 'effect'
  /** TypeIO.writeBulletType — s16 id. */
  | 'bulletType'
  /** TypeIO.writeTeam — b id, 0 = null. */
  | 'team'
  /** TypeIO.writeColor — i32 rgba8888. */
  | 'color'
  /** TypeIO.writeBytes — s16 length + raw bytes. */
  | 'bytes';

export interface RemoteParam {
  type: RemoteParamType;
  /** Parameter name (diagnostics / signature strings). */
  name: string;
}

/** One @Remote-declared method (mirrors the Java annotation fields). */
export interface RemoteMethodDeclaration {
  /** Method name — the Java identity used by Call.<name>(...). */
  name: string;
  params: RemoteParam[];
  /** Default 'server' (Annotations.java L234). */
  targets?: RemoteLoc;
  /** Default 'all' (L237). Server-side metadata in the port. */
  variants?: RemoteVariant;
  /** Default 'none' (L240) — where the method also runs locally. */
  called?: RemoteLoc;
  /** Default false (L243). Server-side metadata. */
  forward?: boolean;
  /** Default false (L249). Sent over TCP here (documented deviation). */
  unreliable?: boolean;
  /** Default 'normal' (L252). */
  priority?: RemotePriority;
  /** Receive handler (server→client arrival on this client). */
  onReceive?: RemoteReceiveHandler;
  /** Local-invocation handler (the `called` semantics body). */
  onLocal?: (args: RemoteArgValue[]) => void;
  /**
   * RAW receive mode (W27-B4 interpreter path): when set, route() hands the
   * UNDECODED payload bytes to this handler instead of running the signature
   * codec — for real mod packets whose read()/handled()/handleClient() is
   * Java bytecode executed by the JVM interpreter (B1 research §2: e.g.
   * NewHorizon's *CallPacket classes registering via their own static
   * Net.registerPacket calls). Params are then documentation-only.
   */
  onRawReceive?: (data: Uint8Array, meta: RemoteCallContext) => void;
}

export type RemoteArgValue = number | bigint | boolean | string | Uint8Array | null;

/** Receive dispatch metadata (packet id + payload length). */
export interface RemoteCallContext {
  id: number;
  length: number;
}

export type RemoteReceiveHandler = (args: RemoteArgValue[], meta: RemoteCallContext) => void;

/** Registration result handle (what B4/B5 keep). */
export interface RemoteMethodHandle {
  /** Assigned dynamic packet id (173..255). */
  id: number;
  name: string;
  /** Java-style generated packet class name: capitalize(name)+"CallPacket"[N]. */
  packetName: string;
  targets: RemoteLoc;
  variants: RemoteVariant;
  called: RemoteLoc;
  forward: boolean;
  unreliable: boolean;
  priority: RemotePriority;
  params: RemoteParam[];
  onReceive: RemoteReceiveHandler | null;
  onLocal: ((args: RemoteArgValue[]) => void) | null;
  /** RAW mode handler (undecoded bytes) — mutually exclusive with onReceive use. */
  onRawReceive: ((data: Uint8Array, meta: RemoteCallContext) => void) | null;
  /** Human-readable signature, e.g. modCustomFx(float x, float y, string fxName). */
  signature: string;
}

// ---------------------------------------------------------------------------
// Packet id strategy (Net.java L46-81)
// ---------------------------------------------------------------------------

/**
 * v160.8 core packet count: 7 framework packets (Net.java L46-53) + 166
 * generated CallPackets (Call.registerPackets, L56) = 173 entries → core ids
 * 0..172. Evidence: W21-A8 reflection dump of mindustry.net.Net.packetToId
 * (packet-io.ts header, /tmp/W21-A8-v160.8-packet-ids.txt, 173 entries).
 */
export const CORE_PACKET_COUNT = 173;

/** First dynamic (mod) packet id — directly after the v160.8 core range. */
export const FIRST_DYNAMIC_PACKET_ID = CORE_PACKET_COUNT;

/** Java packet ids are a single byte (Net.getPacketId → byte; newPacket id&0xff). */
export const MAX_PACKET_ID = 255;

// ---------------------------------------------------------------------------
// Param codec — CallGenerator.makeWriter/makeReader byte formats
// ---------------------------------------------------------------------------

function num(v: RemoteArgValue): number {
  // bigint → Number (safe for |v| < 2^53); boolean/null → their numeric form.
  return typeof v === 'bigint' ? Number(v) : Number(v as number | boolean | string | null);
}

function encodeParam(w: Writes, type: RemoteParamType, v: RemoteArgValue): void {
  switch (type) {
    case 'boolean': w.bool(v === true); break;
    case 'byte': w.b(num(v) | 0); break;                 // signed (Java Writes.b)
    case 'short': w.s(num(v) | 0); break;
    case 'int': w.i(num(v) | 0); break;
    case 'long': w.l(v === null || v === undefined ? 0n : BigInt(v as bigint | number)); break;
    case 'float': w.f(num(v)); break;
    case 'double': w.d(num(v)); break;
    case 'string':
      // TypeIO.writeString L1241-1248: b(1)+writeUTF / b(0) null.
      if (v !== null && v !== undefined) { w.b(1); w.str(v as string); } else { w.b(0); }
      break;
    case 'player':
    case 'entity': w.i(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'posEntity': w.i(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'building': w.i(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'block': w.s(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'item': w.s(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'liquid': w.s(v === null || v === undefined ? -1 : num(v) | 0); break;
    case 'unitType': w.s(num(v) | 0); break;
    case 'effect': w.s(num(v) | 0); break;               // writeEffect L1150: write.s
    case 'bulletType': w.s(num(v) | 0); break;
    case 'team': w.b(v === null || v === undefined ? 0 : num(v) | 0); break;
    case 'color': w.i(num(v) | 0); break;
    case 'bytes': {
      const arr = v as Uint8Array | null;
      const data = arr ?? new Uint8Array(0);
      w.s(data.length);                                   // writeBytes L1281: s16 length
      w.bytes(data);
      break;
    }
  }
}

function decodeParam(r: Reads, type: RemoteParamType): RemoteArgValue {
  switch (type) {
    case 'boolean': return r.bool();
    case 'byte': return r.b();                             // SIGNED (W26 fix = Java Reads.b)
    case 'short': return r.s();
    case 'int': return r.i();
    case 'long': return r.l();
    case 'float': return r.f();
    case 'double': return r.d();
    case 'string': {
      const exists = r.b();
      if (exists !== 0) return r.str();                    // readString L1250-1257
      return null;
    }
    case 'player':
    case 'entity': return r.i();
    case 'posEntity': return r.i();
    case 'building': return r.i();
    case 'block': return r.s();
    case 'item': return r.s();
    case 'liquid': return r.s();
    case 'unitType': return r.s();
    case 'effect': return r.s() & 0xffff;                 // readEffect L1154: read.us()
    case 'bulletType': return r.s();
    case 'team': return r.b();                             // readTeam L1131: read.b()
    case 'color': return r.i();
    case 'bytes': {
      const len = r.s();                                  // readBytes L1284
      return len > 0 ? r.bytes(len) : new Uint8Array(0);
    }
  }
}

/** Wraps received payload bytes in a ByteBuf (read side of the codec). */
function byteBufFrom(data: Uint8Array): ByteBuf {
  const bb = new ByteBuf(Math.max(data.length, 1));
  if (data.length > 0) bb.buffer.set(data);
  bb.length = data.length;
  return bb;
}

// ---------------------------------------------------------------------------
// Transport context — wired by net-client.ts (dependency inversion: the
// registry never imports the net client, so it stays headless-testable).
// ---------------------------------------------------------------------------

export interface RemoteNetContext {
  /** Net.active() (Net.java L390-392) — a multiplayer connection is live. */
  netActive(): boolean;
  /** Net.client() (L404-406) — this endpoint is the client side. */
  isClient(): boolean;
  /** Net.clientLoaded (setClientLoaded, Net.java L148-159). */
  clientLoaded(): boolean;
  /**
   * Send one framed game packet. `reliable` mirrors Java `net.send(packet,
   * !unreliable)` (CallGenerator L341). Returns whether it was sent.
   */
  sendPacket(id: number, payload: Uint8Array, reliable: boolean): boolean;
}

/** Queued packet awaiting clientLoaded (Net.packetQueue, Net.java L331-333). */
interface QueuedRemote {
  handle: RemoteMethodHandle;
  data: Uint8Array;
}

// ---------------------------------------------------------------------------
// RemotePacketRegistry
// ---------------------------------------------------------------------------

export interface RegisterRemoteOptions {
  /**
   * Pin an explicit dynamic id (e.g. mirror a server's mod registration
   * order). Must be in FIRST_DYNAMIC_PACKET_ID..MAX_PACKET_ID; default:
   * first free id scanning upward (Java registerPacket appends sequentially).
   */
  id?: number;
}

export class RemotePacketRegistry {
  private byName = new Map<string, RemoteMethodHandle>();
  private byId = new Map<number, RemoteMethodHandle>();
  private packetNames = new Set<string>();
  private queue: QueuedRemote[] = [];
  private context: RemoteNetContext | null = null;
  /** Diagnostics: packets routed to handlers. */
  routed = 0;
  /** Diagnostics: packets dropped (unknown id / bad direction / decode error). */
  dropped = 0;

  /** Registers one mod @Remote method; returns its handle. Throws on error. */
  register(decl: RemoteMethodDeclaration, opts: RegisterRemoteOptions = {}): RemoteMethodHandle {
    const name = decl.name;
    if (typeof name !== 'string' || name.length === 0) {
      throw new Error('remote method name is required');
    }
    if (this.byName.has(name)) {
      throw new Error(`@Remote method '${name}' is already registered`);
    }
    const targets: RemoteLoc = decl.targets ?? 'server';
    if (targets === 'none') {
      // RemoteProcess.java L49-51: "A @Remote method's targets() cannot be equal to 'none'"
      throw new Error(`@Remote method '${name}': targets cannot be 'none'`);
    }
    const params = decl.params ?? [];
    if (targets !== 'server' && (params.length === 0 || params[0]!.type !== 'player')) {
      // RemoteProcess→CallGenerator L239-249: client-invoked methods must have
      // a first parameter of type Player.
      throw new Error(
        `@Remote method '${name}': targets='${targets}' requires a Player first parameter`,
      );
    }

    // Dynamic packet id assignment (Net.registerPacket L60-67: sequential;
    // mods register after the 173 core entries).
    let id: number;
    if (opts.id !== undefined) {
      if (!Number.isInteger(opts.id)) throw new Error(`@Remote '${name}': id must be an integer`);
      if (opts.id < FIRST_DYNAMIC_PACKET_ID || opts.id > MAX_PACKET_ID) {
        throw new Error(
          `@Remote '${name}': dynamic packet id ${opts.id} is outside `
          + `${FIRST_DYNAMIC_PACKET_ID}..${MAX_PACKET_ID} (0..${CORE_PACKET_COUNT - 1} is the core range)`,
        );
      }
      if (this.byId.has(opts.id)) {
        throw new Error(`@Remote '${name}': packet id ${opts.id} already in use`);
      }
      id = opts.id;
    } else {
      id = -1;
      for (let cand = FIRST_DYNAMIC_PACKET_ID; cand <= MAX_PACKET_ID; cand++) {
        if (!this.byId.has(cand)) { id = cand; break; }
      }
      if (id === -1) {
        throw new Error(
          `@Remote '${name}': dynamic packet id space exhausted `
          + `(${FIRST_DYNAMIC_PACKET_ID}..${MAX_PACKET_ID})`,
        );
      }
    }

    // Java packet class naming (RemoteProcess.java L53-58): capitalize(name)
    // + "CallPacket", collision counter 2,3,… appended.
    let packetName = name.charAt(0).toUpperCase() + name.slice(1) + 'CallPacket';
    let index = 1;
    while (this.packetNames.has(packetName + (index === 1 ? '' : String(index)))) index++;
    if (index !== 1) packetName += String(index);
    this.packetNames.add(packetName);

    const handle: RemoteMethodHandle = {
      id,
      name,
      packetName,
      targets,
      variants: decl.variants ?? 'all',
      called: decl.called ?? 'none',
      forward: decl.forward ?? false,
      unreliable: decl.unreliable ?? false,
      priority: decl.priority ?? 'normal',
      params,
      onReceive: decl.onReceive ?? null,
      onLocal: decl.onLocal ?? null,
      onRawReceive: decl.onRawReceive ?? null,
      signature: signatureOf(name, params),
    };
    this.byName.set(name, handle);
    this.byId.set(id, handle);
    Log.info(
      'remote',
      `registered @Remote '${handle.signature}' -> packet id ${id} (${packetName}, `
      + `targets=${targets}, called=${handle.called}, unreliable=${handle.unreliable}, `
      + `priority=${handle.priority})`,
    );
    return handle;
  }

  /** Removes one method (and its packet name + id). */
  unregister(name: string): boolean {
    const h = this.byName.get(name);
    if (h === undefined) return false;
    this.byName.delete(name);
    this.byId.delete(h.id);
    this.packetNames.delete(h.packetName);
    this.queue = this.queue.filter((q) => q.handle !== h);
    return true;
  }

  /** Clears everything (registry + queue); the transport context is kept. */
  reset(): void {
    this.byName.clear();
    this.byId.clear();
    this.packetNames.clear();
    this.queue.length = 0;
    this.routed = 0;
    this.dropped = 0;
  }

  lookup(name: string): RemoteMethodHandle | null {
    return this.byName.get(name) ?? null;
  }

  byPacketId(id: number): RemoteMethodHandle | null {
    return this.byId.get(id) ?? null;
  }

  /** All registered methods (registration order preserved). */
  methods(): RemoteMethodHandle[] {
    return [...this.byName.values()];
  }

  /** Binds/updates the receive + local handlers (B4 binds after class exec). */
  setHandlers(
    name: string,
    handlers: { onReceive?: RemoteReceiveHandler; onLocal?: (args: RemoteArgValue[]) => void },
  ): boolean {
    const h = this.byName.get(name);
    if (h === undefined) return false;
    if (handlers.onReceive !== undefined) h.onReceive = handlers.onReceive;
    if (handlers.onLocal !== undefined) h.onLocal = handlers.onLocal;
    return true;
  }

  setContext(ctx: RemoteNetContext): void {
    this.context = ctx;
  }

  /**
   * Encodes the packet payload for args (the client-side write —
   * CallGenerator.makeWriter: param 0 is skipped when targets != 'server',
   * i.e. the caller player is implicit).
   */
  encodePayload(h: RemoteMethodHandle, args: RemoteArgValue[]): Uint8Array {
    const bb = new ByteBuf(64);
    const w = new Writes(bb);
    for (let i = 0; i < h.params.length; i++) {
      if (h.targets !== 'server' && i === 0) continue;   // implicit caller player
      encodeParam(w, h.params[i]!.type, args[i] ?? null);
    }
    return bb.bytes;
  }

  /**
   * Decodes a received payload back into args.
   * side='client': targets=server/both packets — ALL params present on the
   * wire (for targets=both the player param 0 IS included; the Java client
   * reads it, CallGenerator L187-190).
   * side='server': targets=client packets — param 0 is implicit (filled with
   * null here; Java fills it from NetConnection.player, L372-381).
   */
  decodePayload(h: RemoteMethodHandle, data: Uint8Array, side: 'client' | 'server' = 'client'): RemoteArgValue[] {
    const r = new Reads(byteBufFrom(data));
    const args: RemoteArgValue[] = [];
    for (let i = 0; i < h.params.length; i++) {
      if (h.targets === 'client' && side === 'server' && i === 0) {
        args.push(null); // the server substitutes con.player
        continue;
      }
      args.push(decodeParam(r, h.params[i]!.type));
    }
    if (r.remaining !== 0) {
      // Java: BufferUnderflow/EOF → ArcNetException ("mismatch"); the port
      // degrades to a decode error the caller treats as a drop.
      throw new Error(
        `@Remote '${h.name}': ${r.remaining} trailing bytes in payload `
        + `(expected exactly ${h.params.length} params)`,
      );
    }
    return args;
  }

  /**
   * Call.<name>(args) — the generated Call method body (CallGenerator
   * writeCallMethod L224-349):
   *  1. local invocation when `called` matches the endpoint (or net is
   *     inactive: `checkString(called) || !net.active()`),
   *  2. network send when `targets` allows THIS side to invoke (client →
   *     targets client/both) and the connection is live.
   * Returns true when anything happened (local call or successful send).
   */
  invoke(name: string, args: RemoteArgValue[]): boolean {
    const h = this.byName.get(name);
    if (h === undefined) return false;
    const ctx = this.context;
    const netActive = ctx !== null && ctx.netActive();
    let did = false;

    // 1. local call (writeCallMethod L262-289): called=both → always;
    //    called=client → net.client() || !net.active(); called=server →
    //    net.server() || !net.active() (net.server() is always false in the
    //    browser port — client-only).
    const called = h.called;
    if (
      h.onLocal !== null && called !== 'none'
      && (called === 'both'
        || (called === 'client' && ((ctx !== null && ctx.isClient()) || !netActive))
        || (called === 'server' && !netActive))
    ) {
      // writeCallMethod L271-279: index 0 uses the local player when
      // where=client — the handler resolves that itself; args pass through.
      try {
        h.onLocal(args);
        did = true;
      } catch (e) {
        Log.err('remote', `@Remote '${name}' local call failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 2. network send (L292-345): the client may invoke targets=client/both.
    const sendable = h.targets === 'client' || h.targets === 'both';
    if (sendable && netActive && ctx !== null) {
      const payload = this.encodePayload(h, args);
      const ok = ctx.sendPacket(h.id, payload, !h.unreliable);
      if (ok) {
        did = true;
      } else {
        Log.warn('remote', `@Remote '${name}': transport refused packet id ${h.id} (not connected?)`);
      }
    }
    return did;
  }

  /**
   * RAW-mode send: like invoke(), but with a prebuilt payload — for W27-B4's
   * interpreter, which produces the wire bytes by executing the mod packet
   * class's own write() bytecode. Direction + connection gating identical
   * to invoke(); no local call (the caller already ran the method body).
   */
  sendRaw(name: string, payload: Uint8Array): boolean {
    const h = this.byName.get(name);
    if (h === undefined) return false;
    const ctx = this.context;
    if (ctx === null || !ctx.netActive()) return false;
    const sendable = h.targets === 'client' || h.targets === 'both';
    if (!sendable) return false;
    return ctx.sendPacket(h.id, payload, !h.unreliable);
  }

  /**
   * Receive-side routing for a decoded game packet with an id that the core
   * client does not handle (net-client handleFrame fall-through). Mirrors
   * Net.handleClientReceived L284-334 + allow() gating:
   *  - unknown id → false (the caller keeps its vanilla discard path; Java
   *    would throw IndexOutOfBounds → connection error — documented port
   *    deviation: graceful drop),
   *  - known id with a direction that cannot arrive on a client
   *    (targets=client) → consumed + dropped (Java allow() would reject),
   *  - priority high → dispatched immediately; normal → queued until
   *    clientLoaded; low → dropped while not loaded,
   *  - dispatch decodes + calls onReceive; decode errors drop the packet
   *    (logged) without killing the connection.
   */
  route(id: number, data: Uint8Array): boolean {
    const h = this.byId.get(id);
    if (h === undefined) return false;

    // allow() direction gate (CallGenerator L59-66 + ArcNetProvider L513).
    if (h.targets === 'client') {
      this.dropped++;
      Log.warn('remote', `packet id ${id} (@Remote '${h.name}') is client→server only — dropped`);
      return true;
    }

    const ctx = this.context;
    const loaded = ctx !== null && ctx.clientLoaded();
    const prio = h.priority === 'high' ? REMOTE_PRIORITY_HIGH : h.priority === 'low' ? REMOTE_PRIORITY_LOW : REMOTE_PRIORITY_NORMAL;

    if (!loaded && prio !== REMOTE_PRIORITY_HIGH) {
      if (prio === REMOTE_PRIORITY_LOW) {
        // Net.java L331-333: low-priority packets are discarded while unloaded.
        this.dropped++;
        return true;
      }
      // normal → queued (Net.java L332: packetQueue.add).
      this.queue.push({ handle: h, data });
      return true;
    }
    this.dispatch(h, data);
    return true;
  }

  /** setClientLoaded(true) flush (Net.java L151-156). */
  notifyClientLoaded(): void {
    const pending = this.queue;
    this.queue = [];
    for (const q of pending) this.dispatch(q.handle, q.data);
  }

  /** Connection teardown: drop the pending queue (Java resets with Net). */
  notifyDisconnected(): void {
    if (this.queue.length > 0) {
      Log.info('remote', `disconnect: dropping ${this.queue.length} queued remote packet(s)`);
    }
    this.queue.length = 0;
  }

  /** Number of packets waiting for clientLoaded (Net.packetQueue size). */
  queued(): number {
    return this.queue.length;
  }

  private dispatch(h: RemoteMethodHandle, data: Uint8Array): void {
    if (h.onRawReceive !== null) {
      // RAW mode (W27-B4): bytes straight to the interpreter-driven handler
      // — the mod packet class's own read()/handleClient() runs there.
      this.routed++;
      try {
        h.onRawReceive(data, { id: h.id, length: data.length });
      } catch (e) {
        this.dropped++;
        Log.warn(
          'remote',
          `packet id ${h.id} (@Remote '${h.name}') raw handler failed: `
          + `${e instanceof Error ? e.message : String(e)}`,
        );
      }
      return;
    }
    if (h.onReceive === null) {
      // Java would still run the method body; with no handler bound the mod
      // is not loaded on this side — graceful no-op (kept as a routed count).
      this.routed++;
      Log.info('remote', `packet id ${h.id} (@Remote '${h.name}') routed: no handler bound (mod logic absent)`);
      return;
    }
    try {
      const args = this.decodePayload(h, data, 'client');
      this.routed++;
      h.onReceive(args, { id: h.id, length: data.length });
    } catch (e) {
      this.dropped++;
      Log.warn(
        'remote',
        `packet id ${h.id} (@Remote '${h.name}') decode failed, dropped: `
        + `${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
}

function signatureOf(name: string, params: RemoteParam[]): string {
  return `${name}(${params.map((p) => `${p.type} ${p.name}`).join(', ')})`;
}

// ---------------------------------------------------------------------------
// Module singleton + convenience API (net-client wires the singleton)
// ---------------------------------------------------------------------------

export const remotePacketRegistry = new RemotePacketRegistry();

/** Registers a mod @Remote method on the singleton. */
export function registerRemoteMethod(
  decl: RemoteMethodDeclaration,
  opts?: RegisterRemoteOptions,
): RemoteMethodHandle {
  return remotePacketRegistry.register(decl, opts);
}

/** Removes a mod @Remote method from the singleton. */
export function unregisterRemoteMethod(name: string): boolean {
  return remotePacketRegistry.unregister(name);
}

/** Call.<name>(args) on the singleton (local-call semantics + send). */
export function invokeRemote(name: string, args: RemoteArgValue[]): boolean {
  return remotePacketRegistry.invoke(name, args);
}

/** RAW-mode send on the singleton (W27-B4 interpreter path, prebuilt bytes). */
export function sendRemoteRaw(name: string, payload: Uint8Array): boolean {
  return remotePacketRegistry.sendRaw(name, payload);
}

/** Receive routing on the singleton — net-client handleFrame hook. */
export function routeRemotePacket(id: number, data: Uint8Array): boolean {
  return remotePacketRegistry.route(id, data);
}

/** Transport context wiring — called once from net-client.ts. */
export function setRemoteNetContext(ctx: RemoteNetContext): void {
  remotePacketRegistry.setContext(ctx);
}

/** net.setClientLoaded(true) flush hook. */
export function remoteNotifyClientLoaded(): void {
  remotePacketRegistry.notifyClientLoaded();
}

/** Connection teardown hook. */
export function remoteNotifyDisconnected(): void {
  remotePacketRegistry.notifyDisconnected();
}

/** Registry diagnostics (mods dialog / console surface). */
export function remoteRegistryStats(): {
  methods: number;
  routed: number;
  dropped: number;
  queued: number;
} {
  return {
    methods: remotePacketRegistry.methods().length,
    routed: remotePacketRegistry.routed,
    dropped: remotePacketRegistry.dropped,
    queued: remotePacketRegistry.queued(),
  };
}
