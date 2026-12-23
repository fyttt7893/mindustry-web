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
  if (c[0]>200&&c[3]>200) return 'W';
  if (Math.abs(c[0]-63)<25) return 'B';
  return '?';
}
// 1x view: sample every 4th dump px, offset +2 so we hit pixel centers of 4x blocks
// row 0 glyph boxes start at dump x=4 (box x=0). Print comps 0..12 at true 1x
const startX = [4,72,140,208,280,352,412,484,552,588,644,716,760,840];
const widths = [60,60,60,64,64,52,64,60,28,48,64,36,72];
for (let g = 0; g < 13; g++) {
  const X = startX[g], W = widths[g];
  console.log(`-- comp${g} box dump x=${X}..${X+W-1} (1x ${W/4} wide)`);
  for (let y = 2; y < 96; y+=4) {
    let row = '';
    for (let x = X-4; x < X+W+4; x+=4) row += cls(px(x,y));
    if (row.replace(/\./g,'').length) console.log('   ', row);
  }
}
