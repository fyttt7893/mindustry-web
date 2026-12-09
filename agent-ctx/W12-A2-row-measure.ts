/* W12-A2: precise per-row measurement — for each check row: icon y-extent (non-panel colors
 * in icon x-range) and text ink y-extent (bright pixels in text x-range). */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array } {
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
  return { w, h, px };
}

const file = process.argv[2];
const { w, h, px } = decodePng(file);
const bpp = px.length / (w * h);
const at = (x: number, y: number): [number, number, number] => {
  const i = (y * w + x) * bpp;
  return [px[i], px[i + 1], px[i + 2]];
};

// detect check-row panels: scan column x=px (given) for #1a1a1a runs ≥ 40px
const panelCol = Number(process.argv[3] ?? 700);
const panelRGB = 0x1a;
const panels: Array<[number, number]> = [];
let runStart = -1;
for (let y = 0; y <= h; y++) {
  const [r, g, b] = y < h ? at(panelCol, y) : [0, 0, 0];
  const isPanel = Math.abs(r - panelRGB) <= 2 && Math.abs(g - panelRGB) <= 2 && Math.abs(b - panelRGB) <= 2;
  if (isPanel && runStart < 0) runStart = y;
  if (!isPanel && runStart >= 0) {
    if (y - runStart >= 40) panels.push([runStart, y - 1]);
    runStart = -1;
  }
}
console.log(`panels at x=${panelCol}:`, panels.map(p => `${p[0]}-${p[1]}(c=${(p[0] + p[1]) / 2})`).join(' '));

for (const [y0, y1] of panels) {
  // icon extent: columns 378..414, rows y0..y1, pixel is icon if NOT panel-bg and NOT black-gap? The icon has #454545 and #0000-ish.
  // The gap between rows is black #000. Inside the panel, bg is #1a1a1a. Icon = anything not #1a1a1a within panel in x 376..416.
  let iconMin = 1e9, iconMax = -1;
  for (let y = y0; y <= y1; y++) {
    for (let x = 376; x <= 416; x++) {
      const [r, g, b] = at(x, y);
      if (!(Math.abs(r - 0x1a) <= 2 && Math.abs(g - 0x1a) <= 2 && Math.abs(b - 0x1a) <= 2)) {
        if (y < iconMin) iconMin = y;
        if (y > iconMax) iconMax = y;
      }
    }
  }
  // text extent: x 420..900, bright ink (sum > 380 → near-white glyphs)
  let txtMin = 1e9, txtMax = -1, txtInk = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = 420; x < 900; x++) {
      const [r, g, b] = at(x, y);
      if (r + g + b > 380) { if (y < txtMin) txtMin = y; if (y > txtMax) txtMax = y; txtInk++; }
    }
  }
  const pc = (y0 + y1) / 2;
  const ic = iconMax >= 0 ? (iconMin + iconMax) / 2 : NaN;
  const tc = txtMax >= 0 ? (txtMin + txtMax) / 2 : NaN;
  console.log(`panel ${y0}-${y1} center=${pc} icon=[${iconMin},${iconMax}] center=${ic} (Δ${(ic - pc).toFixed(1)}) text=[${txtMin},${txtMax}] center=${tc} (Δ${(tc - pc).toFixed(1)}, Δicon-text=${(tc - ic).toFixed(1)}) ink=${txtInk}`);
}
