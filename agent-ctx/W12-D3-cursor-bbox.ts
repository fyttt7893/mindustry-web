/* W12-D3: decode cursor PNGs (RGBA8 non-interlaced) → alpha bbox + hotspot check. */
import { readFileSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const dir = '/home/z/my-project/public/assets/cursors';
for (const f of readdirSync(dir).sort()) {
  const b = readFileSync(dir + '/' + f);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  let pos = 8;
  const idat: Buffer[] = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos);
    const type = b.toString('ascii', pos + 4, pos + 8);
    if (type === 'IDAT') idat.push(Buffer.from(b.subarray(pos + 8, pos + 8 + len)));
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4 + 1;
  const out = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(w * 4);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * stride];
    const line = Buffer.from(raw.subarray(y * stride + 1, y * stride + 1 + w * 4));
    for (let i = 0; i < line.length; i++) {
      const a = i >= 4 ? line[i - 4] : 0, bb = prev[i], c = i >= 4 ? prev[i - 4] : 0;
      if (ft === 1) line[i] = (line[i] + a) & 0xff;
      else if (ft === 2) line[i] = (line[i] + bb) & 0xff;
      else if (ft === 3) line[i] = (line[i] + ((a + bb) >> 1)) & 0xff;
      else if (ft === 4) {
        const p = a + bb - c, pa = Math.abs(p - a), pb = Math.abs(p - bb), pc = Math.abs(p - c);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? bb : c)) & 0xff;
      }
    }
    line.copy(out, y * w * 4);
    line.copy(prev);
  }
  let minX = w, minY = h, maxX = -1, maxY = -1, vis = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = out[(y * w + x) * 4 + 3];
    if (a > 8) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; vis++; }
  }
  console.log(`${f}: ${w}x${h} visible bbox x:[${minX}..${maxX}] y:[${minY}..${maxY}] size=${maxX - minX + 1}x${maxY - minY + 1}; center hotspot (32,32) is ${32 - minX >= 0 && 32 - minY >= 0 && 32 <= maxX + 1 && 32 <= maxY + 1 ? 'INSIDE' : 'OUTSIDE'} bbox (bbox topleft→center delta: ${32 - minX},${32 - minY})`);
}
