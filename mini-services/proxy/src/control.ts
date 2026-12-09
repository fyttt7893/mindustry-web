/**
 * Control protocol: JSON text frames (parse + handle) and binary data frames.
 *
 * Client -> proxy (JSON text):
 *   {type:"connect", target:{host, port, protocol:"tcp"|"udp"},
 *    options?:{compression?, timeoutMs?, middleware?:string[], auth?:{token}}}
 *   {type:"close", sessionId, reason?}
 *   {type:"ping"}
 *
 * Proxy -> client (JSON text):
 *   {type:"connected", sessionId}
 *   {type:"closed", sessionId, reason, bytesIn, bytesOut}
 *   {type:"error", message, sessionId?}
 *   {type:"pong"}
 *
 * Binary frames (both directions): [1-byte channel tag][payload] where tag
 * 0x01 = TCP data (see packet-framer.ts). Binary frames are routed to the
 * most recently connected session on the WebSocket (open one WebSocket per
 * session for unambiguous routing).
 *
 * connect validation order (cheapest/structural first):
 *   protocol check -> auth -> per-IP connection rate limit -> target check
 *   (allowlist + private-IP block + DNS) -> middleware onConnect (may veto)
 *   -> TCP connect.
 */
import { loadedMiddlewareNames, resolveMiddlewares } from './middleware/loader';
import { logLine, stats } from './metrics/stats';
import { TCP_DATA, UDP_DATA, decodeFrame } from './packet-framer';
import { ProxySession, type ProxyWebSocket } from './session';
import { checkAuth } from './security/auth';
import { checkTarget } from './security/allowlist';
import { rateLimiter } from './security/rate-limit';

export interface ConnectOptions {
  compression?: boolean;
  timeoutMs?: number;
  middleware?: string[];
  auth?: { token?: string };
  /** W17-A8 arcnet handshake mode (see src/arcnet.ts): the proxy performs
   *  the arc UDP registration for this session and relays UDP datagrams. */
  arcnet?: boolean;
}

export interface ConnectMessage {
  type: 'connect';
  target: { host: string; port: number; protocol: 'tcp' | 'udp' };
  options?: ConnectOptions;
}

export interface CloseMessage {
  type: 'close';
  sessionId: string;
  reason?: string;
}

export interface PingMessage {
  type: 'ping';
}

export type ControlMessage = ConnectMessage | CloseMessage | PingMessage;

export type ParseResult = { ok: true; msg: ControlMessage } | { ok: false; error: string };

function envInt(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

const DEFAULT_CONNECT_TIMEOUT_MS = envInt('PROXY_CONNECT_TIMEOUT_MS', 10_000);

// ------------------------------------------------------------------ send helpers

export function sendJson(ws: ProxyWebSocket, value: unknown): void {
  try {
    ws.sendText(JSON.stringify(value));
  } catch {
    // ws already closed
  }
}

export function sendError(ws: ProxyWebSocket, message: string, sessionId?: string): void {
  sendJson(ws, sessionId !== undefined ? { type: 'error', sessionId, message } : { type: 'error', message });
}

function closeWs(ws: ProxyWebSocket, reason: string): void {
  try {
    ws.close(1008, reason.slice(0, 120));
  } catch {
    // already closing
  }
}

// ------------------------------------------------------------------ parsing

export function parseControlMessage(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `invalid JSON (${(err as Error).message})` };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'control message must be a JSON object' };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.type !== 'string' || obj.type.length === 0) {
    return { ok: false, error: 'control message requires a non-empty string "type"' };
  }
  switch (obj.type) {
    case 'ping':
      return { ok: true, msg: { type: 'ping' } };
    case 'close': {
      if (typeof obj.sessionId !== 'string' || obj.sessionId.length === 0) {
        return { ok: false, error: 'close requires a non-empty string "sessionId"' };
      }
      const reason = typeof obj.reason === 'string' ? obj.reason : undefined;
      return { ok: true, msg: { type: 'close', sessionId: obj.sessionId, reason } };
    }
    case 'connect':
      return parseConnect(obj);
    default:
      return { ok: false, error: `unknown control message type "${obj.type}"` };
  }
}

function parseConnect(obj: Record<string, unknown>): ParseResult {
  const target = obj.target;
  if (typeof target !== 'object' || target === null || Array.isArray(target)) {
    return { ok: false, error: 'connect requires a "target" object' };
  }
  const t = target as Record<string, unknown>;
  if (typeof t.host !== 'string' || t.host.trim().length === 0 || t.host.length > 253) {
    return { ok: false, error: 'connect target requires a "host" string (1-253 chars)' };
  }
  if (typeof t.port !== 'number' || !Number.isInteger(t.port) || t.port < 1 || t.port > 65535) {
    return { ok: false, error: 'connect target requires an integer "port" between 1 and 65535' };
  }
  let protocol: 'tcp' | 'udp' = 'tcp';
  if (t.protocol !== undefined) {
    if (t.protocol !== 'tcp' && t.protocol !== 'udp') {
      return { ok: false, error: 'connect target "protocol" must be "tcp" or "udp"' };
    }
    protocol = t.protocol;
  }

  let options: ConnectOptions | undefined;
  if (obj.options !== undefined) {
    if (typeof obj.options !== 'object' || obj.options === null || Array.isArray(obj.options)) {
      return { ok: false, error: 'connect "options" must be an object' };
    }
    const o = obj.options as Record<string, unknown>;
    options = {};
    if (o.compression !== undefined) {
      if (typeof o.compression !== 'boolean') return { ok: false, error: 'options.compression must be a boolean' };
      options.compression = o.compression;
    }
    if (o.timeoutMs !== undefined) {
      if (
        typeof o.timeoutMs !== 'number' ||
        !Number.isFinite(o.timeoutMs) ||
        o.timeoutMs < 100 ||
        o.timeoutMs > 120_000
      ) {
        return { ok: false, error: 'options.timeoutMs must be a number between 100 and 120000' };
      }
      options.timeoutMs = o.timeoutMs;
    }
    if (o.middleware !== undefined) {
      if (
        !Array.isArray(o.middleware) ||
        o.middleware.length > 32 ||
        o.middleware.some((m) => typeof m !== 'string' || m.length === 0 || m.length > 64)
      ) {
        return { ok: false, error: 'options.middleware must be an array of middleware names (max 32)' };
      }
      options.middleware = (o.middleware as string[]).slice();
    }
    if (o.auth !== undefined) {
      if (typeof o.auth !== 'object' || o.auth === null || Array.isArray(o.auth)) {
        return { ok: false, error: 'options.auth must be an object' };
      }
      const a = o.auth as Record<string, unknown>;
      const auth: { token?: string } = {};
      if (a.token !== undefined) {
        if (typeof a.token !== 'string') return { ok: false, error: 'options.auth.token must be a string' };
        auth.token = a.token;
      }
      options.auth = auth;
    }
    if (o.arcnet !== undefined) {
      if (typeof o.arcnet !== 'boolean') return { ok: false, error: 'options.arcnet must be a boolean' };
      options.arcnet = o.arcnet;
    }
  }

  return {
    ok: true,
    msg: { type: 'connect', target: { host: t.host, port: t.port, protocol }, options },
  };
}

// ------------------------------------------------------------------ handlers

/** Handles one WS text frame (a control message). */
export async function handleControlText(ws: ProxyWebSocket, text: string): Promise<void> {
  const parsed = parseControlMessage(text);
  if (!parsed.ok) {
    sendError(ws, `invalid control message: ${parsed.error}`);
    return;
  }
  const msg = parsed.msg;
  switch (msg.type) {
    case 'ping':
      sendJson(ws, { type: 'pong' });
      return;
    case 'close': {
      const session = ws.data.sessions.get(msg.sessionId);
      if (!session) {
        sendError(ws, `unknown session ${msg.sessionId}`);
        return;
      }
      session.close(msg.reason ?? 'closed by client');
      return;
    }
    case 'connect':
      await handleConnect(ws, msg);
      return;
  }
}

async function handleConnect(ws: ProxyWebSocket, msg: ConnectMessage): Promise<void> {
  const ip = ws.data.ip;

  // 1. Transport protocol: Mindustry servers are TCP; UDP is not offered here.
  if (msg.target.protocol === 'udp') {
    logLine('proxy', `udp relay requested (${msg.target.host}:${msg.target.port}) - udp not supported on this transport`);
    sendError(ws, 'udp not supported on this transport');
    return;
  }

  // 2. Auth (cheap constant-time check) before any DNS work.
  const auth = checkAuth(msg.options);
  if (!auth.ok) {
    stats.logError(null, `unauthorized connect attempt from ${ip} (target ${msg.target.host}:${msg.target.port})`);
    sendError(ws, 'unauthorized');
    return;
  }

  // 3. Per-IP connection rate limit.
  const connRate = rateLimiter.tryAcquireConnection(ip);
  if (!connRate.ok) {
    stats.logError(null, connRate.reason);
    sendError(ws, connRate.reason);
    closeWs(ws, connRate.reason);
    return;
  }

  // 4. Target validation: allowlist, private/loopback block, DNS resolution.
  const targetCheck = await checkTarget(msg.target.host, msg.target.port);
  if (!targetCheck.allowed) {
    stats.logError(
      null,
      `connect to ${msg.target.host}:${msg.target.port} from ${ip} denied: ${targetCheck.reason}`,
    );
    sendError(ws, `target not allowed: ${targetCheck.reason}`);
    return;
  }

  // 5. Create session + resolve middleware chain.
  const middlewareNames = msg.options?.middleware ?? [];
  const session = new ProxySession(
    ws,
    { host: msg.target.host, port: msg.target.port },
    targetCheck.connectHost,
    {
      timeoutMs: msg.options?.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
      middlewareNames,
      compression: msg.options?.compression ?? false,
      arcnet: msg.options?.arcnet ?? false,
    },
    resolveMiddlewares(middlewareNames),
  );
  ws.data.sessions.set(session.id, session);
  ws.data.activeSessionId = session.id;

  if (msg.options?.compression) {
    logLine(
      'proxy',
      `session ${session.id} requested compression - per-message-deflate is a server-level setting here (enable with PROXY_COMPRESSION=1)`,
    );
  }

  // 6. Middleware onConnect (may veto).
  const veto = await session.runConnectMiddlewares();
  if (veto) {
    const reason = `connection rejected by middleware "${veto.name}": ${veto.reason}`;
    stats.logError(session.id, reason);
    session.close(reason, false);
    sendError(ws, reason, session.id);
    return;
  }

  // 7. TCP connect.
  try {
    await session.connectTCP();
  } catch (err) {
    const reason = `connect failed: ${(err as Error).message}`;
    stats.logError(session.id, `${reason} (target ${msg.target.host}:${msg.target.port})`);
    session.close(reason, false);
    sendError(ws, reason, session.id);
    return;
  }

  logLine(
    'proxy',
    `session ${session.id} relaying ${ws.data.ip} <-> ${msg.target.host}:${msg.target.port}` +
      (middlewareNames.length > 0 ? ` (middleware: ${middlewareNames.join(',')})` : '') +
      (msg.options?.arcnet === true ? ' (arcnet handshake mode)' : ''),
  );
  if (msg.options?.arcnet === true) session.attachArcnet();
  sendJson(ws, { type: 'connected', sessionId: session.id });
}

/** Handles one WS binary frame: [channel tag][payload]. */
export function handleBinaryFrame(ws: ProxyWebSocket, data: Uint8Array): void {
  const frame = decodeFrame(data);
  if (!frame) return;
  const { tag, payload } = frame;

  if (tag === UDP_DATA) {
    // W17-A8 arcnet mode: forward the datagram through the session's UDP relay.
    const activeId = ws.data.activeSessionId;
    const session = activeId ? ws.data.sessions.get(activeId) : undefined;
    if (session && session.arcnet !== null && session.state !== 'closed') {
      session.arcnet.sendClientDatagram(payload);
      return;
    }
    if (!ws.data.udpNoticeLogged) {
      ws.data.udpNoticeLogged = true;
      logLine('proxy', 'udp frame on a non-arcnet session (binary frame with tag 0x02 dropped)');
    }
    return;
  }
  if (tag !== TCP_DATA) {
    stats.logError(null, `dropped binary frame with unknown channel tag 0x${tag.toString(16).padStart(2, '0')}`);
    return;
  }

  const activeId = ws.data.activeSessionId;
  const session = activeId ? ws.data.sessions.get(activeId) : undefined;
  if (!session || session.state === 'closed') {
    sendError(ws, `no active session - send {"type":"connect"} first (loaded middleware: ${loadedMiddlewareNames().join(',') || 'none'})`);
    return;
  }

  // Per-IP inbound byte rate limit (payload bytes, tag excluded).
  const byteRate = rateLimiter.tryAcquireBytes(ws.data.ip, payload.length);
  if (!byteRate.ok) {
    stats.logError(session.id, byteRate.reason);
    session.close(byteRate.reason);
    sendError(ws, byteRate.reason, session.id);
    closeWs(ws, byteRate.reason);
    return;
  }

  session.handleClientData(payload);
}
