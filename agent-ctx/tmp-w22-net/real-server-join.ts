/**
 * W22 REAL-SERVER network verification: browser-protocol stack (packet-io +
 * protocol-map) -> WebSocket :3001 (pure relay) -> REAL Java Mindustry v146
 * server on 127.0.0.1:6567.
 *
 * Full vanilla arc handshake, 1:1 with src/game/mindustry/net/net-client.ts
 * (the authoritative JS port) and the Java sources:
 *   1. ws -> proxy connect control message (tcp + udp relay)
 *   2. server RegisterTCP framework (fwid 4, i32 connectionID) over TCP
 *   3. client RegisterUDP datagrams (tag 0x02, `fe 03 <i32 cid>`) every 100ms
 *   4. server RegisterUDP confirm (fwid 3) over TCP -> send ConnectPacket
 *   5. world stream (StreamBegin type=2 + StreamChunks) -> ConnectConfirm
 *   6. SendChatMessageCallPacket -> SendMessageCallPacket(2) broadcast echo
 *
 * Packet ids for the v146 server come from the project's own protocol-map
 * (setMockProtocol(146) + getId) — bytecode-verified against the actual
 * server-release.jar registry (Net.<clinit> base 0-3 + Call.registerPackets
 * alphabetical 4..118): ConnectConfirm=22, Kick=44/45, SendChatMessage=71,
 * SendMessage=72/73, Ping=56/57.
 *
 * Run: cd /home/z/my-project && bun agent-ctx/tmp-w22-net/real-server-join.ts
 */
import { setMockProtocol, getId as protocolGetId } from '@/game/mindustry/net/protocol-map';
import {
  TcpFrameDecoder,
  lz4CompressLiterals,
  buildGamePacketFrame,
  buildRegisterUdpDatagram,
  TCP_KEEPALIVE_FRAME,
  KICK_REASONS,
  readTypeIOString,
  readStreamBegin,
  readStreamChunk,
  FRAMEWORK_REGISTER_TCP,
  FRAMEWORK_REGISTER_UDP,
} from '@/game/mindustry/net/packet-io';
import { CRC32 } from '@/game/arc/util/io';

setMockProtocol(146);
const PROXY = 'ws://127.0.0.1:3001/';
const SERVER_HOST = '127.0.0.1';
const SERVER_PORT = 6567;

// v146 wire ids via the project's protocol-map (verified vs server jar bytecode)
const ID_STREAM_BEGIN = protocolGetId('StreamBegin'); // 0
const ID_STREAM_CHUNK = protocolGetId('StreamChunk'); // 1
const ID_WORLD_STREAM = protocolGetId('WorldStream'); // 2 (StreamBegin.type)
const ID_CONNECT_CONFIRM = protocolGetId('ConnectConfirmCallPacket'); // 22
const ID_KICK_STRING = protocolGetId('KickCallPacket'); // 44
const ID_KICK_REASON = protocolGetId('KickCallPacket2'); // 45
const ID_SEND_CHAT = protocolGetId('SendChatMessageCallPacket'); // 71
const ID_SEND_MESSAGE = protocolGetId('SendMessageCallPacket'); // 72
const ID_SEND_MESSAGE_2 = protocolGetId('SendMessageCallPacket2'); // 73
const ID_PING = protocolGetId('PingCallPacket'); // 56
const ID_PING_RESPONSE = protocolGetId('PingResponseCallPacket'); // 57

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

/** arc TypeIO.writeString (io/TypeIO.java L1241-1248): b(1) present flag +
 *  Writes.str (u16 len + UTF bytes) — the flag byte is MANDATORY (ConnectPacket
 *  reads every string field via TypeIO.readString, Packets.java L177-180). */
function writeStringBytes(s: string): Uint8Array {
  const enc = new TextEncoder().encode(s);
  const out = new Uint8Array(1 + 2 + enc.length);
  out[0] = 1;
  out[1] = (enc.length >> 8) & 0xff;
  out[2] = enc.length & 0xff;
  out.set(enc, 3);
  return out;
}

/**
 * Inlined vanilla ConnectPacket, byte-exact vs net-client.ts buildConnectPacket
 * (L576-627) under mockProtocol=146:
 *   i(146) + TypeIO.writeString x4 (official/W22Probe/en_US/usid)
 *   + 8 uuid bytes + 8-byte CRC32 long (server reads b(16), Packets.java L181)
 *   + b(mobile=0) + i(color 0xffffffff) + b(mods=0),
 * framed [u16 serLen][id 3][u16 rawLen][comp][lz4] (PacketSerializer L545-575).
 */
function buildConnectPacketInline(name: string): Uint8Array {
  const VERSION = 146;
  const payload: number[] = [];
  payload.push((VERSION >> 24) & 0xff, (VERSION >> 16) & 0xff, (VERSION >> 8) & 0xff, VERSION & 0xff);
  for (const s of ['official', name, 'en_US', 'w22probe-usid']) {
    for (const b of writeStringBytes(s)) payload.push(b);
  }
  const uuidBytes = new Uint8Array(8);
  for (const b of uuidBytes) payload.push(b);
  const crc = new CRC32();
  crc.update(uuidBytes, 0, uuidBytes.length);
  const crcVal = crc.getValue() >>> 0;
  payload.push(0, 0, 0, 0); // Java long high half
  payload.push((crcVal >>> 24) & 0xff, (crcVal >>> 16) & 0xff, (crcVal >>> 8) & 0xff, crcVal & 0xff);
  payload.push(0); // mobile
  payload.push(0xff, 0xff, 0xff, 0xff); // color rgba8888 white
  payload.push(0); // mods.size

  const raw = new Uint8Array(payload);
  const compressed = raw.length >= 36;
  const framePayload = compressed ? lz4CompressLiterals(raw) : raw;
  const serLen = 1 + 2 + 1 + framePayload.length;
  const frame = new Uint8Array(2 + serLen);
  frame[0] = (serLen >> 8) & 0xff;
  frame[1] = serLen & 0xff;
  frame[2] = ID_CONNECT_PACKET_WIRE;
  frame[3] = (raw.length >> 8) & 0xff;
  frame[4] = raw.length & 0xff;
  frame[5] = compressed ? 1 : 0;
  frame.set(framePayload, 6);
  return frame;
}
const ID_CONNECT_PACKET_WIRE = protocolGetId('ConnectPacket'); // 3

function tag1(framed: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + framed.length);
  out[0] = 0x01; // bridge TCP channel tag
  out.set(framed, 1);
  return out;
}
function tag2(dgram: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + dgram.length);
  out[0] = 0x02; // bridge UDP datagram tag
  out.set(dgram, 1);
  return out;
}

async function main(): Promise<void> {
  const ws = new WebSocket(PROXY);
  const decoder = new TcpFrameDecoder();

  // ---- state ----
  let connectedCtrl = false; // proxy {type:'connected'}
  let tcpRegistered = false; // RegisterTCP seen (fwid 4)
  let udpRegistered = false; // RegisterUDP confirm seen (fwid 3)
  let connectSent = false;
  let worldBegin = false;
  let worldTotal = 0;
  let worldGot = 0;
  let worldComplete = false;
  let connectConfirmSent = false;
  let chatSent = false;
  let chatEcho: { id: number; text: string } | null = null;
  let serverMsgText: string | null = null; // any SendMessage-family line
  let kicked: { kind: 'string' | 'reason'; text: string } | null = null;
  let packetKinds: Record<number, number> = {};
  let streamBytes = 0;
  const t0 = Date.now();
  const elapsed = (): number => ((Date.now() - t0) / 1000).toFixed(1);

  function sendTcp(framed: Uint8Array): void {
    try { ws.send(tag1(framed)); } catch { /* dead socket */ }
  }

  // ---- 1) ws open + connect control ----
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('ws open timeout')), 8000);
    ws.addEventListener('open', () => { clearTimeout(t); res(); });
    ws.addEventListener('error', () => { clearTimeout(t); rej(new Error('ws error')); });
  });
  check('ws-open-proxy-3001', true);
  console.log(`[t0] WebSocket open -> ${PROXY}`);

  ws.send(JSON.stringify({
    type: 'connect',
    target: { host: SERVER_HOST, port: SERVER_PORT, protocol: 'tcp' },
    options: { udp: true },
  }));
  console.log(`[t0] connect control -> ${SERVER_HOST}:${SERVER_PORT} (tcp+udp relay)`);

  // ---- 2) keepalive (arc TcpConnection cadence, belt-and-braces) ----
  const keepAliveTimer = setInterval(() => sendTcp(TCP_KEEPALIVE_FRAME), 5000);

  // ---- 3) RegisterUDP datagram loop (arc Client.connect L166-181) ----
  let udpLoop: ReturnType<typeof setInterval> | null = null;
  function startUdpLoop(connectionId: number): void {
    const dgram = buildRegisterUdpDatagram(connectionId);
    const tick = (): void => {
      try { ws.send(tag2(dgram)); } catch { /* ignore */ }
    };
    tick();
    udpLoop = setInterval(tick, 100);
  }
  function stopUdpLoop(): void {
    if (udpLoop !== null) { clearInterval(udpLoop); udpLoop = null; }
  }

  function sendConnectPacket(): void {
    if (connectSent) return;
    connectSent = true;
    const bytes = buildConnectPacketInline('W22Probe');
    sendTcp(bytes);
    console.log(`[${elapsed()}s] [tx] ConnectPacket ${bytes.length}B (v146, official) -> server`);
  }

  function maybeFinishWorldStream(): void {
    if (!worldComplete && worldTotal > 0 && worldGot >= worldTotal) {
      worldComplete = true;
      console.log(`[${elapsed()}s] [srv] world stream complete: ${worldGot}/${worldTotal}B`);
      if (!connectConfirmSent) {
        connectConfirmSent = true;
        sendTcp(buildGamePacketFrame(ID_CONNECT_CONFIRM, new Uint8Array(0)));
        console.log(`[${elapsed()}s] [tx] ConnectConfirmCallPacket (id ${ID_CONNECT_CONFIRM})`);
      }
    }
  }

  function onFrame(frame: import('@/game/mindustry/net/packet-io').TcpFrame): void {
    if (frame.kind === 'framework') {
      if (frame.fwid === FRAMEWORK_REGISTER_TCP && !tcpRegistered) {
        tcpRegistered = true;
        console.log(`[${elapsed()}s] [srv] RegisterTCP (fwid 4) connectionID=${frame.id}`);
        startUdpLoop(frame.id);
      } else if (frame.fwid === FRAMEWORK_REGISTER_UDP && !udpRegistered) {
        udpRegistered = true;
        stopUdpLoop();
        console.log(`[${elapsed()}s] [srv] RegisterUDP confirm (fwid 3) — arc handshake complete`);
        sendConnectPacket();
      }
      return;
    }
    const { id, data } = frame;
    packetKinds[id] = (packetKinds[id] ?? 0) + 1;
    if (id === ID_KICK_STRING) {
      const pos = { p: 0 };
      const text = readTypeIOString(data, pos) ?? '';
      kicked = { kind: 'string', text };
      console.log(`[${elapsed()}s] [srv] KICK(String) id=${id}: ${text.slice(0, 200)}`);
    } else if (id === ID_KICK_REASON) {
      const reason = KICK_REASONS[data[0] ?? 0] ?? 'kick';
      kicked = { kind: 'reason', text: reason };
      console.log(`[${elapsed()}s] [srv] KICK(KickReason) id=${id}: ${reason}`);
    } else if (id === ID_SEND_MESSAGE || id === ID_SEND_MESSAGE_2) {
      const pos = { p: 0 };
      let text = '';
      try { text = readTypeIOString(data, pos) ?? ''; } catch { text = ''; }
      if (serverMsgText === null) serverMsgText = text;
      console.log(`[${elapsed()}s] [srv] SendMessage-family id=${id}: ${text.slice(0, 160)}`);
      if (chatSent && text.includes('hello from W22 probe')) {
        chatEcho = { id, text };
      }
    } else if (id === ID_STREAM_BEGIN) {
      const begin = readStreamBegin(data);
      if (begin.type === ID_WORLD_STREAM) {
        worldBegin = true;
        worldTotal = begin.total;
        console.log(`[${elapsed()}s] [srv] StreamBegin world streamId=${begin.id} total=${begin.total}B`);
      }
    } else if (id === ID_STREAM_CHUNK) {
      const chunk = readStreamChunk(data);
      streamBytes += chunk.chunk.length;
      worldGot += chunk.chunk.length;
      maybeFinishWorldStream();
    } else if (id === ID_PING_RESPONSE) {
      // NetClient.pingResponse — RTT echo
    }
  }

  ws.addEventListener('message', (ev: MessageEvent) => {
    const data: unknown = ev.data;
    if (typeof data === 'string') {
      console.log(`[${elapsed()}s] [ctrl] ${data.slice(0, 200)}`);
      if (data.includes('"connected"')) connectedCtrl = true;
      return;
    }
    if (data instanceof Uint8Array || data instanceof ArrayBuffer) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (bytes[0] === 0x01) {
        for (const f of decoder.push(bytes.subarray(1))) onFrame(f);
      } else if (bytes[0] === 0x02) {
        console.log(`[${elapsed()}s] [udp<-] ${bytes.length - 1}B datagram from server`);
      }
      return;
    }
    // Blob (browser-compat path)
    if (data && typeof (data as Blob).arrayBuffer === 'function') {
      (data as Blob).arrayBuffer().then((buf: ArrayBuffer) => {
        const bytes = new Uint8Array(buf);
        if (bytes[0] === 0x01) {
          for (const f of decoder.push(bytes.subarray(1))) onFrame(f);
        } else if (bytes[0] === 0x02) {
          console.log(`[${elapsed()}s] [udp<-] ${bytes.length - 1}B datagram from server`);
        }
      });
    }
  });

  // ---- 4) wait for handshake + world stream budget ----
  await new Promise((r) => setTimeout(r, 4000));
  if (!tcpRegistered) {
    // fallback (vanilla always registers; kept for diagnostics)
    console.log(`[${elapsed()}s] [!] no RegisterTCP in 4s — sending ConnectPacket anyway (fallback)`);
    sendConnectPacket();
  }
  await new Promise((r) => setTimeout(r, 6000)); // world stream window

  const handshakeOk = udpRegistered || worldBegin || worldComplete;
  check(
    'proxy-session-established',
    connectedCtrl || handshakeOk,
    connectedCtrl ? 'proxy {connected} control msg' : 'no connected ctrl msg',
  );
  check('arc-register-tcp', tcpRegistered, tcpRegistered ? 'RegisterTCP received' : 'no RegisterTCP');
  check('arc-udp-confirm', udpRegistered, udpRegistered ? 'RegisterUDP confirmed' : 'no RegisterUDP confirm');
  if (kicked) {
    check('connect-packet-accepted', false, `kicked (${kicked.kind}): ${kicked.text.slice(0, 120)}`);
  } else {
    check(
      'connect-packet-accepted',
      worldBegin || worldComplete,
      `world StreamBegin=${worldBegin} complete=${worldComplete} got=${worldGot}/${worldTotal}B`,
    );
  }

  // ---- 5) chat round-trip (wait for world load first; budget 8s) ----
  const chatWait = async (ms: number): Promise<void> => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline && chatEcho === null && !kicked) {
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  // send ConnectConfirm even if the stream did not complete in-window (best effort)
  if (!connectConfirmSent) {
    connectConfirmSent = true;
    sendTcp(buildGamePacketFrame(ID_CONNECT_CONFIRM, new Uint8Array(0)));
    console.log(`[${elapsed()}s] [tx] ConnectConfirmCallPacket (id ${ID_CONNECT_CONFIRM}, best-effort)`);
  }

  const chatPayload = writeStringBytes('hello from W22 probe');
  sendTcp(buildGamePacketFrame(ID_SEND_CHAT, chatPayload));
  chatSent = true;
  console.log(`[${elapsed()}s] [tx] SendChatMessageCallPacket (id ${ID_SEND_CHAT}) "hello from W22 probe"`);
  await chatWait(8000);
  check(
    'chat-round-trip',
    chatEcho !== null,
    chatEcho !== null
      ? `echo via id ${chatEcho.id}: ${chatEcho.text.slice(0, 120)}`
      : `no echo; server-msg seen: ${JSON.stringify((serverMsgText ?? '').slice(0, 80))}; kinds: ${JSON.stringify(packetKinds)}`,
  );

  // ---- 6) summary ----
  clearInterval(keepAliveTimer);
  stopUdpLoop();
  console.log(`\nworld-stream-bytes: ${worldGot}/${worldTotal}B (chunks total ${streamBytes}B)`);
  console.log(`packet id histogram: ${JSON.stringify(packetKinds)}`);
  console.log(`ids used: confirm=${ID_CONNECT_CONFIRM} kick=${ID_KICK_STRING}/${ID_KICK_REASON} chat=${ID_SEND_CHAT} echo=${ID_SEND_MESSAGE}/${ID_SEND_MESSAGE_2}`);
  console.log(`result: ${failures === 0 ? 'ALL PASS' : failures + ' FAIL'}`);
  try { ws.close(); } catch { /* ignore */ }
  setTimeout(() => process.exit(failures === 0 ? 0 : 3), 500);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(4);
});
