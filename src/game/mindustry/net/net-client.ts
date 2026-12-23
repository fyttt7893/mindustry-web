/**
 * Net client — browser replacement for mindustry.net.Net + ArcNetProvider.
 *
 * Browsers cannot open raw TCP/UDP sockets. All game traffic goes through the
 * `mini-services/proxy` WebSocket↔TCP bridge (port 3001, reached via the
 * sandbox gateway as `/?XTransformPort=3001` — NEVER an absolute URL).
 *
 * What is genuinely possible in the browser (and what vanilla does):
 *  - Community server list fetch: vanilla JoinDialog.fetchServers (Java
 *    JoinDialog.java L663-714) Http.get's the MindustryServerList URLs with a
 *    fallback chain; identical here via fetch() (raw.githubusercontent.com and
 *    jsdelivr both send `Access-Control-Allow-Origin: *`), cached in settings
 *    like vanilla's serverCacheFile for outages.
 *  - Connect attempt (W17-A8, full join): WebSocket → bridge (:3001, arcnet
 *    handshake mode) → server TCP socket. The bridge performs the arc UDP
 *    registration loop on the browser's behalf (mini-services/proxy/src/
 *    arcnet.ts — vanilla v7 servers close TCP-only connections, arc
 *    Server.java L225-230); above the transport everything is byte-exact
 *    vanilla: ConnectPacket (NetClient.java L78-126 + Packets.java L147-168 +
 *    ArcNetProvider.PacketSerializer), WorldStream assembly (StreamBegin id 2
 *    + StreamChunks, zlib → NetworkIO.loadWorld in net/network-io.ts),
 *    Call.connectConfirm (packet 33), kicks (60/61), and the arc keepAlive
 *    cadence (TCP fe 02 after 8s idle, UDP datagram after 19s, server-side
 *    12s read timeout). Failures map 1:1 through Net.showError (Java
 *    net/Net.java L96-142) into the bundle `connectfail` dialog.
 *
 * What is IMPOSSIBLE in the browser (vanilla ground truth kept):
 *  - LAN discovery: UDP broadcast/multicast (Java ArcNetProvider.discoverServers
 *    L298-314, multicastGroup 227.2.7.7). No UDP in browsers → JoinDialog shows
 *    the vanilla "@hosts.none" end state after the discovery animation.
 *  - Server info ping (W24-3, now POSSIBLE via the bridge UDP relay): the
 *    vanilla 2-byte UDP probe {-2,1} → writeServerData reply runs through
 *    mini-services/mdnet-bridge's udp-only sessions (net/server-info.ts) —
 *    JoinDialog cards show the real Host data like Java. LAN discovery
 *    (UDP broadcast/multicast) remains impossible ("@hosts.none" end state).
 *  - In-world entity sync (UDP ClientSnapshot/StateSnapshot exchange) — the
 *    datagrams are relayed by the bridge (tag 0x02) but not yet consumed;
 *    joining renders the server world without live unit updates.
 *
 * W23-I adds a bridge port override (setBridgePort, exposed as
 * __game.net.setBridgePort): with a local v160.8 server the transport can
 * instead run over mini-services/mdnet-bridge (:3030) — byte-identical wire
 * protocol (JSON connect control + 0x01/0x02 tags + arc handshake relay),
 * so nothing else changes.
 */

import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { Core } from '@/game/core';
import { CRC32, base64Decode, base64Encode } from '@/game/arc/util/io';
import {
  TCP_KEEPALIVE_FRAME,
  UDP_KEEPALIVE_DATAGRAM,
  TCP_KEEPALIVE_MS,
  UDP_KEEPALIVE_MS,
  TCP_TIMEOUT_MS,
  FRAMEWORK_REGISTER_TCP,
  FRAMEWORK_REGISTER_UDP,
  PACKET_STREAM_BEGIN,
  PACKET_STREAM_CHUNK,
  PACKET_WORLD_STREAM,
  PACKET_CONNECT_CONFIRM,
  PACKET_KICK_REASON,
  PACKET_KICK_STRING,
  PACKET_PLAYER_DISCONNECT,
  PACKET_SEND_CHAT,
  PACKET_SEND_MESSAGE,
  PACKET_SEND_MESSAGE2,
  PACKET_PING_LOCATION,
  KICK_REASONS,
  TcpFrameDecoder,
  buildGamePacketFrame,
  lz4CompressLiterals,
  readStreamBegin,
  readStreamChunk,
  readTypeIOString,
  inflateZlib,
} from '@/game/mindustry/net/packet-io';
import { loadWorldFromZlib, netViewPos } from '@/game/mindustry/net/network-io';
import { state, State } from '@/game/mindustry/core/state';
import {
  routeRemotePacket,
  setRemoteNetContext,
  remoteNotifyClientLoaded,
  remoteNotifyDisconnected,
} from '@/game/mindustry/net/remote-registry';

// ===========================================================================
// Legacy proxy-bridge plumbing (unchanged protocol; still the transport layer)
// ===========================================================================

export type ProxyTransport = 'websocket' | 'webtransport' | 'http-poll';

export interface ProxyConfig {
  /** Proxy endpoint. Relative URL with XTransformPort (gateway rule). */
  proxyUrl: string;
  /** Target Mindustry server host. */
  host: string;
  /** Target Mindustry server port (default 6567). */
  port: number;
  /** Transport hint for the proxy (websocket is always used client-side). */
  transport: ProxyTransport;
  /** Connect timeout in milliseconds. */
  timeoutMs?: number;
}

export const DEFAULT_PROXY_URL = '/?XTransformPort=3001';

/** Default bridge port (mini-services/proxy; matches DEFAULT_PROXY_URL). */
const DEFAULT_BRIDGE_PORT = 3001;

/**
 * Bridge port override (W23-I): redirects the join transport to
 * mini-services/mdnet-bridge (:3030) — same wire protocol (JSON connect
 * control + 0x01/0x02 tagged binary + arc handshake relay), so only the port
 * changes. Dev/test hook exposed on the `__game.net` debug surface
 * (boot/launcher.ts); the vanilla game has no analog (it owns the socket).
 */
let bridgePortOverride: number | null = null;

/** Overrides (or resets with null) the bridge port for new connections. */
export function setBridgePort(port: number | null): void {
  bridgePortOverride =
    typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/** The bridge port new connections use (override or the 3001 default). */
export function bridgePort(): number {
  return bridgePortOverride ?? DEFAULT_BRIDGE_PORT;
}

/** The current bridge URL (DEFAULT_PROXY_URL shape; follows the override). */
export function currentProxyUrl(): string {
  return `/?XTransformPort=${bridgePort()}`;
}

/**
 * Base the relative bridge URL resolves against. Browsers use the page origin
 * implicitly; non-browser runtimes (the bun static tests under agent-ctx/)
 * set this to the proxy's direct address via setProxyBase().
 */
let proxyBase: string | null = null;

/** Test hook: resolve the bridge URL against an explicit base (bun tests). */
export function setProxyBase(base: string | null): void {
  proxyBase = base;
}

export interface ProxyConnection {
  sessionId: string;
  send(data: Uint8Array): void;
  onData(handler: (data: Uint8Array) => void): void;
  close(): void;
}

export interface TestResult {
  ok: boolean;
  /** Milliseconds until the proxy answered. */
  elapsedMs: number;
  sessionId?: string;
  error?: string;
}

function normalizeUrl(url: string): string {
  // Gateway rule: never absolute; keep the XTransformPort query.
  if (/^wss?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      const port = parsed.searchParams.get('XTransformPort') ?? '3001';
      return `/?XTransformPort=${port}`;
    } catch {
      return DEFAULT_PROXY_URL;
    }
  }
  return url;
}

/**
 * Candidate bridge WebSocket URLs, best first (W18-A5):
 *  1. the gateway transform URL (`/?XTransformPort=3001`, kept RELATIVE — on
 *     the public sandbox deployment the gateway forwards it to the proxy
 *     port; an absolute URL would break there),
 *  2. the same-host direct URL (`ws(s)://<page hostname>:3001/?XTransformPort=3001`)
 *     — local dev: `next dev` on :3000 has no WebSocket forwarding, so the
 *     gateway candidate is refused by the page origin; the browser can reach
 *     mini-services/proxy directly on PROXY_PORT 3001 (Bun.serve upgrades
 *     '/' with any query, proxy index.ts L129-135).
 * Callers advance to the next candidate when a WebSocket fails to OPEN
 * (transport error/close before onopen) — that is never a game-level error
 * and only surfaces to the user when every candidate fails.
 */
export function bridgeWsUrlCandidates(configured: string = currentProxyUrl()): string[] {
  const primary = bridgeWsUrlFor(normalizeUrl(configured));
  const candidates = [primary];
  if (proxyBase === null && typeof location !== 'undefined' && location.hostname.length > 0) {
    const portMatch = /XTransformPort=(\d+)/.exec(primary);
    const port = portMatch !== null ? portMatch[1] : '3001';
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const direct = `${scheme}//${location.hostname}:${port}/?XTransformPort=${port}`;
    if (!candidates.includes(direct)) candidates.push(direct);
  }
  return candidates;
}

/** Resolves one bridge URL against the test base (or the page origin). */
function bridgeWsUrlFor(normalized: string): string {
  if (proxyBase !== null) {
    try {
      return new URL(normalized, proxyBase).toString();
    } catch {
      return proxyBase;
    }
  }
  return normalized;
}

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/**
 * Tests a proxy connection: opens the WS (bridgeWsUrlCandidates — the gateway
 * URL first, the same-host direct URL as local-dev fallback, W18-A5), sends
 * the connect control frame and waits for "connected" / "error" / timeout.
 * Resolves with the result.
 */
export async function testProxyConnection(cfg: ProxyConfig): Promise<TestResult> {
  const started = performance.now();
  const candidates = bridgeWsUrlCandidates(cfg.proxyUrl);
  const timeoutMs = cfg.timeoutMs ?? 5000;

  return new Promise<TestResult>((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    let opened = false;
    let candidateIndex = 0;
    const timer = setTimeout(() => {
      fail(`Timed out after ${timeoutMs}ms`);
    }, timeoutMs);

    const finish = (result: TestResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ws !== null) {
        try { ws.close(); } catch { /* already closed */ }
      }
      resolve(result);
    };
    const fail = (error: string): void => {
      finish({ ok: false, elapsedMs: performance.now() - started, error });
    };

    // transport-level failure before open: try the next bridge URL (local dev
    // has no gateway on the page origin; the direct :3001 candidate follows)
    const transportFailed = (error: string): void => {
      if (settled) return;
      candidateIndex++;
      if (candidateIndex < candidates.length) {
        attempt();
        return;
      }
      fail(error);
    };

    const attempt = (): void => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(candidates[candidateIndex]);
      } catch (e) {
        transportFailed(e instanceof Error ? e.message : String(e));
        return;
      }
      ws = socket;
      opened = false;
      socket.binaryType = 'arraybuffer';

      // W24-2 stale-handler guard: a candidate that failed to open still
      // delivers its own close/error events AFTER transportFailed advanced
      // to the next candidate (ws is reassigned below). Those stale events
      // must not advance the candidate list a second time — only events from
      // the CURRENT socket count (old sockets advance exactly once, via the
      // first of their error/close events).
      socket.onopen = () => {
        if (ws !== socket) return; // stale socket superseded by a later candidate
        opened = true;
        socket.send(JSON.stringify({
          type: 'connect',
          target: { host: cfg.host, port: cfg.port, protocol: 'tcp' },
          options: { transport: cfg.transport, timeoutMs },
        }));
      };
      socket.onmessage = (ev: MessageEvent) => {
        if (ws !== socket) return;
        if (typeof ev.data !== 'string') return; // binary — not expected before connected
        try {
          const msg = JSON.parse(ev.data) as { type?: string; sessionId?: string; error?: string };
          if (msg.type === 'connected') {
            finish({ ok: true, elapsedMs: performance.now() - started, sessionId: msg.sessionId });
          } else if (msg.type === 'error') {
            fail(msg.error ?? 'proxy rejected the connection');
          }
        } catch {
          fail('invalid proxy response');
        }
      };
      socket.onerror = () => {
        if (ws !== socket) return;
        if (!settled && !opened) transportFailed('WebSocket error (proxy unreachable?)');
      };
      socket.onclose = () => {
        if (ws !== socket) return;
        if (!settled && !opened) transportFailed('WebSocket closed before the connection was established');
      };
    };

    attempt();
  });
}

// ===========================================================================
// mindustry.net data types (Host subset + ServerGroup)
// ===========================================================================

/** mindustry.net.Host — the fields JoinDialog cards display. */
export interface Host {
  name: string;
  address: string;
  port: number;
  mapname: string;
  wave: number;
  players: number;
  version: number;
  versionType: string;
  /** Gamemode ordinal (Java `Gamemode mode`; Gamemode.all[mode]). */
  mode: number;
  playerLimit: number;
  description: string;
  modeName: string | null;
  ping: number;
}

/** mindustry.net.ServerGroup (Java ServerGroup.java) — hidden/favorite persist
 *  under settings keys `server-<name>-hidden` / `server-<name>-favorite`. */
export class ServerGroup {
  name: string;
  addresses: string[];
  prioritized = false;

  constructor(name: string, addresses: string[], prioritized = false) {
    this.name = name;
    this.addresses = addresses;
    this.prioritized = prioritized;
  }

  hidden(): boolean {
    return appSettings().getBool(this.key() + '-hidden', false);
  }

  favorite(): boolean {
    return appSettings().getBool(this.key() + '-favorite', false);
  }

  setHidden(hidden: boolean): void {
    appSettings().putBool(this.key() + '-hidden', hidden);
  }

  setFavorite(favorite: boolean): void {
    appSettings().putBool(this.key() + '-favorite', favorite);
  }

  key(): string {
    // Java: "server-" + (name.isEmpty() ? (addresses.length == 0 ? "" : addresses[0]) : name)
    return 'server-' + (this.name.length === 0 ? (this.addresses.length === 0 ? '' : this.addresses[0]) : this.name);
  }
}

// ===========================================================================
// Community server list — vanilla JoinDialog.fetchServers / parseServerString
// ===========================================================================

/** Java Vars.java L87-89: serverJsonURLs (v159.7 uses servers_v8.json). */
const SERVER_JSON_URLS = [
  'https://raw.githubusercontent.com/Anuken/MindustryServerList/master/servers_v8.json',
  'https://cdn.jsdelivr.net/gh/anuken/mindustryserverlist/servers_v8.json',
];

/** Settings key the fetched list text is cached under (vanilla serverCacheFile). */
const SERVER_CACHE_KEY = 'servercache';

let fetchedServersFlag = false;
let cachedGroups: ServerGroup[] = [];

/** Whether the community list has been fetched this session (Java fetchedServers). */
export function communityServersFetched(): boolean {
  return fetchedServersFlag;
}

/** The current community groups (fetched or cached; possibly empty pre-fetch). */
export function cachedCommunityGroups(): ServerGroup[] {
  return cachedGroups;
}

/** Java JoinDialog.parseServerString (L716-732), plus the cached-file preload. */
export function parseServerString(str: string): ServerGroup[] {
  const groups: ServerGroup[] = [];
  let val: unknown;
  try {
    val = JSON.parse(str);
  } catch {
    return groups;
  }
  if (!Array.isArray(val)) return groups;
  for (const child of val) {
    if (typeof child !== 'object' || child === null) continue;
    const c = child as Record<string, unknown>;
    const name = typeof c['name'] === 'string' ? (c['name'] as string) : '';
    const prioritized = c['prioritized'] === true;
    let addresses: string[];
    const arr = c['addresses'] ?? (c['address'] !== null && typeof c['address'] === 'object' ? c['address'] : undefined);
    if (Array.isArray(arr)) {
      addresses = arr.map((a) => String(a));
    } else {
      addresses = [typeof c['address'] === 'string' ? (c['address'] as string) : '<invalid>'];
    }
    groups.push(new ServerGroup(name, addresses, prioritized));
  }
  // Java: servers.shuffle()
  for (let i = groups.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [groups[i], groups[j]] = [groups[j], groups[i]];
  }
  return groups;
}

/**
 * Vanilla JoinDialog.fetchServers (L663-714): try each URL in order, first
 * success wins and is cached; on total failure fall back to the cache.
 * Browser note: fetch() is CORS-safe for both hosts.
 */
export async function fetchCommunityServers(): Promise<ServerGroup[]> {
  if (fetchedServersFlag) return cachedGroups;

  // vanilla: preload the cache file if a previous fetch succeeded once
  const cachedText = appSettings().getString(SERVER_CACHE_KEY, '');
  if (cachedText.length > 0) {
    cachedGroups = parseServerString(cachedText);
  }

  for (const url of SERVER_JSON_URLS) {
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) continue;
      const text = await res.text();
      const groups = parseServerString(text);
      if (groups.length === 0) continue;
      appSettings().putString(SERVER_CACHE_KEY, text);
      cachedGroups = groups;
      fetchedServersFlag = true;
      return groups;
    } catch {
      // try the next URL (vanilla error handler L684-692)
    }
  }
  // outage: keep whatever the cache produced (possibly empty)
  return cachedGroups;
}

// ===========================================================================
// Error taxonomy — vanilla Net.showError (net/Net.java L96-142)
// ===========================================================================

/** Bundle keys Net.showError maps exceptions to (Net.java L108-127). */
export type NetErrorKind =
  | 'error.io' | 'error.mismatch' | 'error.invalidaddress' | 'error.unreachable'
  | 'error.timedout' | 'error.alreadyconnected' | 'error.any' | '';

/**
 * Bridge-error adapter: the proxy relays bun/OS socket messages where Java
 * would throw typed exceptions. This maps each bridge string onto the message
 * of the Java exception it corresponds to, so classifyNetError below can run
 * the EXACT Net.showError substring logic (no extra buckets, no extra words —
 * W17-A8 fixes the W15 taxonomy that polluted unreachable/alreadyconnected).
 */
export function normalizeBridgeError(raw: string): string {
  const e = raw.toLowerCase();
  if (/econnrefused/.test(e)) return 'Connection refused';
  if (/ehostunreach|enetunreach|enotfound|eai_again|econnreset/.test(e)) return 'Unknown host';
  if (/eacces|eperm/.test(e)) return 'invalid address';
  if (/timeout|timed out/.test(e)) return 'connect timed out';
  if (/websocket/.test(e)) return 'Connection refused'; // proxy/transport unreachable
  return raw;
}

/**
 * Net.showError's substring cascade, verbatim (Net.java L108-127), over the
 * lowercased message. Order matters: invalidaddress → unreachable → timedout
 * → alreadyconnected → any (the W15 version checked timedout first, which
 * mis-bucketed refusals as 连接超时). "timed out" is accepted beside
 * "timeout" because Java matches the exception TYPE there — the browser only
 * has messages (documented deviation).
 */
export function classifyNetError(raw: string): NetErrorKind {
  const error = raw.toLowerCase();
  // (1) BufferUnder/OverflowException | EOFException → error.io — typed in
  // Java; stream parse failures here surface as "mismatch" instead (2).
  if (error === 'mismatch' || error.includes('lz4')) {
    return 'error.mismatch';
  }
  if (error.includes('port out of range') || error.includes('invalid argument')
    || (error.includes('invalid') && error.includes('address'))
    || error.includes('address associated')) {
    return 'error.invalidaddress';
  }
  if (error.includes('connection refused') || error.includes('route to host')
    || error.includes('unknown host')) {
    return 'error.unreachable';
  }
  if (error.includes('timeout') || error.includes('timed out')) {
    return 'error.timedout';
  }
  if (error === 'alreadyconnected' || error.includes('connection is closed')) {
    return 'error.alreadyconnected';
  }
  if (error.length > 0) {
    return 'error.any';
  }
  return '';
}

// ===========================================================================
// ConnectPacket — vanilla wire bytes (core/NetClient.java L91-120 +
// net/Packets.java L147-168 + ArcNetProvider.PacketSerializer + arc framing)
// ===========================================================================

/** Java DataOutput.writeUTF (modified UTF-8; per UTF-16 code unit, 0x00 → 2 bytes). */
function writeUTFBytes(out: number[], s: string): void {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 0 && c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else {
      // includes unpaired surrogates, matching Java's per-unit encoder
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  if (bytes.length > 0xffff) bytes.length = 0xffff;
  out.push((bytes.length >> 8) & 0xff, bytes.length & 0xff);
  for (const b of bytes) out.push(b);
}

/** arc TypeIO.writeString (io/TypeIO.java L1127-1135): b(1)+UTF or b(0) for null. */
function writeTypeIOString(out: number[], s: string | null): void {
  if (s != null) {
    out.push(1);
    writeUTFBytes(out, s);
  } else {
    out.push(0);
  }
}

/** LZ4 literals-only compression now lives in packet-io.ts (lz4CompressLiterals). */

export interface ConnectPacketParams {
  /** Java Version.build (159 for this port). */
  version: number;
  /** Java Version.type. */
  versionType: string;
  /** player.name. */
  name: string;
  /** locale string, e.g. "zh_CN". */
  locale: string;
  /** per-server usid (NetClient.getUsid L802-812). */
  usid: string;
  /** base64 8-byte platform uuid. */
  uuid: string;
  /** Vars.mobile. */
  mobile: boolean;
  /** player.color rgba8888 packed int (arc Color.rgba()). */
  color: number;
}

/**
 * Builds the fully-framed ConnectPacket TCP bytes:
 *   [u16 frameLen][u8 id=3][u16 uncompressed len][u8 compression][payload]
 * — arc TcpConnection 2-byte prefix (NetSerializer.java L25-36) +
 *   PacketSerializer.write (ArcNetProvider.java L545-575) + ConnectPacket.write
 *   (Packets.java L147-168). Packet id 3: Net.java static block L46-56
 *   (0 StreamBegin, 1 StreamChunk, 2 WorldStream, 3 ConnectPacket).
 */
export function buildConnectPacket(p: ConnectPacketParams): Uint8Array {
  const payload: number[] = [];
  // buffer.i(Version.build)
  payload.push((p.version >> 24) & 0xff, (p.version >> 16) & 0xff, (p.version >> 8) & 0xff, p.version & 0xff);
  // TypeIO.writeString x4: versionType, name, locale, usid
  writeTypeIOString(payload, p.versionType);
  writeTypeIOString(payload, p.name);
  writeTypeIOString(payload, p.locale);
  writeTypeIOString(payload, p.usid);
  // 8 raw uuid bytes + 8-byte big-endian CRC32 long (server reads all 16 —
  // ConnectPacket.read does buffer.b(16); a uuid that does not decode to
  // exactly 8 bytes would shift every following field and the server would
  // drop the connection. Java's platform uuids are always 8-byte base64; a
  // corrupted settings value is normalized here instead of bricking the join
  // (documented deviation, W17-A8).)
  const decoded = base64Decode(p.uuid);
  const uuidBytes = new Uint8Array(8);
  for (let i = 0; i < 8; i++) uuidBytes[i] = decoded.length === 8 ? decoded[i] : (decoded[i % decoded.length] ?? 0);
  for (let i = 0; i < 8; i++) payload.push(uuidBytes[i]);
  const crc = new CRC32();
  crc.update(uuidBytes, 0, uuidBytes.length);
  // buffer.l(crc.getValue()): Java long = 8 bytes big-endian, upper 32 bits zero
  // (JS shifts are mod-32, so the zero high half is written explicitly)
  const crcVal = crc.getValue() >>> 0;
  payload.push(0, 0, 0, 0);
  payload.push((crcVal >>> 24) & 0xff, (crcVal >>> 16) & 0xff, (crcVal >>> 8) & 0xff, crcVal & 0xff);
  // b(mobile), i(color), b(mods.size = 0)
  payload.push(p.mobile ? 1 : 0);
  payload.push((p.color >>> 24) & 0xff, (p.color >>> 16) & 0xff, (p.color >>> 8) & 0xff, p.color & 0xff);
  payload.push(0);

  const raw = new Uint8Array(payload);
  // PacketSerializer.write: [id][u16 uncompressed len][compression flag][data]
  // then arc TcpConnection prefixes a u16 frame length (NetSerializer L25-36)
  const compressed = raw.length >= 36; // PacketSerializer L566: only small packets skip lz4
  const framePayload = compressed ? lz4CompressLiterals(raw) : raw;
  const serLen = 1 + 2 + 1 + framePayload.length;
  const frame = new Uint8Array(2 + serLen);
  frame[0] = (serLen >> 8) & 0xff;
  frame[1] = serLen & 0xff;
  frame[2] = 3; // ConnectPacket id (Net.java L46-56)
  frame[3] = (raw.length >> 8) & 0xff;
  frame[4] = raw.length & 0xff;
  frame[5] = compressed ? 1 : 0;
  frame.set(framePayload, 6);
  return frame;
}

/** Java NetClient.getUsid (core/NetClient.java L802-812): random 8-byte base64
 *  persisted per-ip under settings key "usid-<ip>". */
export function getUsid(ip: string): string {
  const s = appSettings();
  const key = 'usid-' + ip;
  const stored = s.getString(key, '');
  if (stored.length > 0) return stored;
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const result = base64Encode(bytes);
  s.putString(key, result);
  return result;
}

// ===========================================================================
// The arcnet join client (W17-A8) — vanilla Net + NetClient over the bridge
// ===========================================================================

/** Handlers for one join attempt; every vanilla UI reaction is a callback.
 *  Timing/semantics mirror the Java handlers 1:1 (see each comment). */
export interface JoinHandlers {
  /**
   * arc Connect event = RegisterUDP confirmed over TCP (arc Client.connect
   * L165-182). This is where vanilla NetClient's Connect handler runs
   * (NetClient.java L78-126): the ConnectPacket itself is sent by the client
   * BEFORE this callback fires (net.send at the handler tail).
   */
  onEstablish(): void;
  /** StreamBegin(type=world) — loadfrag.showProgressBar + "@receiving.world"
   *  with the byte-count label (NetClient.java L155-167). */
  onWorldStreamBegin(total: number): void;
  /** StreamChunk progress (Net.java L300-307: setProgress + snapProgress). */
  onWorldStreamProgress(got: number, total: number): void;
  /**
   * WorldStream complete: NetworkIO.loadWorld + finishConnecting both ran
   * (NetClient.java L145-153, L683-696) — state is playing, connectConfirm was
   * sent, clientLoaded=true. viewPos is the player x/y from the stream (the
   * Java analog is the server's later Call.setPosition; the port sets the
   * camera directly).
   */
  onWorldLoaded(viewPos: { x: number; y: number }): void;
  /** Call.kick(KickReason) — packet id 60 (NetClient.java L401-413). */
  onKickReason(reason: string): void;
  /** Call.kick(String) — packet id 61 (NetClient.java L415-420). */
  onKickString(text: string): void;
  /**
   * W23-D — server→client chat: packet 106 = sendMessage(String), packet 107 =
   * sendMessage(String message, String unformatted, Player playersender) (the
   * second form carries the sender's entity id, -1 = null). Java NetClient.java
   * L306-329 forwards `message` to ui.chatfrag.addMessage + Sounds.uiChat;
   * `unformatted`/`senderId` are null/-1 for the one-arg variant.
   */
  onChatMessage(message: string, unformatted: string | null, senderId: number): void;
  /** W23-D — Call.playerDisconnect(int) packet 88 (NetClient.java L516-521:
   *  the player entity leaves; the player list drops the row). */
  onPlayerDisconnect(playerid: number): void;
  /**
   * arc Disconnect event (NetClient.java L128-149). The reason is the DcReason
   * name: "closed" | "timeout" | "error".
   */
  onDisconnected(reason: 'closed' | 'timeout' | 'error'): void;
  /**
   * Connect-phase failure with the raw message; map it through
   * classifyNetError(normalizeBridgeError(raw)) exactly like Net.showError.
   */
  onFail(rawError: string): void;
}

export interface JoinController {
  /** netClient.disconnectQuietly(): net.disconnect + no further callbacks. */
  cancel(): void;
  /** Whether the arc handshake finished (RegisterUDP seen). */
  established(): boolean;
}

/** arc Client.connect handshake budget (ArcNetProvider.java L227: 5000ms). */
export const ARC_CONNECT_TIMEOUT_MS = 5000;
/** WebSocket-level open timeout (transport has no arc analog). */
export const WS_OPEN_TIMEOUT_MS = 8000;

/** W18-A5 diagnostic: log unhandled in-world packets / UDP datagram sizes (dev only).
 *  Next.js inlines the LITERAL pattern process.env.NODE_ENV into client bundles
 *  (optional chaining defeats the replacement and leaves `process` undefined in
 *  the browser — W18-A5 fix). */
const NET_RX_DEBUG = process.env.NODE_ENV !== 'production';

/** One in-flight world/asset stream (Net.StreamBuilder, Streamable.java). */
interface StreamBuilder {
  id: number;
  total: number;
  type: number;
  parts: Uint8Array[];
  got: number;
}

interface ActiveJoin {
  ip: string;
  port: number;
  ws: WebSocket;
  decoder: TcpFrameDecoder;
  handlers: JoinHandlers;
  packet: ConnectPacketParams;
  tcpRegistered: boolean;
  udpRegistered: boolean;
  gameConnected: boolean;
  /** net.setClientLoaded — true once the world stream finished loading. */
  clientLoaded: boolean;
  cancelled: boolean;
  failed: boolean;
  streams: Map<number, StreamBuilder>;
  worldStreamId: number;
  lastTcpWrite: number;
  lastTcpRead: number;
  lastUdpWrite: number;
  timers: ReturnType<typeof setTimeout>[];
  keepAliveTimer: ReturnType<typeof setInterval> | null;
}

/** The single live connection (Java Net.active — one client connection). */
let activeJoin: ActiveJoin | null = null;

function closeActiveJoin(): void {
  const join = activeJoin;
  activeJoin = null;
  // Back to local singleplayer semantics — Java net.active() goes false here,
  // re-enabling the client-side wave logic (state.update's isNetClient gate).
  state.isNetClient = false;
  // W27-B3: dynamic @Remote pending queue dies with the connection (Java's
  // Net.packetQueue is abandoned on disconnect — Net.reset/disconnect).
  remoteNotifyDisconnected();
  if (join === null) return;
  for (const t of join.timers) clearTimeout(t);
  join.timers.length = 0;
  if (join.keepAliveTimer !== null) {
    clearInterval(join.keepAliveTimer);
    join.keepAliveTimer = null;
  }
  try {
    join.ws.onclose = null;
    join.ws.onerror = null;
    join.ws.onmessage = null;
  } catch {
    /* already dead */
  }
  try {
    join.ws.close();
  } catch {
    /* already closed */
  }
}

function sendTcp(join: ActiveJoin, framed: Uint8Array): void {
  if (activeJoin !== join || join.cancelled || join.failed) return;
  const out = new Uint8Array(framed.length + 1);
  out[0] = 0x01; // bridge channel tag: TCP data
  out.set(framed, 1);
  try {
    join.ws.send(out);
    join.lastTcpWrite = Date.now();
  } catch {
    // writing on a dead socket: arc throws; treat as disconnect
    finishDisconnected(join, 'closed');
  }
}

function sendUdpDatagram(join: ActiveJoin, datagram: Uint8Array): void {
  if (activeJoin !== join || join.cancelled || join.failed) return;
  const out = new Uint8Array(datagram.length + 1);
  out[0] = 0x02; // bridge channel tag: UDP datagram (proxy arcnet relay)
  out.set(datagram, 1);
  try {
    join.ws.send(out);
    join.lastUdpWrite = Date.now();
  } catch {
    finishDisconnected(join, 'closed');
  }
}

function failJoin(join: ActiveJoin, raw: string): void {
  if (activeJoin !== join || join.cancelled || join.failed) return;
  join.failed = true;
  const handlers = join.handlers;
  closeActiveJoin();
  handlers.onFail(raw);
}

function finishDisconnected(join: ActiveJoin, reason: 'closed' | 'timeout' | 'error'): void {
  if (activeJoin !== join || join.cancelled || join.failed) return;
  const handlers = join.handlers;
  closeActiveJoin();
  handlers.onDisconnected(reason);
}

/** Disconnect reason mapping for proxy close/WS-close strings → DcReason. */
function bridgeCloseReason(raw: string | undefined | null): 'closed' | 'timeout' | 'error' {
  const r = (raw ?? '').toLowerCase();
  if (r.includes('timeout')) return 'timeout';
  if (r.includes('closed')) return 'closed';
  return 'error';
}

function handleFrame(join: ActiveJoin, frame: import('./packet-io').TcpFrame): void {
  join.lastTcpRead = Date.now();
  if (NET_RX_DEBUG) {
    // W18-A5 diagnostic: every decoded arc frame (dev only)
    console.log(`[net-rx] frame ${frame.kind === 'framework' ? `fw${frame.fwid}` : `id=${frame.id}`} len=${frame.kind === 'packet' ? frame.data.length : '-'}`);
  }
  if (frame.kind === 'framework') {
    if (frame.fwid === FRAMEWORK_REGISTER_TCP && !join.tcpRegistered) {
      // arc Client L270-282: RegisterTCP received; the UDP registration loop
      // is performed by the proxy's arcnet relay (browsers have no UDP).
      join.tcpRegistered = true;
      return;
    }
    if (frame.fwid === FRAMEWORK_REGISTER_UDP && !join.udpRegistered) {
      // arc Client L283-291: setConnected + notifyConnected → Mindustry
      // Connect event → NetClient handler sends the ConnectPacket.
      join.udpRegistered = true;
      join.gameConnected = true;
      sendTcp(join, buildConnectPacket(join.packet));
      join.handlers.onEstablish();
      return;
    }
    // keepAlive (server-side), ping, discover — arc consumes these silently.
    return;
  }

  const { id, data } = frame;
  if (id === PACKET_STREAM_BEGIN) {
    // Net.java L292-298: streams.put(id, new StreamBuilder(begin, incremental))
    const begin = readStreamBegin(data);
    join.streams.set(begin.id, { id: begin.id, total: begin.total, type: begin.type, parts: [], got: 0 });
    if (begin.type === PACKET_WORLD_STREAM) {
      join.worldStreamId = begin.id;
      join.handlers.onWorldStreamBegin(begin.total);
    }
    return;
  }
  if (id === PACKET_STREAM_CHUNK) {
    // Net.java L299-316
    const chunk = readStreamChunk(data);
    const builder = join.streams.get(chunk.id);
    if (builder === undefined) {
      failJoin(join, 'mismatch'); // "Received stream chunk without a StreamBegin"
      return;
    }
    builder.parts.push(chunk.chunk);
    builder.got += chunk.chunk.length;
    if (builder.id === join.worldStreamId) {
      join.handlers.onWorldStreamProgress(builder.got, builder.total);
    }
    if (builder.got >= builder.total) {
      join.streams.delete(builder.id);
      if (builder.id === join.worldStreamId) {
        void onWorldStreamComplete(join, builder);
      }
    }
    return;
  }
  if (id === PACKET_KICK_REASON) {
    // NetClient.java L401-413: kick(KickReason) — 1-byte ordinal (TypeIO L825)
    const ordinal = data.length > 0 ? data[0] : 0;
    const reason = KICK_REASONS[ordinal] ?? 'kick';
    const handlers = join.handlers;
    join.cancelled = true; // disconnectQuietly: no further callbacks
    closeActiveJoin();
    handlers.onKickReason(reason);
    return;
  }
  if (id === PACKET_KICK_STRING) {
    // NetClient.java L415-420: kick(String) — TypeIO.writeString
    const pos = { p: 0 };
    const text = readTypeIOString(data, pos) ?? '';
    const handlers = join.handlers;
    join.cancelled = true;
    closeActiveJoin();
    handlers.onKickString(text);
    return;
  }
  if (id === PACKET_SEND_MESSAGE) {
    // NetClient.java L322-329: Call.sendMessage(String) — TypeIO.writeString.
    // No sender/unformatted (null / -1 in the callback).
    const pos = { p: 0 };
    const message = readTypeIOString(data, pos) ?? '';
    // W23-I concurrency guard: optional dispatch — the JoinHandlers interface
    // requires these, but dialogs.ts wiring can lag (cross-agent in-flight
    // state); a missing method must not crash the join on the server's
    // welcome message (packet 106 arrives right after connectConfirm).
    join.handlers.onChatMessage?.(message, null, -1);
    return;
  }
  if (id === PACKET_SEND_MESSAGE2) {
    // NetClient.java L306-320: Call.sendMessage(String, String, Player) —
    // writeString x2 + TypeIO.writeEntity (i32 sender id, -1 = null;
    // javap SendMessageCallPacket2.write).
    const pos = { p: 0 };
    const message = readTypeIOString(data, pos) ?? '';
    const unformatted = readTypeIOString(data, pos);
    let senderId = -1;
    if (pos.p + 4 <= data.length) {
      senderId = ((data[pos.p] << 24) | (data[pos.p + 1] << 16) | (data[pos.p + 2] << 8) | data[pos.p + 3]) | 0;
    }
    join.handlers.onChatMessage?.(message, unformatted, senderId);
    return;
  }
  if (id === PACKET_PLAYER_DISCONNECT) {
    // NetClient.java L516-521: Call.playerDisconnect(int) — Writes.i playerid.
    let playerid = -1;
    if (data.length >= 4) {
      playerid = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) | 0;
    }
    join.handlers.onPlayerDisconnect?.(playerid);
    return;
  }
  // W27-B3: dynamic mod @Remote packets — ids the core client does not handle
  // route through the remote registry first (registered mod packets → mod
  // handlers with Java's allow/priority semantics; unknown ids return false
  // and keep the vanilla discard path below — graceful drop, see the W27-B3
  // header note in remote-registry.ts for the Java IndexOutOfBounds contrast).
  if (routeRemotePacket(id, data)) return;
  // Other CallPackets (setRules, setPosition, labels, snapshots...) belong to
  // the in-world sync layer (future work) — queued in Java until
  // setClientLoaded, so discarding them here matches the pre-loaded window.
  if (NET_RX_DEBUG) {
    // W18-A5 diagnostic: which in-world packets the server actually pushes
    // (dev only — the discard bucket above is the shipped behavior).
    console.log(`[net-rx] unhandled packet id=${id} len=${data.length}`);
  }
}

async function onWorldStreamComplete(join: ActiveJoin, builder: StreamBuilder): Promise<void> {
  if (activeJoin !== join || join.cancelled || join.failed) return;
  const total = builder.parts.reduce((n, p) => n + p.length, 0);
  const zlibBytes = new Uint8Array(total);
  let off = 0;
  for (const part of builder.parts) {
    zlibBytes.set(part, off);
    off += part.length;
  }
  try {
    // NetClient.java L145-149: NetworkIO.loadWorld(new InflaterInputStream(...))
    await loadWorldFromZlib(zlibBytes);
  } catch (e) {
    // Java: net.handleException → ArcNetException/parse errors map to
    // error.mismatch ("mismatch"); EOF-style truncation to error.io.
    failJoin(join, `mismatch (${e instanceof Error ? e.message : String(e)})`);
    return;
  }
  if (activeJoin !== join || join.cancelled || join.failed) return;
  // finishConnecting (NetClient.java L683-696): state playing FIRST, then the
  // connectConfirm post (the UI half — join.hide/loadfrag.hide — is the
  // onWorldLoaded callback).
  state.set(State.playing);
  // Java gates the whole Logic wave section on !net.active() — from here on
  // the SERVER owns waves (they arrive as in-world packets, not ported yet);
  // the client must not tick the timer or spawn enemies locally.
  state.isNetClient = true;
  const confirm = new Uint8Array(6);
  confirm[0] = 0; // u16 frame length = 4
  confirm[1] = 4;
  confirm[2] = PACKET_CONNECT_CONFIRM; // v160.8 packet id 34 (W21-A8), empty payload
  confirm[3] = 0; // u16 uncompressed length = 0
  confirm[4] = 0;
  confirm[5] = 0; // no compression
  sendTcp(join, confirm);
  join.clientLoaded = true;
  // W27-B3: Net.setClientLoaded(true) flush (Net.java L151-156) — queued
  // normal-priority mod @Remote packets dispatch now.
  remoteNotifyClientLoaded();
  join.handlers.onWorldLoaded(netViewPos !== null ? { ...netViewPos } : { x: 0, y: 0 });
}

/**
 * net.connect(ip, port) for the browser: WebSocket → proxy :3001 (arcnet
 * handshake mode) → server TCP+UDP. The proxy performs the arc UDP
 * registration on our behalf (mini-services/proxy/src/arcnet.ts); everything
 * above the transport is byte-exact vanilla.
 *
 * A previous connection is closed first (JoinDialog.connect calls net.reset()
 * before net.connect in vanilla — same effect; double-join is safe).
 */
export function joinNet(
  ip: string,
  port: number,
  packet: ConnectPacketParams,
  handlers: JoinHandlers,
): JoinController {
  // net.reset() (Net.java L352-358): close any active connection quietly.
  closeActiveJoin();

  const join: ActiveJoin = {
    ip,
    port,
    ws: null as unknown as WebSocket, // assigned per bridge-URL attempt below
    decoder: new TcpFrameDecoder(),
    handlers,
    packet,
    tcpRegistered: false,
    udpRegistered: false,
    gameConnected: false,
    clientLoaded: false,
    cancelled: false,
    failed: false,
    streams: new Map(),
    worldStreamId: -1,
    lastTcpWrite: Date.now(),
    lastTcpRead: Date.now(),
    lastUdpWrite: Date.now(),
    timers: [],
    keepAliveTimer: null,
  };
  activeJoin = join;

  const later = (fn: () => void, ms: number): void => {
    join.timers.push(setTimeout(fn, ms));
  };

  // WebSocket must open promptly (the gateway/proxy is local) — cleared on open.
  let wsOpenTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    wsOpenTimer = null;
    if (activeJoin === join && !join.cancelled && !join.failed) {
      failJoin(join, 'WebSocket error (transport unreachable)');
    }
  }, WS_OPEN_TIMEOUT_MS);

  // W18-A5: bridge URL candidates — the gateway transform URL first (public
  // sandbox deployment), then the same-host direct proxy URL (local dev has
  // no gateway in front of :3000). A failure to OPEN is transport-level and
  // advances to the next candidate; only exhaustion becomes a join failure.
  const candidates = bridgeWsUrlCandidates();
  let candidateIndex = 0;

  const transportFailed = (raw: string): void => {
    if (activeJoin !== join || join.cancelled || join.failed) return;
    candidateIndex++;
    if (candidateIndex < candidates.length) {
      attempt();
      return;
    }
    failJoin(join, raw);
  };

  const attach = (ws: WebSocket): void => {
    join.ws = ws;
    ws.binaryType = 'arraybuffer';
    let opened = false;

    // W24-2 stale-handler guard (same class as testProxyConnection): after
    // transportFailed advances to the next candidate, attach() reassigns
    // join.ws — the previous candidate's own close/error events must not
    // re-enter transportFailed a second time. Only the CURRENT socket's
    // events count; a superseded socket is already closing on its own.
    ws.onopen = () => {
      if (join.ws !== ws) return;
      if (activeJoin !== join) return;
      opened = true;
      if (wsOpenTimer !== null) {
        clearTimeout(wsOpenTimer);
        wsOpenTimer = null;
      }
      // bridge control frame — arcnet:true makes the proxy run the arc UDP
      // registration loop and relay UDP datagrams (see proxy/src/arcnet.ts).
      ws.send(JSON.stringify({
        type: 'connect',
        target: { host: ip, port, protocol: 'tcp' },
        options: { transport: 'websocket', timeoutMs: ARC_CONNECT_TIMEOUT_MS, arcnet: true },
      }));
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (join.ws !== ws) return;
      if (activeJoin !== join || join.cancelled || join.failed) return;
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data) as { type?: string; message?: string; error?: string; reason?: string };
          if (msg.type === 'connected') {
            // TCP dial succeeded (pre-handshake; the game Connect event is the
            // RegisterUDP frame below). arc Client.connect now waits for
            // RegisterTCP within the 5000ms budget (SocketTimeoutException
            // "Connected, but timed out during TCP registration."), then for
            // the UDP registration confirmation.
            join.lastTcpRead = Date.now();
            later(() => {
              if (activeJoin === join && !join.tcpRegistered) {
                failJoin(join, 'Connected, but timed out during TCP registration.');
              }
            }, ARC_CONNECT_TIMEOUT_MS);
            later(() => {
              if (activeJoin === join && join.tcpRegistered && !join.udpRegistered) {
                failJoin(join, `Connected, but timed out during UDP registration: ${ip}:${port}`);
              }
            }, ARC_CONNECT_TIMEOUT_MS);
          } else if (msg.type === 'error') {
            failJoin(join, msg.message ?? msg.error ?? 'connection error');
          } else if (msg.type === 'closed') {
            if (join.gameConnected) {
              finishDisconnected(join, bridgeCloseReason(msg.reason ?? msg.message));
            } else {
              failJoin(join, msg.message ?? msg.reason ?? 'connection is closed');
            }
          }
        } catch {
          failJoin(join, 'invalid proxy response');
        }
        return;
      }
      const framed = new Uint8Array(ev.data as ArrayBuffer);
      if (framed.length < 1) return;
      if (NET_RX_DEBUG && framed[0] === 0x01) {
        // W18-A5 diagnostic: every TCP relay chunk, first bytes hex
        const head = Array.from(framed.subarray(0, Math.min(12, framed.length)))
          .map((b) => b.toString(16).padStart(2, '0')).join(' ');
        console.log(`[net-rx] tcp chunk len=${framed.length - 1} head=${head}`);
      }
      if (framed[0] === 0x01) {
        // server TCP bytes → arc frames
        let frames: import('./packet-io').TcpFrame[];
        try {
          frames = join.decoder.push(framed.subarray(1));
        } catch (e) {
          // LZ4Exception / framing errors → Net.handleException(ArcNetException)
          // → Net.showError("mismatch") in Java.
          failJoin(join, `mismatch (${e instanceof Error ? e.message : String(e)})`);
          return;
        }
        for (const frame of frames) {
          handleFrame(join, frame);
          if (activeJoin !== join || join.cancelled || join.failed) return;
        }
      } else if (framed[0] === 0x02) {
        // server UDP datagram (entity snapshots — in-world sync is future
        // work; arc would notifyReceived here).
        join.lastTcpRead = Date.now();
        if (NET_RX_DEBUG) {
          console.log(`[net-rx] udp datagram len=${framed.length - 1}`);
        }
      }
    };

    ws.onerror = () => {
      if (join.ws !== ws) return;
      if (activeJoin !== join || join.cancelled || join.failed) return;
      if (!opened && !join.gameConnected) {
        // transport-level failure — try the next bridge URL; this socket's
        // stale events are neutralized by the join.ws identity guard above
        transportFailed('WebSocket error (transport unreachable)');
        return;
      }
      if (!join.gameConnected) {
        failJoin(join, 'WebSocket error (transport unreachable)');
      }
    };

    ws.onclose = () => {
      if (join.ws !== ws) return;
      if (activeJoin !== join || join.cancelled || join.failed) return;
      if (!opened) {
        transportFailed('connection is closed');
        return;
      }
      if (join.gameConnected) {
        finishDisconnected(join, 'closed');
      } else {
        failJoin(join, 'connection is closed');
      }
    };
  };

  const attempt = (): void => {
    if (activeJoin !== join || join.cancelled || join.failed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(candidates[candidateIndex]);
    } catch (e) {
      transportFailed(e instanceof Error ? e.message : String(e));
      return;
    }
    attach(ws);
  };

  attempt();

  // arc Client.update keepAlive loop (Client.java L217-321, 1s tick):
  //  - TCP keepAlive after 8s without a write (TcpConnection L16)
  //  - UDP keepAlive datagram after 19s without a write (UdpConnection L16)
  //  - close when the server has not been READ for 12s (TcpConnection L18 —
  //    the server drops us on the same timeout)
  join.keepAliveTimer = setInterval(() => {
    if (activeJoin !== join || join.cancelled || join.failed) return;
    const now = Date.now();
    if (join.gameConnected) {
      if (now - join.lastTcpWrite >= TCP_KEEPALIVE_MS) {
        sendTcp(join, TCP_KEEPALIVE_FRAME);
      }
      if (join.udpRegistered && now - join.lastUdpWrite >= UDP_KEEPALIVE_MS) {
        sendUdpDatagram(join, UDP_KEEPALIVE_DATAGRAM);
      }
    }
    if (now - join.lastTcpRead >= TCP_TIMEOUT_MS) {
      // arc Client.update: tcp.isTimedOut → close() → DcReason.closed
      finishDisconnected(join, 'closed');
    }
  }, 1000);

  return {
    cancel(): void {
      if (activeJoin !== join) return;
      join.cancelled = true; // quiet disconnect (disconnectQuietly)
      closeActiveJoin();
    },
    established(): boolean {
      return join.gameConnected;
    },
  };
}

/** Whether a join/connection is currently live (Net.active/client()). */
export function netActive(): boolean {
  return activeJoin !== null;
}

/** Whether the last join finished its world load (net.clientLoaded). */
export function netClientLoaded(): boolean {
  return activeJoin !== null && activeJoin.clientLoaded;
}

// ===========================================================================
// W23-D — in-game client calls (chat + quiet disconnect)
// ===========================================================================

/**
 * Call.sendChatMessage(message) — ChatFragment.sendMessage (ChatFragment.java
 * L236) → Call.sendChatMessage → Net.send(new SendChatMessageCallPacket, true)
 * (javap Call.sendChatMessage: reliable=true). The packet payload is exactly
 * TypeIO.writeString(message) (javap SendChatMessageCallPacket.write).
 * Returns whether the packet could be sent (net.active + gameConnected).
 */
export function sendChatMessage(message: string): boolean {
  const join = activeJoin;
  if (join === null || !join.gameConnected || join.cancelled || join.failed) return false;
  const payload: number[] = [];
  writeTypeIOString(payload, message);
  sendTcp(join, buildGamePacketFrame(PACKET_SEND_CHAT, new Uint8Array(payload)));
  return true;
}

/**
 * Call.pingLocation(player, x, y, text) — ChatFragment.checkPing
 * (ChatFragment.java L202-219) → Call.pingLocation → client payload
 * [f32 x][f32 y][TypeIO.writeString text] (javap PingLocationCallPacket.write
 * — the Player entity is only written by the server broadcast). Returns
 * whether the packet could be sent.
 */
export function sendPingLocation(x: number, y: number, text: string): boolean {
  const join = activeJoin;
  if (join === null || !join.gameConnected || join.cancelled || join.failed) return false;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat32(0, x, false); // big-endian (arc Writes.f)
  view.setFloat32(4, y, false);
  const payload: number[] = [];
  for (let i = 0; i < 8; i++) payload.push(view.getUint8(i));
  writeTypeIOString(payload, text);
  sendTcp(join, buildGamePacketFrame(PACKET_PING_LOCATION, new Uint8Array(payload)));
  return true;
}

/**
 * netClient.disconnectQuietly() (NetClient.java L731-736): quiet=true,
 * connecting=false, net.disconnect() — no dialogs, no further callbacks. The
 * caller (PausedDialog.runExitSave for a net client) then resets to the menu.
 */
export function disconnectQuietly(): boolean {
  if (activeJoin === null) return false;
  const join = activeJoin;
  join.cancelled = true; // quiet: the close fires no handler callbacks
  closeActiveJoin();
  return true;
}

// ===========================================================================
// W27-B3 — dynamic @Remote registry transport wiring
// ===========================================================================

/**
 * Wires the dynamic @Remote registry's transport context once at module load:
 * Java Net.send(packet, reliable) on the client → ArcNetProvider.sendClient →
 * PacketSerializer framing ([u8 id][u16 len][u8 comp][payload] — packet-io's
 * buildGamePacketFrame) → bridge TCP relay. The registry stays
 * transport-agnostic (headless-testable); the mods loader / W27-B4 JVM
 * interpreter drive it via invokeRemote.
 *
 * `reliable` mirrors Java's net.send(packet, !unreliable): arc routes
 * unreliable packets over the UDP connection; the browser transport is
 * TCP-only (documented deviation — see agent-ctx/pipeline/W27-B3-REMOTE.md;
 * the bridge does relay 0x02 UDP datagrams, but only the arc handshake uses
 * it today).
 */
setRemoteNetContext({
  netActive: () => activeJoin !== null,
  isClient: () => activeJoin !== null,
  clientLoaded: () => activeJoin !== null && activeJoin.clientLoaded,
  sendPacket(id, payload, reliable) {
    const join = activeJoin;
    if (join === null || !join.gameConnected || join.cancelled || join.failed) return false;
    sendTcp(join, buildGamePacketFrame(id, payload));
    return true;
  },
});
