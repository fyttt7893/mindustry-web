/* W12-A2: print exact colors — horizontal scanline + vertical column with hex. */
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
const hex = (x: number, y: number): string => {
  const i = (y * w + x) * bpp;
  return `${px[i].toString(16).padStart(2, '0')}${px[i + 1].toString(16).padStart(2, '0')}${px[i + 2].toString(16).padStart(2, '0')}`;
};
const mode = process.argv[3];
if (mode === 'row') {
  const y = Number(process.argv[4]);
  const x0 = Number(process.argv[5]), x1 = Number(process.argv[6]);
  let last = '', start = x0;
  for (let x = x0; x <= x1; x++) {
    const c = hex(x, y);
    if (c !== last) {
      console.log(`x ${start}-${x - 1} #${last}`);
      last = c; start = x;
    }
  }
  console.log(`x ${start}-${x1} #${last}`);
} else {
  const x = Number(process.argv[4]);
  const y0 = Number(process.argv[5]), y1 = Number(process.argv[6]);
  let last = '', start = y0;
  for (let y = y0; y <= y1; y++) {
    const c = hex(x, y);
    if (c !== last) {
      console.log(`y ${start}-${y - 1} (h=${y - start}) #${last}`);
      last = c; start = y;
    }
  }
  console.log(`y ${start}-${y1} #${last}`);
}
