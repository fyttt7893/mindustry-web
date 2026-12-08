import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
const data = inflateSync(readFileSync('public/assets/maps/serpulo/groundZero.msav'));
let pos = 4; // skip MSAV magic
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const u8 = () => data[pos++];
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };
const version = i32();
// meta region
{ const len = i32(); const end = pos + len; const size = i16(); for (let i = 0; i < size; i++) { utf(); utf(); } pos = end; }
// v13 patches
{ const len = i32(); pos += len; }
// content region: [len][mapped...]
const clen = i32();
const cend = pos + clen;
const mapped = u8();
const blockNames: string[] = [];
for (let i = 0; i < mapped; i++) {
  const type = u8(); const total = u16(); const names: string[] = [];
  for (let j = 0; j < total; j++) names.push(utf());
  if (type === 1) blockNames.push(...names);
}
pos = cend;
console.log('v' + version, 'block content entries:', blockNames.length, '| id1..5:', blockNames.slice(1, 6).join(','));

// decode png (same as before)
const b = readFileSync('public/assets/sprites/block_colors.png');
let p2 = 8, wid = 0, hei = 0, bitdepth = 0, coltype = 0;
const idat: Buffer[] = [];
while (p2 < b.length) {
  const len = b.readUInt32BE(p2); const type = b.toString('ascii', p2 + 4, p2 + 8);
  const d = b.subarray(p2 + 8, p2 + 8 + len);
  if (type === 'IHDR') { wid = d.readUInt32BE(0); hei = d.readUInt32BE(4); bitdepth = d[8]; coltype = d[9]; }
  else if (type === 'IDAT') idat.push(d);
  p2 += 12 + len;
  if (type === 'IEND') break;
}
const raw = inflateSync(Buffer.concat(idat));
const ch = coltype === 6 ? 4 : coltype === 2 ? 3 : 1;
const stride = wid * ch;
const out = Buffer.alloc(wid * ch);
let p = 0;
for (let y = 0; y < hei; y++) {
  const filter = raw[p++];
  const row = raw.subarray(p, p + stride); p += stride;
  const prev = out.subarray((y - 1) * stride, y * stride);
  const cur = out.subarray(y * stride, (y + 1) * stride);
  for (let x = 0; x < stride; x++) {
    const a = x >= ch ? cur[x - ch] : 0, bb = y > 0 ? prev[x] : 0, c = (x >= ch && y > 0) ? prev[x - ch] : 0;
    let v = row[x];
    if (filter === 1) v += a; else if (filter === 2) v += bb; else if (filter === 3) v += (a + bb) >> 1; else if (filter === 4) {
      const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c);
      v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c);
    }
    cur[x] = v & 0xff;
  }
}
function px(i: number): number {
  const o = i * ch;
  return ((out[o] << 24) | (out[o+1] << 16) | (out[o+2] << 8) | (coltype === 6 ? out[o+3] : 0xff)) >>> 0;
}
const mapioSrc = readFileSync('src/game/mindustry/io/mapio.ts', 'utf8');
const t0 = mapioSrc.indexOf('const BLOCK_MAP_COLOR_DATA');
const tableSrc = mapioSrc.slice(t0, mapioSrc.indexOf('`;', t0));
const table = new Map<string, number>();
for (const token of tableSrc.split(/[,\n]/)) {
  const entry = token.trim(); if (!entry) continue;
  const idx = entry.indexOf(':'); if (idx <= 0) continue;
  const v = parseInt(entry.slice(idx + 1), 16);
  if (Number.isNaN(v) || v === 0) continue;
  table.set(entry.slice(0, idx), v);
}
let mism = 0, checked = 0, missing = 0;
for (let i = 0; i < Math.min(wid, blockNames.length); i++) {
  const c = px(i);
  if (c === 0 || c === 0xff) continue;
  const name = blockNames[i];
  checked++;
  const port = table.get(name);
  if (port === undefined) { missing++; if (missing < 10) console.log('MISSING:', i, name, c.toString(16)); continue; }
  if ((c & 0xffffff00) !== (port & 0xffffff00)) { mism++; if (mism < 10) console.log(`MISMATCH ${i} ${name}: png ${c.toString(16)} port ${port.toString(16)}`); }
}
console.log(`checked ${checked} colored entries: ${mism} mismatches, ${missing} missing`);
for (const n of ['snow','basalt','ice','snow-wall','dune-wall','ice-wall','snow-pine','ore-copper','ore-lead','ore-scrap','hotrock','magmarock','metal-floor','metal-floor-damaged','deep-water','darksand-water','spawn','snow-boulder','basalt-boulder','stone-wall','sand-floor','darksand','stone','dune-wall','shale-boulder','sand-boulder','ice-snow']) {
  const id = blockNames.indexOf(n);
  if (id < 0) { console.log(n, 'NOT FOUND'); continue; }
  const c = px(id); const port = table.get(n);
  const status = port !== undefined && (c & 0xffffff00) === (port & 0xffffff00) ? 'OK' : (c === 0 || c === 0xff ? 'SKIP(uncolored)' : 'DIFF');
  console.log(n.padEnd(21), 'id', String(id).padStart(3), 'png', c.toString(16).padStart(8, '0'), 'port', (port ?? 0).toString(16).padStart(8, '0'), status);
}
