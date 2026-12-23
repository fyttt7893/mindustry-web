/**
 * W23-I join probe — replicates src/game/mindustry/net/net-client.ts joinNet()
 * flow over the mdnet-bridge (:3030) WITHOUT the browser, to validate the new
 * bridge + local v160.8 server (:6568) join path (RegisterTCP/UDP handshake →
 * ConnectPacket → WorldStream → connectConfirm) before spending browser time.
 * Adapts agent-ctx/W21-A8-join-probe.ts (which targeted the :3001 proxy).
 *
 * Usage: bun agent-ctx/W23-I-join-probe.ts [bridgePort] [host] [gamePort]
 */
import {
  TcpFrameDecoder,
  FRAMEWORK_REGISTER_TCP,
  FRAMEWORK_REGISTER_UDP,
  PACKET_STREAM_BEGIN,
  PACKET_STREAM_CHUNK,
  PACKET_WORLD_STREAM,
  KICK_REASONS,
  TCP_KEEPALIVE_FRAME,
  TCP_KEEPALIVE_MS,
  readStreamBegin,
  readStreamChunk,
  readTypeIOString,
  formatByteCount,
} from '@/game/mindustry/net/packet-io';
import { writeFileSync } from 'node:fs';

const bridgePort = Number(process.argv[2] ?? 3030);
const host = process.argv[3] ?? '127.0.0.1';
const port = Number(process.argv[4] ?? 6568);
const t0 = Date.now();
const log = (m: string): void => console.log(`[+${((Date.now() - t0) / 1000).toFixed(2)}s] ${m}`);

// --- ConnectPacket bytes (mirror net-client.ts buildConnectPacket semantics) ---
function writeUTFBytes(out: number[], s: string): void {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 0 && c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  if (bytes.length > 0xffff) bytes.length = 0xffff;
  out.push((bytes.length >> 8) & 0xff, bytes.length & 0xff, ...bytes);
}
function writeTypeIOString(out: number[], s: string | null): void {
  if (s != null) { out.push(1); writeUTFBytes(out, s); } else out.push(0);
}
function crc32(buf: Uint8Array): number {
  let c: number;
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function buildConnectPacket(p: {
  version: number; versionType: string; name: string; locale: string;
  usid: string; uuid: string; mobile: boolean; color: number;
}): Uint8Array {
  const payload: number[] = [];
  payload.push((p.version >> 24) & 0xff, (p.version >> 16) & 0xff, (p.version >> 8) & 0xff, p.version & 0xff);
  writeTypeIOString(payload, p.versionType);
  writeTypeIOString(payload, p.name);
  writeTypeIOString(payload, p.locale);
  writeTypeIOString(payload, p.usid);
  const uuidBytes = new Uint8Array(8);
  for (let i = 0; i < 8; i++) uuidBytes[i] = Math.floor(Math.random() * 256);
  for (let i = 0; i < 8; i++) payload.push(uuidBytes[i]);
  const crc = crc32(uuidBytes);
  payload.push(0, 0, 0, 0, (crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
  payload.push(p.mobile ? 1 : 0);
  payload.push((p.color >>> 24) & 0xff, (p.color >>> 16) & 0xff, (p.color >>> 8) & 0xff, p.color & 0xff);
  payload.push(0); // mods.size = 0
  const raw = new Uint8Array(payload);
  const serLen = 1 + 2 + 1 + raw.length;
  const frame = new Uint8Array(2 + serLen);
  frame[0] = (serLen >> 8) & 0xff;
  frame[1] = serLen & 0xff;
  frame[2] = 3;
  frame[3] = (raw.length >> 8) & 0xff;
  frame[4] = raw.length & 0xff;
  frame[5] = 0;
  frame.set(raw, 6);
  return frame;
}

// --- join flow ---
const ws = new WebSocket(`ws://localhost:${bridgePort}/?XTransformPort=${bridgePort}`);
ws.binaryType = 'arraybuffer';
const decoder = new TcpFrameDecoder();
let tcpRegistered = false;
let udpRegistered = false;
const streams = new Map<number, { total: number; parts: Uint8Array[]; got: number }>();
let worldStreamId = -1;
let lastTcpWrite = Date.now();
let done = false;
let gotConfirmable = false;
const udpDatagrams: number[] = [];
const packetHistogram = new Map<number, { count: number; bytes: number }>();

const fail = (m: string): void => { if (!done) { done = true; log(`FAIL: ${m}`); try { ws.close(); } catch {} } };

function recordPacket(id: number, len: number): void {
  const e = packetHistogram.get(id) ?? { count: 0, bytes: 0 };
  e.count += 1;
  e.bytes += len;
  packetHistogram.set(id, e);
}

ws.onopen = () => {
  log(`WS open (bridge :${bridgePort}) -> sending connect control frame (target ${host}:${port}, arcnet)`);
  ws.send(JSON.stringify({
    type: 'connect',
    target: { host, port, protocol: 'tcp' },
    options: { transport: 'websocket', timeoutMs: 5000, arcnet: true },
  }));
};

ws.onmessage = (ev: MessageEvent) => {
  if (typeof ev.data === 'string') {
    const msg = JSON.parse(ev.data) as { type?: string; message?: string; reason?: string };
    if (msg.type === 'connected') log('bridge: connected (TCP up, waiting RegisterTCP)');
    else if (msg.type === 'error') fail(`bridge error: ${msg.message}`);
    else if (msg.type === 'closed') fail(`bridge closed: ${msg.reason ?? msg.message}`);
    return;
  }
  const framed = new Uint8Array(ev.data as ArrayBuffer);
  if (framed[0] === 0x02) { udpDatagrams.push(framed.length - 1); return; }
  if (framed[0] !== 0x01) return;
  let frames: ReturnType<TcpFrameDecoder['push']>;
  try {
    frames = decoder.push(framed.subarray(1));
  } catch (e) {
    fail(`frame decode error: ${(e as Error).message}`);
    return;
  }
  for (const f of frames) {
    if (f.kind === 'framework') {
      if (f.fwid === FRAMEWORK_REGISTER_TCP && !tcpRegistered) { tcpRegistered = true; log('RegisterTCP received'); }
      else if (f.fwid === FRAMEWORK_REGISTER_UDP && !udpRegistered) {
        udpRegistered = true;
        log('RegisterUDP received (game-level Connect) -> sending ConnectPacket (v160, official)');
        const out = new Uint8Array(buildConnectPacket({
          version: 160, versionType: 'official', name: 'W23-I Probe',
          locale: 'en',
          usid: btoa(String.fromCharCode(...new Uint8Array(8).map(() => Math.floor(Math.random() * 256)))),
          uuid: btoa(String.fromCharCode(...new Uint8Array(8).map(() => Math.floor(Math.random() * 256)))),
          mobile: false, color: 0xff7ab6f0,
        }));
        const buf = new Uint8Array(1 + out.length);
        buf[0] = 0x01; buf.set(out, 1);
        ws.send(buf);
        lastTcpWrite = Date.now();
      } else log(`framework fw${f.fwid}`);
      continue;
    }
    const { id, data } = f;
    if (id === PACKET_STREAM_BEGIN) {
      const begin = readStreamBegin(data);
      streams.set(begin.id, { total: begin.total, parts: [], got: 0 });
      if (begin.type === PACKET_WORLD_STREAM) {
        worldStreamId = begin.id;
        log(`WorldStream begin id=${begin.id} total=${formatByteCount(begin.total)}`);
      } else log(`StreamBegin id=${begin.id} type=${begin.type} total=${begin.total}`);
    } else if (id === PACKET_STREAM_CHUNK) {
      const chunk = readStreamChunk(data);
      const b = streams.get(chunk.id);
      if (!b) { fail('stream chunk without begin'); return; }
      b.parts.push(chunk.chunk);
      b.got += chunk.chunk.length;
      if (b.got >= b.total) {
        streams.delete(chunk.id);
        if (chunk.id === worldStreamId) {
          const total = b.parts.reduce((n, p) => n + p.length, 0);
          const zlibBytes = new Uint8Array(total);
          let off = 0;
          for (const part of b.parts) { zlibBytes.set(part, off); off += part.length; }
          writeFileSync('/tmp/W23-I-worldstream.zlib', zlibBytes);
          log(`WorldStream COMPLETE (${formatByteCount(total)}) -> saved /tmp/W23-I-worldstream.zlib; sending connectConfirm (id 34)`);
          const confirm = new Uint8Array([0, 4, 34, 0, 0, 0]);
          const buf = new Uint8Array(1 + confirm.length);
          buf[0] = 0x01; buf.set(confirm, 1);
          ws.send(buf);
          lastTcpWrite = Date.now();
          gotConfirmable = true;
        }
      }
    } else if (id === 65) {
      const reason = KICK_REASONS[data.length > 0 ? data[0] : 0] ?? 'kick';
      log(`KICK (reason packet 65): ${reason} (ordinal ${data[0]})`);
      done = true;
      try { ws.close(); } catch {}
    } else if (id === 66) {
      const pos = { p: 0 };
      const text = readTypeIOString(data, pos) ?? '';
      log(`KICK (string packet 66): ${text}`);
      done = true;
      try { ws.close(); } catch {}
    } else {
      recordPacket(id, data.length);
    }
  }
};

ws.onerror = () => { fail('ws error'); };
ws.onclose = () => {
  log(`WS closed (done=${done}, worldStream=${worldStreamId}, confirmSent=${gotConfirmable})`);
  log(`in-world packet histogram (id: count/bytes): ${[...packetHistogram.entries()].sort((a, b) => a[0] - b[0]).map(([id, e]) => `${id}:${e.count}/${e.bytes}B`).join(' ') || '(none)'}`);
  log(`server->client udp datagrams: ${udpDatagrams.length} (sizes: ${udpDatagrams.slice(0, 8).join(', ')}${udpDatagrams.length > 8 ? ' …' : ''})`);
  process.exit(done ? 0 : 1);
};

// arc keepAlive cadence
const ka = setInterval(() => {
  if (done) { clearInterval(ka); return; }
  if (udpRegistered && Date.now() - lastTcpWrite >= TCP_KEEPALIVE_MS) {
    const buf = new Uint8Array(1 + TCP_KEEPALIVE_FRAME.length);
    buf[0] = 0x01; buf.set(TCP_KEEPALIVE_FRAME, 1);
    try { ws.send(buf); lastTcpWrite = Date.now(); } catch {}
  }
}, 1000);

// overall deadline: 60s (world download can be large)
setTimeout(() => {
  if (gotConfirmable) { log('SUCCESS: joined + world received + confirm sent (staying 5s to watch for kicks)'); }
  else fail('probe deadline (60s) reached');
}, 60000);
setTimeout(() => { log('end of probe'); try { ws.close(); } catch {} }, 65000);
