/**
 * W24-3 bridge UDP ping probe — end-to-end test of the bridge extension
 * (connect {protocol:"udp"} + tag-0x02 datagram relay) against the live local
 * v160.8 server, without a browser. Mirrors the client flow that
 * src/game/mindustry/net/server-info.ts will run in the browser:
 *
 *   WS ws://localhost:3030/?XTransformPort=3030
 *   -> {"type":"connect","target":{"host":"localhost","port":6567,"protocol":"udp"}}
 *   <- {"type":"connected",...}
 *   -> binary [0x02][0xfe 0x01]  (ArcNetProvider.pingHostImpl L285 datagram)
 *   <- binary [0x02][NetworkIO.writeServerData bytes]
 *
 * Usage: bun run agent-ctx/W24-3-bridge-udp-probe.ts [host] [port]
 */
const host = process.argv[2] ?? 'localhost';
const port = parseInt(process.argv[3] ?? '6567', 10);

const ws = new WebSocket(`ws://localhost:3030/?XTransformPort=3030`);
const started = Date.now();
let sentAt = 0;
const timeout = setTimeout(() => {
  console.error(`timeout after ${Date.now() - started}ms`);
  process.exit(1);
}, 6000);

ws.binaryType = 'arraybuffer';
ws.onopen = () => {
  ws.send(JSON.stringify({ type: 'connect', target: { host, port, protocol: 'udp' } }));
};
ws.onmessage = (ev: MessageEvent) => {
  if (typeof ev.data === 'string') {
    const msg = JSON.parse(ev.data) as { type?: string };
    if (msg.type === 'connected') {
      sentAt = Date.now();
      // tag 0x02 (UDP channel) + the Mindustry discovery probe fe 01
      ws.send(new Uint8Array([0x02, 0xfe, 0x01]));
    } else if (msg.type === 'error') {
      console.error('bridge error:', msg);
      process.exit(1);
    }
    return;
  }
  const data = new Uint8Array(ev.data as ArrayBuffer);
  if (data[0] !== 0x02) return; // only UDP channel frames
  const msg = data.subarray(1);
  const pingMs = Date.now() - sentAt;
  clearTimeout(timeout);
  // NetworkIO.readServerData (L212-231)
  const dv = new DataView(msg.buffer, msg.byteOffset, msg.byteLength);
  const dec = new TextDecoder();
  let p = 0;
  const readString = (): string => {
    const len = msg[p++];
    const s = dec.decode(msg.subarray(p, p + len));
    p += len;
    return s;
  };
  const parsed = {
    name: readString(),
    map: readString(),
    players: dv.getInt32(p), p2: (p += 4),
    wave: dv.getInt32(p), p3: (p += 4),
    version: dv.getInt32(p), p4: (p += 4),
    vertype: readString(),
    mode: msg[p++],
    playerLimit: dv.getInt32(p), p5: (p += 4),
    description: readString(),
    modeName: readString(),
    port: dv.getInt16(p),
  };
  const { p2, p3, p4, p5, ...out } = parsed;
  console.log(JSON.stringify({ ok: true, pingMs, len: msg.length, ...out }, null, 2));
  ws.close();
  process.exit(0);
};
ws.onerror = () => {
  console.error('ws error');
  process.exit(1);
};
