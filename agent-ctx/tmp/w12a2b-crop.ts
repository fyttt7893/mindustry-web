/* crop a PNG region: bun run crop.ts <file> <x> <y> <w> <h> <out> */
import { readFileSync, writeFileSync } from 'fs';
import { inflateSync, deflateSync } from 'node:zlib';

function decode(file: string) {
  const buf = readFileSync(file);
  let pos = 8, w = 0, h = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const px = new Uint8Array(h * stride);
  let rp = 0;
  const zero = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    const row = raw.subarray(rp, rp + stride); rp += stride;
    const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : zero;
    const out = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      switch (filter) {
        case 0: break;
        case 1: v = (v + a) & 0xff; break;
        case 2: v = (v + b) & 0xff; break;
        case 3: v = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff; break; }
      }
      out[x] = v;
    }
  }
  return { w, h, px, bpp };
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function encode(file: string, X: number, Y: number, W: number, H: number, outPath: string) {
  const { w, h, px, bpp } = decode(file);
  void h;
  const stride = w * bpp;
  const rows: Buffer[] = [];
  for (let y = Y; y < Y + H; y++) {
    const line = Buffer.alloc(1 + W * bpp);
    line[0] = 0;
    px.subarray(y * stride + X * bpp, y * stride + (X + W) * bpp).forEach((v, i) => { line[1 + i] = v; });
    rows.push(line);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = bpp === 4 ? 6 : 2;
  const out: Buffer[] = [];
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const t = Buffer.from(type);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    out.push(len, t, data, crc);
  };
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  chunk('IHDR', ihdr);
  chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 }));
  chunk('IEND', Buffer.alloc(0));
  writeFileSync(outPath, Buffer.concat([sig, ...out]));
  console.log('crop saved', W, 'x', H, '->', outPath);
}

const [file, x, y, w2, h2, outPath] = process.argv.slice(2);
encode(file, +x, +y, +w2, +h2, outPath);
