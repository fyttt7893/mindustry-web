// minimal PNG reader: zlib inflate + unfilter, sample pixels
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export function decodePng(file: string): { w: number; h: number; data: Uint8Array } {
  const buf = readFileSync(file);
  let pos = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); pos += 4;
    const type = buf.toString('ascii', pos, pos + 4); pos += 4;
    const data = buf.subarray(pos, pos + len); pos += len;
    pos += 4; // crc
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (bitDepth !== 8) throw new Error('bitDepth ' + bitDepth);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(stride * h);
  let prev = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    const line = raw.subarray(p, p + stride); p += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      switch (filter) {
        case 0: cur[x] = v; break;
        case 1: cur[x] = (v + a) & 0xff; break;
        case 2: cur[x] = (v + b) & 0xff; break;
        case 3: cur[x] = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
          cur[x] = (v + pr) & 0xff; break;
        }
      }
    }
    prev = cur;
  }
  return { w, h, data: out };
}

function px(img: ReturnType<typeof decodePng>, x: number, y: number, bpp = 4) {
  const i = (y * img.w + x) * bpp;
  return Array.from(img.data.subarray(i, i + 4));
}
const img = decodePng('public/assets/sprites/sprites.png');
console.log('sprites.png', img.w + 'x' + img.h);
console.log('white (2738,3630):', px(img, 2738, 3630));
console.log('error center (1686,2639):', px(img, 1662 + 24, 2615 + 24));
console.log('force-projector center (1355,553):', px(img, 1307 + 48, 505 + 48));
console.log('scale_marker (3473,678):', px(img, 3473, 678));
