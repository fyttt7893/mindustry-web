/**
 * W18-A5 server probe — replays the browser join chain at transport level:
 * WS -> proxy(:3001, arcnet mode) -> server TCP.
 * Sends a genuine ConnectPacket (build 159) and reports how far the join got:
 *   TCP connected -> RegisterTCP -> RegisterUDP -> ConnectPacket sent ->
 *   [StreamBegin(world) | kick(reason) | close]
 * Used to pick a live, v159-compatible public server for the browser test.
 */
const PROXY = 'ws://localhost:3001/';

function writeUTF(out: number[], s: string): void {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 0 && c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  out.push((bytes.length >> 8) & 0xff, bytes.length & 0xff, ...bytes);
}
function wstr(out: number[], s: string | null): void {
  if (s != null) { out.push(1); writeUTF(out, s); } else out.push(0);
}
// CRC32 (IEEE) for the uuid CRC long
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function lz4Literals(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  const len = data.length;
  if (len < 15) out.push(len << 4);
  else {
    out.push(0xf0);
    let extra = len - 15;
    while (extra >= 255) { out.push(255); extra -= 255; }
    out.push(extra);
  }
  for (let i = 0; i < len; i++) out.push(data[i]);
  return new Uint8Array(out);
}
function connectPacket(): Uint8Array {
  const p: number[] = [];
  p.push(0, 0, 0, 159); // version build
  wstr(p, 'official');
  wstr(p, 'W18A5probe');
  wstr(p, 'en');
  wstr(p, 'AAAAAAAAAAA=');
  const uuid = new Uint8Array(8).fill(7);
  for (const b of uuid) p.push(b);
  const crc = crc32(uuid);
  p.push(0, 0, 0, 0, (crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
  p.push(0); // mobile
  p.push(0xff, 0xa1, 0x08, 0xff); // color
  p.push(0); // mods
  const raw = new Uint8Array(p);
  const body = raw.length >= 36 ? lz4Literals(raw) : raw;
  const serLen = 1 + 2 + 1 + body.length;
  const f = new Uint8Array(2 + serLen);
  f[0] = (serLen >> 8) & 0xff; f[1] = serLen & 0xff;
  f[2] = 3; // ConnectPacket
  f[3] = (raw.length >> 8) & 0xff; f[4] = raw.length & 0xff;
  f[5] = raw.length >= 36 ? 1 : 0;
  f.set(body, 6);
  return f;
}

interface ProbeResult {
  host: string; port: number;
  tcp: boolean; regTcp: boolean; regUdp: boolean;
  outcome: string;
  detail?: string;
}

function probe(host: string, port: number, timeoutMs = 9000): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const res: ProbeResult = { host, port, tcp: false, regTcp: false, regUdp: false, outcome: 'no-ws' };
    let ws: WebSocket;
    let buf = new Uint8Array(0);
    let streamTotal = 0, streamGot = 0, streamType = -1;
    const finish = (outcome: string, detail?: string): void => {
      res.outcome = outcome;
      res.detail = detail;
      clearTimeout(timer);
      try { ws?.close(); } catch { /* dead */ }
      resolve(res);
    };
    const timer = setTimeout(() => finish('timeout', `${Date.now() - t0}ms`), timeoutMs + 3000);
    const t0 = Date.now();
    try {
      ws = new WebSocket(PROXY);
    } catch (e) {
      finish('ws-error', String(e));
      return;
    }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'connect', target: { host, port, protocol: 'tcp' }, options: { arcnet: true, timeoutMs: 6000 } }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        const msg = JSON.parse(ev.data) as { type: string; message?: string; reason?: string };
        if (msg.type === 'connected') { res.tcp = true; }
        else if (msg.type === 'error') finish('proxy-error', msg.message);
        else if (msg.type === 'closed') finish('closed', msg.reason);
        return;
      }
      const framed = new Uint8Array(ev.data as ArrayBuffer);
      if (framed[0] !== 0x01) return;
      const chunk = framed.subarray(1);
      const merged = new Uint8Array(buf.length + chunk.length);
      merged.set(buf); merged.set(chunk, buf.length);
      buf = merged;
      for (;;) {
        if (buf.length < 2) break;
        const len = (buf[0] << 8) | buf[1];
        if (len === 0) { buf = buf.subarray(2); continue; }
        if (buf.length < 2 + len) break;
        const payload = buf.subarray(2, 2 + len);
        buf = buf.subarray(2 + len);
        if (payload[0] === 0xfe) {
          const fw = payload[1];
          if (fw === 4) { res.regTcp = true; }
          if (fw === 3 && !res.regUdp) {
            res.regUdp = true;
            const pkt = connectPacket();
            const out = new Uint8Array(pkt.length + 1);
            out[0] = 0x01; out.set(pkt, 1);
            ws.send(out);
          }
          continue;
        }
        const id = payload[0];
        const uncompr = (payload[1] << 8) | payload[2];
        const comp = payload[3];
        let data = payload.subarray(4);
        if (comp === 1) {
          try {
            // quick LZ4 block decode (matches packet-io.ts logic)
            const out = new Uint8Array(uncompr);
            let src = 0, dst = 0;
            while (src < data.length) {
              const tok = data[src++];
              let ll = tok >> 4;
              if (ll === 15) { for (;;) { const b = data[src++]; ll += b; if (b !== 255) break; } }
              out.set(data.subarray(src, src + ll), dst); src += ll; dst += ll;
              if (src >= data.length) break;
              const off = data[src] | (data[src + 1] << 8); src += 2;
              let ml = (tok & 0x0f) + 4;
              if ((tok & 0x0f) === 15) { for (;;) { const b = data[src++]; ml += b; if (b !== 255) break; } }
              let mp = dst - off;
              for (let i = 0; i < ml; i++) out[dst++] = out[mp++];
            }
            data = out;
          } catch (e) {
            finish('lz4-error', String(e));
            return;
          }
        }
        if (id === 0) {
          // StreamBegin
          const sid = (data[0] << 24 | data[1] << 16 | data[2] << 8 | data[3]) | 0;
          streamTotal = (data[4] << 24 | data[5] << 16 | data[6] << 8 | data[7]) | 0;
          streamType = data[8];
          if (streamType === 2) finish('WORLD-STREAM', `total=${streamTotal}`);
          else res.detail = `stream id=${sid} type=${streamType} total=${streamTotal}`;
        } else if (id === 1) {
          streamGot += data.length - 6;
        } else if (id === 60) {
          const reasons = ['kick','clientOutdated','serverOutdated','banned','gameover','recentKick','nameInUse','idInUse','nameEmpty','customClient','serverClose','vote','typeMismatch','whitelist','playerLimit','serverRestarting'];
          finish('KICK-reason', reasons[data[0]] ?? `ord${data[0]}`);
        } else if (id === 61) {
          const ulen = (data[2] << 8) | data[3];
          finish('KICK-string', new TextDecoder().decode(data.subarray(4, 4 + ulen)));
        } else if (id === 33) {
          finish('connectConfirm');
        } else {
          // other CallPacket — keep waiting for the world stream (up to the
          // overall probe timeout); record what the server sent first.
          if (!res.detail) res.detail = `first=id${id} len${data.length}`;
          else if (res.detail.length < 200) res.detail += `,id${id}(${data.length})`;
        }
      }
    };
    ws.onerror = () => finish('ws-error');
    ws.onclose = () => { if (res.outcome === 'no-ws' || res.outcome === 'timeout') finish('closed'); };
  });
}

// ---- main: probe all addresses from servers_v8.json (sequential, small cap) ----
const list = JSON.parse(await Bun.file(process.argv[2] ?? 'servers_v8.json').text()) as Array<{ name: string; addresses?: string[]; address?: string | string[] }>;
const limit = Number(process.argv[3] ?? '8');
let done = 0;
for (const g of list) {
  const addrs: string[] = g.addresses ?? (Array.isArray(g.address) ? g.address : [String(g.address)]);
  for (const addr of addrs) {
    if (done >= limit) break;
    const parts = addr.split(':');
    const host = parts.length === 2 ? parts[0] : addr;
    const port = parts.length === 2 ? parseInt(parts[1], 10) : 6567;
    if (!Number.isFinite(port)) continue;
    done++;
    const r = await probe(host, port);
    console.log(
      `${r.outcome.padEnd(14)} ${r.tcp ? 'tcp✓' : 'tcp✗'} ${r.regTcp ? 'regTCP✓' : 'regTCP✗'} ${r.regUdp ? 'regUDP✓' : 'regUDP✗'} ${host}:${port} [${g.name}] ${r.detail ?? ''}`,
    );
  }
  if (done >= limit) break;
}
