import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
function decodePng(file: string): { w: number; h: number; data: Uint8Array } {
  const buf = readFileSync(file);
  let pos = 8, w = 0, h = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); pos += 4;
    const type = buf.toString('ascii', pos, pos + 4); pos += 4;
    const data = buf.subarray(pos, pos + len); pos += len + 4;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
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
console.log(f, img.w + 'x' + img.h);
const pts: [number, number][] = [[640, 100], [640, 300], [640, 450], [640, 520], [320, 500], [1000, 500], [200, 480], [1100, 480], [640, 560], [100, 560]];
for (const [x, y] of pts) {
  const i = (y * img.w + x) * 4;
  console.log(`  (${x},${y}): rgba(${img.data[i]},${img.data[i+1]},${img.data[i+2]},${img.data[i+3]})`);
}
// row variance profile: avg channel diff per 20px band
for (let y = 0; y < img.h; y += 40) {
  let dr = 0, n = 0, uniq = new Set<number>();
  for (let x = 0; x < img.w; x += 4) {
    const i = (y * img.w + x) * 4;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    dr += Math.abs(r - g) + Math.abs(g - b); n++;
    uniq.add((r << 16) | (g << 8) | b);
  }
  console.log(`  y=${y}: avgChDiff=${(dr / n / 2).toFixed(0)} uniqColors=${uniq.size}`);
}
