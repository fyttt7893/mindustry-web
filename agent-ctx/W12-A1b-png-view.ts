/* W12-A1b: ASCII visualizer for PNG screenshots (pure TS PNG decode, no deps).
 * Usage: bun agent-ctx/W12-A1b-png-view.ts <file> [x0 y0 x1 y1] [--scale k]
 * Prints luminance-quantized ASCII map of the region (or whole image at 1/8 scale).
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
const { w, h, px, bpp } = decode(file);
console.log(`${file}: ${w}x${h} bpp=${bpp}`);
const args = process.argv.slice(3).map(Number);
let x0 = 0, y0 = 0, x1 = w, y1 = h, step = 8;
if (args.length >= 4) { x0 = args[0]; y0 = args[1]; x1 = args[2]; y1 = args[3]; step = 1; }
const lum = (x: number, y: number) => {
  const i = (y * w + x) * bpp;
  const r = px[i], g = px[i + 1], b = px[i + 2];
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const chars = ' .:-=+*#%@';
for (let y = y0; y < y1; y += step) {
  let line = '';
  for (let x = x0; x < x1; x += step) {
    let v = 0, n = 0;
    for (let dy = 0; dy < step && y + dy < y1; dy++) {
      for (let dx = 0; dx < step && x + dx < x1; dx++) { v += lum(x + dx, y + dy); n++; }
    }
    v /= n;
    line += chars[Math.min(9, Math.floor((255 - v) / 25.6))];
  }
  console.log(line);
}
