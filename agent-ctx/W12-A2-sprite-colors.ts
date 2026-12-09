import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';
const buf = readFileSync('/home/z/my-project/public/assets/sprites/sprites4.png');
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
const [name, sx, sy, sw, sh] = process.argv.slice(2);
const x0 = Number(sx), y0 = Number(sy), rw = Number(sw), rh = Number(sh);
const seen = new Map<string, number>();
for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
  const i = ((y0 + y) * w + x0 + x) * bpp;
  const key = `${px[i]},${px[i + 1]},${px[i + 2]}${bpp === 4 ? ',' + px[i + 3] : ''}`;
  seen.set(key, (seen.get(key) ?? 0) + 1);
}
console.log(`${name} colors:`);
for (const [k, v] of [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${k} x${v}`);
