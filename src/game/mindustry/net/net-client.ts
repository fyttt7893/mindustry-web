/**
 * Minimal multiplayer-proxy client — web replacement for
 * mindustry.net.Net + the TCP transport, adapted to the sandbox gateway.
 *
 * The proxy mini-service (port 3001) speaks a small WS protocol:
 *   client → proxy (JSON text frame):
 *     {type:"connect", target:{host, port, protocol}, options?:{...}}
 *   proxy → client:
 *     {type:"connected", sessionId}  on success
 *     {type:"error", ...}            on failure
 *   binary frames (1-byte channel tag 0x01 = TCP payload) both ways.
 *   {type:"close"} closes the session.
 *
 * The browser always connects with a RELATIVE WebSocket URL plus the
 * XTransformPort query (gateway rule): `/?XTransformPort=3001`.
 *
 * W4-N owns the full Mindustry packet protocol; this module provides the
 * connection test used by the JoinDialog and a tiny session wrapper that the
 * net wave can build upon.
 */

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

/**
 * Opens a proxy session (used by the future full net stack). Throws on
 * failure; call after a successful testProxyConnection or standalone.
 */
export function connectProxy(
  cfg: ProxyConfig,
  onConnected: (conn: ProxyConnection) => void,
  onError: (error: string) => void,
  timeoutMs = 8000,
): void {
  const url = normalizeUrl(cfg.proxyUrl);
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch (e) {
    onError(e instanceof Error ? e.message : String(e));
    return;
  }
  ws.binaryType = 'arraybuffer';

  const timer = setTimeout(() => {
    onError(`Timed out after ${timeoutMs}ms`);
    try { ws.close(); } catch { /* noop */ }
  }, timeoutMs);

  let dataHandler: ((data: Uint8Array) => void) | null = null;

  ws.onopen = () => {
    ws.send(JSON.stringify({
      type: 'connect',
      target: { host: cfg.host, port: cfg.port, protocol: 'tcp' },
      options: { transport: cfg.transport, timeoutMs },
    }));
  };
  ws.onmessage = (ev: MessageEvent) => {
    if (typeof ev.data === 'string') {
      try {
        const msg = JSON.parse(ev.data) as { type?: string; sessionId?: string; error?: string };
        if (msg.type === 'connected' && msg.sessionId != null) {
          clearTimeout(timer);
          onConnected({
            sessionId: msg.sessionId,
            send(data: Uint8Array): void {
              // 0x01 channel tag + payload
              const framed = new Uint8Array(data.length + 1);
              framed[0] = 0x01;
              framed.set(data, 1);
              if (ws.readyState === WebSocket.OPEN) ws.send(framed);
            },
            onData(handler: (data: Uint8Array) => void): void {
              dataHandler = handler;
            },
            close(): void {
              if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                ws.send(JSON.stringify({ type: 'close' }));
                ws.close();
              }
            },
          });
        } else if (msg.type === 'error') {
          clearTimeout(timer);
          onError(msg.error ?? 'proxy rejected the connection');
        }
      } catch {
        clearTimeout(timer);
        onError('invalid proxy response');
      }
    } else if (dataHandler != null) {
      const framed = new Uint8Array(ev.data as ArrayBuffer);
      if (framed.length > 1 && framed[0] === 0x01) {
        dataHandler(framed.subarray(1));
      }
    }
  };
  ws.onerror = (): void => {
    clearTimeout(timer);
    onError('WebSocket error (proxy unreachable?)');
  };
  ws.onclose = (): void => {
    clearTimeout(timer);
  };
}
