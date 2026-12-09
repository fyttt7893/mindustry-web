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
const { w, px, bpp } = decode(file);
const at = (x: number, y: number) => { const i = (y * w + x) * bpp; return [px[i], px[i + 1], px[i + 2]] as const; };
// icon: gray ink (#454545±10 or #3f3f3f±10), x 130-180
let iMn = 1e9, iMx = -1;
for (let y = yA; y <= yB; y++) for (let x = 130; x < 180; x++) {
  const [r, g, b] = at(x, y);
  const gray = Math.abs(r - g) < 12 && Math.abs(g - b) < 12;
  if (gray && (Math.abs(r - 0x45) <= 12 || Math.abs(r - 0x3f) <= 12) && r > 30) { if (y < iMn) iMn = y; if (y > iMx) iMx = y; }
}
// text: bright ink, x 180-400
let tMn = 1e9, tMx = -1;
for (let y = yA; y <= yB; y++) for (let x = 180; x < 400; x++) {
  const [r, g, b] = at(x, y);
  if (r + g + b > 380) { if (y < tMn) tMn = y; if (y > tMx) tMx = y; }
}
console.log(`${file} rows ${yA}-${yB}: icon y=[${iMn},${iMx}] c=${(iMn + iMx) / 2} h=${iMx - iMn + 1}; text y=[${tMn},${tMx}] c=${(tMn + tMx) / 2} h=${tMx - tMn + 1}`);
