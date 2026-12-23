/**
 * mdnet-bridge — dedicated WebSocket <-> Mindustry server bridge (W23-I).
 *
 * Fixed port 3030 (MDNET_BRIDGE_PORT). One WebSocket = one server session.
 * Local-dev counterpart of mini-services/proxy (:3001): no SSRF guards, no
 * middleware, no rate limits — the ONLY job is relaying bytes + logging them.
 *
 * Wire protocol — byte-compatible with the bridge framing the JS net client
 * already speaks (src/game/mindustry/net/net-client.ts):
 *
 *   text frames (JSON):
 *     {type:"connect", target:{host,port,protocol:"tcp"},
 *      options:{arcnet?:boolean, timeoutMs?:number}}
 *       -> {type:"connected", sessionId} | {type:"error", message}
 *     {type:"connect", target:{host,port,protocol:"udp"}}  (W24-3)
 *       -> {type:"connected", sessionId} — UDP-ONLY relay: no TCP socket is
 *          dialed at all; a fresh UDP socket is bound immediately and relays
 *          arbitrary datagrams both ways (tag 0x02). This is the
 *          server-info ping path: the browser client sends the Mindustry
 *          discovery probe (fe 01, ArcNetProvider.pingHostImpl L281-296) and
 *          parses the NetworkIO.writeServerData reply.
 *     {type:"close"}            (session torn down, WS stays usable)
 *     {type:"ping"}             -> {type:"pong"}
 *   binary frames (both directions): [1-byte channel tag][payload]
 *     0x01 = TCP data (client->server = game bytes to the server;
 *            server->client = game bytes from the server, relayed UNCHANGED)
 *     0x02 = UDP datagram (arc entity-sync traffic; relayed via dgram)
 *
 * PURE PASSTHROUGH for all Mindustry protocol bytes — no packet parsing, no
 * re-framing, no compression. The single exception is transport-level: with
 * options.arcnet=true the bridge performs the arc UDP registration on the
 * browser's behalf (browsers have no UDP sockets), exactly like
 * mini-services/proxy/src/arcnet.ts — vanilla v7 servers close any TCP
 * connection whose UDP registration never completes (arc
 * extensions/arcnet/src/arc/net/Server.java L227-230:
 * `if(udp != null && fromConnection.udpRemoteAddress == null){ close }`),
 * so a TCP-only bridge can never finish a vanilla join. Registration relay:
 * observe the u16-framed TCP stream for RegisterTCP (fe 04 <i32 id>) -> send
 * the RegisterUDP datagram (fe 03 <i32 id>, no length prefix) to the server's
 * UDP port every 100ms until RegisterUDP (fe 03) returns over TCP; after
 * that the UDP socket relays both directions (tag 0x02) and sends the arc
 * UDP keepAlive datagram (fe 02) after 19s without a UDP write.
 *
 * Every data chunk is logged with timestamp + direction + byte count + hex
 * prefix (MDNET_LOG_BYTES=0 disables; evidence for the W23-I byte-capture
 * requirement): see log lines tagged [data].
 *
 * HTTP:
 *   /          WebSocket upgrade (any query string is accepted — the sandbox
 *              gateway rule is new WebSocket("/?XTransformPort=3030"))
 *   /healthz   liveness probe ("ok")
 */
import net from 'node:net';
import dgram from 'node:dgram';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

function envInt(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

const PORT = envInt('MDNET_BRIDGE_PORT', 3030);
const DEFAULT_CONNECT_TIMEOUT_MS = envInt('MDNET_CONNECT_TIMEOUT_MS', 10_000);
/** Byte-level chunk logging (the W23-I packet evidence). */
const LOG_BYTES = process.env.MDNET_LOG_BYTES !== '0';
/** Hex bytes shown per data chunk. */
const HEX_PREFIX = 16;
/** Arc Client.java registration loop interval (wait/100ms). */
const REGISTER_INTERVAL_MS = 100;
/** Safety cap for the registration loop. */
const REGISTER_TIMEOUT_MS = 20_000;
/** arc UdpConnection.java keepAliveMillis. */
const UDP_KEEPALIVE_MS = 19_000;

// Bridge channel tags (client framing, NOT Mindustry protocol bytes).
const TAG_TCP = 0x01;
const TAG_UDP = 0x02;

// arc framework constants (transport handshake, see header).
const FRAMEWORK_TAG = 0xfe;
const FW_REGISTER_UDP = 3;
const FW_REGISTER_TCP = 4;

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

function ts(): string {
  return new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
}

function log(tag: string, msg: string): void {
  console.log(`[${ts()}] [${tag}] ${msg}`);
}

function hexHead(bytes: Uint8Array, max: number): string {
  const n = Math.min(max, bytes.length);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(bytes[i].toString(16).padStart(2, '0'));
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Structural types for the Bun API slice used here (typecheck-safe without
// bun-types at runtime; same pattern as mini-services/proxy/index.ts).
// ---------------------------------------------------------------------------

interface BridgeWebSocket {
  readonly data: { ip: string; session: BridgeSession | null };
  readonly readyState: number;
  sendText(data: string): number;
  sendBinary(data: Uint8Array): number;
  close(code?: number, reason?: string): void;
  terminate(): void;
}

interface BridgeUpgradeServer {
  requestIP(request: Request): { address: string } | null;
  upgrade(request: Request, options?: { data?: unknown }): boolean;
}

interface BridgeServeOptions {
  port: number;
  fetch(request: Request, upgradeServer: BridgeUpgradeServer): Response | undefined | Promise<Response | undefined>;
  websocket: {
    open?(ws: BridgeWebSocket): void | Promise<void>;
    message?(ws: BridgeWebSocket, message: string | ArrayBuffer | Uint8Array): void | Promise<void>;
    close?(ws: BridgeWebSocket, code: number, reason: string): void | Promise<void>;
  };
}

interface BridgeBunGlobal {
  readonly version: string;
  serve(options: BridgeServeOptions): { readonly port: number; stop(closeActiveConnections?: boolean): void };
}

declare const Bun: BridgeBunGlobal;

// ---------------------------------------------------------------------------
// BridgeSession — one WS <-> one Mindustry TCP (+optional UDP) relay
// ---------------------------------------------------------------------------

class BridgeSession {
  readonly id: string;
  readonly ws: BridgeWebSocket;
  readonly host: string;
  readonly port: number;
  readonly createdAt = Date.now();

  private tcp: net.Socket | null = null;
  private udp: dgram.Socket | null = null;
  private closed = false;

  // arc handshake state (options.arcnet).
  private readonly arcnet: boolean;
  private tcpBuffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private connectionId = -1;
  private tcpRegistered = false;
  private udpRegistered = false;
  private registerTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private lastUdpWrite = Date.now();

  bytesIn = 0; // client -> server (TCP payload, tag excluded)
  bytesOut = 0; // server -> client (TCP payload, tag excluded)

  constructor(ws: BridgeWebSocket, id: string, host: string, port: number, arcnet: boolean) {
    this.ws = ws;
    this.id = id;
    this.host = host;
    this.port = port;
    this.arcnet = arcnet;
  }

  /** Dial the Mindustry server TCP socket. Rejects on error/timeout. */
  connectTCP(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      this.tcp = socket;
      socket.setNoDelay(true);
      const timer = setTimeout(() => {
        reject(new Error(`connect timeout after ${timeoutMs}ms (${this.host}:${this.port})`));
        socket.destroy();
      }, timeoutMs);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
      socket.on('data', (chunk: Buffer) => this.onServerChunk(chunk));
      socket.once('close', () => this.close('tcp closed by remote'));
      socket.on('error', () => { /* post-connect errors surface via close */ });
      socket.connect({ host: this.host, port: this.port });
    });
  }

  /** Client -> server TCP payload (WS tag already stripped). */
  handleClientData(payload: Uint8Array): void {
    if (this.closed || this.tcp === null) return;
    this.bytesIn += payload.length;
    if (LOG_BYTES) log('data', `${this.id} c2s tcp len=${payload.length} hex=${hexHead(payload, HEX_PREFIX)}`);
    const ok = this.tcp.write(payload, (err) => {
      if (err) this.close(`tcp write error: ${err.message}`);
    });
    void ok; // drain handling omitted: game traffic is small vs socket buffers
  }

  /** Client -> server UDP datagram (WS tag 0x02 payload; arcnet mode only). */
  sendClientDatagram(payload: Uint8Array): void {
    if (this.closed || this.udp === null) return;
    if (LOG_BYTES) log('data', `${this.id} c2s udp len=${payload.length} hex=${hexHead(payload, HEX_PREFIX)}`);
    this.udp.send(Buffer.from(payload), this.port, this.host, (err) => {
      if (err) log('bridge', `${this.id} udp send error: ${err.message}`);
    });
    this.lastUdpWrite = Date.now();
  }

  close(reason: string, notify = true): void {
    if (this.closed) return;
    this.closed = true;
    if (this.registerTimer !== null) clearInterval(this.registerTimer);
    if (this.keepaliveTimer !== null) clearInterval(this.keepaliveTimer);
    this.registerTimer = null;
    this.keepaliveTimer = null;
    const tcp = this.tcp;
    this.tcp = null;
    if (tcp !== null) {
      tcp.removeAllListeners('data');
      tcp.removeAllListeners('close');
      tcp.on('error', () => { /* swallow destroy errors */ });
      try { tcp.destroy(); } catch { /* already destroyed */ }
    }
    const udp = this.udp;
    this.udp = null;
    if (udp !== null) {
      udp.removeAllListeners('message');
      udp.removeAllListeners('error');
      try { udp.close(); } catch { /* already closed */ }
    }
    log('session', `${this.id} closed (${reason}) bytesIn=${this.bytesIn} bytesOut=${this.bytesOut} lifetime=${Date.now() - this.createdAt}ms`);
    if (this.ws.data.session === this) this.ws.data.session = null;
    if (notify) {
      try {
        this.ws.sendText(JSON.stringify({
          type: 'closed',
          sessionId: this.id,
          reason,
          bytesIn: this.bytesIn,
          bytesOut: this.bytesOut,
        }));
      } catch { /* ws already closed */ }
    }
  }

  isClosed(): boolean {
    return this.closed;
  }

  // ---------------------------------------------------------------- private

  /** Server -> client TCP bytes: log, arcnet-observe, relay to the WS. */
  private onServerChunk(chunk: Buffer): void {
    if (this.closed) return;
    this.bytesOut += chunk.length;
    if (LOG_BYTES) log('data', `${this.id} s2c tcp len=${chunk.length} hex=${hexHead(chunk, HEX_PREFIX)}`);
    if (this.arcnet) this.observeTcpFrames(chunk);
    try {
      this.ws.sendBinary(encodeTagged(TAG_TCP, chunk));
    } catch {
      this.close('websocket send failed');
    }
  }

  /**
   * Transport-level arc handshake observation ONLY (no game packets touched):
   * u16-length frames whose first byte is the framework tag 0xfe.
   */
  private observeTcpFrames(chunk: Buffer): void {
    this.tcpBuffer = this.tcpBuffer.length === 0 ? chunk : Buffer.concat([this.tcpBuffer, chunk]);
    for (;;) {
      if (this.tcpBuffer.length < 2) return;
      const frameLen = this.tcpBuffer.readUInt16BE(0);
      if (frameLen === 0) { // null packet — skip prefix
        this.tcpBuffer = this.tcpBuffer.subarray(2);
        continue;
      }
      if (this.tcpBuffer.length < 2 + frameLen) return;
      const frame = this.tcpBuffer.subarray(2, 2 + frameLen);
      this.tcpBuffer = this.tcpBuffer.subarray(2 + frameLen);
      if (frame.length < 2 || frame[0] !== FRAMEWORK_TAG) continue;
      const fwid = frame[1];
      if (fwid === FW_REGISTER_TCP && !this.tcpRegistered) {
        this.tcpRegistered = true;
        this.connectionId = frame.readInt32BE(2);
        log('arcnet', `${this.id} RegisterTCP id=${this.connectionId} -> starting udp registration loop`);
        this.startUdpRelay();
        this.startRegisterLoop();
      } else if (fwid === FW_REGISTER_UDP && !this.udpRegistered) {
        this.udpRegistered = true;
        this.stopRegisterLoop();
        log('arcnet', `${this.id} udp registration confirmed (RegisterUDP over TCP)`);
      }
    }
  }

  /** Bind the UDP relay socket immediately (protocol "udp", W24-3): a
   *  datagram-only session with no TCP leg and no arc registration — the
   *  browser sends its datagrams as tag-0x02 frames and reads the server's
   *  replies the same way. No keepalive loop: ping sessions are short-lived
   *  and the WS close handler tears the socket down (the arc keepAlive fe 02
   *  datagram is only meaningful once a registration completed — arcnet). */
  startUdp(): void {
    this.bindUdp();
  }

  /** Bind the UDP socket and relay server datagrams to the WS (tag 0x02). */
  private startUdpRelay(): void {
    if (this.udp !== null) return;
    this.bindUdp();
    if (this.udp !== null) this.keepaliveTimer = setInterval(() => this.udpKeepaliveTick(), 1000);
  }

  /** Shared UDP socket setup: message relay s2c + error teardown. */
  private bindUdp(): void {
    if (this.closed || this.udp !== null) return;
    const udp = dgram.createSocket('udp4');
    this.udp = udp;
    udp.on('message', (msg: Buffer) => {
      if (this.closed) return;
      if (LOG_BYTES) log('data', `${this.id} s2c udp len=${msg.length} hex=${hexHead(msg, HEX_PREFIX)}`);
      try {
        this.ws.sendBinary(encodeTagged(TAG_UDP, msg));
      } catch {
        this.close('websocket send failed');
      }
    });
    udp.on('error', (err: Error) => {
      log('bridge', `${this.id} udp error: ${err.message}`);
      this.close(`udp error: ${err.message}`);
    });
  }

  /** arc Client.connect registration loop: RegisterUDP datagram every 100ms. */
  private startRegisterLoop(): void {
    if (this.closed || this.registerTimer !== null || this.udp === null) return;
    const datagram = Buffer.alloc(6);
    datagram[0] = FRAMEWORK_TAG;
    datagram[1] = FW_REGISTER_UDP;
    datagram.writeInt32BE(this.connectionId, 2);
    const started = Date.now();
    const tick = (): void => {
      if (this.closed || this.udpRegistered) {
        this.stopRegisterLoop();
        return;
      }
      if (Date.now() - started > REGISTER_TIMEOUT_MS) {
        log('arcnet', `${this.id} udp registration did not confirm in ${REGISTER_TIMEOUT_MS}ms`);
        this.stopRegisterLoop();
        return;
      }
      if (this.udp === null) return;
      this.udp.send(datagram, this.port, this.host, (err) => {
        if (err) log('arcnet', `${this.id} udp send error: ${err.message}`);
      });
      this.lastUdpWrite = Date.now();
    };
    tick();
    this.registerTimer = setInterval(tick, REGISTER_INTERVAL_MS);
  }

  private stopRegisterLoop(): void {
    if (this.registerTimer !== null) {
      clearInterval(this.registerTimer);
      this.registerTimer = null;
    }
  }

  /** arc UdpConnection keepAlive: fe 02 datagram after 19s without writes. */
  private udpKeepaliveTick(): void {
    if (this.closed || !this.udpRegistered || this.udp === null) return;
    if (Date.now() - this.lastUdpWrite < UDP_KEEPALIVE_MS) return;
    this.udp.send(Buffer.from([FRAMEWORK_TAG, 0x02]), this.port, this.host, () => { /* best effort */ });
    this.lastUdpWrite = Date.now();
  }
}

// ---------------------------------------------------------------------------
// Framing helpers
// ---------------------------------------------------------------------------

function encodeTagged(tag: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + payload.length);
  out[0] = tag;
  out.set(payload, 1);
  return out;
}

function sendJson(ws: BridgeWebSocket, value: unknown): void {
  try {
    ws.sendText(JSON.stringify(value));
  } catch { /* ws closed */ }
}

// ---------------------------------------------------------------------------
// Control protocol handling
// ---------------------------------------------------------------------------

function clientIp(request: Request, server: BridgeUpgradeServer): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return server.requestIP(request)?.address ?? 'unknown';
}

interface ConnectMessage {
  host: string;
  port: number;
  timeoutMs: number;
  arcnet: boolean;
  protocol: 'tcp' | 'udp';
}

function parseConnect(raw: unknown): { ok: true; msg: ConnectMessage } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'connect requires an object' };
  }
  const obj = raw as Record<string, unknown>;
  const target = obj['target'];
  if (typeof target !== 'object' || target === null || Array.isArray(target)) {
    return { ok: false, error: 'connect requires a "target" object' };
  }
  const t = target as Record<string, unknown>;
  if (typeof t['host'] !== 'string' || t['host'].trim().length === 0) {
    return { ok: false, error: 'connect target requires a "host" string' };
  }
  if (typeof t['port'] !== 'number' || !Number.isInteger(t['port']) || t['port'] < 1 || t['port'] > 65535) {
    return { ok: false, error: 'connect target requires an integer "port" between 1 and 65535' };
  }
  if (t['protocol'] !== undefined && t['protocol'] !== 'tcp' && t['protocol'] !== 'udp') {
    return { ok: false, error: 'protocol must be "tcp" or "udp"' };
  }
  const protocol = (t['protocol'] ?? 'tcp') as 'tcp' | 'udp';
  let timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS;
  let arcnet = false;
  const options = obj['options'];
  if (options !== undefined) {
    if (typeof options !== 'object' || options === null || Array.isArray(options)) {
      return { ok: false, error: 'connect "options" must be an object' };
    }
    const o = options as Record<string, unknown>;
    if (o['timeoutMs'] !== undefined) {
      if (typeof o['timeoutMs'] !== 'number' || !Number.isFinite(o['timeoutMs']) || o['timeoutMs'] < 100 || o['timeoutMs'] > 120_000) {
        return { ok: false, error: 'options.timeoutMs must be a number between 100 and 120000' };
      }
      timeoutMs = o['timeoutMs'];
    }
    if (o['arcnet'] !== undefined) {
      if (typeof o['arcnet'] !== 'boolean') return { ok: false, error: 'options.arcnet must be a boolean' };
      arcnet = o['arcnet'];
    }
  }
  return { ok: true, msg: { host: t['host'] as string, port: t['port'] as number, timeoutMs, arcnet, protocol } };
}

async function handleControlText(ws: BridgeWebSocket, text: string): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    sendJson(ws, { type: 'error', message: `invalid JSON (${(err as Error).message})` });
    return;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    sendJson(ws, { type: 'error', message: 'control message must be a JSON object' });
    return;
  }
  const type = (raw as Record<string, unknown>)['type'];
  if (type === 'ping') {
    sendJson(ws, { type: 'pong' });
    return;
  }
  if (type === 'close') {
    const session = ws.data.session;
    if (session !== null) session.close('closed by client');
    return;
  }
  if (type !== 'connect') {
    sendJson(ws, { type: 'error', message: `unknown control message type "${String(type)}"` });
    return;
  }
  const parsed = parseConnect(raw);
  if (!parsed.ok) {
    sendJson(ws, { type: 'error', message: parsed.error });
    return;
  }
  if (ws.data.session !== null && !ws.data.session.isClosed()) {
    sendJson(ws, { type: 'error', message: 'this websocket already has a session (one per websocket)' });
    return;
  }
  const { host, port, timeoutMs, arcnet, protocol } = parsed.msg;
  const id = Math.random().toString(16).slice(2, 10);
  const session = new BridgeSession(ws, id, host, port, arcnet);
  ws.data.session = session;

  // W24-3: UDP-only relay (server-info ping path) — bind the datagram socket
  // up front, never dial TCP, never run the arc registration loop.
  if (protocol === 'udp') {
    session.startUdp();
    log('session', `${id} udp-only relay ${ws.data.ip} <-> ${host}:${port} (server-info ping mode)`);
    sendJson(ws, { type: 'connected', sessionId: id });
    return;
  }

  log('session', `${id} connecting ${ws.data.ip} <-> ${host}:${port}${arcnet ? ' (arcnet handshake mode)' : ''}`);
  try {
    await session.connectTCP(timeoutMs);
  } catch (err) {
    const message = (err as Error).message;
    log('bridge', `${id} connect failed: ${message}`);
    session.close(`connect failed: ${message}`, false);
    sendJson(ws, { type: 'error', message: `connect failed: ${message}`, sessionId: id });
    return;
  }
  log('session', `${id} relaying ${ws.data.ip} <-> ${host}:${port}${arcnet ? ' (arcnet handshake mode)' : ''}`);
  sendJson(ws, { type: 'connected', sessionId: id });
}

function handleBinaryFrame(ws: BridgeWebSocket, data: Uint8Array): void {
  if (data.length < 1) return;
  const session = ws.data.session;
  const tag = data[0];
  const payload = data.subarray(1);
  if (session === null || session.isClosed()) {
    if (tag === TAG_TCP || tag === TAG_UDP) {
      log('bridge', `binary frame with tag 0x${tag.toString(16)} but no session - dropped`);
    }
    return;
  }
  if (tag === TAG_TCP) {
    session.handleClientData(payload.slice()); // copy: ws buffer reuse
    return;
  }
  if (tag === TAG_UDP) {
    session.sendClientDatagram(payload.slice());
    return;
  }
  log('bridge', `dropped binary frame with unknown channel tag 0x${tag.toString(16).padStart(2, '0')}`);
}

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------

const server = Bun.serve({
  port: PORT,
  fetch(request, upgradeServer) {
    const url = new URL(request.url);
    switch (url.pathname) {
      case '/healthz':
        return new Response('ok', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      case '/': {
        if (upgradeServer.upgrade(request, { data: { ip: clientIp(request, upgradeServer), session: null } })) return undefined;
        return new Response('websocket upgrade required', { status: 426, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      default:
        return new Response('not found', { status: 404 });
    }
  },
  websocket: {
    open(ws) {
      log('ws', `client connected from ${ws.data.ip}`);
    },
    async message(ws, message) {
      if (typeof message === 'string') {
        await handleControlText(ws, message);
        return;
      }
      const data = message instanceof Uint8Array ? message : new Uint8Array(message as ArrayBuffer);
      handleBinaryFrame(ws, data);
    },
    close(ws) {
      log('ws', `client disconnected from ${ws.data.ip}`);
      const session = ws.data.session;
      if (session !== null) session.close('websocket closed', false);
    },
  },
});

// Guard the signal handlers against `bun --hot` re-registration.
interface BridgeGlobal { __mdnetBridgeSignals?: boolean }
const globalState = globalThis as typeof globalThis & BridgeGlobal;
if (!globalState.__mdnetBridgeSignals) {
  globalState.__mdnetBridgeSignals = true;
  const shutdown = (signal: string): void => {
    log('bridge', `${signal} received - shutting down`);
    server.stop(true);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

log('bridge', `mdnet-bridge listening on port ${server.port} (bun ${Bun.version})${LOG_BYTES ? ' byte-log on' : ' byte-log OFF'}`);
