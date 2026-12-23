/**
 * Server info ping (W24-3) — the JoinDialog Host data fetch (Java parity).
 *
 * Vanilla flow (v160.8 source, /home/z/mindustry-ref/mindustry):
 *  - JoinDialog.refreshServer (JoinDialog.java L243-256) calls
 *    net.pingHost(server.ip, server.port, host -> setupServer(...), e -> ...).
 *  - ArcNetProvider.pingHostImpl (ArcNetProvider.java L281-296): opens a bare
 *    DatagramSocket, sends the 2-byte probe {-2, 1} (= 0xfe 0x01, arc
 *    FrameworkMessage.DiscoverHost — the SAME bytes the bridge's registration
 *    loop uses for RegisterUDP, written by ArcNetProvider.writeFramework
 *    L596-600) to address:port, soTimeout 2000, then reads the reply
 *    datagram and parses it with NetworkIO.readServerData.
 *  - The server answers from its UDP discovery handler
 *    (ArcNetProvider.java L115-121): the raw NetworkIO.writeServerData
 *    (NetworkIO.java L188-210) buffer — NOT a game packet, no length prefix.
 *  - NetworkIO.readServerData (NetworkIO.java L212-231), big-endian,
 *    strings = [u8 length][UTF-8 bytes]:
 *      string name, string mapname, i32 players, i32 wave, i32 version,
 *      string vertype, u8 modeOrdinal, i32 playerLimit, string description,
 *      string modeName, i16 port.  Gamemode.all[mode < len ? mode : 0];
 *      port==0 → Vars.port.  ping = send→reply delta (Time.timeSinceMillis).
 *
 * Browser transport: browsers have no UDP sockets, so the probe runs through
 * the mdnet-bridge UDP relay (mini-services/mdnet-bridge index.ts, W24-3
 * extension): connect {protocol:"udp"} opens a datagram-only session; the
 * probe goes out as a tag-0x02 binary frame and the reply comes back the
 * same way. Byte-exact with Java above the transport.
 *
 * The port's old honest-degradation states stay as fallbacks when this ping
 * fails (server down / bridge down / firewall): the plain TCP-RTT card and
 * "@host.invalid".
 */
import { bridgeWsUrlCandidates, type Host } from './net-client';
import { FRAMEWORK_TAG, FRAMEWORK_DISCOVER_HOST } from './packet-io';

/** Bridge channel tag for UDP datagrams (mdnet-bridge index.ts TAG_UDP). */
const TAG_UDP = 0x02;

/** The pingHostImpl probe datagram (ArcNetProvider.java L285). */
const PING_DATAGRAM = new Uint8Array([FRAMEWORK_TAG, FRAMEWORK_DISCOVER_HOST]);

/** Java pingHostImpl soTimeout = 2000 (ArcNetProvider.java L286). */
export const PING_RESPONSE_TIMEOUT_MS = 2000;

/** WebSocket-open budget (transport candidates; matches testProxyConnection). */
export const PING_OPEN_TIMEOUT_MS = 4000;

/**
 * NetworkIO.readServerData (L212-231) on the reply datagram. Throws on
 * malformed input (short buffer / bad string lengths) — the caller maps that
 * to the ping failure path exactly like Java's IOException.
 */
export function readServerData(ping: number, address: string, msg: Uint8Array, defaultPort: number): Host {
  const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength);
  const decoder = new TextDecoder();
  let p = 0;
  const readString = (): string => {
    if (p >= msg.length) throw new Error('eof reading string length');
    const len = msg[p++];
    if (p + len > msg.length) throw new Error('eof reading string body');
    const s = decoder.decode(msg.subarray(p, p + len));
    p += len;
    return s;
  };
  const readInt32 = (): number => {
    if (p + 4 > msg.length) throw new Error('eof reading i32');
    const v = view.getInt32(p);
    p += 4;
    return v;
  };

  const name = readString();
  const mapname = readString();
  const players = readInt32();
  const wave = readInt32();
  const version = readInt32();
  const versionType = readString();
  if (p >= msg.length) throw new Error('eof reading mode');
  const modeOrdinal = msg[p++]; // Java: Gamemode.all[mode < all.length ? mode : 0]
  const playerLimit = readInt32();
  const description = readString();
  const modeNameRaw = readString();

  if (p + 2 > msg.length) throw new Error('eof reading port');
  const portField = view.getInt16(p);
  p += 2;

  return {
    ping,
    name,
    address,
    port: portField !== 0 ? portField : defaultPort,
    mapname,
    wave,
    players,
    version,
    versionType,
    mode: modeOrdinal,
    playerLimit,
    description,
    modeName: modeNameRaw.length === 0 ? null : modeNameRaw,
  };
}

/**
 * net.pingHost(ip, port, valid, invalid) — one server-info ping through the
 * bridge UDP relay. Resolves with the Host (real server data + round-trip
 * ping) or null on any failure (transport, timeout, malformed reply); the
 * caller decides the degradation path.
 */
export async function pingServerInfo(
  ip: string,
  port: number,
  responseTimeoutMs: number = PING_RESPONSE_TIMEOUT_MS,
  openTimeoutMs: number = PING_OPEN_TIMEOUT_MS,
): Promise<Host | null> {
  return new Promise<Host | null>((resolve) => {
    const candidates = bridgeWsUrlCandidates();
    let settled = false;
    let ws: WebSocket | null = null;
    let opened = false;
    let sentAt = 0;
    let responseTimer: ReturnType<typeof setTimeout> | null = null;
    let candidateIndex = 0;

    const openTimer = setTimeout(() => {
      finish(null);
    }, openTimeoutMs);

    const finish = (host: Host | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(openTimer);
      if (responseTimer !== null) clearTimeout(responseTimer);
      if (ws !== null) {
        try { ws.close(); } catch { /* already closed */ }
      }
      resolve(host);
    };

    // transport-level failure before open: advance to the next bridge URL
    // (same stale-socket guard class as testProxyConnection — W24-2)
    const transportFailed = (): void => {
      if (settled) return;
      candidateIndex++;
      if (candidateIndex < candidates.length) {
        attempt();
        return;
      }
      finish(null);
    };

    const attempt = (): void => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(candidates[candidateIndex]);
      } catch {
        transportFailed();
        return;
      }
      ws = socket;
      opened = false;
      socket.binaryType = 'arraybuffer';

      socket.onopen = () => {
        if (ws !== socket) return; // stale socket superseded by a later candidate
        opened = true;
        socket.send(JSON.stringify({
          type: 'connect',
          target: { host: ip, port, protocol: 'udp' },
        }));
      };
      socket.onmessage = (ev: MessageEvent) => {
        if (ws !== socket) return;
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data) as { type?: string; message?: string };
            if (msg.type === 'connected') {
              // probe out (pingHostImpl L285); ping measured from here
              sentAt = performance.now();
              const frame = new Uint8Array(1 + PING_DATAGRAM.length);
              frame[0] = TAG_UDP;
              frame.set(PING_DATAGRAM, 1);
              socket.send(frame);
              responseTimer = setTimeout(() => finish(null), responseTimeoutMs);
            } else if (msg.type === 'error') {
              finish(null);
            }
          } catch {
            finish(null);
          }
          return;
        }
        const data = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : new Uint8Array();
        if (data.length < 1 || data[0] !== TAG_UDP) return;
        // discovery reply — raw writeServerData bytes
        try {
          const ping = Math.max(1, Math.round(performance.now() - sentAt));
          const host = readServerData(ping, ip, data.subarray(1), port);
          finish(host);
        } catch {
          finish(null);
        }
      };
      socket.onerror = () => {
        if (ws !== socket) return;
        if (!settled && !opened) transportFailed();
      };
      socket.onclose = () => {
        if (ws !== socket) return;
        if (!settled && !opened) transportFailed();
        else if (!settled) finish(null); // closed mid-ping (no reply arrived)
      };
    };

    attempt();
  });
}
