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
const d = decodePNG(process.argv[2]);
console.log('size', d.wid + 'x' + d.hei, 'ch', d.ch);
const px = (x, y) => { const o = (y * d.wid + x) * d.ch; return [d.data[o], d.data[o+1], d.data[o+2], d.data[o+3] ?? 255]; };
// find bounding box of non-transparent pixels
let minx = 1e9, miny = 1e9, maxx = -1, maxy = -1, count = 0;
for (let y = 0; y < d.hei; y++) for (let x = 0; x < d.wid; x++) {
  const [r,g,b,a] = px(x,y);
  if (a > 0) { count++; if (x<minx)minx=x; if (x>maxx)maxx=x; if (y<miny)miny=y; if (y>maxy)maxy=y; }
}
console.log('nonzero bbox', minx, miny, maxx, maxy, 'count', count);
// classify colors over whole page
let white=0, dark=0, other=0, darkHist={};
for (let y = 0; y < d.hei; y++) for (let x = 0; x < d.wid; x++) {
  const [r,g,b,a] = px(x,y);
  if (a === 0) continue;
  if (r>240&&g>240&&b>240) white++;
  else if (Math.abs(r-63)<10&&Math.abs(g-63)<10&&Math.abs(b-63)<10) { dark++; darkHist[r+','+g+','+b+','+a]=(darkHist[r+','+g+','+b+','+a]||0)+1; }
  else other++;
}
console.log('white px', white, 'dark(#3f±10) px', dark, 'other', other);
console.log('dark histogram (r,g,b,a):', JSON.stringify(darkHist).slice(0, 800));
// dump the first glyph area: rows miny..miny+30, cols minx..minx+30 as alpha/color chars
function ch(c) { if (c[3]===0) return '.'; if (c[0]>240) return 'W'; if (Math.abs(c[0]-63)<12) return 'B'; return '?'; }
for (let y = miny; y < Math.min(miny+26, maxy+1); y++) {
  let row = '';
  for (let x = minx; x < Math.min(minx+26, maxx+1); x++) row += ch(px(x,y));
  console.log(row);
}
