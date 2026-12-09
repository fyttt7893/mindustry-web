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
const px = (x, y) => { const o = (y * d.wid + x) * d.ch; return [d.data[o], d.data[o+1], d.data[o+2], d.data[o+3] ?? 255]; };

// unique 'other' colors (not white, not transparent, not near #3f)
const hist = {};
for (let y = 0; y < d.hei; y++) for (let x = 0; x < d.wid; x++) {
  const [r,g,b,a] = px(x,y);
  if (a === 0) continue;
  if (r>240&&g>240&&b>240) continue;
  const k = r+','+g+','+b+','+a;
  hist[k] = (hist[k]||0)+1;
}
const keys = Object.keys(hist).sort((a,b)=>hist[b]-hist[a]);
console.log('top 30 non-white colors:');
for (const k of keys.slice(0,30)) console.log(' ', k, 'x'+hist[k]);

// where are the solid #3f3f3f(255) pixels? row histogram
console.log('rows with solid 63,63,63,255 px (row:count):');
const rows = {};
for (let y = 0; y < d.hei; y++) { let c=0; for (let x = 0; x < d.wid; x++) { const [r,g,b,a]=px(x,y); if (r===63&&g===63&&b===63&&a===255) c++; } if (c) rows[y]=c; }
console.log(JSON.stringify(rows));

// dump first-glyph area with fine color classes around x=4..40, y=4..40
function cls(c){
  if (c[3]===0) return '.';
  if (c[0]>240) return 'W';
  if (c[0]===63&&c[3]>200) return 'B';       // solid border
  if (c[0]<100&&c[3]>100&&c[3]<=200) return 'b'; // darkish partial
  if (c[0]>=100&&c[0]<=240) return 'g';      // gray
  return '?';
}
console.log('fine map x=2..46 y=2..46:');
for (let y = 2; y < 46; y++) {
  let row = '';
  for (let x = 2; x < 46; x++) row += cls(px(x,y));
  if (row.trim()) console.log(String(y).padStart(3), row);
}
// sample actual rgba at the '?' columns
console.log('samples y=14:', [6,7,8,9,10].map(x=>px(x,14).join(',')).join('  '));
console.log('samples y=24:', [4,5,6,7,8,9].map(x=>px(x,24).join(',')).join('  '));
