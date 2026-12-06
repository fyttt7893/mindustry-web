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
 *  - Connect attempt: WebSocket → bridge → server TCP socket. On TCP
 *    establish the vanilla client fires its Connect event and NetClient sends
 *    a real ConnectPacket (Java core/NetClient.java L91-120); we build the
 *    exact same bytes (Packets.java L147-168 + ArcNetProvider.PacketSerializer
 *    L488-570 + arc TcpConnection 2-byte length prefix). Failures are mapped
 *    1:1 through Net.showError (Java net/Net.java L96-142) into the bundle
 *    `connectfail` dialog.
 *
 * What is IMPOSSIBLE in the browser (vanilla ground truth kept):
 *  - LAN discovery: UDP broadcast/multicast (Java ArcNetProvider.discoverServers
 *    L298-314, multicastGroup 227.2.7.7). No UDP in browsers → JoinDialog shows
 *    the vanilla "@hosts.none" end state after the discovery animation.
 *  - Server info ping: vanilla sends the 2-byte UDP probe {-2,1} and reads
 *    writeServerData from the UDP reply (ArcNetProvider.pingHostImpl L278-292;
 *    the server only answers via the UDP discovery handler, arc Server.java
 *    L311-317). TCP-only bridges can never obtain it → server cards show the
 *    vanilla unpingable states ("@host.invalid" / header-only cards).
 *  - Completing the join: the world-stream/remote-invoke protocol is W4-N.
 */

import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { Core } from '@/game/core';
import { CRC32, base64Decode, base64Encode } from '@/game/arc/util/io';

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

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/**
 * Tests a proxy connection: opens the WS, sends the connect control frame and
 * waits for "connected" / "error" / timeout. Resolves with the result.
 */
export async function testProxyConnection(cfg: ProxyConfig): Promise<TestResult> {
  const started = performance.now();
  const url = normalizeUrl(cfg.proxyUrl);
  const timeoutMs = cfg.timeoutMs ?? 5000;

  return new Promise<TestResult>((resolve) => {
    let settled = false;
    const finish = (result: TestResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      resolve(result);
    };
    const fail = (error: string): void => {
      finish({ ok: false, elapsedMs: performance.now() - started, error });
    };

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    ws.binaryType = 'arraybuffer';

    const timer = setTimeout(() => {
      fail(`Timed out after ${timeoutMs}ms`);
    }, timeoutMs);

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'connect',
        target: { host: cfg.host, port: cfg.port, protocol: 'tcp' },
        options: { transport: cfg.transport, timeoutMs },
      }));
    };
    ws.onmessage = (ev: MessageEvent) => {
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
    ws.onerror = () => {
      fail('WebSocket error (proxy unreachable?)');
    };
    ws.onclose = () => {
      if (!settled) fail('WebSocket closed before the connection was established');
    };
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
  | 'error.timedout' | 'error.alreadyconnected' | 'error.any';

/**
 * Maps a raw bridge/browser error message onto the vanilla Net.showError
 * taxonomy. The proxy relays the OS socket error for the TCP dial, so the
 * same substrings Java matches appear here ("connection refused", "timeout",
 * "invalid address"...). Java Net.java L108-127.
 */
export function classifyNetError(raw: string): NetErrorKind {
  const error = raw.toLowerCase();
  if (error.includes('timed out') || error.includes('timeout') || error.includes('timedout')) {
    return 'error.timedout';
  }
  if (error.includes('connection refused') || error.includes('econnrefused') || error.includes('route to host')
    || error.includes('ehostunreach') || error.includes('enetunreach')
    || error.includes('unreachable') || error.includes('unknownhost') || error.includes('unknown host')
    || error.includes('closed before') || error.includes('websocket error') || error.includes('network')
    || error.includes('failed to fetch')) {
    return 'error.unreachable';
  }
  if (error.includes('port out of range') || error.includes('invalid argument')
    || (error.includes('invalid') && error.includes('address')) || error.includes('address associated')
    || error.includes('allowlist') || error.includes('not allowed')) {
    return 'error.invalidaddress';
  }
  if (error.includes('alreadyconnected') || error.includes('connection is closed')
    || error.includes('unauthorized') || error.includes('rate limit')) {
    return 'error.alreadyconnected';
  }
  if (error.includes('mismatch')) {
    return 'error.mismatch';
  }
  return 'error.any';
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

/** LZ4 block, literals-only (valid LZ4; the server's LZ4 decompressor accepts it).
 *  ArcNetProvider.PacketSerializer L565-574 compresses packets ≥36 bytes. */
function lz4LiteralBlock(data: Uint8Array): Uint8Array {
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
  // 8 raw uuid bytes + 8-byte big-endian CRC32 long (server reads all 16)
  const uuidBytes = base64Decode(p.uuid);
  for (let i = 0; i < uuidBytes.length; i++) payload.push(uuidBytes[i]);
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
  const framePayload = compressed ? lz4LiteralBlock(raw) : raw;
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
// The honest connect state machine (vanilla JoinDialog.connect L588-614 +
// NetClient Connect handler L91-126 + Net showError)
// ===========================================================================

export interface JoinConnectHandlers {
  /** WS+TCP established — vanilla shows "@connecting.establish" here. */
  onEstablish(): void;
  /** First server bytes arrived (world stream / kick invoke — opaque to us). */
  onServerData?(): void;
  /** Server closed the connection after establishing. */
  onDisconnected(): void;
  /** Terminal failure with a raw message (map via classifyNetError). */
  onFail(rawError: string): void;
}

/** arc net read timeout ballpark (client waits this long for server data). */
export const ESTABLISH_TIMEOUT_MS = 12000;
/** WebSocket-level open timeout. */
export const WS_OPEN_TIMEOUT_MS = 8000;

export interface JoinConnectController {
  /** Vanilla loadfrag cancel button: hide overlay + disconnectQuietly. */
  cancel(): void;
}

/**
 * net.connect(ip, port) — attempts a REAL connection:
 *   WebSocket (gateway → proxy :3001) → proxy dials the server's TCP port →
 *   on success sends a genuine ConnectPacket and watches for the server's
 *   response. Every failure path surfaces through onFail with the raw message;
 *   the caller maps it via classifyNetError exactly like Net.showError.
 */
export function joinConnect(
  ip: string,
  port: number,
  handlers: JoinConnectHandlers,
  packet: ConnectPacketParams | null,
): JoinConnectController {
  let cancelled = false;
  let ws: WebSocket | null = null;
  let established = false;
  let sawServerData = false;
  let failSent = false;
  let establishTimer: ReturnType<typeof setTimeout> | null = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = (): void => {
    if (openTimer != null) clearTimeout(openTimer);
    if (establishTimer != null) clearTimeout(establishTimer);
    openTimer = null;
    establishTimer = null;
    try { ws?.close(); } catch { /* noop */ }
    ws = null;
  };

  const fail = (raw: string): void => {
    if (cancelled || failSent) return;
    failSent = true;
    cleanup();
    handlers.onFail(raw);
  };

  try {
    ws = new WebSocket(normalizeUrl(DEFAULT_PROXY_URL));
  } catch (e) {
    handlers.onFail(e instanceof Error ? e.message : String(e));
    return { cancel(): void { cancelled = true; } };
  }
  ws.binaryType = 'arraybuffer';

  openTimer = setTimeout(() => {
    fail('connect timed out');
  }, WS_OPEN_TIMEOUT_MS + ESTABLISH_TIMEOUT_MS);

  ws.onopen = () => {
    // proxy control frame (bridge protocol; see mini-services/proxy README)
    ws?.send(JSON.stringify({
      type: 'connect',
      target: { host: ip, port, protocol: 'tcp' },
      options: { timeoutMs: ESTABLISH_TIMEOUT_MS },
    }));
  };

  ws.onmessage = (ev: MessageEvent) => {
    if (cancelled) return;
    if (typeof ev.data === 'string') {
      try {
        const msg = JSON.parse(ev.data) as { type?: string; message?: string; error?: string };
        if (msg.type === 'connected') {
          // TCP established — vanilla Connect event → NetClient L91-126
          established = true;
          if (openTimer != null) { clearTimeout(openTimer); openTimer = null; }
          handlers.onEstablish();
          if (packet != null) {
            try {
              const bytes = buildConnectPacket(packet);
              // 0x01 channel tag + framed packet (bridge binary framing)
              const framed = new Uint8Array(bytes.length + 1);
              framed[0] = 0x01;
              framed.set(bytes, 1);
              if (ws != null && ws.readyState === WebSocket.OPEN) ws.send(framed);
            } catch (e) {
              fail(`invalid address (${e instanceof Error ? e.message : String(e)})`);
              return;
            }
          }
          // wait for the server's response; the full world-stream client is
          // W4-N, so a vanilla-style read timeout ends the attempt
          establishTimer = setTimeout(() => {
            if (!cancelled && !failSent) fail('connect timed out');
          }, ESTABLISH_TIMEOUT_MS);
        } else if (msg.type === 'error') {
          fail(msg.message ?? msg.error ?? 'connection error');
        } else if (msg.type === 'closed') {
          if (established && !cancelled && !failSent) {
            if (establishTimer != null) { clearTimeout(establishTimer); establishTimer = null; }
            cancelled = true;
            cleanup();
            handlers.onDisconnected();
          } else if (!established) {
            fail(msg.message ?? 'connection is closed');
          }
        }
      } catch {
        fail('invalid proxy response');
      }
    } else {
      // binary frame: 0x01 tag + TCP payload from the server
      const framed = new Uint8Array(ev.data as ArrayBuffer);
      if (framed.length > 1 && framed[0] === 0x01) {
        if (!established) return;
        if (!sawServerData) {
          sawServerData = true;
          handlers.onServerData?.();
          // the handshake is alive but the world-stream client is W4-N; hold
          // the vanilla "@connecting.establish" state until the read timeout
          // fires (vanilla behavior for a stalled stream) — keep the timer.
        }
      }
    }
  };

  ws.onerror = () => {
    if (!established) fail('WebSocket error (proxy unreachable?)');
  };

  ws.onclose = () => {
    if (cancelled || failSent) return;
    if (established) {
      cancelled = true;
      cleanup();
      handlers.onDisconnected();
    } else {
      fail('connection is closed');
    }
  };

  return {
    cancel(): void {
      if (cancelled || failSent) {
        cancelled = true;
        cleanup();
        return;
      }
      cancelled = true;
      cleanup();
    },
  };
}
