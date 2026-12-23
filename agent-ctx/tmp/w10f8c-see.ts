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
const cols = +(process.argv[3] ?? 118);
const img = decodePng(f);
const rows = Math.max(8, Math.round(cols * img.h / img.w / 2.1)); // terminal chars ~2.1:1
const out: string[] = [];
for (let gy = 0; gy < rows; gy++) {
  let line = '';
  for (let gx = 0; gx < cols; gx++) {
    const x0 = Math.floor(gx * img.w / cols), x1 = Math.floor((gx + 1) * img.w / cols);
    const y0 = Math.floor(gy * img.h / rows), y1 = Math.floor((gy + 1) * img.h / rows);
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < Math.max(y0 + 1, y1); y++) for (let x = x0; x < Math.max(x0 + 1, x1); x++) {
      const i = (y * img.w + x) * 4;
      r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    const lum = (r + g + b) / 3;
    let ch: string;
    if (r > 170 && g > 130 && b < 130 && r - b > 80) ch = 'G'; // gold
    else if (g > r + 20 && g > b + 20 && g > 90) ch = 'g'; // green
    else if (b > r + 20 && b > g + 10) ch = 'b'; // blue
    else if (r > g + 25 && r > b + 25) ch = 'r'; // red
    else if (Math.abs(r - g) < 28 && Math.abs(g - b) < 28) ch = lum > 200 ? '@' : lum > 150 ? '#' : lum > 100 ? '+' : lum > 60 ? '.' : lum > 30 ? ':' : ' ';
    else ch = '?';
    line += ch;
  }
  out.push(line);
}
console.log(`${f} ${img.w}x${img.h} → ${cols}x${rows}`);
console.log(out.join('\n'));
