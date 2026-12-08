/**
 * ArcNet handshake relay (W17-A8).
 *
 * Vanilla Mindustry v7 servers REQUIRE the arc UDP registration: arc's server
 * closes any TCP connection whose udpRemoteAddress is still null the moment it
 * receives a game packet (arc Server.java L225-230), and the vanilla client
 * only sends its ConnectPacket after RegisterUDP is confirmed over TCP
 * (arc Client.java L115-187). Browsers have no UDP sockets, so the TCP-only
 * relay could never complete a join (root cause of the W15/W16 join stalls).
 *
 * When a `connect` control message sets `options.arcnet: true`, the proxy
 * performs the client side of that handshake ON THE BROWSER'S BEHALF while
 * staying a byte-transparent TCP relay:
 *
 *   1. observes the server->client TCP stream for the arcnet framing
 *      ([u16 frameLen][payload]; payload[0]==0xfe = framework message);
 *   2. on RegisterTCP (fe 04 <i32 id>) it binds one UDP socket and sends the
 *      RegisterUDP datagram (fe 03 <i32 id>, NO length prefix — a UDP datagram
 *      is a whole message) to the server every 100ms, exactly like arc's
 *      Client.connect registration loop, until...
 *   3. RegisterUDP (fe 03) comes back over TCP (the proxy relays it to the
 *      browser unchanged, where it fires the game-level Connect event).
 *
 * After registration the same UDP socket relays both directions:
 *   server UDP datagram  -> WS binary frame [0x02][datagram]
 *   WS binary [0x02][..] -> UDP datagram to the server
 * and the proxy sends the arc UDP keepAlive datagram (fe 02) after 19s
 * without a UDP write (arc UdpConnection.java keepAliveMillis).
 *
 * Everything on TCP (game packets, arc TCP keepAlive fe 02, the framework
 * frames above) still flows through the normal TCP relay untouched.
 */
import dgram from 'node:dgram';
import { encodeFrame, UDP_DATA } from './packet-framer';
import { logLine } from './metrics/stats';
import type { ProxySession } from './session';

/** Framework message tag (arc NetSerializer framework code, -2 as unsigned). */
const FRAMEWORK_TAG = 0xfe;
/** Framework message ids (ArcNetProvider.PacketSerializer.writeFramework). */
const FW_REGISTER_UDP = 3;
const FW_REGISTER_TCP = 4;

/** arc Client registration loop interval (Client.java L169-174: wait/100ms). */
const REGISTER_INTERVAL_MS = 100;
/** Safety cap for the registration loop (handshake always finishes in <2s). */
const REGISTER_TIMEOUT_MS = 20_000;
/** arc UdpConnection keepAliveMillis. */
const UDP_KEEPALIVE_MS = 19_000;
/** Keepalive poll interval. */
const KEEPALIVE_TICK_MS = 1_000;

export class ArcNetRelay {
  readonly session: ProxySession;
  private socket: dgram.Socket | null = null;
  private registerTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private tcpBuffer = Buffer.alloc(0);
  private connectionId = -1;
  private udpRegistered = false;
  private tcpRegistered = false;
  private lastUdpWrite = Date.now();
  private readonly targetHost: string;
  private readonly targetPort: number;

  constructor(session: ProxySession) {
    this.session = session;
    this.targetHost = session.connectHost;
    this.targetPort = session.target.port;
  }

  /** Starts observing the server->client TCP stream (call once TCP is up). */
  start(): void {
    if (this.closed || this.socket !== null) return;
    const udp = dgram.createSocket('udp4');
    this.socket = udp;
    udp.on('message', (msg: Buffer) => {
      if (this.closed) return;
      // Server -> browser UDP datagram (entity snapshots etc.).
      try {
        this.session.ws.sendBinary(encodeFrame(UDP_DATA, new Uint8Array(msg)));
      } catch {
        this.close();
      }
    });
    udp.on('error', (err: Error) => {
      logLine('arcnet', `session ${this.session.id} udp error: ${err.message}`);
      this.close();
    });
    this.keepaliveTimer = setInterval(() => this.udpKeepaliveTick(), KEEPALIVE_TICK_MS);
  }

  /** Feeds one raw server->client TCP chunk into the frame observer. */
  onServerChunk(chunk: Buffer): void {
    if (this.closed) return;
    this.tcpBuffer = this.tcpBuffer.length === 0 ? chunk : Buffer.concat([this.tcpBuffer, chunk]);
    this.parseTcpFrames();
  }

  /** Browser -> server UDP datagram (WS binary frame tag 0x02 payload). */
  sendClientDatagram(payload: Uint8Array): void {
    if (this.closed || this.socket === null) return;
    this.sendUdp(Buffer.from(payload));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.registerTimer !== null) {
      clearInterval(this.registerTimer);
      this.registerTimer = null;
    }
    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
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

  // ------------------------------------------------------------------ private

  private parseTcpFrames(): void {
    for (;;) {
      if (this.tcpBuffer.length < 2) return;
      const frameLen = this.tcpBuffer.readUInt16BE(0);
      if (frameLen === 0) {
        // 0-length frame (null packet) — skip the 2-byte prefix.
        this.tcpBuffer = this.tcpBuffer.subarray(2);
        continue;
      }
      if (this.tcpBuffer.length < 2 + frameLen) return;
      const frame = this.tcpBuffer.subarray(2, 2 + frameLen);
      this.tcpBuffer = this.tcpBuffer.subarray(2 + frameLen);
      this.observeFrame(frame);
    }
  }

  private observeFrame(frame: Buffer): void {
    if (frame.length < 2 || frame[0] !== FRAMEWORK_TAG) return;
    const fwid = frame[1];
    if (fwid === FW_REGISTER_TCP && !this.tcpRegistered) {
      this.tcpRegistered = true;
      this.connectionId = frame.readInt32BE(2);
      logLine('arcnet', `session ${this.session.id} RegisterTCP id=${this.connectionId} - starting udp registration loop`);
      this.startRegisterLoop();
    } else if (fwid === FW_REGISTER_UDP && !this.udpRegistered) {
      this.udpRegistered = true;
      this.stopRegisterLoop();
      logLine('arcnet', `session ${this.session.id} udp registration confirmed`);
    }
  }

  private startRegisterLoop(): void {
    if (this.closed || this.registerTimer !== null || this.socket === null) return;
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
        logLine('arcnet', `session ${this.session.id} udp registration did not confirm in ${REGISTER_TIMEOUT_MS}ms`);
        this.stopRegisterLoop();
        return;
      }
      this.sendUdp(datagram);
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

  private sendUdp(datagram: Buffer): void {
    const sock = this.socket;
    if (this.closed || sock === null) return;
    sock.send(datagram, this.targetPort, this.targetHost, (err) => {
      if (err !== undefined && err !== null) {
        logLine('arcnet', `session ${this.session.id} udp send error: ${err.message}`);
      }
    });
    this.lastUdpWrite = Date.now();
  }

  /** arc UdpConnection keepAlive: fe 02 datagram after 19s without writes. */
  private udpKeepaliveTick(): void {
    if (this.closed || !this.udpRegistered) return;
    if (Date.now() - this.lastUdpWrite < UDP_KEEPALIVE_MS) return;
    this.sendUdp(Buffer.from([FRAMEWORK_TAG, 0x02]));
  }
}
