/**
 * UdpRelay — pure datagram-socket plumbing for one proxy session (W22-N1).
 *
 * The proxy is a byte-transparent relay: this class opens ONE UDP socket and
 * forwards datagrams in both directions WITHOUT looking at their contents.
 * All protocol logic (arc RegisterUDP registration datagrams, keepalives,
 * game snapshot datagrams) is decided by the browser client — the game
 * implementation in src/game/mindustry/net/ sends tag-0x02 WebSocket frames,
 * which the session forwards through this socket as raw datagrams, and every
 * datagram received on the socket goes back to the browser unchanged.
 *
 * One socket per session matters: the arc server maps the datagram SOURCE
 * address to the connection (arc Server.java udpAddressToConnection), so the
 * registration datagram and every later game datagram must originate from
 * the same local port (this socket) — same shape as the arc UdpConnection
 * the vanilla client uses for its whole session lifetime.
 */
import dgram from 'node:dgram';
import { logLine } from './metrics/stats';

export class UdpRelay {
  private socket: dgram.Socket | null = null;
  private closed = false;

  constructor(
    private readonly sessionId: string,
    /** Address actually dialed (requested host, or resolved IP for DNS names). */
    private readonly host: string,
    private readonly port: number,
    /** Server datagram received → forward to the browser (tag-0x02 payload). */
    private readonly onDatagram: (data: Uint8Array) => void,
    /** Socket-level failure → the session tears the connection down. */
    private readonly onFatalError: (message: string) => void,
  ) {}

  /** Opens the datagram socket (idempotent). Call once the session is live. */
  start(): void {
    if (this.closed || this.socket !== null) return;
    const udp = dgram.createSocket('udp4');
    this.socket = udp;
    udp.on('message', (msg: Buffer) => {
      if (this.closed) return;
      // Fresh allocation per 'message' event — safe to hand on as a view.
      this.onDatagram(new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength));
    });
    udp.on('error', (err: Error) => {
      logLine('udp', `session ${this.sessionId} udp error: ${err.message}`);
      this.onFatalError(`udp error: ${err.message}`);
    });
  }

  /** Browser datagram (tag-0x02 payload) → one UDP datagram to the target. */
  send(payload: Uint8Array): void {
    const sock = this.socket;
    if (this.closed || sock === null) return;
    // Copy: the WS message buffer's lifetime is not guaranteed across the
    // async dgram send.
    sock.send(Buffer.from(payload), this.port, this.host, (err) => {
      if (err !== undefined && err !== null) {
        logLine('udp', `session ${this.sessionId} udp send error: ${err.message}`);
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const sock = this.socket;
    this.socket = null;
    if (sock !== null) {
      sock.removeAllListeners('message');
      sock.removeAllListeners('error');
      try {
        sock.close();
      } catch {
        // already closed
      }
    }
  }
}
