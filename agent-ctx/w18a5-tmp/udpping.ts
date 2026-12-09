/**
 * W18-A5 — vanilla UDP server info ping (ArcNetProvider.pingHostImpl):
 * send {0xFE, 0x01} to host:port, decode NetworkIO.readServerData reply.
 * Reports name/map/players/wave/version/vertype/limit — used to pick a
 * v159-compatible, low-population server for the join test.
 */
import dgram from 'node:dgram';

function readStr(buf: Uint8Array, p: { i: number }): string {
  const len = buf[p.i++];
  const s = new TextDecoder('latin1').decode(buf.subarray(p.i, p.i + len));
  p.i += len;
  return s;
}

function ping(host: string, port: number, timeoutMs = 3000): Promise<string> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const done = (msg: string): void => {
      clearTimeout(timer);
      try { sock.close(); } catch { /* dead */ }
      resolve(msg);
    };
    const timer = setTimeout(() => done('no-reply'), timeoutMs);
    sock.on('message', (msg: Buffer) => {
      const buf = new Uint8Array(msg);
      const p = { i: 0 };
      try {
        const name = readStr(buf, p);
        const map = readStr(buf, p);
        const players = (buf[p.i] << 24 | buf[p.i + 1] << 16 | buf[p.i + 2] << 8 | buf[p.i + 3]) | 0; p.i += 4;
        const wave = (buf[p.i] << 24 | buf[p.i + 1] << 16 | buf[p.i + 2] << 8 | buf[p.i + 3]) | 0; p.i += 4;
        const version = (buf[p.i] << 24 | buf[p.i + 1] << 16 | buf[p.i + 2] << 8 | buf[p.i + 3]) | 0; p.i += 4;
        const vertype = readStr(buf, p);
        const mode = buf[p.i++];
        const limit = (buf[p.i] << 24 | buf[p.i + 1] << 16 | buf[p.i + 2] << 8 | buf[p.i + 3]) | 0; p.i += 4;
        const desc = readStr(buf, p);
        const modeName = readStr(buf, p);
        done(`v${version} [${vertype}] "${name}" map=${map} players=${players} wave=${wave} mode=${mode} limit=${limit}${desc ? ` desc="${desc.slice(0, 40)}"` : ''}${modeName ? ` modeName=${modeName}` : ''}`);
      } catch (e) {
        done(`bad-reply (${String(e)})`);
      }
    });
    sock.on('error', (err: Error) => done(`error ${err.message}`));
    sock.send(Buffer.from([0xfe, 0x01]), port, host);
  });
}

const list = JSON.parse(await Bun.file(process.argv[2] ?? 'servers_v8.json').text()) as Array<{ name: string; addresses?: string[]; address?: string | string[] }>;
const wantV = process.argv[3] ?? '';
let n = 0;
for (const g of list) {
  const addrs: string[] = g.addresses ?? (Array.isArray(g.address) ? g.address : [String(g.address)]);
  for (const addr of addrs) {
    const parts = addr.split(':');
    const host = parts.length === 2 ? parts[0] : addr;
    const port = parts.length === 2 ? parseInt(parts[1], 10) : 6567;
    if (!Number.isFinite(port)) continue;
    n++;
    const r = await ping(host, port);
    if (!wantV || r.startsWith(`v${wantV} `) || r.includes(` ${wantV}`)) {
      console.log(`${r}  @ ${host}:${port} [${g.name}]`);
    }
    if (n >= 60) process.exit(0);
  }
}
