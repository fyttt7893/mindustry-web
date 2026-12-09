/* W12-A2: vertical strip color runs at given x positions. */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(file);
  let pos = 8;
  let w = 0, h = 0, colorType = 0;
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
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff; break;
        }
      }
      out[x] = v;
    }
  }
  return { w, h, px };
}

const file = process.argv[2];
const xs = process.argv.slice(3).map(Number);
const { w, h, px } = decodePng(file);
const bpp = px.length / (w * h);
for (const x of xs) {
  console.log(`=== x=${x} ===`);
  let last = '', runStart = 0;
  for (let y = 0; y <= h; y++) {
    let cur = '';
    if (y < h) {
      const i = (y * w + x) * bpp;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      cur = `${r >> 4}${g >> 4}${b >> 4}`;
    }
    if (cur !== last) {
      if (y - runStart >= 4 && last !== '00' && y > 40) console.log(`  y ${runStart}-${y - 1} (h=${y - runStart}) #${last}`);
      last = cur; runStart = y;
    }
  }
}
