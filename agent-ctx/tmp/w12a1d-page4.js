const fs = require('fs'), zlib = require('zlib');
function decodePNG(file) {
  const b = fs.readFileSync(file);
  let pos = 8, wid, hei, bitdepth, coltype, idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { wid = data.readUInt32BE(0); hei = data.readUInt32BE(4); bitdepth = data[8]; coltype = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = coltype === 6 ? 4 : coltype === 2 ? 3 : coltype === 3 ? 1 : coltype === 0 ? 1 : 2;
  const stride = wid * ch;
  const out = Buffer.alloc(wid * hei * ch);
  let p = 0;
  for (let y = 0; y < hei; y++) {
    const filter = raw[p++];
    const row = raw.slice(p, p + stride); p += stride;
    const prev = out.slice((y - 1) * stride, y * stride);
    const cur = out.slice(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, bb = y > 0 ? prev[x] : 0, c = (x >= ch && y > 0) ? prev[x - ch] : 0;
      let v = row[x];
      if (filter === 1) v += a; else if (filter === 2) v += bb; else if (filter === 3) v += (a + bb) >> 1; else if (filter === 4) {
        const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c);
      }
      cur[x] = v & 255;
    }
  }
  return { wid, hei, ch, data: out };
}
const d = decodePNG('agent-ctx/W9-D3-glyphpage-outline.png');
const px = (x, y) => { const o = (y * d.wid + x) * d.ch; return [d.data[o], d.data[o+1], d.data[o+2], d.data[o+3] ?? 255]; };
function cls(c){
  if (c[3]===0) return '.';
  if (c[0]>240&&c[3]>240) return 'W';                    // solid white
  if (c[0]===63&&c[3]===255) return 'B';                 // solid border
  if (Math.abs(c[0]-63)<16&&c[3]>200) return 'b';        // near-solid border
  if (Math.abs(c[0]-63)<25) return 'd';                  // darkish border partial
  if (c[0]<150) return 'x';
  if (c[0]<240) return 'g';                              // gray (white/border blend)
  return 'w';                                            // near-white partial
}
// component 0 = 'a' at (4,4) 60x56 ; print with 2-col steps to compress (dump is 2x)
console.log("component 0 ('a'?) at (4,4), every dump row, x=2..66 -> shown 1:2 cols (dump 2x => 1x):");
for (let y = 2; y < 62; y++) {
  let row = '';
  for (let x = 2; x < 66; x += 2) row += cls(px(x,y));
  console.log(String(y).padStart(3), row);
}
