// W11-D5: pixel analysis of planet screenshots (disk extent + centroid motion)
const fs = require('fs'), zlib = require('zlib');
function decodePNG(file) {
  const b = fs.readFileSync(file);
  let pos = 8, wid, hei, bitdepth, coltype, idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { wid = data.readUInt32BE(0); hei = data.readUInt32BE(4); bitdepth = data[8]; coltype = data[9]; }
    else if (type === 'IDAT') { idat.push(data); }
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
function analyze(file) {
  const d = decodePNG(file);
  const px = (x, y) => { const o = (y * d.wid + x) * d.ch; return [d.data[o], d.data[o + 1], d.data[o + 2]]; };
  // center row: leftmost/rightmost bright pixel (planet disk extent)
  const cy = Math.floor(d.hei / 2);
  let left = -1, right = -1;
  for (let x = 0; x < d.wid; x++) { const [r, g, bl] = px(x, cy); if (r + g + bl > 90) { if (left < 0) left = x; right = x; } }
  // centroid of bright pixels (planet + stars; stars are small)
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < d.hei; y += 4) for (let x = 0; x < d.wid; x += 4) {
    const [r, g, bl] = px(x, y); if (r + g + bl > 120) { sx += x; sy += y; n++; }
  }
  return { file: file.split('/').pop(), w: d.wid, h: d.hei, centerRow: cy, diskL: left, diskR: right, diskW: right - left, centroid: n ? [Math.round(sx / n), Math.round(sy / n)] : null };
}
const files = process.argv.slice(2);
for (const f of files) { try { console.log(JSON.stringify(analyze(f))); } catch (e) { console.log(f, 'ERR', String(e).slice(0, 80)); } }
