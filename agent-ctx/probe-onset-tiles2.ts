import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const data = inflateSync(readFileSync('/home/z/my-project/public/assets/maps/erekir/onset.msav'));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

pos = 4;
const version = i32();
console.log('version', version, 'posAfterVersion', pos);

// meta region: [i32 len][payload]
const metaLen = i32();
console.log('meta region len', metaLen, 'meta starts', pos);
pos += metaLen;

// content region
const contentLen = i32();
const contentEnd = pos + contentLen;
console.log('content region len', contentLen, 'ends at', contentEnd);
const mapped = u8();
console.log('mapped types', mapped);
const typeNames = new Map<number, string[]>();
for (let i = 0; i < mapped; i++) {
  const type = u8();
  const total = u16();
  const names: string[] = [];
  for (let j = 0; j < total; j++) names.push(utf());
  typeNames.set(type, names);
}
console.log('after names pos', pos, 'expected end', contentEnd);
pos = contentEnd;

// patches region (v11+: between content and map)
const patchesLen = i32();
console.log('patches region len', patchesLen);
pos += patchesLen;

// map region
const mapLen = i32();
const mapEnd = pos + mapLen;
console.log('map region len', mapLen, 'ends at', mapEnd, 'file len', data.length);
const width = u16();
const height = u16();
console.log('map size', width, height);
const blocks = typeNames.get(1) ?? [];
const n = width * height;
const oreCounts = new Map<number, number>();
let targetInfo: string[] = [];
let i = 0;
while (i < n) {
  const x = i % width;
  const y = Math.trunc(i / width);
  const floorid = i16();
  const oreid = i16();
  const consec = u8();
  if (oreid !== 0) oreCounts.set(oreid, (oreCounts.get(oreid) ?? 0) + 1 + consec);
  if ((x === 265 || x === 266) && (y === 168 || y === 169)) {
    targetInfo.push(`(${x},${y}) floor=${blocks[floorid]} oreId=${oreid} ore=${blocks[oreid] ?? '(air/0)'} consec=${consec}`);
  }
  i += 1 + consec;
}
console.log('tiles walked', i, 'of', n, 'end pos', pos, 'mapEnd', mapEnd);
console.log('target tiles:', targetInfo.join(' | ') || 'not found');
console.log('ore ids used:', [...oreCounts.entries()].map(([id, c]) => `${blocks[id] ?? 'id' + id}:${c}`).join(', ') || 'NONE');
