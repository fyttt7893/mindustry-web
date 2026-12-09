/**
 * W18-A5 standalone join-chain probe (NOT part of the game build; agent-ctx only).
 *
 * Replicates byte-for-byte what src/game/mindustry/net/net-client.ts joinNet does
 * (ConnectPacket per NetClient.java L91-120 + Packets.java L147-168, arc framing
 * per NetSerializer + PacketSerializer), but without the heavy game imports so it
 * runs under plain bun. Goal: verify proxy(:3001) → local real Mindustry v159.7
 * server (:6567) join chain live: RegisterTCP → [proxy UDP RegisterUDP] →
 * RegisterUDP → ConnectPacket → WorldStream → connectConfirm.
 */
import { createHash } from 'node:crypto';

const PROXY = process.env.PROXY_URL ?? 'ws://127.0.0.1:3001/';
const HOST = process.env.MS_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MS_PORT ?? 6567);

// ---- CRC32 (same table-less style as arc/util/io) ----
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- Java DataOutput.writeUTF (modified UTF-8) ----
function writeUTFBytes(out: number[], s: string): void {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 0 && c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  if (bytes.length > 0xffff) bytes.length = 0xffff;
  out.push((bytes.length >> 8) & 0xff, bytes.length & 0xff);
  for (const b of bytes) out.push(b);
}
function writeTypeIOString(out: number[], s: string | null): void {
  if (s != null) {
    out.push(1);
    writeUTFBytes(out, s);
  } else out.push(0);
}

// ---- lz4 literals-only compression (packet-io.ts lz4CompressLiterals) ----
function lz4CompressLiterals(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  const len = data.length;
  if (len < 15) out.push(len << 4);
  else {
    out.push(0xf0);
    let extra = len - 15;
    while (extra >= 255) {
      out.push(255);
      extra -= 255;
    }
    out.push(extra);
  }
  for (let i = 0; i < len; i++) out.push(data[i]);
  return new Uint8Array(out);
}

// ---- base64 uuid → 8 bytes (deterministic test uuid) ----
function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

// ---- ConnectPacket (net-client.ts buildConnectPacket replica) ----
function buildConnectPacket(): Uint8Array {
  const payload: number[] = [];
  const version = 159;
  payload.push((version >> 24) & 0xff, (version >> 16) & 0xff, (version >> 8) & 0xff, version & 0xff);
  writeTypeIOString(payload, 'official'); // Version.type
  writeTypeIOString(payload, 'probe'); // player name
  writeTypeIOString(payload, 'en_US'); // locale
  writeTypeIOString(payload, 'AAAAAAAAAAA='); // usid (not checked by server for kick purposes)
  const uuid = base64ToBytes('U3RhbmRhcmQ='); // 8 bytes
  for (let i = 0; i < 8; i++) payload.push(uuid[i]);
  const crc = crc32(uuid);
  payload.push(0, 0, 0, 0);
  payload.push((crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
  payload.push(0); // mobile
  payload.push(0xff, 0xa1, 0x08, 0xff); // color
  payload.push(0); // mods

  const raw = new Uint8Array(payload);
  const compressed = raw.length >= 36;
  const framePayload = compressed ? lz4CompressLiterals(raw) : raw;
  const serLen = 1 + 2 + 1 + framePayload.length;
  const frame = new Uint8Array(2 + serLen);
  frame[0] = (serLen >> 8) & 0xff;
  frame[1] = serLen & 0xff;
  frame[2] = 3;
  frame[3] = (raw.length >> 8) & 0xff;
  frame[4] = raw.length & 0xff;
  frame[5] = compressed ? 1 : 0;
  frame.set(framePayload, 6);
  return frame;
}

// ---- TCP frame reassembly (u16 BE length prefix) ----
let tcpBuf = new Uint8Array(0);
interface GamePacket { id: number; rawLen: number; comp: number; data: Uint8Array }
function decodeTcpFrames(chunk: Uint8Array): Array<{ fw?: number; fwid?: number; pkt?: GamePacket }> {
  tcpBuf = tcpBuf.length === 0 ? chunk : Buffer.concat([Buffer.from(tcpBuf), Buffer.from(chunk)]);
  const out: Array<{ fw?: number; fwid?: number; pkt?: GamePacket }> = [];
  for (;;) {
    if (tcpBuf.length < 2) break;
    const frameLen = (tcpBuf[0] << 8) | tcpBuf[1];
    if (frameLen === 0) {
      tcpBuf = tcpBuf.subarray(2);
      continue;
    }
    if (tcpBuf.length < 2 + frameLen) break;
    const payload = tcpBuf.subarray(2, 2 + frameLen);
    tcpBuf = tcpBuf.subarray(2 + frameLen);
    if (payload[0] === 0xfe) {
      out.push({ fw: true, fwid: payload[1] });
    } else {
      const rawLen = (payload[1] << 8) | payload[2];
      const comp = payload[3];
      out.push({ pkt: { id: payload[0], rawLen, comp, data: payload.subarray(4) } });
    }
  }
  return out;
}

// ---- zlib inflate (node) ----
import { inflate as zlibInflate } from 'node:zlib';
import { inflateSync } from 'node:zlib';

// ---- main (storm probe: stay in-world and COUNT what the server pushes) ----
// After the world stream + connectConfirm, remains connected for HOLD_SEC and
// reports per-second TCP frames (by packet id) + UDP datagrams + bytes — i.e.
// exactly what the browser client's [net-rx] dev logs would print per second.
const HOLD_SEC = Number(process.env.HOLD_SEC ?? 25);
const ws = new WebSocket(PROXY);
ws.binaryType = 'arraybuffer';

let tcpRegistered = false;
let udpRegistered = false;
let connectPacketSent = false;
const streams = new Map<number, { total: number; type: number; parts: Uint8Array[]; got: number }>();
let worldDone = false;
let confirmSent = false;
const started = Date.now();
const log = (tag: string, msg: string) => console.log(`[+${((Date.now() - started) / 1000).toFixed(2)}s] [${tag}] ${msg}`);

// ---- storm counters ----
let holding = false;
let holdStart = 0;
let tcpFrames = 0;
let udpDatagrams = 0;
let tcpBytes = 0;
let udpBytes = 0;
const packetsById = new Map<number, number>();
let lastReport = 0;
const perSecond: Array<{ sec: number; tcp: number; udp: number }> = [];

function reportFinal(): void {
  const held = (Date.now() - holdStart) / 1000;
  log('hold', `=== IN-WORLD ${held.toFixed(1)}s SUMMARY ===`);
  log('hold', `TCP frames: ${tcpFrames} total (${(tcpFrames / held).toFixed(1)}/s, ${(tcpBytes / held / 1024).toFixed(2)} KiB/s)`);
  log('hold', `UDP datagrams: ${udpDatagrams} total (${(udpDatagrams / held).toFixed(1)}/s, ${(udpBytes / held / 1024).toFixed(2)} KiB/s)`);
  const ids = [...packetsById.entries()].sort((a, b) => b[1] - a[1]);
  for (const [id, n] of ids) {
    log('hold', `  packet id=${id}: ${n} (${(n / held).toFixed(1)}/s)`);
  }
  for (const r of perSecond) {
    log('hold', `  t+${r.sec}s tcp=${r.tcp} udp=${r.udp}`);
  }
  log('probe', 'CHAIN COMPLETE + HOLD DONE');
  ws.close();
  process.exit(0);
}

function startHoldPhase(): void {
  holding = true;
  holdStart = Date.now();
  lastReport = holdStart;
  clearTimeout(killTimer);
  log('probe', 'CHAIN COMPLETE: RegisterTCP → RegisterUDP → ConnectPacket → WorldStream → connectConfirm — HOLDING to measure in-world traffic');
  setTimeout(() => reportFinal(), HOLD_SEC * 1000);
}

const killTimer = setTimeout(() => {
  log('probe', 'TIMEOUT after 25s without completing the chain');
  process.exit(2);
}, 25000);

ws.onopen = () => {
  log('ws', 'open — sending connect control frame');
  ws.send(JSON.stringify({
    type: 'connect',
    target: { host: HOST, port: PORT, protocol: 'tcp' },
    options: { transport: 'websocket', timeoutMs: 5000, arcnet: true },
  }));
};

ws.onmessage = (ev: MessageEvent) => {
  if (typeof ev.data === 'string') {
    const msg = JSON.parse(ev.data) as { type: string; sessionId?: string; reason?: string; message?: string };
    log('ctrl', JSON.stringify(msg));
    if (msg.type === 'error') {
      log('probe', 'proxy error — aborting');
      process.exit(1);
    }
    if (msg.type === 'closed') {
      log('probe', `session closed: ${msg.reason}`);
      process.exit(1);
    }
    return;
  }
  const framed = new Uint8Array(ev.data as ArrayBuffer);
  if (framed[0] !== 0x01) {
    if (holding) {
      udpDatagrams++;
      udpBytes += framed.length - 1;
      const sec = Math.floor((Date.now() - holdStart) / 1000);
      if (perSecond.length === 0 || perSecond[perSecond.length - 1]!.sec !== sec) {
        perSecond.push({ sec, tcp: 0, udp: 0 });
      }
      perSecond[perSecond.length - 1]!.udp++;
    } else {
      log('udp', `datagram tag 0x${framed[0].toString(16)} len ${framed.length - 1} (ignored by probe)`);
    }
    return;
  }
  if (holding) {
    const sec = Math.floor((Date.now() - holdStart) / 1000);
    if (perSecond.length === 0 || perSecond[perSecond.length - 1]!.sec !== sec) {
      perSecond.push({ sec, tcp: 0, udp: 0 });
    }
  }
  for (const item of decodeTcpFrames(framed.subarray(1))) {
    if (item.fw) {
      log('arc', `framework id=${item.fwid} (0=ping 1=discover 2=keepalive 3=RegisterUDP 4=RegisterTCP)`);
      if (item.fwid === 4 && !tcpRegistered) {
        tcpRegistered = true;
        log('probe', 'RegisterTCP seen — waiting for proxy UDP registration → RegisterUDP');
      }
      if (item.fwid === 3 && !udpRegistered) {
        udpRegistered = true;
        log('probe', 'RegisterUDP confirmed over TCP — game Connect event; sending ConnectPacket');
        const pkt = buildConnectPacket();
        log('bytes', `ConnectPacket frame: ${Buffer.from(pkt).toString('hex')}`);
        const out = new Uint8Array(pkt.length + 1);
        out[0] = 0x01;
        out.set(pkt, 1);
        ws.send(out);
        connectPacketSent = true;
      }
      continue;
    }
    const pkt = item.pkt!;
    if (holding) {
      tcpFrames++;
      tcpBytes += item.fw ? 2 : pkt.data.length + 4;
      packetsById.set(pkt.id, (packetsById.get(pkt.id) ?? 0) + 1);
      perSecond[perSecond.length - 1]!.tcp++;
    }
    switch (pkt.id) {
      case 0: { // StreamBegin
        const id = (pkt.data[0] << 24 | pkt.data[1] << 16 | pkt.data[2] << 8 | pkt.data[3]) | 0;
        const total = (pkt.data[4] << 24 | pkt.data[5] << 16 | pkt.data[6] << 8 | pkt.data[7]) | 0;
        const type = pkt.data[8];
        streams.set(id, { total, type, parts: [], got: 0 });
        log('stream', `StreamBegin id=${id} total=${total} type=${type} (2=world)`);
        break;
      }
      case 1: { // StreamChunk
        const id = (pkt.data[0] << 24 | pkt.data[1] << 16 | pkt.data[2] << 8 | pkt.data[3]) | 0;
        const len = (pkt.data[4] << 8) | pkt.data[5];
        const b = streams.get(id);
        if (!b) { log('stream', `chunk for unknown stream ${id}!`); break; }
        b.parts.push(pkt.data.subarray(6, 6 + len));
        b.got += len;
        if (b.got >= b.total) {
          streams.delete(id);
          if (b.type === 2) {
            const totalBytes = b.parts.reduce((n, p) => n + p.length, 0);
            const zlibBytes = Buffer.concat(b.parts.map((p) => Buffer.from(p)));
            log('stream', `WorldStream complete: ${totalBytes} zlib bytes (expected ${b.total})`);
            try {
              const raw = inflateSync(zlibBytes);
              log('stream', `inflated OK: ${raw.length} bytes; head hex: ${raw.subarray(0, 24).toString('hex')}`);
              const headStr = raw.subarray(0, 2).toString('latin1');
              log('stream', `first 2 bytes as text: ${JSON.stringify(headStr)}`);
              worldDone = true;
            } catch (e) {
              log('stream', `INFLATE FAILED: ${(e as Error).message}`);
              process.exit(1);
            }
            // send connectConfirm: frame len 4, id 33, rawlen 0, comp 0
            const confirm = new Uint8Array([0, 4, 33, 0, 0, 0]);
            const out = new Uint8Array(confirm.length + 1);
            out[0] = 0x01;
            out.set(confirm, 1);
            ws.send(out);
            confirmSent = true;
            log('probe', 'connectConfirm (packet 33) sent');
          }
        }
        break;
      }
      case 60:
        log('kick', `KickReason ordinal=${pkt.data[0]}`);
        process.exit(1);
      case 61:
        log('kick', `KickString: ${Buffer.from(pkt.data.subarray(1)).toString('utf8')}`);
        process.exit(1);
      default:
        log('pkt', `game packet id=${pkt.id} rawLen=${pkt.rawLen} comp=${pkt.comp} len=${pkt.data.length}`);
    }
    if (worldDone && confirmSent) {
      worldDone = false; // don't re-enter
      startHoldPhase();
    }
  }
};

ws.onerror = () => {
  log('ws', 'error');
  process.exit(1);
};
ws.onclose = () => {
  log('ws', 'closed');
};
void createHash; void zlibInflate;
