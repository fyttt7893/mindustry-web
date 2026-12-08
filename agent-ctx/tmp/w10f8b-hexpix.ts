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
for (const f of process.argv.slice(2)) {
  const img = decodePng(f);
  // count pixels that are "greenish" (g significantly > r and > b, alpha>0) — team sharded green ~ (107,193,68)
  let green = 0, greenX = [], samples: string[] = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    const r = img.data[i], g = img.data[i+1], b = img.data[i+2];
    if (g > 100 && g > r + 25 && g > b + 25) {
      green++;
      if (greenX.length < 8) { greenX.push(`${x},${y}`); samples.push(`rgb(${r},${g},${b})`); }
    }
  }
  console.log(`${f}: ${green} greenish pixels; first samples: ${greenX.map((p, i) => `${p}=${samples[i]}`).join(' ')}`);
}
