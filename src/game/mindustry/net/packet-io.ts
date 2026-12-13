/**
 * Packet IO — the wire layer of mindustry.net over the bridge (W17-A8).
 *
 * Byte-exact port of:
 *  - arc net TcpConnection framing (NetSerializer.java L25-36: every TCP
 *    object is prefixed with a big-endian u16 length),
 *  - ArcNetProvider.PacketSerializer (L488-577): framework messages
 *    ([0xfe][fwid][...], written by writeFramework L601-626) and game packets
 *    ([u8 id][u16 uncompressedLength][u8 compression][payload]; compression=1
 *    is an LZ4 *block*, exempt for StreamChunk, only used ≥36 bytes),
 *  - arc FrameworkMessage ids: Ping=0, DiscoverHost=1, KeepAlive=2,
 *    RegisterUDP=3, RegisterTCP=4 (ArcNetProvider L590-631),
 *  - net.Packets ids (Net.java static block L46-56 + Call.registerPackets
 *    order): the CallPacket ids are assigned alphabetically by the @Remote
 *    annotation processor and SHIFT BETWEEN RELEASES when new packets are
 *    added. W21-A8 extracted the registry of BOTH release jars by reflection
 *    (mindustry.net.Net.packetToId dump; evidence:
 *    /tmp/W21-A8-v160.8-packet-ids.txt, 173 entries):
 *      v159.7: 33 ConnectConfirm, 60/61 kick pair;
 *      v160.8: 33 ConnectCall, 34 ConnectConfirm, 65/66 kick pair —
 *      base ids 0..6 unchanged in both.
 *    The port advertises v160.8 (core/vars.ts Version.build 160), so the
 *    v160.8 registry is authoritative here.
 *    (28 ClientSnapshot, 117 SetPosition, 133 StateSnapshot are v159.7 ids —
 *    in-world sync is unported and only reads them for logging.)
 *
 * LZ4 block decompression is implemented here (no npm packages allowed; the
 * format is the public LZ4 block format — sequences of token/literals/offset/
 * match). Compression only ever needs to be *accepted* by the server, so the
 * writer emits literals-only blocks (valid LZ4, no matches).
 */
import { inflate } from '@/game/arc/util/deflate';

// ---------------------------------------------------------------------------
// Packet ids (Net.java L46-56 + Call order; see header)
// ---------------------------------------------------------------------------

export const PACKET_STREAM_BEGIN = 0;
export const PACKET_STREAM_CHUNK = 1;
export const PACKET_WORLD_STREAM = 2;
export const PACKET_CONNECT = 3;
export const PACKET_ASSET_REQUIREMENT_STREAM = 4;
export const PACKET_ASSET_STREAM = 5;
/** Call.connectConfirm — client→server after the world stream (empty payload).
 *  v160.8 id 34 (v159.7 was 33; sending the stale 33 makes the server parse a
 *  ConnectCallPacket whose payload is missing → read error → disconnect). */
export const PACKET_CONNECT_CONFIRM = 34;
/**
 * Kick packet ↔ method mapping is FIELD-VERIFIED (W22-N2) from three release
 * jars' bytecode (registerPackets order + constant-pool field descriptors):
 * v146 KickCallPacket@47 / v159.x@61 — KickCallPacket.reason is
 * java.lang.String, KickCallPacket2.reason is net.Packets$KickReason. The
 * annotation processor sorts by `name(qualifiedParamTypes)` (RemoteProcess.java
 * L36-37), so kick(java.lang.String) < kick(mindustry.net.Packets.KickReason)
 * ('j' < 'm') → the FIRST id is always kick(String). (The old W21-A8 note
 * “65 Kick(KickReason), 66 Kick(String)” had the pair swapped — the ids were
 * right, the method mapping was not.)
 */
/** Call.kick(String) — TypeIO.writeString payload. v160.8 id 65 (v159.x: 61, v146: 47). */
export const PACKET_KICK_STRING = 65;
/** Call.kick(KickReason) — 1 byte ordinal (TypeIO.writeKick L939-941).
 *  v160.8 id 66 (v159.x: 62, v146: 48). */
export const PACKET_KICK_REASON = 66;

// ---------------------------------------------------------------------------
// Server→client message/dialog packets (W22-N3). Ids from the v160.8 registry
// (Call packets registered alphabetically — see header + mindustryx/assets/
// packets.jsonl, which matches this port's advertised Version.build 160).
// W22-N2 correction: the original W22-N3 count included ObjectiveCompletedCall
// Packets.jsonl entry (`"until":153` — INACTIVE at build 160), shifting every
// id after MenuChoose by +1. Ids below re-verified against the jsonl
// active@160 filter AND the bytecode registry of the v146/v159.x jars:
//   8  AnnounceCallPacket          — Menus.announce(String) → ui.announce
//   36 CopyToClipboardCallPacket  — Menus.copyToClipboard → ui.showConfirm
//   53 FollowUpMenuCallPacket      — Menus.followUpMenu(menuId, title, msg, opts)
//   56 HideFollowUpMenuCallPacket  — Menus.hideFollowUpMenu(menuId)
//   57 HideHudTextCallPacket      — Menus.hideHudText → hudfrag.toggleHudText(false)
//   59 InfoMessageCallPacket      — Menus.infoMessage(msg) → ui.showText("", msg)
//   60 InfoPopupCallPacket         — infoPopup(msg, dur, align, pads) UNRELIABLE(UDP)
//   61 InfoPopupCallPacket2 (158)  — infoPopup(msg, id, dur, align, pads) UNRELIABLE
//   62 InfoPopupReliableCallPacket — infoPopupReliable(…) same wire as 60 (TCP)
//   63 InfoPopupReliableCallPacket2 (158) — …with id, same wire as 61 (TCP)
//   64 InfoToastCallPacket        — Menus.infoToast(msg, dur) → ui.showInfoToast
//   75 MenuCallPacket              — Menus.menu(menuId, title, msg, String[][])
//   79 MenuChooseCallPacket        — Menus.menuChoose(player, menuId, option)
//   80 OpenURICallPacket           — Menus.openURI → ui.showConfirm
//   85 PingLocationCallPacket     — chat "x,y [text]" map ping (since v158)
//   105 SendChatMessageCallPacket  — client→server chat (ChatFragment L236)
//   106 SendMessageCallPacket      — NetClient.sendMessage(msg) 1-arg broadcast
//                                   (both sendMessage packets are reliable TCP —
//                                   no unreliable=true on either NetClient L306/L323)
//   107 SendMessageCallPacket2     — NetClient.sendMessage(msg, unformatted,
//                                   playersender) chat relay
//   115 SetHudTextCallPacket       — Menus.setHudText(msg) UNRELIABLE(UDP)
//   116 SetHudTextReliableCallPacket — same, TCP
//   144 TextInputCallPacket        — Menus.textInput(6-arg)
//   145 TextInputCallPacket2 (153) — Menus.textInput(7-arg, allowEmpty)
//   146 TextInputResultCallPacket  — client→server textInputResult(id, text)
// Overload → packet-name mapping (declaration-sorted): the packet ids are
// assigned in RemoteProcess' `sortComparing(Selement::toString)` order; for
// same-name overloads the sorter compares the parameter type lists, e.g.
// `infoPopup(java.lang.String,f…)` (7-arg, no id) sorts BEFORE
// `infoPopup(java.lang.String,java.lang.String,f…)` (8-arg) → 60 = no-id
// variant, 61 = id variant (matches its `since:158` registry entry).
// Same rule puts kick(java.lang.String) before kick(mindustry.net.…KickReason)
// and sendMessage(java.lang.String) before sendMessage(…,Player) → 1-arg
// overloads always take the unsuffixed packet name.
// ---------------------------------------------------------------------------

/** Menus.announce (mindustry/ui/Menus.java L290-295). */
export const PACKET_ANNOUNCE = 8;
/** Menus.copyToClipboard (L375-380; packet since v158). */
export const PACKET_COPY_TO_CLIPBOARD = 36;
/** Menus.followUpMenu (L150-157). */
export const PACKET_FOLLOW_UP_MENU = 53;
/** Menus.hideFollowUpMenu (L159-163). */
export const PACKET_HIDE_FOLLOW_UP_MENU = 56;
/** Menus.hideHudText (L279-282). */
export const PACKET_HIDE_HUD_TEXT = 57;
/** Menus.infoMessage (L297-302). */
export const PACKET_INFO_MESSAGE = 59;
/** Menus.infoPopup 7-arg, unreliable/UDP (L314-317). */
export const PACKET_INFO_POPUP = 60;
/** Menus.infoPopup 8-arg (with id), unreliable/UDP, since v158 (L304-307). */
export const PACKET_INFO_POPUP_2 = 61;
/** Menus.infoPopupReliable 7-arg (L319-322). */
export const PACKET_INFO_POPUP_RELIABLE = 62;
/** Menus.infoPopupReliable 8-arg (with id), since v158 (L309-312). */
export const PACKET_INFO_POPUP_RELIABLE_2 = 63;
/** Menus.infoToast (L354-359). */
export const PACKET_INFO_TOAST = 64;
/** Menus.menu (L141-148). */
export const PACKET_MENU = 75;
/** Menus.menuChoose (L234-242; client→server variant omits the player). */
export const PACKET_MENU_CHOOSE = 79;
/** Menus.openURI (L368-373). v160.8 id 80. */
export const PACKET_OPEN_URI = 80;
/** Call.pingLocation (InputHandler.java L285-296) — chat "x,y [text]" map ping,
 *  client→server, since v158. v160.8 id 85. */
export const PACKET_PING_LOCATION = 85;
/** NetClient.ping (NetClient.java L402-405) — client→server RTT probe over
 *  TCP ([i64 Time.millis()]; unreliable not set → reliable). v160.8 id 84. */
export const PACKET_PING = 84;
/** NetClient.pingResponse (L407-410) — the server's echoed probe
 *  ([i64 time] → netClient.ping = timeSinceMillis). v160.8 id 86. */
export const PACKET_PING_RESPONSE = 86;
/** NetClient.sendChatMessage (L332-336) — client→server chat send.
 *  v160.8 id 105. */
export const PACKET_SEND_CHAT_MESSAGE = 105;
/** SendMessageCallPacket — NetClient.sendMessage(msg) 1-arg broadcast
 *  (L322-329; @Remote(targets=Loc.server, called=Loc.server) → reliable TCP).
 *  v160.8 id 106. The 1-arg overload sorts before the 3-arg one
 *  (RemoteProcess name(paramTypes) sort) → the UNSUFFIXED packet name. */
export const PACKET_SEND_MESSAGE = 106;
/** SendMessageCallPacket2 — NetClient.sendMessage(msg, unformatted,
 *  playersender) chat relay (L306-320; @Remote(targets=Loc.server,
 *  variants=Variant.both) → reliable TCP). v160.8 id 107. */
export const PACKET_SEND_MESSAGE_2 = 107;
/** Menus.setHudText (L272-277), unreliable/UDP. v160.8 id 115. */
export const PACKET_SET_HUD_TEXT = 115;
/** Menus.setHudTextReliable (L284-288). v160.8 id 116. */
export const PACKET_SET_HUD_TEXT_RELIABLE = 116;
/** NetClient.stateSnapshot (NetClient.java L613-655) — the server's 1s
 *  broadcast (NetServer.sync L1319-1322 → writeStateSnapshot L1130-1150);
 *  @Remote(priority=low, unreliable) → UDP only. v160.8 id 141. */
export const PACKET_STATE_SNAPSHOT = 141;
/** Menus.textInput 6-arg (L244-247). v160.8 id 144. */
export const PACKET_TEXT_INPUT = 144;
/** Menus.textInput 7-arg (allowEmpty), since v153 (L249-260). v160.8 id 145. */
export const PACKET_TEXT_INPUT_2 = 145;
/** Menus.textInputResult (L262-270; client→server variant omits the player).
 *  v160.8 id 146. */
export const PACKET_TEXT_INPUT_RESULT = 146;

/** Framework message tag (signed -2 on the wire). */
export const FRAMEWORK_TAG = 0xfe;

export const FRAMEWORK_PING = 0;
export const FRAMEWORK_DISCOVER_HOST = 1;
export const FRAMEWORK_KEEPALIVE = 2;
export const FRAMEWORK_REGISTER_UDP = 3;
export const FRAMEWORK_REGISTER_TCP = 4;

/** arc TcpConnection keepAliveMillis (TcpConnection.java L16). */
export const TCP_KEEPALIVE_MS = 8000;
/** arc UdpConnection keepAliveMillis (UdpConnection.java L16). */
export const UDP_KEEPALIVE_MS = 19000;
/** arc server-side TCP read timeout (TcpConnection.java L18 timeoutMillis). */
export const TCP_TIMEOUT_MS = 12000;

/** arc Client UDP registration loop cadence: send RegisterUDP, then wait(100)
 *  and resend until the server confirms over TCP (Client.java L166-181). */
export const UDP_REGISTER_INTERVAL_MS = 100;
/** Safety cap for the client-side registration loop (the handshake finishes
 *  in <2s; the join has already failed via ARC_CONNECT_TIMEOUT_MS long before
 *  this - kept so a stalled loop can never outlive the connection). */
export const UDP_REGISTER_TIMEOUT_MS = 20_000;

/** Packets ≥ this length are LZ4-compressed (PacketSerializer.java L565). */
export const LZ4_MIN_LENGTH = 36;

/** The framed TCP keepAlive `00 02 fe 02` (arc TcpConnection prefix). */
export const TCP_KEEPALIVE_FRAME = new Uint8Array([0x00, 0x02, FRAMEWORK_TAG, FRAMEWORK_KEEPALIVE]);

/** The bare UDP keepAlive datagram `fe 02`. */
export const UDP_KEEPALIVE_DATAGRAM = new Uint8Array([FRAMEWORK_TAG, FRAMEWORK_KEEPALIVE]);

/**
 * The RegisterUDP datagram `fe 03 <i32 connectionID>` the client sends over
 * UDP to register its UDP address with the server (arc Client.java L169-171:
 * `registerUDP.connectionID = id; udp.send(registerUDP, udpAddress)`).
 *
 * Wire bytes: ArcNetProvider.PacketSerializer.write puts the framework tag
 * `0xfe` (L552), then writeFramework RegisterUDP puts id byte 3 + i32
 * connectionID (ArcNetProvider.java L603-605). A UDP datagram is a whole
 * un-framed message — UdpConnection.send serializes straight into the
 * datagram (no arc u16 length prefix; that prefix exists only on the TCP
 * stream, NetSerializer.writeLength).
 */
export function buildRegisterUdpDatagram(connectionId: number): Uint8Array {
  const datagram = new Uint8Array(6);
  datagram[0] = FRAMEWORK_TAG;
  datagram[1] = FRAMEWORK_REGISTER_UDP;
  datagram[2] = (connectionId >> 24) & 0xff;
  datagram[3] = (connectionId >> 16) & 0xff;
  datagram[4] = (connectionId >> 8) & 0xff;
  datagram[5] = connectionId & 0xff;
  return datagram;
}

// ---------------------------------------------------------------------------
// KickReason (net/Packets.java L17-22, ordinal order)
// ---------------------------------------------------------------------------

/** KickReason enum names in ordinal order — index = wire ordinal. */
export const KICK_REASONS = [
  'kick', 'clientOutdated', 'serverOutdated', 'banned', 'gameover', 'recentKick',
  'nameInUse', 'idInUse', 'nameEmpty', 'customClient', 'serverClose', 'vote',
  'typeMismatch', 'whitelist', 'playerLimit', 'serverRestarting',
] as const;

export type KickReasonName = (typeof KICK_REASONS)[number];

/** KickReason.quiet flags (only gameover is a quiet reason). */
export function kickReasonQuiet(reason: KickReasonName): boolean {
  return reason === 'gameover';
}

// ---------------------------------------------------------------------------
// TCP frame decoder (arc NetSerializer u16 length prefix)
// ---------------------------------------------------------------------------

/** One decoded TCP frame: either a framework message or a game packet. */
export type TcpFrame =
  | { kind: 'framework'; fwid: number; id: number }
  | { kind: 'packet'; id: number; data: Uint8Array };

/**
 * Incremental TCP stream decoder. Feed arbitrary byte chunks (WebSocket
 * messages from the bridge); complete u16-length-prefixed frames come out.
 * (arc TcpConnection.readObject / NetSerializer.read.)
 */
export class TcpFrameDecoder {
  private buf: Uint8Array = new Uint8Array(0);

  /** Pushes raw bytes; returns every frame that became complete. */
  push(chunk: Uint8Array): TcpFrame[] {
    if (this.buf.length === 0) {
      this.buf = chunk;
    } else {
      const merged = new Uint8Array(this.buf.length + chunk.length);
      merged.set(this.buf, 0);
      merged.set(chunk, this.buf.length);
      this.buf = merged;
    }
    const frames: TcpFrame[] = [];
    for (;;) {
      if (this.buf.length < 2) break;
      const frameLen = (this.buf[0] << 8) | this.buf[1];
      if (frameLen === 0) {
        // 0-length frame = null packet (PacketSerializer.read fix); skip prefix.
        this.buf = this.buf.subarray(2);
        continue;
      }
      if (this.buf.length < 2 + frameLen) break;
      const payload = this.buf.subarray(2, 2 + frameLen);
      this.buf = this.buf.subarray(2 + frameLen);
      const frame = decodeFrameBody(payload);
      if (frame !== null) frames.push(frame);
    }
    return frames;
  }
}

/** PacketSerializer.read on ONE complete (length-stripped) frame. */
export function decodeFrameBody(payload: Uint8Array): TcpFrame | null {
  if (payload.length === 0) return null;
  const id = payload[0];
  if (id === FRAMEWORK_TAG) {
    if (payload.length < 2) return null;
    // Framework ids 0..4; 3/4 carry an i32 connection id.
    const fwid = payload[1];
    let cid = -1;
    if ((fwid === FRAMEWORK_REGISTER_UDP || fwid === FRAMEWORK_REGISTER_TCP) && payload.length >= 6) {
      cid = ((payload[2] << 24) | (payload[3] << 16) | (payload[4] << 8) | payload[5]) | 0;
    }
    return { kind: 'framework', fwid, id: cid };
  }
  if (payload.length < 4) return null;
  const uncompressedLen = (payload[1] << 8) | payload[2];
  const compression = payload[3];
  const body = payload.subarray(4);
  let data: Uint8Array;
  if (compression === 0) {
    data = body;
  } else if (compression === 1) {
    try {
      data = lz4BlockDecompress(body, uncompressedLen);
    } catch (e) {
      throw new Error(`LZ4Exception: ${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    throw new Error(`unknown compression mode ${compression}`);
  }
  if (data.length !== uncompressedLen) {
    // Java's decompressor is length-driven; a mismatch means corrupt framing.
    throw new Error(`packet length mismatch: expected ${uncompressedLen}, got ${data.length}`);
  }
  return { kind: 'packet', id, data };
}

// ---------------------------------------------------------------------------
// Packet framing (client → server)
// ---------------------------------------------------------------------------

/** LZ4 block format, literals-only (valid LZ4; server decompressor accepts). */
export function lz4CompressLiterals(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  const len = data.length;
  if (len < 15) {
    out.push(len << 4);
  } else {
    out.push(0xf0);
    let extra = len - 15;
    while (extra >= 255) {
      out.push(255);
      extra -= 255;
    }
    out.push(extra);
  }
  for (let i = 0; i < len; i++) out.push(data[i]);
  return new Uint8Array(out);
}

/**
 * LZ4 block decompression (LZ4 block format spec). Server→client packets with
 * compression=1 (e.g. player lists, kick strings) use this.
 */
export function lz4BlockDecompress(input: Uint8Array, uncompressedLength: number): Uint8Array {
  const out = new Uint8Array(uncompressedLength);
  let src = 0;
  let dst = 0;
  while (src < input.length) {
    const token = input[src++];
    // literals
    let literalLen = token >> 4;
    if (literalLen === 15) {
      for (;;) {
        if (src >= input.length) throw new Error('truncated literal length');
        const b = input[src++];
        literalLen += b;
        if (b !== 255) break;
      }
    }
    if (src + literalLen > input.length || dst + literalLen > out.length) {
      throw new Error('literal overrun');
    }
    out.set(input.subarray(src, src + literalLen), dst);
    src += literalLen;
    dst += literalLen;
    if (src >= input.length) break; // last sequence has no match
    // match offset
    if (src + 2 > input.length) throw new Error('truncated match offset');
    const offset = input[src] | (input[src + 1] << 8);
    src += 2;
    if (offset === 0 || offset > dst) throw new Error(`invalid match offset ${offset}`);
    // match length
    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      for (;;) {
        if (src >= input.length) throw new Error('truncated match length');
        const b = input[src++];
        matchLen += b;
        if (b !== 255) break;
      }
    }
    let matchPos = dst - offset;
    if (dst + matchLen > out.length) throw new Error('match overrun');
    // byte-by-byte copy: matches may overlap (run-length behavior)
    for (let i = 0; i < matchLen; i++) {
      out[dst++] = out[matchPos++];
    }
  }
  if (dst !== out.length) throw new Error(`decompressed ${dst} of ${out.length}`);
  return out;
}

/**
 * Frames a game packet for TCP exactly like PacketSerializer.write +
 * TcpConnection: [u16 frameLen][u8 id][u16 uncompressedLen][u8 comp][payload].
 * StreamChunk is never compressed (PacketSerializer.java L565-566).
 */
export function buildGamePacketFrame(id: number, payload: Uint8Array, streamChunk = false): Uint8Array {
  const compress = !streamChunk && payload.length >= LZ4_MIN_LENGTH;
  const body = compress ? lz4CompressLiterals(payload) : payload;
  const serLen = 1 + 2 + 1 + body.length;
  const frame = new Uint8Array(2 + serLen);
  frame[0] = (serLen >> 8) & 0xff;
  frame[1] = serLen & 0xff;
  frame[2] = id;
  frame[3] = (payload.length >> 8) & 0xff;
  frame[4] = payload.length & 0xff;
  frame[5] = compress ? 1 : 0;
  frame.set(body, 6);
  return frame;
}

// ---------------------------------------------------------------------------
// Stream payloads (Packets.java L95-128)
// ---------------------------------------------------------------------------

/** StreamBegin.read: [i32 id][i32 total][b type]. */
export function readStreamBegin(data: Uint8Array): { id: number; total: number; type: number } {
  return {
    id: ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) | 0,
    total: ((data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7]) | 0,
    type: data[8],
  };
}

/** StreamChunk.read: [i32 id][u16 len][bytes]. */
export function readStreamChunk(data: Uint8Array): { id: number; chunk: Uint8Array } {
  const id = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) | 0;
  const len = (data[4] << 8) | data[5];
  return { id, chunk: data.subarray(6, 6 + len) };
}

// ---------------------------------------------------------------------------
// misc readers
// ---------------------------------------------------------------------------

/** TypeIO.readString: [b exists][writeUTF]. */
export function readTypeIOString(data: Uint8Array, pos: { p: number }): string | null {
  const exists = data[pos.p++];
  if (exists === 0) return null;
  const ulen = (data[pos.p] << 8) | data[pos.p + 1];
  pos.p += 2;
  let out = '';
  let i = pos.p;
  const end = pos.p + ulen;
  while (i < end) {
    const b = data[i++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
    } else if ((b & 0xe0) === 0xc0) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (data[i++] & 0x3f));
    } else {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((data[i++] & 0x3f) << 6) | (data[i++] & 0x3f));
    }
  }
  pos.p = end;
  return out;
}

// ---------------------------------------------------------------------------
// W22-N3: Reads/Writes over a raw packet payload (TypeIO semantics — the
// generated CallPacket read/write bodies call TypeIO helpers in parameter
// order; these cursor classes reproduce Reads/Writes over Uint8Array).
// ---------------------------------------------------------------------------

/** TypeIO.readStringArray (TypeIO.java L1363-1385): [ub rows][ub cols][string]…
 *  — cell strings may be null (Menus skips null option buttons). */
export function readStringArray(read: PacketReader): (string | null)[][] {
  const rows = read.ub();
  const strings: (string | null)[][] = [];
  for (let i = 0; i < rows; i++) {
    const columns = read.ub();
    const row: (string | null)[] = [];
    for (let j = 0; j < columns; j++) {
      row.push(read.str());
    }
    strings.push(row);
  }
  return strings;
}

/** Cursor reader over one decompressed packet payload (arc Reads). */
export class PacketReader {
  private view: DataView;
  pos = 0;

  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  /** Reads.b (signed byte). */
  b(): number { return this.view.getInt8(this.pos++); }
  /** Reads.ub (unsigned byte — the array-length prefix in TypeIO). */
  ub(): number { return this.view.getUint8(this.pos++); }
  /** Reads.i. */
  i(): number { const v = this.view.getInt32(this.pos); this.pos += 4; return v; }
  /** Reads.s (signed short — TypeIO.writeBytes' length prefix, TypeIO.java L1280-1287). */
  s(): number { const v = this.view.getInt16(this.pos); this.pos += 2; return v; }
  /** Reads.l (i64 → bigint, exact — NetClient.stateSnapshot rand seeds). */
  l(): bigint { const v = this.view.getBigInt64(this.pos); this.pos += 8; return v; }
  /** Reads.f. */
  f(): number { const v = this.view.getFloat32(this.pos); this.pos += 4; return v; }
  /** Reads.bool. */
  bool(): boolean { return this.b() !== 0; }
  /** TypeIO.readString → [b exists][u16 len][modified-UTF8]. */
  str(): string | null {
    const pos = { p: this.pos };
    const s = readTypeIOString(this.data, pos);
    this.pos = pos.p;
    return s;
  }
  /** Raw bytes slice (Reads.b(byte[]) — TypeIO.readBytes payload). */
  bytes(len: number): Uint8Array {
    const out = this.data.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }

  /** Remaining unread bytes (sanity guard for trailing garbage). */
  get remaining(): number { return this.data.length - this.pos; }
}

/** Cursor writer producing one packet payload (arc Writes + TypeIO writers). */
export class PacketWriter {
  private out: number[] = [];

  /** Writes.i. */
  i(v: number): this {
    this.out.push((v >> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
    return this;
  }
  /** Writes.f. */
  f(v: number): this {
    const scratch = new DataView(new ArrayBuffer(4));
    scratch.setFloat32(0, v);
    for (let k = 0; k < 4; k++) this.out.push(scratch.getUint8(k));
    return this;
  }
  /** Writes.bool. */
  bool(v: boolean): this {
    return this.b(v ? 1 : 0);
  }
  /** Writes.b. */
  b(v: number): this {
    this.out.push(v & 0xff);
    return this;
  }
  /** Writes.l (i64 — Call.ping's Time.millis(), NetClient.java L761-786). */
  l(v: number | bigint): this {
    const scratch = new DataView(new ArrayBuffer(8));
    scratch.setBigInt64(0, BigInt(v));
    for (let k = 0; k < 8; k++) this.out.push(scratch.getUint8(k));
    return this;
  }
  /** TypeIO.writeString (TypeIO.java L1241-1248): [b exists][u16 len][utf8]. */
  str(s: string | null): this {
    if (s == null) {
      this.out.push(0);
      return this;
    }
    this.out.push(1);
    // Java DataOutput.writeUTF byte length: +1 ASCII, +2 U+0000/U+0080..U+07FF, +3 ≥U+0800.
    let utflen = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0x1 && c <= 0x7f) utflen += 1;
      else if (c >= 0x800) utflen += 3;
      else utflen += 2;
    }
    this.out.push((utflen >> 8) & 0xff, utflen & 0xff);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0x80 || c === 0) {
        if (c >= 0x800) {
          this.out.push(0xe0 | ((c >> 12) & 0x0f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        } else {
          this.out.push(0xc0 | ((c >> 6) & 0x1f), 0x80 | (c & 0x3f));
        }
      } else {
        this.out.push(c);
      }
    }
    return this;
  }
  build(): Uint8Array { return new Uint8Array(this.out); }
}


/** zlib inflate of a completed world stream (NetClient.java L149-154). */
export { inflate as inflateZlib };

/** Strings.formatByteCount (arc Strings.java L37-46) for the receiving.world
 *  label — decimal SI units, " B" / "N.N kB" style. */
export function formatByteCount(bytes: number): string {
  if (-1000 < bytes && bytes < 1000) return `${bytes} B`;
  const units = 'kMGTPE';
  let ci = 0;
  while (bytes <= -999_950 || bytes >= 999_950) {
    bytes = Math.trunc(bytes / 1000);
    ci++;
  }
  return `${(bytes / 1000).toFixed(1)} ${units.charAt(ci)}B`;
}
