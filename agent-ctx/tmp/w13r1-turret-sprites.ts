/* W13-R1: extract turret atlas regions from sprites.png and report pixel stats
 * + coarse ASCII renders, to determine whether the plain turret region includes
 * barrels vs the -preview composite (DrawParts fallback question). */
import { readFileSync } from 'fs';
import { inflateSync } from 'zlib';

const AATLS = '/home/z/my-project/public/assets/sprites/sprites.aatls';
const PAGES = ['sprites.png', 'sprites2.png', 'sprites3.png', 'sprites4.png'];

// ---- parse aatls
const adata = new Uint8Array(readFileSync(AATLS));
const av = new DataView(adata.buffer, adata.byteOffset, adata.byteLength);
let pos = 6;
const rdStr = (): string => {
  const len = av.getUint16(pos); pos += 2;
  const s = Buffer.from(adata.buffer, adata.byteOffset + pos, len).toString('utf8'); pos += len;
  return s;
};
const rdB = () => av.getUint8(pos++);
const rdS = () => { const v = av.getInt16(pos); pos += 2; return v; };
const rdI = () => { const v = av.getInt32(pos); pos += 4; return v; };
interface R { name: string; page: number; left: number; top: number; w: number; h: number }
const regions: R[] = [];
const pageNames: string[] = [];
while (pos < adata.length) {
  rdB();
  const image = rdStr();
  const w = rdS(), h = rdS();
  rdB(); rdB(); rdB(); rdB();
  const count = rdI();
  const pi = pageNames.length;
  pageNames.push(image);
  for (let j = 0; j < count; j++) {
    const name = rdStr();
    const left = rdS(), top = rdS(), rw = rdS(), rh = rdS();
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    if (rdB()) { rdS(); rdS(); rdS(); rdS(); }
    regions.push({ name, page: pi, left, top, w: rw, h: rh });
  }
}

// ---- minimal PNG decoder (8-bit RGBA, non-interlaced)
function decodePng(path: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(path);
  let p = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idats: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); p += 4;
    const type = buf.toString('ascii', p, p + 4); p += 4;
    const data = buf.subarray(p, p + len); p += len;
    p += 4; // crc
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idats.push(data);
    else if (type === 'IEND') break;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) throw new Error(`unsupported png ${path} depth=${bitDepth} ct=${colorType}`);
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const px = new Uint8Array(w * h * 4);
  let rp = 0;
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    const row = raw.subarray(rp, rp + stride); rp += stride;
    const orow = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? px[orow + x - bpp + (0)] : 0; // recon uses decoded bytes
      const up = y > 0 ? px[orow - stride + x] : 0;
      const ul = y > 0 && x >= bpp ? px[orow - stride + x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += (left + up) >> 1;
      else if (filter === 4) v += paeth(left, up, ul);
      px[orow + x] = v & 0xff;
    }
  }
  return { w, h, px };
}

const pageCache = new Map<number, { w: number; h: number; px: Uint8Array }>();
function page(i: number) {
  if (!pageCache.has(i)) pageCache.set(i, decodePng(`/home/z/my-project/public/assets/sprites/${pageNames[i]}`));
  return pageCache.get(i)!;
}

const want = process.argv.slice(2);
const targets = regions.filter((r) => want.includes(r.name));

for (const r of targets) {
  const pg = page(r.page);
  const { px, w: pw } = pg;
  let opaque = 0, semi = 0;
  const cols: number[] = [];
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w; x++) {
      const a = px[((r.top + y) * pw + (r.left + x)) * 4 + 3];
      if (a > 250) opaque++;
      else if (a > 10) semi++;
    }
  }
  console.log(`\n=== ${r.name} (${r.w}x${r.h}, page ${pageNames[r.page]}) opaque=${opaque} semi=${semi}`);
  // ASCII render (alpha coverage), downsampled to <=32 rows
  const step = 1;
  for (let y = 0; y < r.h; y += step) {
    let line = '';
    for (let x = 0; x < r.w; x += step) {
      let cnt = 0, n = 0;
      for (let dy = 0; dy < step && y + dy < r.h; dy++) {
        for (let dx = 0; dx < step && x + dx < r.w; dx++) {
          const a = px[((r.top + y + dy) * pw + (r.left + x + dx)) * 4 + 3];
          if (a > 10) cnt++;
          n++;
        }
      }
      line += cnt === 0 ? ' ' : cnt > n * 0.75 ? '#' : cnt > n * 0.4 ? '+' : '.';
    }
    console.log(line);
  }
}
