/**
 * W22-N4 verification helper — a fake Mindustry v146 server that answers the
 * vanilla UDP DiscoverHost probe ({-2,1}) with a NetworkIO.writeServerData
 * datagram (version=146, vertype=official). Used to verify the proxy
 * `serverping` control message and the client-side forceJoin probe without
 * a real server:
 *
 *   bun agent-ctx/tmp-w22n4/fake-v146-server.ts &
 *   bun agent-ctx/tmp-w22n4/probe-smoke.ts
 */
import dgram from 'node:dgram';

function wstr(s: string): Buffer {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([Buffer.from([b.length]), b]);
}
function i32(v: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32BE(v);
  return b;
}

// NetworkIO.writeServerData L188-210 (version = 146):
//   name, map, players, wave, version, vertype, mode, limit, description,
//   modeName, port(u16; 0 → Vars.port)
const reply = Buffer.concat([
  wstr('Fake v146'), wstr('serpulo'), i32(3), i32(9), i32(146), wstr('official'),
  Buffer.from([0]), i32(8), wstr(''), wstr(''),
  (() => { const b = Buffer.alloc(2); b.writeUInt16BE(0); return b; })(),
]);

const sock = dgram.createSocket('udp4');
sock.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
  // arc FrameworkMessage.DiscoverHost = {-2, 1}
  if (msg.length >= 2 && msg[0] === 0xfe && msg[1] === 0x01) {
    sock.send(reply, rinfo.port, rinfo.address);
  }
});
sock.bind(6599, '127.0.0.1', () => {
  console.log('fake v146 Mindustry server (UDP discovery) on 127.0.0.1:6599');
});
