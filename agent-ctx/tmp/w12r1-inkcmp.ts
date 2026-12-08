/* W12-R1: text-ink comparison — core vs edge pixel counts per row, ours vs vanilla.
 * Robust to background: core = lum>200, edge = 120..200. */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array; bpp: number } {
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
  const filterBuf = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    const row = raw.subarray(rp, rp + stride); rp += stride;
    const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : filterBuf.subarray(0, 0);
    const out = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0;
      const b = prev.length ? prev[x] : 0;
      const c = x >= bpp && prev.length ? prev[x - bpp] : 0;
      let v = row[x];
      switch (filter) {
        case 0: break;
        case 1: v = (v + a) & 0xff; break;
        case 2: v = (v + b) & 0xff; break;
        case 3: v = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = (v + pr) & 0xff; break;
        }
        default: throw new Error(`filter ${filter}`);
      }
      out[x] = v;
    }
  }
  return { w, h, px, bpp };
}

const file = process.argv[2];
const x0 = Number(process.argv[3]), x1 = Number(process.argv[4]);
const y0 = Number(process.argv[5]), y1 = Number(process.argv[6]);
const { w, h, px, bpp } = decodePng(file);
let core = 0, edge = 0, bgSum = 0, bgN = 0;
// background = median-ish via average of pixels < 100
const lums: number[] = [];
for (let y = y0; y < y1; y++) {
  for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * bpp;
    const lum = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
    lums.push(lum);
    if (lum > 200) core++;
    else if (lum > 120) edge++;
    else { bgSum += lum; bgN++; }
  }
}
const bg = bgN ? bgSum / bgN : 0;
// ink = sum over all pixels of max(0, lum-bg) capped at 255-bg
let ink = 0;
for (const l of lums) ink += Math.max(0, Math.min(l - bg, 255 - bg));
console.log(`${file}\n  bg=${bg.toFixed(1)} core(>200)=${core} edge(120-200)=${edge} edge/core=${(edge / Math.max(1, core)).toFixed(2)} inkSum=${ink.toFixed(0)} ink/core=${(ink / Math.max(1, core)).toFixed(1)}`);
// also: max lum in region (sampled)
{
  let mx = 0;
  for (const l of lums) if (l > mx) mx = l;
  console.log(`  maxLum=${mx.toFixed(0)}`);
}
