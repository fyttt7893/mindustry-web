/**
 * W24-3 UDP probe — validates the Mindustry server-info ping wire format
 * against the live local v160.8 server (:6567) BEFORE wiring the browser path.
 *
 * Java authority:
 *  - ArcNetProvider.pingHostImpl (core/src/mindustry/net/ArcNetProvider.java
 *    L281-296): send UDP datagram bytes {-2, 1} (= 0xfe 0x01, arc
 *    FrameworkMessage.DiscoverHost) to address:port, soTimeout 2000, then
 *    NetworkIO.readServerData(ping, addr, ByteBuffer.wrap(datagram)).
 *  - NetworkIO.readServerData (L212-231) field order:
 *    string name, string map, i32 players, i32 wave, i32 version, string
 *    vertype, u8 modeOrdinal, i32 playerLimit, string description, string
 *    modeName, i16 port — strings are [u8 len][utf8 bytes].
 *
 * Usage: bun run agent-ctx/W24-3-udp-probe.ts [host] [port]
 */
import dgram from 'node:dgram';

const host = process.argv[2] ?? 'localhost';
const port = parseInt(process.argv[3] ?? '6567', 10);

const socket = dgram.createSocket('udp4');
socket.on('message', (msg: Buffer, rinfo: { address: string; port: number }) => {
  const elapsed = Date.now() - started;
  const dv = new DataView(msg.buffer, msg.byteOffset, msg.byteLength);
  let p = 0;
  const dec = new TextDecoder();
  const readString = (): string => {
    const len = msg[p++];
    const s = dec.decode(msg.subarray(p, p + len));
    p += len;
    return s;
  };
  const name = readString();
  const map = readString();
  const players = dv.getInt32(p); p += 4;
  const wave = dv.getInt32(p); p += 4;
  const version = dv.getInt32(p); p += 4;
  const vertype = readString();
  const mode = msg[p++];
  const playerLimit = dv.getInt32(p); p += 4;
  const description = readString();
  const modeName = readString();
  const hostPort = dv.getInt16(p); p += 2;

  console.log(JSON.stringify({
    ok: true,
    from: `${rinfo.address}:${rinfo.port}`,
    len: msg.length,
    pingMs: elapsed,
    hex: [...msg].map((b) => b.toString(16).padStart(2, '0')).join(' '),
    parsed: {
      name, map, players, wave, version, vertype, mode, playerLimit,
      description, modeName, port: hostPort !== 0 ? hostPort : 6567,
    },
  }, null, 2));
  socket.close();
  process.exit(0);
});
socket.on('error', (err: Error) => {
  console.error('udp error:', err.message);
  process.exit(1);
});

const started = Date.now();
socket.send(Buffer.from([0xfe, 0x01]), port, host, (err) => {
  if (err) {
    console.error('send error:', err.message);
    process.exit(1);
  }
});
setTimeout(() => {
  console.error(`timeout after ${Date.now() - started}ms (Java soTimeout=2000)`);
  socket.close();
  process.exit(1);
}, 2000);
