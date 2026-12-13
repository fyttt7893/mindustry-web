/**
 * mindustry-web-proxy - pure WebSocket <-> TCP/UDP byte-stream relay
 * mini-service for the Mindustry web port. Bun service on port 3001
 * (PROXY_PORT), zero runtime dependencies.
 *
 * W22-N1: the proxy is a dumb pipe - it never parses the game protocol
 * (Mindustry/arc framing, registration, keepalives are all client-side in
 * src/game/mindustry/net/). It relays:
 *   - tag 0x01 frames <-> raw TCP stream bytes to the target server
 *   - tag 0x02 frames <-> raw UDP datagrams (sessions with options.udp)
 * plus connection lifecycle, security checks and metrics.
 *
 * Routes:
 *   /        WebSocket upgrade (the relay + control protocol; browsers connect
 *            via the gateway as new WebSocket("/?XTransformPort=3001"))
 *   /stats   JSON traffic stats
 *   /healthz liveness probe ("ok")
 *
 * See README.md for the full protocol and env vars.
 */
import { handleBinaryFrame, handleControlText } from './src/control';
import { logLine, stats } from './src/metrics/stats';
import { rateLimiter, CONN_LIMIT_PER_MIN, BYTES_LIMIT_PER_MIN } from './src/security/rate-limit';
import { authEnabled } from './src/security/auth';
import { securitySummary } from './src/security/allowlist';
import type { ProxyWebSocket, WSContextData } from './src/session';

// ---------------------------------------------------------------------------
// Local structural types for the small slice of the Bun API this service uses.
// Declared here (module scope) so the code typechecks with or without
// bun-types; at runtime these are Bun's real objects.
// ---------------------------------------------------------------------------

interface ProxyUpgradeServer {
  requestIP(request: Request): { address: string; family: string; port: number } | null;
  upgrade(request: Request, options?: { data?: unknown }): boolean;
}

interface ProxyWebSocketOptions {
  /** Seconds without WS-level traffic before Bun closes the connection. */
  idleTimeout?: number;
  perMessageDeflate?: boolean;
  open?(ws: ProxyWebSocket): void | Promise<void>;
  message?(ws: ProxyWebSocket, message: string | ArrayBuffer | Uint8Array): void | Promise<void>;
  close?(ws: ProxyWebSocket, code: number, reason: string): void | Promise<void>;
  drain?(ws: ProxyWebSocket): void | Promise<void>;
  ping?(ws: ProxyWebSocket, data: string | ArrayBufferView | number): void | Promise<void>;
  pong?(ws: ProxyWebSocket, data: string | ArrayBufferView | number): void | Promise<void>;
}

interface ProxyServeOptions {
  port: number;
  fetch(request: Request, server: ProxyUpgradeServer): Response | undefined | Promise<Response | undefined>;
  websocket: ProxyWebSocketOptions;
}

interface ProxyBunGlobal {
  readonly version: string;
  serve(options: ProxyServeOptions): { readonly port: number; stop(closeActiveConnections?: boolean): void };
}

declare const Bun: ProxyBunGlobal;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

function envInt(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

const PORT = envInt('PROXY_PORT', 3001);
const IDLE_TIMEOUT_MS = envInt('PROXY_IDLE_TIMEOUT_MS', 30_000);
const TICK_MS = 1000;
const HEARTBEAT_EVERY_MS = 15_000;
const HEARTBEAT_TIMEOUT_MS = 45_000;
const ENABLE_COMPRESSION = process.env.PROXY_COMPRESSION === '1';

// ---------------------------------------------------------------------------
// WebSocket registry (all live websockets, for heartbeat + maintenance)
// ---------------------------------------------------------------------------

const wsRegistry = new Set<ProxyWebSocket>();

function clientIp(request: Request, server: ProxyUpgradeServer): string {
  // Behind the gateway (Caddy) X-Forwarded-For holds the real client address;
  // direct connections fall back to the socket address.
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return server.requestIP(request)?.address ?? 'unknown';
}

function newWSContext(request: Request, server: ProxyUpgradeServer): WSContextData {
  return {
    ip: clientIp(request, server),
    openedAt: Date.now(),
    lastPong: Date.now(),
    lastPingAt: 0,
    udpNoticeLogged: false,
    sessions: new Map(),
    activeSessionId: null,
  };
}

function closeAllSessions(ws: ProxyWebSocket, reason: string): void {
  for (const session of [...ws.data.sessions.values()]) session.close(reason);
}

function resumeSessions(ws: ProxyWebSocket): void {
  for (const session of ws.data.sessions.values()) session.resumeIfPossible();
}

// ---------------------------------------------------------------------------
// HTTP routes + WebSocket server
// ---------------------------------------------------------------------------

const server = Bun.serve({
  port: PORT,
  fetch(request, upgradeServer) {
    const url = new URL(request.url);
    switch (url.pathname) {
      case '/stats':
        return new Response(JSON.stringify(stats.snapshot(), null, 2), {
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      case '/healthz':
        return new Response('ok', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      case '/': {
        const context = newWSContext(request, upgradeServer);
        if (upgradeServer.upgrade(request, { data: context })) return undefined;
        return new Response('websocket upgrade required', {
          status: 426,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      default:
        return new Response('not found', { status: 404 });
    }
  },
  websocket: {
    // Bun closes silent websockets after this; the heartbeat pings every 15s
    // keep live connections open well below it.
    idleTimeout: 300,
    perMessageDeflate: ENABLE_COMPRESSION,
    open(ws) {
      wsRegistry.add(ws);
      logLine('ws', `client connected from ${ws.data.ip} (${wsRegistry.size} websocket(s) open)`);
    },
    async message(ws, message) {
      if (typeof message === 'string') {
        await handleControlText(ws, message);
        return;
      }
      const data = message instanceof Uint8Array ? message : new Uint8Array(message);
      handleBinaryFrame(ws, data);
    },
    close(ws) {
      wsRegistry.delete(ws);
      logLine('ws', `client disconnected from ${ws.data.ip} (${wsRegistry.size} websocket(s) open)`);
      closeAllSessions(ws, 'websocket closed');
    },
    drain(ws) {
      // WS send buffer drained - resume paused TCP reads.
      resumeSessions(ws);
    },
    pong(ws) {
      ws.data.lastPong = Date.now();
    },
  },
});

// ---------------------------------------------------------------------------
// Maintenance tick: idle timeouts, WS heartbeat, backpressure resume, pruning
// ---------------------------------------------------------------------------

function tick(): void {
  const now = Date.now();
  const dead: ProxyWebSocket[] = [];
  for (const ws of wsRegistry) {
    if (ws.readyState !== 1) {
      dead.push(ws);
      continue;
    }
    // Session idle timeout (no data frames in either direction).
    for (const session of [...ws.data.sessions.values()]) {
      if (now - session.lastActivity > IDLE_TIMEOUT_MS) {
        logLine('session', `idle timeout (${IDLE_TIMEOUT_MS}ms without traffic) - closing ${session.id}`);
        session.close('idle timeout');
      }
    }
    // WS heartbeat: ping every 15s; terminate if no pong for 45s.
    if (now - ws.data.lastPingAt >= HEARTBEAT_EVERY_MS) {
      ws.data.lastPingAt = now;
      try {
        ws.ping();
      } catch {
        // socket closing
      }
    }
    if (now - ws.data.lastPong > HEARTBEAT_TIMEOUT_MS) {
      dead.push(ws);
    }
    // Backpressure resume safety net (the drain event usually handles it).
    resumeSessions(ws);
  }
  for (const ws of dead) {
    wsRegistry.delete(ws);
    logLine('ws', `heartbeat timeout from ${ws.data.ip} - terminating`);
    closeAllSessions(ws, 'heartbeat timeout');
    try {
      ws.terminate();
    } catch {
      // already terminated
    }
  }
  rateLimiter.prune();
  stats.pruneClosedSessions(5 * 60_000);
}

// Guard the interval + signal handlers against `bun --hot` re-runs registering
// duplicates (global state survives hot reloads).
interface ProxyGlobal {
  __mindustryProxyTick?: ReturnType<typeof setInterval>;
  __mindustryProxySignals?: boolean;
}
const globalState = globalThis as typeof globalThis & ProxyGlobal;

if (globalState.__mindustryProxyTick !== undefined) clearInterval(globalState.__mindustryProxyTick);
globalState.__mindustryProxyTick = setInterval(tick, TICK_MS);

if (!globalState.__mindustryProxySignals) {
  globalState.__mindustryProxySignals = true;
  const shutdown = (signal: string) => {
    logLine('proxy', `${signal} received - shutting down`);
    for (const ws of [...wsRegistry]) closeAllSessions(ws, 'proxy shutdown');
    server.stop(true);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('uncaughtException', (err) => {
    stats.logError(null, `uncaught exception: ${err.stack ?? err.message}`);
  });
  process.on('unhandledRejection', (reason) => {
    stats.logError(
      null,
      `unhandled rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`,
    );
  });
}

// ---------------------------------------------------------------------------

const sec = securitySummary();
logLine('proxy', `mindustry-web-proxy v2 (pure relay) listening on port ${server.port} (bun ${Bun.version})`);
logLine(
  'proxy',
  `security: LOCAL_DEV=${sec.localDev ? '1' : '0'} allowlistEntries=${sec.allowlistEntries} authToken=${authEnabled() ? 'required' : 'off'}`,
);
logLine(
  'proxy',
  `limits: conn=${CONN_LIMIT_PER_MIN}/min bytes=${BYTES_LIMIT_PER_MIN}/min idleTimeout=${IDLE_TIMEOUT_MS}ms connectTimeout=${process.env.PROXY_CONNECT_TIMEOUT_MS ?? '10000'}ms compression=${ENABLE_COMPRESSION ? 'on' : 'off'}`,
);
