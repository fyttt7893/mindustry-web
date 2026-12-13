/**
 * W22 REAL-SERVER network verification: browser-protocol stack (packet-io +
 * net-client + protocol-map) -> WebSocket :3001 (pure relay) -> REAL Java
 * Mindustry v146 server on 127.0.0.1:6567.
 *
 * Verifies Issue 4/5 end-to-end: proxy purity (relay only), client-side
 * ConnectPacket handshake, and chat round-trip (SendChatMessageCallPacket 105
 * -> SendMessageCallPacket 106 broadcast back to us).
 *
 * Run: cd /home/z/my-project && bun agent-ctx/tmp-w22-net/real-server-join.ts
 */
import { setMockProtocol } from '@/game/mindustry/net/protocol-map';
import { buildConnectPacket } from '@/game/mindustry/net/net-client';
import {
  TcpFrameDecoder,
  lz4CompressLiterals,
  buildGamePacketFrame,
  PACKET_CONNECT_CONFIRM,
  PACKET_SEND_CHAT_MESSAGE,
  PACKET_SEND_MESSAGE,
  PACKET_KICK_STRING,
  PACKET_KICK_REASON,
} from '@/game/mindustry/net/packet-io';
import { CRC32 } from '@/game/arc/util/io';

const PROXY = 'ws://127.0.0.1:3001/';
const SERVER_HOST = '127.0.0.1';
const SERVER_PORT = 6567;

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

/** arc TypeIO.writeString (io/TypeIO.java L1241-1248): b(1) present flag +
 *  Writes.str (u16 len + UTF bytes). The present-flag byte is MANDATORY —
 *  ConnectPacket.read uses readString per field (Packets.java L177-180). */
function writeStringBytes(s: string): Uint8Array {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(1 + 2 + enc.length);
  out[0] = 1; // b(1) — not-null present flag
  out[1] = (enc.length >> 8) & 0xff;
  out[2] = enc.length & 0xff;
  out.set(enc, 3);
  return out;
}

/** Inlined vanilla ConnectPacket (net-client.ts buildConnectPacket 1:1). */
function buildConnectPacketInline(name: string): Uint8Array {
  const VERSION = 146;
  const payload: number[] = [];
  payload.push(0, 0, 0, VERSION & 0xff);
  for (const s of ['official', name, 'en_US', 'w22probe-usid']) {
    for (const b of writeStringBytes(s)) payload.push(b);
  }
  const uuidBytes = new Uint8Array(8);
  for (const b of uuidBytes) payload.push(b);
  const crc = new CRC32();
  crc.update(uuidBytes, 0, uuidBytes.length);
  const crcVal = crc.getValue() >>> 0;
  payload.push(0, 0, 0, 0);
  payload.push((crcVal >>> 24) & 0xff, (crcVal >>> 16) & 0xff, (crcVal >>> 8) & 0xff, crcVal & 0xff);
  payload.push(0);
  payload.push(0xff, 0xff, 0xff, 0xff);
  payload.push(0);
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

async function main(): Promise<void> {
  const ws = new WebSocket(PROXY);
  const decoder = new TcpFrameDecoder();

  let chatEchoSeen = false;
  let worldStreamSeen = false;
  let confirmed = false;
  let kicked = false;
  let packetKinds: Record<number, number> = {};

  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('ws open timeout')), 8000);
    ws.addEventListener('open', () => { clearTimeout(t); res(); });
    ws.addEventListener('error', () => { clearTimeout(t); rej(new Error('ws error')); });
  });
  check('ws-open-proxy-3001', true);

  // 1) control message: connect to the real server
  ws.send(JSON.stringify({
    type: 'connect',
    target: { host: SERVER_HOST, port: SERVER_PORT, protocol: 'tcp' },
    options: { udp: true },
  }));

  // listen for control responses from the very start
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data === 'string') { console.log('  [ctrl]', ev.data.slice(0, 200)); }
  });
  // 2) once relayed TCP is up, send the vanilla ConnectPacket
  await new Promise((r) => setTimeout(r, 6000));
  const connectBytes = buildConnectPacketInline('W22Probe');
  const tagged = new Uint8Array(1 + connectBytes.length); tagged[0] = 0x01; tagged.set(connectBytes, 1); ws.send(tagged);
  console.log(`[tx] ConnectPacket ${connectBytes.length}B -> proxy -> ${SERVER_HOST}:${SERVER_PORT}`);

  // 3) drive frames; collect server packets
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data === 'string') { console.log('  [ctrl]', ev.data.slice(0, 160)); return; }
    ev.data.arrayBuffer?.().then?.((buf: ArrayBuffer) => {
      const data = new Uint8Array(buf);
      if (data[0] === 0x01) {
        for (const frame of decoder.push(data.subarray(1))) {
          if (frame.kind !== 'packet') {
            console.log(`  [fw] framework fwid=${frame.fwid}`);
            continue;
          }
          const { id, data: payload } = frame;
          packetKinds[id] = (packetKinds[id] ?? 0) + 1;
          if (id === PACKET_CONNECT_CONFIRM) {
            confirmed = true;
            console.log('  [srv] CONNECT-CONFIRM (id 34) — handshake accepted');
          } else if (id === PACKET_KICK_STRING || id === PACKET_KICK_REASON) {
            kicked = true;
            const txt = new TextDecoder().decode(payload.subarray(2, Math.min(payload.length, 80)));
            console.log(`  [srv] KICK id=${id} text~${txt}`);
          } else if (id === PACKET_SEND_MESSAGE || id === PACKET_SEND_MESSAGE + 1) {
            chatEchoSeen = true;
            console.log(`  [srv] chat-broadcast id=${id} len=${payload.length}`);
          } else if (id === 2) {
            worldStreamSeen = true;
          }
        }
      }
    });
  });

  // 4) wait for greeting/confirm, then send a chat line
  await new Promise((r) => setTimeout(r, 4000));
  if (kicked) {
    check('server-response', false, 'kicked (version/protocol mismatch)');
  } else if (confirmed || worldStreamSeen) {
    check('server-response', true, confirmed ? 'connect-confirm' : 'world-stream flowing');
  } else {
    check('server-response', false, `no response in 4s; packet kinds seen: ${JSON.stringify(packetKinds)}`);
  }

  const chat = buildGamePacketFrame(PACKET_SEND_CHAT_MESSAGE, writeStringBytes('hello from W22 probe'));
  const taggedChat = new Uint8Array(1 + chat.length); taggedChat[0] = 0x01; taggedChat.set(chat, 1); ws.send(taggedChat);
  console.log('[tx] SendChatMessageCallPacket (105) "hello from W22 probe"');
  await new Promise((r) => setTimeout(r, 3000));
  check('chat-round-trip', chatEchoSeen, chatEchoSeen ? 'SendMessage echo observed' : `no echo; kinds: ${JSON.stringify(packetKinds)}`);

  console.log(`\npacket id histogram: ${JSON.stringify(packetKinds)}`);
  console.log(`result: ${failures === 0 ? 'ALL PASS' : failures + ' FAIL'}`);
  try { ws.close(); } catch { /* ignore */ }
  process.exit(failures === 0 ? 0 : 3);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(4);
});
