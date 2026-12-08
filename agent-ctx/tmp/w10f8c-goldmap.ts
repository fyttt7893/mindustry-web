import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
function decodePng(file: string): { w: number; h: number; data: Uint8Array } {
  const buf = readFileSync(file);
  let pos = 8, w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); pos += 4;
    const type = buf.toString('ascii', pos, pos + 4); pos += 4;
    const data = buf.subarray(pos, pos + len); pos += len + 4;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(stride * h);
  let prev = new Uint8Array(stride); let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++]; const line = raw.subarray(p, p + stride); p += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v = (v + a) & 0xff; else if (filter === 2) v = (v + b) & 0xff; else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff; else if (filter === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = (v + ((pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c))) & 0xff; }
      cur[x] = v;
    }
    prev = cur;
  }
  return { w, h, data: out };
}
const f = process.argv[2];
const img = decodePng(f);
// "strong gold" = close to pure team gold ffd37f (tolerance 60/channel — catches
// tinted/blended dome-over-terrain too) — print bbox + coarse map of density
let minx = 1e9, miny = 1e9, maxx = -1, maxy = -1, n = 0;
const cols = 100, rows = 46;
const grid: number[][] = [];
for (let y = 0; y < rows; y++) grid.push(new Array(cols).fill(0));
for (let y = 0; y < img.h; y++) {
  for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    // gold-dominant: r high, g mid-high, b low, r>b strongly, g>b
    if (r > 165 && g > 120 && b < 140 && r - b > 80 && g - b > 40) {
      n++;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      const gc = Math.min(cols - 1, Math.floor(x / img.w * cols)), gr = Math.min(rows - 1, Math.floor(y / img.h * rows));
      grid[gr][gc]++;
    }
  }
}
console.log(`${f}: strong-gold n=${n} bbox x ${minx}-${maxx} y ${miny}-${maxy}`);
const chars = ' .:-=+*#%@';
for (const row of grid) console.log(row.map(v => chars[Math.min(9, Math.round(v / 12))]).join(''));
