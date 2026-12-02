import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
const data = inflateSync(readFileSync('/home/z/mindustry-ref/mindustry/core/assets/maps/erekir/onset.msav'));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };
pos = 4; const version = i32();
{ const len = i32(); const end = pos + len; const size = i16(); for (let i = 0; i < size; i++) { utf(); utf(); } pos = end; }
if (version >= 12) { const len = i32(); pos += len; }
const blockNames: (string | null)[] = [null];
{ const len = i32(); const end = pos + len; const mapped = u8(); for (let i = 0; i < mapped; i++) { const type = u8(); const total = u16(); const names: string[] = []; for (let j = 0; j < total; j++) names.push(utf()); if (type === 1) names.forEach((n, j) => { blockNames[j] = n; }); } pos = end; }
if (version === 11) { const len = i32(); const end = pos + len; const amount = u8(); for (let i = 0; i < amount; i++) { const plen = i32(); pos += plen; } pos = end; }
{ const len = i32(); const end = pos + len; const width = u16(); const height = u16(); const n = width * height;
  for (let i = 0; i < n; i++) { i16(); i16(); const c = data[pos++]; i += c; }
  const targets = new Set(['299,127','300,127','301,127','280,208','281,208','298,127','302,127','299,126','300,128','279,208','282,208','299,209','276,107','290,105']);
  for (let i = 0; i < n; i++) {
    const bid = i16(); const tileX = i % width; const tileY = Math.trunc(i / width);
    const packed = data[pos++];
    const hadEntity = (packed & 1) !== 0;
    const hadData = (packed & 4) !== 0;
    let d = -1, fd = -1, od = -1, ed = -1;
    if (hadData) { d = data[pos++]; fd = data[pos++]; od = data[pos++]; ed = i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    const key = tileX + ',' + tileY;
    if (targets.has(key) || (blockNames[bid] ?? '').includes('processor')) {
      console.log(`(${tileX},${tileY}) block=${blockNames[bid] ?? '?' + bid} data=${d} floorData=${fd} overlayData=${od} extra=${ed} entity=${hadEntity}`);
    }
    if (hadEntity && isCenter) {
      const clen = i32(); pos += clen;
    }
  }
}
