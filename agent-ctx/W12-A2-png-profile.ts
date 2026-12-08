/* W12-A2: minimal PNG decoder + row-profile analysis of settings screenshots.
 * Finds the slider row and checkbox rows: measures the vertical extent of the
 * slider track (gray band) vs the text ink, per row. */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let pos = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) throw new Error(`unsupported png ${bitDepth}/${colorType}`);
    } else if (type === 'IDAT') idat.push(data);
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
  return { w, h, px };
}

const file = process.argv[2];
const x0 = Number(process.argv[3] ?? 0), x1 = Number(process.argv[4] ?? 1e9);
const { w, h, px } = decodePng(file);
const bpp = px.length / (w * h);
console.log(`${file}: ${w}x${h} bpp=${bpp} analyzing x=[${x0},${x1}]`);
// per-row ink profile within [x0,x1): count non-background pixels (background = dialog dark gray ~ #363636.. or black6 overlay)
// report rows with counts, grouped.
let rows: string[] = [];
for (let y = 0; y < h; y++) {
  let count = 0, sumX = 0;
  for (let x = x0; x < Math.min(x1, w); x++) {
    const i = (y * w + x) * bpp;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    // ink = bright-ish (text white/orange) or distinctly non-dark
    if (r + g + b > 240) { count++; sumX += x; }
  }
  rows.push(`${y}: ${count}`);
}
// print compact: only rows with activity, run-length grouped
let inRun = false, start = 0;
for (let y = 0; y <= h; y++) {
  const cnt = y < h ? Number(rows[y].split(': ')[1]) : 0;
  const active = cnt > 2;
  if (active && !inRun) { inRun = true; start = y; }
  if (!active && inRun) {
    inRun = false;
    // summarize the run
    let maxCnt = 0, sum = 0;
    for (let yy = start; yy < y; yy++) { const c = Number(rows[yy].split(': ')[1]); sum += c; if (c > maxCnt) maxCnt = c; }
    console.log(`rows ${start}-${y - 1} (h=${y - start}) maxCol=${maxCnt} totalInk=${sum}`);
  }
}
