/**
 * serverping — the vanilla Mindustry host info ping on the bridge's behalf
 * (W22-N4; client side: src/game/mods/mdtx/protocol-compat.ts).
 *
 * Java ground truth:
 *  - ArcNetProvider.pingHostImpl (core/mindustry/net/ArcNetProvider.java
 *    L281-296): opens a DatagramSocket, sends the 2-byte probe {-2, 1}
 *    (framework tag 0xfe + DiscoverHost, id 1 — ArcNetProvider
 *    writeFramework L599-600) to host:port, `setSoTimeout(2000)`, then reads
 *    the reply datagram.
 *  - The server answers from its discovery socket: arc Server.java L311-317
 *    (DiscoverHost → discoveryHandler → NetworkIO.writeServerData).
 *  - NetworkIO.readServerData (L212-231) parses:
 *      name[u8len str], map[u8len str], players i32, wave i32, version i32,
 *      vertype[u8len str], mode u8, limit i32, description[u8len str],
 *      modeName[u8len str], port u16 (0 → Vars.port).
 *
 * Browsers cannot send UDP, so the proxy performs this exchange for the
 * client and replies with the parsed fields as JSON:
 *   {type:'serverinfo', ping, name, mapname, players, wave, version,
 *    vertype, mode, limit, description, modeName, port}
 * The proxy stays otherwise a pure byte relay (W22-N1) — this is the one
 * stateless probe that NEEDS server-side UDP.
 */
import dgram from 'node:dgram';
import { logLine } from './metrics/stats';

/** Framework message tag (arc NetSerializer framework code, -2 unsigned). */
const FRAMEWORK_TAG = 0xfe;
/** arc FrameworkMessage.DiscoverHost id (ArcNetProvider L599-600). */
const FW_DISCOVER_HOST = 0x01;

/** Vanilla pingHostImpl: `socket.setSoTimeout(2000)`. */
const REPLY_TIMEOUT_MS = 2_000;
/** Mindustry default port (NetworkIO.readServerData L228 fallback). */
const MINDUSTRY_DEFAULT_PORT = 6567;

export interface ServerPingInfo {
  ping: number;
  name: string;
  mapname: string;
  players: number;
  wave: number;
  version: number;
  vertype: string;
  mode: number;
  limit: number;
  description: string;
  modeName: string;
  port: number;
}

/** NetworkIO.readString (L248-253): [u8 length][utf-8 bytes]. */
function readNetString(buf: Buffer, pos: { p: number }): string {
  const len = buf.readUInt8(pos.p);
  pos.p += 1;
  const s = buf.subarray(pos.p, pos.p + len).toString('utf8');
  pos.p += len;
  return s;
}

/** Parses a writeServerData datagram — NetworkIO.readServerData (L212-231). */
export function parseServerData(datagram: Buffer, ping: number): ServerPingInfo {
  const pos = { p: 0 };
  const name = readNetString(datagram, pos);
  const mapname = readNetString(datagram, pos);
  const players = datagram.readInt32BE(pos.p);
  pos.p += 4;
  const wave = datagram.readInt32BE(pos.p);
  pos.p += 4;
  const version = datagram.readInt32BE(pos.p);
  pos.p += 4;
  const vertype = readNetString(datagram, pos);
  const mode = datagram.readUInt8(pos.p);
  pos.p += 1;
  const limit = datagram.readInt32BE(pos.p);
  pos.p += 4;
  const description = readNetString(datagram, pos);
  const modeName = readNetString(datagram, pos);
  const rawPort = datagram.readUInt16BE(pos.p);
  pos.p += 2;
  return {
    ping,
    name,
    mapname,
    players,
    wave,
    version,
    vertype,
    mode,
    limit,
    description,
    modeName,
    // int hostPort = port != 0 ? port : Vars.port (L228)
    port: rawPort !== 0 ? rawPort : MINDUSTRY_DEFAULT_PORT,
  };
}

/**
 * Vanilla pingHostImpl: send `{-2, 1}` and wait up to 2000ms for the
 * writeServerData reply. `connectHost` is the DNS-resolved dial address
 * (allowlist.checkTarget) — same anti-rebinding rule as the TCP session.
 */
export function serverPing(
  connectHost: string,
  port: number,
  replyTimeoutMs: number = REPLY_TIMEOUT_MS,
): Promise<ServerPingInfo> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const started = Date.now();
    let settled = false;
    const probe = Buffer.from([FRAMEWORK_TAG, FW_DISCOVER_HOST]);

    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      fn();
    };

    const timer = setTimeout(() => {
      finish(() => reject(new Error(`ping timed out after ${replyTimeoutMs}ms`)));
    }, replyTimeoutMs);

    socket.on('message', (msg: Buffer) => {
      finish(() => resolve(parseServerData(msg, Date.now() - started)));
    });
    socket.on('error', (err: Error) => {
      finish(() => reject(err));
    });

    socket.send(probe, port, connectHost, (err) => {
      if (err !== undefined && err !== null) {
        finish(() => reject(err));
      }
    });
  });
}

/** Logs a serverping outcome (metrics parity with the relay logs). */
export function logServerPing(target: string, info: ServerPingInfo | null, error?: string): void {
  if (info !== null) {
    logLine('serverping', `${target} v${info.version} "${info.name}" players=${info.players} ${info.ping}ms`);
  } else {
    logLine('serverping', `${target} failed: ${error ?? 'unknown'}`);
  }
}
