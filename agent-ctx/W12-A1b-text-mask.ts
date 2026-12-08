/* W12-A1b: bright-text mask viewer + ink metrics. Finds near-white pixels
 * (text) and prints an ASCII mask; also prints per-row ink-run statistics.
 * Usage: bun agent-ctx/W12-A1b-text-mask.ts <file> <x0> <y0> <x1> <y1> [thresh]
 */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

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
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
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

const file = process.argv[2];
const x0 = Number(process.argv[3]), y0 = Number(process.argv[4]);
const x1 = Number(process.argv[5]), y1 = Number(process.argv[6]);
const thresh = process.argv.length > 7 ? Number(process.argv[7]) : 170;
const { w, h, px, bpp } = decode(file);
const bright = (x: number, y: number) => {
  const i = (y * w + x) * bpp;
  return px[i] > thresh && px[i + 1] > thresh && px[i + 2] > thresh;
};
let runs: number[] = [];
for (let y = y0; y < y1 && y < h; y++) {
  let line = '';
  let run = 0;
  for (let x = x0; x < x1 && x < w; x++) {
    const b = bright(x, y);
    line += b ? '#' : ' ';
    if (b) run++;
    else { if (run > 0) runs.push(run); run = 0; }
  }
  if (run > 0) runs.push(run);
  if (/#+/.test(line)) console.log(String(y).padStart(4), line.replace(/ +$/, ''));
}
runs = runs.filter((r) => r > 0 && r < 40);
if (runs.length) {
  const sum = runs.reduce((a, b) => a + b, 0);
  const sorted = [...runs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const mean = (sum / runs.length).toFixed(2);
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  const total = sum;
  console.log(`\nink runs: n=${runs.length} mean=${mean} median=${median} p90=${p90} max=${sorted[sorted.length - 1]} total_ink_px=${total}`);
}
