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
const f = process.argv[2], cx = +process.argv[3], cy = +process.argv[4];
const img = decodePng(f);
const isGoldish = (r: number, g: number, b: number) => r > 140 && g > 110 && r - b > 40 && r - b < 220 && g - b > 10;
// radial scan: first goldish run of >=3px at each angle
const hits: { a: number; r: number }[] = [];
for (let deg = 0; deg < 360; deg += 2) {
  const rad = deg * Math.PI / 180;
  const dx = Math.cos(rad), dy = -Math.sin(rad); // screen y down
  let runStart = -1;
  for (let r = 30; r < 600; r += 1) {
    const x = Math.round(cx + dx * r), y = Math.round(cy + dy * r);
    if (x < 0 || x >= img.w || y < 0 || y >= img.h) break;
    const i = (y * img.w + x) * 4;
    const gold = isGoldish(img.data[i], img.data[i+1], img.data[i+2]);
    if (gold) { if (runStart < 0) runStart = r; }
    else {
      if (runStart >= 0 && r - runStart >= 3) { hits.push({ a: deg, r: runStart }); break; }
      runStart = -1;
    }
  }
}
// cluster hit radii
const byA = new Map<number, number[]>();
for (const h of hits) { const k = Math.round(h.a / 10) * 10; if (!byA.has(k)) byA.set(k, []); byA.get(k)!.push(h.r); }
console.log(`${f} radial gold-line hits around (${cx},${cy}): ${hits.length}`);
for (const [a, rs] of [...byA.entries()].sort((x, y) => x[0] - y[0])) {
  const sorted = rs.slice().sort((x, y) => x - y);
  console.log(`  angle~${a}°: n=${rs.length} median=${sorted[Math.floor(sorted.length/2)]} range ${sorted[0]}..${sorted[sorted.length-1]}`);
}
