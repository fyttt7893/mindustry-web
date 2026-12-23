/* W13-R2b: determine the turret facing inside block-duo-full (color-aware ASCII):
 * mark pixels that are NOT the block-1 pedestal palette (R>120 && B>120 && G>120 gray-blue family). */
import { readFileSync } from 'fs';
import { inflateSync } from 'zlib';
const AATLS = '/home/z/my-project/public/assets/sprites/sprites.aatls';
const adata = new Uint8Array(readFileSync(AATLS));
const av = new DataView(adata.buffer, adata.byteOffset, adata.byteLength);
let pos = 6;
const rdStr = () => { const len = av.getUint16(pos); pos += 2; const s = Buffer.from(adata.buffer, adata.byteOffset + pos, len).toString('utf8'); pos += len; return s; };
const rdB = () => av.getUint8(pos++);
const rdS = () => { const v = av.getInt16(pos); pos += 2; return v; };
const rdI = () => { const v = av.getInt32(pos); pos += 4; return v; };
interface R { name: string; page: number; left: number; top: number; w: number; h: number }
const regions: R[] = [];
const pageNames: string[] = [];
while (pos < adata.length) {
  rdB(); const image = rdStr(); const w = rdS(), h = rdS(); rdB(); rdB(); rdB(); rdB();
  const count = rdI(); const pi = pageNames.length; pageNames.push(image);
  for (let j = 0; j < count; j++) {
    const name = rdStr(); const left = rdS(), top = rdS(), rw = rdS(), rh = rdS();
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    regions.push({ name, page: pi, left, top, w: rw, h: rh });
  }
}
function decodePng(path: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(path); let p = 8; let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idats: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); p += 4; const type = buf.toString('ascii', p, p + 4); p += 4;
    const data = buf.subarray(p, p + len); p += len; p += 4;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idats.push(data); else if (type === 'IEND') break;
  }
  const raw = inflateSync(Buffer.concat(idats)); const bpp = colorType === 6 ? 4 : 3; const stride = w * bpp;
  const px = new Uint8Array(w * h * 4); let rp = 0;
  const paeth = (a: number, b: number, c: number) => { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++]; const row = raw.subarray(rp, rp + stride); rp += stride; const orow = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? px[orow + x - bpp] : 0; const up = y > 0 ? px[orow - stride + x] : 0;
      const ul = y > 0 && x >= bpp ? px[orow - stride + x - bpp] : 0; let v = row[x];
      if (filter === 1) v += left; else if (filter === 2) v += up; else if (filter === 3) v += (left + up) >> 1; else if (filter === 4) v += paeth(left, up, ul);
      px[orow + x] = v & 0xff;
    }
  }
  return { w, h, px };
}
const cache = new Map<number, ReturnType<typeof decodePng>>();
const page = (i: number) => { if (!cache.has(i)) cache.set(i, decodePng(`/home/z/my-project/public/assets/sprites/${pageNames[i]}`)); return cache.get(i)!; };
for (const name of ['block-duo-full', 'block-meltdown-full', 'block-lancer-full']) {
  const r = regions.find(x => x.name === name); if (!r) { console.log(name, 'MISSING'); continue; }
  const pg = page(r.page); const { px, w: pw } = pg;
  console.log(`\n=== ${name} (${r.w}x${r.h}) — '#'=non-pedestal color, '.'=pedestal gray`);
  for (let y = 0; y < r.h; y++) {
    let line = '';
    for (let x = 0; x < r.w; x++) {
      const i = ((r.top + y) * pw + (r.left + x)) * 4;
      const R = px[i], G = px[i + 1], B = px[i + 2];
      // pedestal grays: low saturation, R≈G≈B-ish with blue tint (989aa4, 6e7080, 85889a...)
      const max = Math.max(R, G, B), min = Math.min(R, G, B);
      const gray = max - min < 24 && max > 90;
      line += gray ? '.' : '#';
    }
    console.log(line);
  }
}
