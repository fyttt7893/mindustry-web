/**
 * ProxySession: one browser WebSocket <-> one Mindustry server TCP socket.
 *
 * Lifecycle:
 *   constructing            -> 'connecting'  (stats record created)
 *   connectTCP() resolved   -> 'connected'   (TCP established)
 *   close(reason)           -> 'closed'      (both sides cleaned up)
 *
 * A session id can NEVER be reattached: once closed, the client must send a
 * fresh `connect` message, which creates a new session id and a new TCP
 * connection (Mindustry re-handshakes from scratch anyway - see README).
 *
 * Relay guarantees:
 *  - binary payload passed through UNCHANGED both directions (no re-framing of
 *    the Mindustry TCP stream; only the 1-byte WS channel tag is added)
 *  - strict per-direction ordering via serial async queues (middleware
 *    transforms are awaited before the next chunk is processed)
 *  - TCP backpressure: the TCP socket is paused when the WS send buffer
 *    exceeds 1 MiB and resumed below 512 KiB (drain event + tick)
 *  - WS client data received before the TCP connect completes is buffered
 *    (capped) and flushed once connected
 */
import net from 'node:net';
import { runInspect, runOnClose, runOnConnect, runTransformChain, type LoadedMiddleware, type MiddlewareContextBase, type MiddlewareDirection } from './middleware/loader';
import { stats } from './metrics/stats';
import { TCP_DATA, encodeFrame } from './packet-framer';
import { ArcNetRelay } from './arcnet';

export type SessionState = 'connecting' | 'connected' | 'closed';
export type DataDirection = 'client-to-server' | 'server-to-client';

export interface SessionTarget {
  host: string;
  port: number;
}

export interface SessionOptions {
  /** TCP connect timeout in ms. */
  timeoutMs: number;
  /** Middleware names requested by the client ('*' allowed). */
  middlewareNames: string[];
  /** Client asked for compression (see README - server-level setting). */
  compression: boolean;
  /** W17-A8 arcnet handshake mode: the proxy performs the arc UDP registration
   *  on the browser's behalf and relays UDP datagrams (see src/arcnet.ts). */
  arcnet: boolean;
}

/** Per-WebSocket state attached at upgrade time. */
export interface WSContextData {
  ip: string;
  openedAt: number;
  /** Last protocol-level pong (or any ws-level traffic) seen from the client. */
  lastPong: number;
  /** Last time we sent a WS ping. */
  lastPingAt: number;
  udpNoticeLogged: boolean;
  sessions: Map<string, ProxySession>;
  /** Binary data frames are routed to this session. */
  activeSessionId: string | null;
}

/**
 * Minimal structural type for Bun's ServerWebSocket (deliberately local so
 * this service typechecks with or without bun-types).
 */
export interface ProxyWebSocket {
  readonly data: WSContextData;
  /** 1 = OPEN. */
  readonly readyState: number;
  sendText(data: string): number;
  sendBinary(data: Uint8Array): number;
  getBufferedAmount(): number;
  ping(data?: string | ArrayBufferView | number, mask?: boolean): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}

/** Pause the TCP read side when the WS send buffer exceeds this (1 MiB). */
const PAUSE_WS_BUFFERED_BYTES = 1_048_576;
/** Resume once it drops below this (512 KiB). */
const RESUME_WS_BUFFERED_BYTES = 524_288;
/** Cap for client data buffered while the TCP connect is still pending. */
const PENDING_MAX_FRAMES = 64;
const PENDING_MAX_BYTES = 65_536;

interface ConnectSettlers {
  resolve(): void;
  reject(err: Error): void;
}

export class ProxySession {
  readonly id: string;
  readonly ws: ProxyWebSocket;
  readonly target: SessionTarget;
  /** Address actually dialed (requested host, or resolved IP for DNS names). */
  readonly connectHost: string;
  readonly options: SessionOptions;
  readonly middlewares: LoadedMiddleware[];
  readonly createdAt: number;
  state: SessionState = 'connecting';
  /** Bytes received from the client (payload bytes, tag excluded). */
  bytesIn = 0;
  /** Bytes sent to the client (payload bytes, tag excluded). */
  bytesOut = 0;
  lastActivity: number;
  closeReason: string | null = null;
  /** W17-A8: arc handshake relay (non-null once attachArcnet() ran). */
  arcnet: ArcNetRelay | null = null;

  private tcp: net.Socket | null = null;
  private connectSettle: ConnectSettlers | null = null;
  private readonly pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private readonly c2sQueue: Uint8Array[] = [];
  private c2sBusy = false;
  private c2sAwaitingDrain = false;
  private readonly s2cQueue: Uint8Array[] = [];
  private s2cBusy = false;
  private tcpPausedForBackpressure = false;

  constructor(
    ws: ProxyWebSocket,
    target: SessionTarget,
    connectHost: string,
    options: SessionOptions,
    middlewares: LoadedMiddleware[],
  ) {
    this.id = crypto.randomUUID();
    this.ws = ws;
    this.target = target;
    this.connectHost = connectHost;
    this.options = options;
    this.middlewares = middlewares;
    this.createdAt = Date.now();
    this.lastActivity = this.createdAt;
    stats.sessionCreated(this.id, target, ws.data.ip);
  }

  /** Context handed to middleware hooks for session-level events. */
  middlewareContext(direction: MiddlewareDirection): MiddlewareContextBase {
    return { sessionId: this.id, direction, channel: 'tcp', timestamp: Date.now() };
  }

  /**
   * Establishes the TCP connection. Must be called once, after the middleware
   * onConnect chain has run (runOnConnect). Rejects on timeout/error.
   */
  connectTCP(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.state !== 'connecting') {
        reject(new Error(`session is ${this.state}, expected connecting`));
        return;
      }
      const socket = new net.Socket();
      this.tcp = socket;
      socket.setNoDelay(true);

      let settled = false;
      const settleResolve = () => {
        if (settled) return;
        settled = true;
        this.connectSettle = null;
        resolve();
      };
      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        this.connectSettle = null;
        reject(err);
      };
      this.connectSettle = { resolve: settleResolve, reject: settleReject };

      const connectTimer = setTimeout(() => {
        settleReject(new Error(`connect timeout after ${this.options.timeoutMs}ms`));
        socket.destroy();
      }, this.options.timeoutMs);

      socket.once('connect', () => {
        if (this.state !== 'connecting') {
          // session was closed while the TCP connect was in flight
          clearTimeout(connectTimer);
          settleReject(new Error('session closed before tcp connect completed'));
          socket.destroy();
          return;
        }
        clearTimeout(connectTimer);
        this.state = 'connected';
        stats.sessionEstablished(this.id);
        this.flushPending();
        settleResolve();
      });

      socket.on('error', (err: Error) => {
        if (settled) {
          // mid-session error after the promise settled
          stats.logError(this.id, `tcp error: ${err.message}`);
          this.close(`tcp error: ${err.message}`);
          return;
        }
        clearTimeout(connectTimer);
        settleReject(err);
      });

      socket.on('data', (chunk: Buffer) => this.onTcpData(chunk));
      socket.once('close', () => {
        if (this.state !== 'closed') this.close('tcp closed by remote');
      });
      socket.on('drain', () => this.onTcpDrain());

      socket.connect({ host: this.connectHost, port: this.target.port });
    });
  }

  /** Middleware onConnect veto check, run before connectTCP(). */
  async runConnectMiddlewares(): Promise<{ name: string; reason: string } | null> {
    return runOnConnect(this.middlewares, this.middlewareContext('session'));
  }

  /** W17-A8: enables the arcnet handshake relay (idempotent, TCP must be up). */
  attachArcnet(): void {
    if (this.state === 'closed' || this.arcnet !== null) return;
    this.arcnet = new ArcNetRelay(this);
    this.arcnet.start();
  }

  /**
   * Client -> server payload (tag already stripped). Called from the WS
   * binary frame handler; safe to call in any session state.
   */
  handleClientData(payload: Uint8Array): void {
    if (this.state === 'closed') return;
    this.lastActivity = Date.now();
    if (this.state === 'connecting') {
      if (this.pending.length >= PENDING_MAX_FRAMES || this.pendingBytes + payload.length > PENDING_MAX_BYTES) {
        stats.logError(this.id, `dropped client data while connecting (pending buffer full)`);
        return;
      }
      this.pending.push(payload.slice()); // copy - outlives the ws message buffer
      this.pendingBytes += payload.length;
      return;
    }
    this.c2sQueue.push(payload.slice()); // copy - ws message buffer lifetime is not guaranteed
    void this.processC2S();
  }

  /** Closes both sides and notifies the client (unless notify=false). Idempotent. */
  close(reason: string, notify = true): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.closeReason = reason;
    this.arcnet?.close();
    this.arcnet = null;

    const pendingReject = this.connectSettle;
    this.connectSettle = null;

    const tcp = this.tcp;
    this.tcp = null;
    this.tcpPausedForBackpressure = false;
    if (tcp) {
      tcp.removeAllListeners('data');
      tcp.removeAllListeners('close');
      tcp.removeAllListeners('drain');
      tcp.removeAllListeners('error');
      tcp.on('error', () => {}); // swallow errors from the destroyed socket
      try {
        tcp.destroy();
      } catch {
        // already destroyed
      }
    }

    this.pending.length = 0;
    this.pendingBytes = 0;
    this.c2sQueue.length = 0;
    this.s2cQueue.length = 0;
    this.c2sAwaitingDrain = false;

    this.ws.data.sessions.delete(this.id);
    if (this.ws.data.activeSessionId === this.id) this.ws.data.activeSessionId = null;

    runOnClose(this.middlewares, this.middlewareContext('session'));
    stats.sessionClosed(this.id, reason, this.bytesIn, this.bytesOut);

    if (pendingReject) pendingReject.reject(new Error(`session closed before tcp connect completed (${reason})`));

    if (notify) {
      try {
        this.ws.sendText(
          JSON.stringify({
            type: 'closed',
            sessionId: this.id,
            reason,
            bytesIn: this.bytesIn,
            bytesOut: this.bytesOut,
          }),
        );
      } catch {
        // ws already closed
      }
    }
  }

  /** Resumes the TCP read side if the WS send buffer drained (drain event / tick). */
  resumeIfPossible(): void {
    const tcp = this.tcp;
    if (!tcp || !this.tcpPausedForBackpressure) return;
    if (this.ws.getBufferedAmount() < RESUME_WS_BUFFERED_BYTES) {
      this.tcpPausedForBackpressure = false;
      tcp.resume();
    }
  }

  /** True once close() ran (method call so TS does not narrow across awaits). */
  isClosed(): boolean {
    return this.state === 'closed';
  }

  // ------------------------------------------------------------------ private

  private onTcpData(chunk: Buffer): void {
    if (this.state === 'closed') return;
    this.lastActivity = Date.now();
    // W17-A8: the arcnet relay observes the raw server stream (framing parser)
    // before any middleware transforms it.
    this.arcnet?.onServerChunk(chunk);
    // Buffers from 'data' events are fresh allocations - safe to queue as views.
    this.s2cQueue.push(chunk);
    void this.processS2C();
  }

  private async processS2C(): Promise<void> {
    if (this.s2cBusy) return;
    this.s2cBusy = true;
    try {
      while (this.s2cQueue.length > 0 && this.state !== 'closed') {
        const chunk = this.s2cQueue.shift();
        if (!chunk) break;
        const ctx = this.middlewareContext('server-to-client');
        runInspect(this.middlewares, chunk, ctx);
        const out = await runTransformChain(this.middlewares, chunk, ctx);
        if (out === null) continue; // dropped by middleware
        if (this.isClosed()) break; // may have closed while transforms ran
        this.bytesOut += out.length;
        stats.recordBytes(this.id, 0, out.length);
        try {
          this.ws.sendBinary(encodeFrame(TCP_DATA, out));
        } catch {
          this.close('websocket send failed');
          return;
        }
        this.applyBackpressure();
      }
    } finally {
      this.s2cBusy = false;
    }
  }

  private async processC2S(): Promise<void> {
    if (this.c2sBusy) return;
    this.c2sBusy = true;
    try {
      while (this.c2sQueue.length > 0 && this.state === 'connected') {
        if (this.c2sAwaitingDrain) break;
        const payload = this.c2sQueue.shift();
        if (!payload) break;
        this.bytesIn += payload.length;
        stats.recordBytes(this.id, payload.length, 0);
        const ctx = this.middlewareContext('client-to-server');
        runInspect(this.middlewares, payload, ctx);
        const out = await runTransformChain(this.middlewares, payload, ctx);
        if (out === null) continue; // dropped by middleware
        const tcp = this.state === 'connected' ? this.tcp : null;
        if (!tcp) break;
        const writable = tcp.write(out, (err) => {
          if (err) this.close(`tcp write error: ${err.message}`);
        });
        if (!writable) this.c2sAwaitingDrain = true; // wait for tcp 'drain'
      }
    } finally {
      this.c2sBusy = false;
    }
  }

  private flushPending(): void {
    const buffered = this.pending.splice(0, this.pending.length);
    this.pendingBytes = 0;
    for (const frame of buffered) this.c2sQueue.push(frame);
    void this.processC2S();
  }

  private onTcpDrain(): void {
    this.c2sAwaitingDrain = false;
    void this.processC2S();
  }

  private applyBackpressure(): void {
    const tcp = this.tcp;
    if (!tcp || this.tcpPausedForBackpressure) return;
    if (this.ws.getBufferedAmount() > PAUSE_WS_BUFFERED_BYTES) {
      this.tcpPausedForBackpressure = true;
      tcp.pause();
    }
  }
}
