/* W12-R9: independent spot-check of MAP_COLORS center-pixel hexes
 * (Block.createIcons L1552: center pixel of fullIcon = atlas name+"1").
 * Adapted from W12-A2-atlas-dump.ts (aatls parser) + W12-A2-sprite-colors.ts (PNG decode).
 */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

// --- parse aatls ---
const data = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
let pos = 0;
const rdStr = (): string => {
  const len = view.getUint16(pos); pos += 2;
  const s = Buffer.from(data.buffer, data.byteOffset + pos, len).toString('utf8'); pos += len;
  return s;
};
const rdByte = (): number => view.getUint8(pos++);
const rdShort = (): number => { const v = view.getInt16(pos); pos += 2; return v; };
const rdInt = (): number => { const v = view.getInt32(pos); pos += 4; return v; };
if (String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') throw new Error('bad magic');
pos = 6;

type Region = { page: string; x: number; y: number; w: number; h: number };
const regions = new Map<string, Region>();
let pages = 0;
while (pos < data.length) {
  const marker = rdByte();
  if (marker !== 1) throw new Error(`bad page marker at ${pos}`);
  const image = rdStr();
  const width = rdShort(), height = rdShort();
  rdByte(); rdByte(); rdByte(); rdByte();
  const count = rdInt();
  pages++;
  for (let i = 0; i < count; i++) {
    const name = rdStr();
    const x = rdShort(), y = rdShort(), w = rdShort(), h = rdShort();
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); } // offsets
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); } // splits
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); } // pads
    regions.set(name, { page: image, x, y, w, h });
    void width; void height;
  }
}

// --- PNG decoder cache per page ---
const pageCache = new Map<string, { w: number; h: number; px: Uint8Array; bpp: number }>();
function decode(page: string): { w: number; h: number; px: Uint8Array; bpp: number } {
  const hit = pageCache.get(page);
  if (hit) return hit;
  const buf = readFileSync(`/home/z/my-project/public/assets/sprites/${page}`);
  let p = 8, w = 0, h = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); colorType = d[9]; }
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    p += 12 + len;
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
        case 4: { const q = a + b - c; const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff; break; }
      }
      out[x] = v;
    }
  }
  const r = { w, h, px, bpp };
  pageCache.set(page, r);
  return r;
}

const hex = (n: number): string => n.toString(16).padStart(2, '0');
const want: Array<[string, string]> = [
  ['block-water1', '586ab8'],
  ['block-red-stone1', 'ca6e5c'],
  ['block-metal-floor1', '858898'],
  ['block-shale1', '676493'],
  ['block-crystal-floor1', '60496c'],
  ['block-ice-snow1', 'e0e8f0'],
  ['block-snow1', 'e0e8f0'],
  ['block-sand1', 'd2ae8d'],
  ['block-ice1', 'c1bffb'],
  ['block-dune-wall1', ''],  // extra: D2 said dune-wall 22.7%
  ['block-snow-wall1', ''],
];
console.log(`pages=${pages} regions=${regions.size}`);
for (const [name, expect] of want) {
  const r = regions.get(name);
  if (!r) { console.log(`${name}: NOT FOUND`); continue; }
  const img = decode(r.page);
  const cx = r.x + Math.floor(r.w / 2), cy = r.y + Math.floor(r.h / 2);
  const i = (cy * img.w + cx) * img.bpp;
  const got = `${hex(img.px[i])}${hex(img.px[i + 1])}${hex(img.px[i + 2])}`;
  console.log(`${name}: center=${got} expect=${expect || '?'} ${expect && got === expect ? 'OK' : expect ? 'MISMATCH' : ''} (region ${r.w}x${r.h} @${r.x},${r.y} page=${r.page})`);
}
