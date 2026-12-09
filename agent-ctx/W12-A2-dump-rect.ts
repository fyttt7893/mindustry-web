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
const X = Number(process.argv[3]), Y = Number(process.argv[4]), W = Number(process.argv[5]), H = Number(process.argv[6]);
const { w, h, px, bpp } = decode(file);
const label = (r: number, g: number, b: number): string => {
  const s = r + g + b;
  if (r > 200 && g > 200 && b > 200) return '#';               // white ink
  if (s > 500) return '+';                                      // light
  if (Math.abs(r - 0x45) < 8 && Math.abs(g - 0x45) < 8 && Math.abs(b - 0x45) < 8) return 'T'; // #454545
  if (Math.abs(r - 0x1a) < 5 && Math.abs(g - 0x1a) < 5 && Math.abs(b - 0x1a) < 5) return '.'; // panel
  if (s < 40) return ' ';                                       // black
  if (Math.abs(r - 0x3f) < 10) return 's';                      // shadow
  if (r > 140 && g > 120 && b < 140) return 'o';                // orange-ish
  if (b > r + 10) return 'b';                                   // blue-ish
  return '?';
};
for (let y = Y; y < Y + H; y++) {
  let line = '';
  for (let x = X; x < X + W; x++) {
    const i = (y * w + x) * bpp;
    line += label(px[i], px[i + 1], px[i + 2]);
  }
  console.log(`${y} ${line}`);
}
