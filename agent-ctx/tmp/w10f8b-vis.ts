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
      if (filter === 1) v = (v + a) & 0xff; else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = (v + ((pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c))) & 0xff; }
      cur[x] = v;
    }
    prev = cur;
  }
  return { w, h, data: out };
}
const [fa, fb] = [process.argv[2], process.argv[3]];
const a = decodePng(fa), b = decodePng(fb);
// coarse diff map: 64 cols
const cols = 80, rows = 36;
const cw = a.w / cols, ch = a.h / rows;
let out = '';
for (let r = 0; r < rows; r++) {
  let line = '';
  for (let c = 0; c < cols; c++) {
    let n = 0, tot = 0;
    for (let y = Math.floor(r * ch); y < Math.floor((r + 1) * ch) && y < a.h; y += 2) {
      for (let x = Math.floor(c * cw); x < Math.floor((c + 1) * cw) && x < a.w; x += 2) {
        const i = (y * a.w + x) * 4;
        const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i+1] - b.data[i+1]) + Math.abs(a.data[i+2] - b.data[i+2]);
        tot++; if (d > 12) n++;
      }
    }
    const frac = n / Math.max(tot, 1);
    line += frac > 0.5 ? '#' : frac > 0.2 ? '+' : frac > 0.02 ? '.' : ' ';
  }
  out += line + '\n';
}
console.log(`diff ${fa} vs ${fb} (${a.w}x${a.h}, grid ${cols}x${rows}):`);
console.log(out);
