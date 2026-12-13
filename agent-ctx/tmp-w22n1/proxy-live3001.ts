/**
 * W22-N1 live check against the ALREADY RUNNING proxy on :3001 (started by
 * the sandbox supervisor) — same fake-server handshake as proxy-smoke.ts,
 * but no proxy spawn. Run: cd /home/z/my-project && bun agent-ctx/tmp-w22n1/proxy-live3001.ts
 */
import net from 'node:net';
import dgram from 'node:dgram';
import {
  TcpFrameDecoder,
  buildRegisterUdpDatagram,
  FRAMEWORK_REGISTER_TCP,
  FRAMEWORK_REGISTER_UDP,
} from '@/game/mindustry/net/packet-io';

const HOST = '127.0.0.1';
const SERVER_PORT = 3978;
const PROXY_PORT = 3001;

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const tcpConns: net.Socket[] = [];
const server = net.createServer((sock) => {
  sock.setNoDelay(true);
  const regTcp = Buffer.alloc(8);
  regTcp.writeUInt16BE(6, 0);
  regTcp[2] = 0xfe; regTcp[3] = 0x04;
  regTcp.writeInt32BE(0x11223344, 4);
  sock.write(regTcp);
  sock.on('data', (buf) => sock.write(buf));
  tcpConns.push(sock);
});
await new Promise<void>((r) => server.listen(SERVER_PORT, HOST, r));

const udpSock = dgram.createSocket('udp4');
udpSock.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
  if (msg[0] === 0xfe && msg[1] === FRAMEWORK_REGISTER_UDP) {
    const reply = Buffer.alloc(8);
    reply.writeUInt16BE(6, 0);
    reply[2] = 0xfe; reply[3] = 0x03;
    reply.writeInt32BE(0, 4);
    tcpConns[0]?.write(reply);
  } else {
    udpSock.send(msg, rinfo.port, rinfo.address);
  }
});
udpSock.bind(SERVER_PORT, HOST);

const control: Array<Record<string, unknown>> = [];
const tcpPayloads: Uint8Array[] = [];
const udpPayloads: Uint8Array[] = [];
const decoder = new TcpFrameDecoder();

const ws = new WebSocket(`ws://${HOST}:${PROXY_PORT}/?XTransformPort=${PROXY_PORT}`);
ws.binaryType = 'arraybuffer';
ws.addEventListener('message', (ev: MessageEvent) => {
  if (typeof ev.data === 'string') { control.push(JSON.parse(ev.data) as Record<string, unknown>); return; }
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

let connected = false;
for (let i = 0; i < 50 && !connected; i++) {
  await sleep(50);
  connected = control.some((m) => m['type'] === 'connected');
}
check('live :3001 connect acknowledged (options.udp)', connected,
  connected ? '' : JSON.stringify(control));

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
check('live :3001 RegisterTCP relayed (cid)', connectionId === 0x11223344, `cid=0x${(connectionId >>> 0).toString(16)}`);
check('live :3001 RegisterUDP confirmed over TCP', udpRegistered);

const udpProbe = new TextEncoder().encode('LIVEUDP');
const udpMsg = new Uint8Array(1 + udpProbe.length);
udpMsg[0] = 0x02;
udpMsg.set(udpProbe, 1);
ws.send(udpMsg);
let udpEcho = false;
for (let i = 0; i < 50 && !udpEcho; i++) {
  await sleep(50);
  udpEcho = udpPayloads.some((p) => new TextDecoder().decode(p) === 'LIVEUDP');
}
check('live :3001 UDP datagram round-trip', udpEcho);

const connMsg = control.find((m) => m['type'] === 'connected');
const sessionId = (connMsg?.['sessionId'] as string | undefined) ?? '';
ws.send(JSON.stringify({ type: 'close', sessionId, reason: 'live test done' }));
let closed = false;
for (let i = 0; i < 50 && !closed; i++) {
  await sleep(50);
  closed = control.some((m) => m['type'] === 'closed');
}
check('live :3001 close notification', closed);

ws.close();
server.close();
udpSock.close();
console.log(failures === 0 ? '\nLIVE-3001 ALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
