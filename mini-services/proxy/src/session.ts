/**
 * ProxySession: one browser WebSocket <-> one Mindustry server TCP socket
 * (plus an optional UDP datagram relay to the same target).
 *
 * Lifecycle:
 *   constructing            -> 'connecting'  (stats record created)
 *   connectTCP() resolved    -> 'connected'   (TCP established)
 *   close(reason)            -> 'closed'      (both sides cleaned up)
 *
 * A session id can NEVER be reattached: once closed, the client must send a
 * fresh `connect` message, which creates a new session id and a new TCP
 * connection (Mindustry re-handshakes from scratch anyway - see README).
 *
 * Relay guarantees (W22-N1: the proxy is a PURE byte-transparent relay):
 *  - TCP payload passed through UNCHANGED both directions - no parsing, no
 *    re-framing, no game-protocol knowledge; only the 1-byte WS channel tag
 *    is added (packet-framer.ts)
 *  - when the connect requested `options.udp`, one UDP socket relays whole
 *    datagrams unchanged in both directions (src/udp-relay.ts); the client
 *    decides what the datagrams mean (arc RegisterUDP registration, game
 *    snapshots, keepalives)
 *  - TCP backpressure: the TCP socket is paused when the WS send buffer
 *    exceeds 1 MiB and resumed below 512 KiB (drain event + tick)
 *  - WS client data received before the TCP connect completes is buffered
 *    (capped) and flushed once connected
 */
import net from 'node:net';
import { stats } from './metrics/stats';
import { TCP_DATA, UDP_DATA, encodeFrame } from './packet-framer';
import { UdpRelay } from './udp-relay';

export type SessionState = 'connecting' | 'connected' | 'closed';

export interface SessionTarget {
  host: string;
  port: number;
}

export interface SessionOptions {
  /** TCP connect timeout in ms. */
  timeoutMs: number;
  /** Relay UDP datagrams on a per-session socket toward the same target
   *  (tag-0x02 WebSocket frames <-> raw datagrams; no parsing). */
  udp: boolean;
  /** Client asked for compression (server-level Bun setting; logged only). */
  compression: boolean;
}

/** Per-WebSocket state attached at upgrade time. */
export interface WSContextData {
  ip: string;
  openedAt: number;
  /** Last protocol-level pong (or any ws-level traffic) seen from the client. */
  lastPong: number;
  /** Last time we sent a WS ping. */
  lastPingAt: number;
  /** One-time notice logged when a UDP frame arrives with no UDP relay open. */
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
  readonly createdAt: number;
  state: SessionState = 'connecting';
  /** Bytes received from the client (payload bytes, tag excluded; TCP + UDP). */
  bytesIn = 0;
  /** Bytes sent to the client (payload bytes, tag excluded; TCP + UDP). */
  bytesOut = 0;
  lastActivity: number;
  closeReason: string | null = null;
  /** UDP datagram relay (non-null once openUdpRelay() ran). */
  udpRelay: UdpRelay | null = null;

  private tcp: net.Socket | null = null;
  private connectSettle: ConnectSettlers | null = null;
  private readonly pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private tcpPausedForBackpressure = false;

  constructor(
    ws: ProxyWebSocket,
    target: SessionTarget,
    connectHost: string,
    options: SessionOptions,
  ) {
    this.id = crypto.randomUUID();
    this.ws = ws;
    this.target = target;
    this.connectHost = connectHost;
    this.options = options;
    this.createdAt = Date.now();
    this.lastActivity = this.createdAt;
    stats.sessionCreated(this.id, target, ws.data.ip);
  }

  /**
   * Establishes the TCP connection. Must be called once. Rejects on
   * timeout/error.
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

      socket.connect({ host: this.connectHost, port: this.target.port });
    });
  }

  /**
   * Opens the UDP datagram relay toward the same target (idempotent; only
   * when the connect requested options.udp). Pure passthrough — the browser
   * client implements the arc registration protocol itself.
   */
  openUdpRelay(): void {
    if (this.state === 'closed' || this.udpRelay !== null || !this.options.udp) return;
    const relay = new UdpRelay(
      this.id,
      this.connectHost,
      this.target.port,
      (data) => {
        // server datagram -> browser, unchanged
        this.bytesOut += data.length;
        stats.recordBytes(this.id, 0, data.length);
        try {
          this.ws.sendBinary(encodeFrame(UDP_DATA, data));
        } catch {
          this.close('websocket send failed');
        }
      },
      (message) => this.close(message),
    );
    this.udpRelay = relay;
    relay.start();
  }

  /**
   * Client -> server TCP payload (tag already stripped). Called from the WS
   * binary frame handler; safe to call in any session state.
   */
  handleClientData(payload: Uint8Array): void {
    if (this.state === 'closed') return;
    this.lastActivity = Date.now();
    if (this.state === 'connecting') {
      if (this.pending.length >= PENDING_MAX_FRAMES || this.pendingBytes + payload.length > PENDING_MAX_BYTES) {
        stats.logError(this.id, 'dropped client data while connecting (pending buffer full)');
        return;
      }
      this.pending.push(payload.slice()); // copy - outlives the ws message buffer
      this.pendingBytes += payload.length;
      return;
    }
    this.bytesIn += payload.length;
    stats.recordBytes(this.id, payload.length, 0);
    // copy - ws message buffer lifetime is not guaranteed across the write;
    // node's socket write buffer absorbs any write backpressure internally
    // ('drain' fires when it flushes).
    this.tcp?.write(payload.slice(), (err) => {
      if (err) this.close(`tcp write error: ${err.message}`);
    });
  }

  /**
   * Client -> server UDP datagram (tag already stripped). Returns false when
   * no UDP relay is open for this session (the caller logs a one-time notice).
   */
  handleClientUdp(payload: Uint8Array): boolean {
    if (this.state === 'closed') return true; // session gone - nothing to do
    const relay = this.udpRelay;
    if (relay === null) return false;
    this.lastActivity = Date.now();
    this.bytesIn += payload.length;
    stats.recordBytes(this.id, payload.length, 0);
    relay.send(payload);
    return true;
  }

  /** Closes both sides and notifies the client (unless notify=false). Idempotent. */
  close(reason: string, notify = true): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.closeReason = reason;
    this.udpRelay?.close();
    this.udpRelay = null;

    const pendingReject = this.connectSettle;
    this.connectSettle = null;

    const tcp = this.tcp;
    this.tcp = null;
    this.tcpPausedForBackpressure = false;
    if (tcp) {
      tcp.removeAllListeners('data');
      tcp.removeAllListeners('close');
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

    this.ws.data.sessions.delete(this.id);
    if (this.ws.data.activeSessionId === this.id) this.ws.data.activeSessionId = null;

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
    // server TCP bytes -> browser, unchanged
    this.bytesOut += chunk.length;
    stats.recordBytes(this.id, 0, chunk.length);
    try {
      // encodeFrame copies the chunk into a fresh frame buffer
      this.ws.sendBinary(encodeFrame(TCP_DATA, chunk));
    } catch {
      this.close('websocket send failed');
      return;
    }
    this.applyBackpressure();
  }

  private flushPending(): void {
    const buffered = this.pending.splice(0, this.pending.length);
    this.pendingBytes = 0;
    for (const frame of buffered) this.handleClientData(frame);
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
