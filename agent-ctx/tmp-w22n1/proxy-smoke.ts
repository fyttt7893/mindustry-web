/**
 * W22-N1 smoke test: pure ws<->tcp/udp relay end-to-end against a fake
 * Mindustry/arc server, driving the REAL client-side helpers from
 * src/game/mindustry/net/packet-io.ts (TcpFrameDecoder + decodeFrameBody +
 * buildRegisterUdpDatagram). Run with:
 *   cd /home/z/my-project && bun agent-ctx/tmp-w22n1/proxy-smoke.ts
 */
import net from 'node:net';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import {
  TcpFrameDecoder,
  buildRegisterUdpDatagram,
  FRAMEWORK_REGISTER_TCP,
  FRAMEWORK_REGISTER_UDP,
} from '@/game/mindustry/net/packet-io';

const HOST = '127.0.0.1';
const SERVER_PORT = 3978; // fake mindustry server (TCP + UDP same port)
const PROXY_PORT = 3989; // proxy under test
const PROXY_DIR = '/home/z/my-project/mini-services/proxy';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- fake server
const tcpConns: net.Socket[] = [];
const server = net.createServer((sock) => {
  sock.setNoDelay(true);
  const id = 0x11223344;
  // arc Server accepts, then sends RegisterTCP over TCP: [u16 6][fe 04 <i32 id>]
  const regTcp = Buffer.alloc(8);
  regTcp.writeUInt16BE(6, 0);
  regTcp[2] = 0xfe;
  regTcp[3] = 0x04;
  regTcp.writeInt32BE(id, 4);
  sock.write(regTcp);
  // echo all TCP bytes back (proxy must relay them untouched)
  sock.on('data', (buf) => sock.write(buf));
  tcpConns.push(sock);
});
await new Promise<void>((r) => server.listen(SERVER_PORT, HOST, r));

const udpSock = dgram.createSocket('udp4');
udpSock.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
  if (msg[0] === 0xfe && msg[1] === FRAMEWORK_REGISTER_UDP) {
    // RegisterUDP datagram → confirm over TCP: [u16 6][fe 03 <i32 0>]
    const reply = Buffer.alloc(8);
    reply.writeUInt16BE(6, 0);
    reply[2] = 0xfe;
    reply[3] = 0x03;
    reply.writeInt32BE(0, 4);
    tcpConns[0]?.write(reply);
  } else {
    // game datagram / keepalive → echo back over UDP
    udpSock.send(msg, rinfo.port, rinfo.address);
  }
});
udpSock.bind(SERVER_PORT, HOST);

// ---------------------------------------------------------------- proxy spawn
const proxy = spawn('bun', ['index.ts'], {
  cwd: PROXY_DIR,
  env: { ...process.env, PROXY_PORT: String(PROXY_PORT), LOCAL_DEV: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let proxyLog = '';
proxy.stdout.on('data', (d) => { proxyLog += d.toString(); });
proxy.stderr.on('data', (d) => { proxyLog += d.toString(); });

let up = false;
for (let i = 0; i < 50 && !up; i++) {
  await sleep(100);
  try {
    const res = await fetch(`http://${HOST}:${PROXY_PORT}/healthz`);
    up = res.ok;
  } catch { /* not yet */ }
}
check('proxy /healthz responds', up, up ? '' : proxyLog.slice(0, 400));

// ---------------------------------------------------------------- WS client
const control: Array<Record<string, unknown>> = [];
const tcpPayloads: Uint8Array[] = [];
const udpPayloads: Uint8Array[] = [];
const decoder = new TcpFrameDecoder();

const ws = new WebSocket(`ws://${HOST}:${PROXY_PORT}/?XTransformPort=${PROXY_PORT}`);
ws.binaryType = 'arraybuffer';
ws.addEventListener('message', (ev: MessageEvent) => {
  if (typeof ev.data === 'string') {
    control.push(JSON.parse(ev.data) as Record<string, unknown>);
    return;
  }
  const b = new Uint8Array(ev.data as ArrayBuffer);
  if (b[0] === 0x01) tcpPayloads.push(b.subarray(1));
  else if (b[0] === 0x02) udpPayloads.push(b.subarray(1));
});
ws.addEventListener('open', () => {
  ws.send(JSON.stringify({
    type: 'connect',
    target: { host: HOST, port: SERVER_PORT, protocol: 'tcp' },
    options: { timeoutMs: 3000, udp: true },
  }));
});

// wait for "connected"
let connected = false;
for (let i = 0; i < 50 && !connected; i++) {
  await sleep(50);
  connected = control.some((m) => m['type'] === 'connected');
}
check('connect acknowledged ("connected")', connected);

// ---------------------------------------------------------------- unit checks
const reg = buildRegisterUdpDatagram(0x11223344);
check('buildRegisterUdpDatagram bytes', reg.length === 6 &&
  reg[0] === 0xfe && reg[1] === 0x03 &&
  reg[2] === 0x11 && reg[3] === 0x22 && reg[4] === 0x33 && reg[5] === 0x44);

const dec2 = new TcpFrameDecoder();
const f1 = dec2.push(new Uint8Array([0x00, 0x06]));
const f2 = dec2.push(new Uint8Array([0xfe, 0x04, 0x11, 0x22, 0x33, 0x44]));
const fw = (f1[0] ?? f2[0]);
check('TcpFrameDecoder split RegisterTCP cid', fw !== undefined && fw.kind === 'framework' &&
  fw.fwid === FRAMEWORK_REGISTER_TCP && fw.id === 0x11223344,
  fw ? JSON.stringify(fw) : 'no frame');

// ---------------------------------------------------------------- registration
// (client-side arc registration loop shape, like net-client.ts W22-N1)
let connectionId = -1;
let udpRegistered = false;
const regLoop = setInterval(() => {
  if (udpRegistered || connectionId < 0) return;
  const out = new Uint8Array(7);
  out[0] = 0x02;
  out.set(buildRegisterUdpDatagram(connectionId), 1);
  ws.send(out);
}, 100);

for (let i = 0; i < 100; i++) {
  for (const chunk of tcpPayloads.splice(0)) {
    for (const frame of decoder.push(chunk)) {
      if (frame.kind === 'framework') {
        if (frame.fwid === FRAMEWORK_REGISTER_TCP && connectionId < 0) connectionId = frame.id;
        if (frame.fwid === FRAMEWORK_REGISTER_UDP) udpRegistered = true;
      }
    }
  }
  if (udpRegistered) break;
  await sleep(30);
}
clearInterval(regLoop);
check('RegisterTCP received through relay (cid 0x11223344)', connectionId === 0x11223344,
  `cid=0x${(connectionId >>> 0).toString(16)}`);
check('RegisterUDP confirmed over TCP through relay', udpRegistered);

// ---------------------------------------------------------------- TCP echo
function concat(chunks: Uint8Array[]): Uint8Array {
  const len = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const tcpProbe = new TextEncoder().encode('PINGTCP-via-pure-relay');
const tcpMsg = new Uint8Array(1 + tcpProbe.length);
tcpMsg[0] = 0x01;
tcpMsg.set(tcpProbe, 1);
ws.send(tcpMsg);

let echoed = false;
for (let i = 0; i < 50 && !echoed; i++) {
  await sleep(50);
  const stream = concat(tcpPayloads);
  echoed = stream.length >= tcpProbe.length &&
    new TextDecoder().decode(stream.subarray(stream.length - tcpProbe.length)) === new TextDecoder().decode(tcpProbe);
}
check('TCP stream echo (tag 0x01 round-trip, byte-exact)', echoed,
  `tail=${new TextDecoder().decode(concat(tcpPayloads).subarray(-24))}`);

// ---------------------------------------------------------------- UDP echo
const udpProbe = new TextEncoder().encode('PINGUDP-via-relay');
const udpMsg = new Uint8Array(1 + udpProbe.length);
udpMsg[0] = 0x02;
udpMsg.set(udpProbe, 1);
ws.send(udpMsg);

let udpEcho = false;
for (let i = 0; i < 50 && !udpEcho; i++) {
  await sleep(50);
  udpEcho = udpPayloads.some((p) => new TextDecoder().decode(p) === new TextDecoder().decode(udpProbe));
}
check('UDP datagram echo (tag 0x02 round-trip, byte-exact)', udpEcho);

// ---------------------------------------------------------------- close
const connMsg = control.find((m) => m['type'] === 'connected');
const sessionId = (connMsg?.['sessionId'] as string | undefined) ?? '';
ws.send(JSON.stringify({ type: 'close', sessionId, reason: 'test done' }));
let closed = false;
for (let i = 0; i < 50 && !closed; i++) {
  await sleep(50);
  closed = control.some((m) => m['type'] === 'closed');
}
check('close -> "closed" notification', closed);
await sleep(300);

// ---------------------------------------------------------------- stats
const statsRes = await fetch(`http://${HOST}:${PROXY_PORT}/stats`);
const statsJson = await statsRes.json() as Record<string, unknown>;
check('/stats reachable, no middlewareErrors field', statsRes.ok && !('middlewareErrors' in statsJson),
  `connectionsTotal=${statsJson['connectionsTotal']}, bytesIn=${statsJson['bytesIn']}, bytesOut=${statsJson['bytesOut']}`);

// ---------------------------------------------------------------- teardown
ws.close();
server.close();
udpSock.close();
proxy.kill('SIGTERM');
await sleep(200);
if (failures === 0) console.log('\nALL CHECKS PASSED');
else console.log(`\n${failures} CHECK(S) FAILED\n--- proxy log tail ---\n${proxyLog.slice(-2000)}`);
process.exit(failures === 0 ? 0 : 1);
