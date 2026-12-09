/** Probe the onset.msav raw tile data: what ore-overlay ids do tiles use? */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = '/home/z/my-project/public/assets/maps/erekir/onset.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

const magic = data.toString('ascii', 0, 4); pos = 4;
const version = i32();
console.log('version', version);

// meta region
{
  const len = i32();
  pos += len;
}
if (version >= 12) { const len = i32(); pos += len; }

// content region — collect ALL type/name pairs
const typeNames: Map<number, string[]> = new Map();
{
  const len = i32();
  const end = pos + len;
  const mapped = u8();
  for (let i = 0; i < mapped; i++) {
    const type = u8();
    const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    typeNames.set(type, names);
  }
  pos = end;
}
const blocks = typeNames.get(1) ?? [];
console.log('header block count:', blocks.length);
const oreWallIdx = blocks.map((n, i) => [n, i] as const).filter(([n]) => n && n.includes('ore-wall'));
console.log('ore-wall entries in header:', JSON.stringify(oreWallIdx));
console.log('ore-beryllium header idx:', blocks.indexOf('ore-beryllium'));

// map region: width height then floor triples (floor, ore, consec) then blocks
{
  const len = i32();
  const end = pos + len;
  const width = u16();
  const height = u16();
  const n = width * height;
  console.log('map size', width, height, 'region bytes', len);
  const oreCounts = new Map<number, number>();
  let target = null;
  let i = 0;
  while (i < n) {
    const floorid = i16();
    const oreid = i16();
    const consec = u8();
    if (oreid !== 0) oreCounts.set(oreid, (oreCounts.get(oreid) ?? 0) + 1 + consec);
    const x = i % width;
    const y = Math.trunc(i / width);
    if (x === 265 && (y === 168 || y === 169) && !target) {
      target = { x, y, floorid, floor: blocks[floorid], oreid, ore: blocks[oreid] ?? '(0)' };
    }
    i += 1 + consec;
  }
  console.log('target tile:', JSON.stringify(target));
  const oreSummary = [...oreCounts.entries()].map(([id, c]) => `${blocks[id] ?? 'id' + id}:${c}`).join(', ');
  console.log('ore ids used across map:', oreSummary || 'NONE');
  pos = end;
}
