/* W12-A2: 2D analysis of the slider row region: bbox of #454545-ish track pixels,
 * bbox of white text ink, and knob detection; plus decode slider-knob/check-off sprites. */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array; bpp: number } {
  const buf = readFileSync(file);
  let pos = 8;
  let w = 0, h = 0, colorType = 0;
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
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff; break;
        }
      }
      out[x] = v;
    }
  }
  return { w, h, px, bpp };
}

// -- sprite inspection --
if (process.argv[2] === 'sprite') {
  const { w, h, px, bpp } = decodePng('/home/z/my-project/public/assets/sprites/sprites4.png');
  const [name, sx, sy, sw, sh] = process.argv.slice(3);
  const x0 = Number(sx), y0 = Number(sy), rw = Number(sw), rh = Number(sh);
  console.log(`${name}: ${w}x${h}, region ${x0},${y0} ${rw}x${rh}`);
  let minA = 1e9, maxA = -1;
  const rows: string[] = [];
  for (let y = 0; y < rh; y++) {
    let line = '';
    for (let x = 0; x < rw; x++) {
      const i = ((y0 + y) * w + x0 + x) * bpp;
      const r = px[i], g = px[i + 1], b = px[i + 2], a = bpp === 4 ? px[i + 3] : 255;
      if (a > 0) { if (y < minA) minA = y; if (y > maxA) maxA = y; }
      line += a === 0 ? '.' : (r > 200 && g > 200 && b > 200 ? 'W' : r > 100 ? 'g' : 'd');
    }
    rows.push(line);
  }
  rows.forEach((l, i) => console.log(`${i} ${l}`));
  console.log(`ink rows: ${minA}-${maxA}`);
  process.exit(0);
}

const file = process.argv[2];
const { w, h, px, bpp } = decodePng(file);
const at = (x: number, y: number): [number, number, number] => {
  const i = (y * w + x) * bpp;
  return [px[i], px[i + 1], px[i + 2]];
};

// slider row region analysis
const yA = Number(process.argv[3]), yB = Number(process.argv[4]);
const isTrack = (r: number, g: number, b: number) => Math.abs(r - 0x45) <= 6 && Math.abs(g - 0x45) <= 6 && Math.abs(b - 0x45) <= 6;
const isWhite = (r: number, g: number, b: number) => r + g + b > 600;
let trackMinY = 1e9, trackMaxY = -1, trackMinX = 1e9, trackMaxX = -1, trackCount = 0;
let txtMinY = 1e9, txtMaxY = -1, txtMinX = 1e9, txtMaxX = -1, txtCount = 0;
const trackRows = new Map<number, number>();
for (let y = yA; y <= yB; y++) {
  for (let x = 380; x < 940; x++) {
    const [r, g, b] = at(x, y);
    if (isTrack(r, g, b)) {
      if (y < trackMinY) trackMinY = y;
      if (y > trackMaxY) trackMaxY = y;
      if (x < trackMinX) trackMinX = x;
      if (x > trackMaxX) trackMaxX = x;
      trackCount++;
      trackRows.set(y, (trackRows.get(y) ?? 0) + 1);
    } else if (isWhite(r, g, b)) {
      if (y < txtMinY) txtMinY = y;
      if (y > txtMaxY) txtMaxY = y;
      if (x < txtMinX) txtMinX = x;
      if (x > txtMaxX) txtMaxX = x;
      txtCount++;
    }
  }
}
console.log(`region y=${yA}-${yB}:`);
console.log(`  #454545 track pixels: ${trackCount}, bbox x=[${trackMinX},${trackMaxX}] y=[${trackMinY},${trackMaxY}]`);
console.log(`  white text pixels: ${txtCount}, bbox x=[${txtMinX},${txtMaxX}] y=[${txtMinY},${txtMaxY}] (center y=${(txtMinY + txtMaxY) / 2})`);
for (const [y, c] of [...trackRows.entries()].sort((a, b) => a[0] - b[0])) console.log(`  track row ${y}: ${c}px`);
