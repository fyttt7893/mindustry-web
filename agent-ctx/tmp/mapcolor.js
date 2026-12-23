// Extract Java Block.mapColor equivalents (center pixel of each floor sprite,
// per Block.createIcons: mapColor.set(image.get(width/2, height/2))) from the
// project atlas pages.
const fs = require('fs'), zlib = require('zlib'), path = require('path');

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
  if (bitdepth !== 8) throw new Error('bitdepth ' + bitdepth);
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

function parseAatls(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;
  const rdStr = () => { const len = view.getUint16(pos); pos += 2; let s = ''; for (let i = 0; i < len; i++) { s += String.fromCharCode(data[pos + i]); } pos += len; return s; };
  const rdByte = () => view.getUint8(pos++);
  const rdShort = () => { const v = view.getInt16(pos); pos += 2; return v; };
  const rdInt = () => { const v = view.getInt32(pos); pos += 4; return v; };
  pos = 6;
  const pages = [], regions = [];
  while (pos < data.length) {
    rdByte(); // marker
    const image = rdStr();
    const width = rdShort(), height = rdShort();
    rdByte(); rdByte(); rdByte(); rdByte(); // filters + wraps
    const count = rdInt();
    const pageIdx = pages.length;
    pages.push({ image, width, height });
    for (let j = 0; j < count; j++) {
      const name = rdStr();
      const left = rdShort(), top = rdShort(), w = rdShort(), h = rdShort();
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
      regions.push({ name, page: pageIdx, left, top, w, h });
    }
  }
  return { pages, regions };
}

const base = 'public/assets/sprites';
const { pages, regions } = parseAatls(new Uint8Array(fs.readFileSync(path.join(base, 'sprites.aatls'))));
const byName = new Map(regions.map(r => [r.name, r]));

const want = ['shallow-water', 'deep-water', 'tainted-water', 'deep-tainted-water', 'darksand-tainted-water',
  'sand-water', 'darksand-water', 'darksand1', 'sand-floor1', 'stone1', 'salt1', 'snow1', 'ice-snow1',
  'ice1', 'moss1', 'spore-moss1', 'basalt1', 'hotrock1', 'magmarock1', 'shale1', 'dirt1'];

const pageCache = new Map();
for (const name of want) {
  const r = byName.get(name);
  if (!r) { console.log(name, 'MISSING'); continue; }
  if (!pageCache.has(r.page)) {
    pageCache.set(r.page, decodePNG(path.join(base, pages[r.page].image)));
  }
  const img = pageCache.get(r.page);
  // Block.createIcons: image.get(width/2, height/2) — integer division
  const cx = r.left + (r.w >> 1), cy = r.top + (r.h >> 1);
  const o = (cy * img.wid + cx) * img.ch;
  const rgba = [img.data[o], img.data[o + 1], img.data[o + 2], img.ch === 4 ? img.data[o + 3] : 255];
  const hex = (v) => v.toString(16).padStart(2, '0');
  console.log(`${name.padEnd(24)} #${rgba.slice(0, 3).map(hex).join('')} a=${rgba[3]}  rgb(${rgba.slice(0, 3)})  page=${pages[r.page].image} rect=${r.left},${r.top},${r.w},${r.h}`);
}
