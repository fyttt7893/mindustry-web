/* W12-A2c v2: settings-categories screenshot — detect the category button
 * rows via bright-ink bands, then per row: icon glyph bbox + label ink bbox
 * (split by x-gap), reporting icon size (Java: isize = iconMed = 32 —
 * SettingsMenuDialog.java L342, Vars.java L139) and vertical centering. */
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

const file = process.argv[2];
const yLo = Number(process.argv[3] ?? 0);
const yHi = Number(process.argv[4] ?? 1e9);
const { w, h, px, bpp } = decodePng(file);
const bright = (x: number, y: number): boolean => {
  const i = (y * w + x) * bpp;
  return px[i] + px[i + 1] + px[i + 2] > 380;
};

// ink bands (rows)
type Band = { y0: number; y1: number };
const bands: Band[] = [];
{
  let runStart = -1, runInk = 0;
  for (let y = 0; y <= h; y++) {
    let n = 0;
    if (y < h) {
      for (let x = 0; x < w; x++) if (bright(x, y)) n++;
    }
    if (n > 3) {
      if (runStart < 0) { runStart = y; runInk = 0; }
      runInk += n;
    } else if (runStart >= 0) {
      if (y - runStart >= 10 && runStart >= yLo && runStart <= yHi) bands.push({ y0: runStart, y1: y - 1 });
      runStart = -1;
    }
  }
}

for (const b of bands) {
  // columns with ink in this band
  let cols: number[] = [];
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = b.y0; y <= b.y1; y++) if (bright(x, y)) n++;
    if (n > 0) cols.push(x);
  }
  // split into clusters by gaps >= 24px (icon vs label)
  const clusters: Array<{ x0: number; x1: number }> = [];
  for (const x of cols) {
    const last = clusters[clusters.length - 1];
    if (last && x - last.x1 < 24) last.x1 = x;
    else clusters.push({ x0: x, x1: x });
  }
  const parts = clusters.map((c) => {
    let y0 = 1e9, y1 = -1;
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = c.x0; x <= c.x1; x++) if (bright(x, y)) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return { ...c, y0, y1 };
  });
  const rowC = (b.y0 + b.y1) / 2;
  console.log(
    `band ${b.y0}-${b.y1} (c=${rowC}): ` +
    parts.map((p) =>
      `x${p.x0}-${p.x1} y${p.y0}-${p.y1} ${p.x1 - p.x0 + 1}x${p.y1 - p.y0 + 1}c=${((p.y0 + p.y1) / 2).toFixed(1)}(Δ${(((p.y0 + p.y1) / 2) - rowC).toFixed(1)})`,
    ).join(' | '),
  );
}
