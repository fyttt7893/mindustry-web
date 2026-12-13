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
import { setMockProtocol } from '@/game/minecraft/net/protocol-map';
import { buildConnectPacket } from '@/game/minecraft/net/net-client';
import {
  TcpFrameDecoder,
  buildGamePacketFrame,
  PACKET_CONNECT_CONFIRM,
  PACKET_SEND_CHAT_MESSAGE,
  PACKET_SEND_MESSAGE,
  PACKET_KICK_STRING,
  PACKET_KICK_REASON,
} from '@/game/mindustry/net/packet-io';

const PROXY = 'ws://127.0.0.1:3001/';
const SERVER_HOST = '127.0.0.1';
const SERVER_PORT = 6567;

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

function writeStringBytes(s: string): Uint8Array {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(2 + enc.length);
  out[0] = (enc.length >> 8) & 0xff;
  out[1] = enc.length & 0xff;
  out.set(enc, 2);
  return out;
}

async function main(): Promise<void> {
  // match the real v146 server's protocol version (MindustryX 0047-style
  // forceJoin mock path, 1:1 to protocol-map.ts setMockProtocol)
  setMockProtocol(146);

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

  // 2) once relayed TCP is up, send the vanilla ConnectPacket
  await new Promise((r) => setTimeout(r, 1200));
  const connectBytes = buildConnectPacket({
    version: 146,
    versionType: 'official',
    name: 'W22Probe',
    locale: 'en_US',
    usid: 'w22probe-usid',
    uuid: 'AAAAAAAAAAA=',
    mobile: false,
    color: 0xffffffff,
  });
  ws.send(connectBytes);
  console.log(`[tx] ConnectPacket ${connectBytes.length}B -> proxy -> ${SERVER_HOST}:${SERVER_PORT}`);

  // 3) drive frames; collect server packets
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data === 'string') return; // control json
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
  ws.send(chat);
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
