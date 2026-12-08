/* W12-A2: band analysis — for each ink band, ink x-extent + ink in key x windows. */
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
const { w, h, px } = decodePng(file);
const bpp = px.length / (w * h);

interface Band { y0: number; y1: number; minX: number; maxX: number; ink: number; rows: number[] }
const bands: Band[] = [];
let inRun = false;
for (let y = 0; y <= h; y++) {
  let count = 0, minX = 1e9, maxX = -1;
  if (y < h) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * bpp;
      if (px[i] + px[i + 1] + px[i + 2] > 240) { count++; if (x < minX) minX = x; if (x > maxX) maxX = x; }
    }
  }
  const active = count > 2;
  if (active && !inRun) { inRun = true; bands.push({ y0: y, y1: y, minX, maxX, ink: count, rows: [] }); }
  else if (active) { const b = bands[bands.length - 1]; b.y1 = y; b.ink += count; if (minX < b.minX) b.minX = minX; if (maxX > b.maxX) b.maxX = maxX; }
  else inRun = false;
}

for (const b of bands) {
  const hgt = b.y1 - b.y0 + 1;
  if (hgt < 3) continue;
  console.log(`band y=${b.y0}-${b.y1} h=${hgt} x=[${b.minX},${b.maxX}] ink=${b.ink}`);
}
