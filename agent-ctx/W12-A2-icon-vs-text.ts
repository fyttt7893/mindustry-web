/* W12-A2: settings-menu button rows — icon ink vs text ink vertical extents. */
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
const file = process.argv[2];
const yA = Number(process.argv[3]), yB = Number(process.argv[4]);
const iconX0 = Number(process.argv[5]), iconX1 = Number(process.argv[6]);
const textX0 = Number(process.argv[7]), textX1 = Number(process.argv[8]);
const { w, h, px, bpp } = decode(file);
const extent = (x0: number, x1: number): [number, number] => {
  let mn = 1e9, mx = -1;
  for (let y = yA; y <= yB; y++) {
    for (let x = x0; x < Math.min(x1, w); x++) {
      const i = (y * w + x) * bpp;
      if (px[i] + px[i + 1] + px[i + 2] > 240) { if (y < mn) mn = y; if (y > mx) mx = y; }
    }
  }
  return [mn, mx];
};
const [i0, i1] = extent(iconX0, iconX1);
const [t0, t1] = extent(textX0, textX1);
console.log(`rows ${yA}-${yB}: icon ink y=[${i0},${i1}] center=${(i0 + i1) / 2} h=${i1 - i0 + 1}; text ink y=[${t0},${t1}] center=${(t0 + t1) / 2} h=${t1 - t0 + 1}; Δcenter=${((i0 + i1) / 2) - ((t0 + t1) / 2)}`);
