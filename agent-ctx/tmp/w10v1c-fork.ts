/**
 * W10-V1c: parse fork.msav — dump cores, spawn points, ore clusters near the
 * core (for drill/conveyor placement planning) and wall layout around it.
 * Adapted from tmp/w10v1-parse-dark3.ts (block/floor/ore ids via content header).
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = '/home/z/my-project/public/assets/maps/default/fork.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const u8 = () => data[pos++];
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

const magic = data.toString('ascii', 0, 4); pos = 4;
if (magic !== 'MSAV') throw new Error('bad magic');
const version = i32();
console.log('save version:', version);

// meta
{
  const len = i32(); const end = pos + len;
  const size = i16();
  const tags: Record<string, string> = {};
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  console.log('meta:', JSON.stringify(tags, null, 0).slice(0, 600));
  pos = end;
}
if (version >= 12) { const len = i32(); pos += len; }

// content header → block id names
const blockNames: (string | null)[] = [null];
{
  const len = i32(); const end = pos + len;
  const mapped = u8();
  for (let i = 0; i < mapped; i++) {
    const type = u8(); const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    if (type === 1) names.forEach((n, j) => { blockNames[j] = n; });
  }
  pos = end;
}

// map region
const mapLen = i32();
const mapEnd = pos + mapLen;
const width = u16(); const height = u16();
const n = width * height;
console.log(`map ${width}x${height}`);

// pass 1: floor + ore
const floors = new Int16Array(n);
const ores = new Int16Array(n);
for (let i = 0; i < n; i++) {
  const f = i16(); const o = i16(); const consec = u8();
  for (let j = i; j <= i + consec && j < n; j++) { floors[j] = f; ores[j] = o; }
  i += consec;
}
const blockPassStart = pos;

// pass 2: blocks
type Blk = { x: number; y: number; name: string; team?: number };
const blocks: Blk[] = [];
const shortChunks = version >= 4 && version <= 9;
for (let i = 0; i < n; i++) {
  const bid = i16();
  const tileX = i % width; const tileY = Math.trunc(i / width);
  const name = blockNames[bid] ?? `?${bid}`;
  const packed = u8();
  const hadEntity = (packed & 1) !== 0;
  const hadDataNew = (packed & 4) !== 0;
  if (hadDataNew) { u8(); u8(); u8(); i32(); }
  let isCenter = true;
  if (hadEntity) isCenter = data[pos++] === 1;
  if (hadEntity && isCenter) {
    const clen = shortChunks ? u16() : i32();
    const chunk = data.subarray(pos, pos + clen);
    pos += clen;
    let team: number | undefined;
    // team byte: chunk layout = [revision][health f32][rot][team]... (rev>=1)
    try { team = chunk[6]; } catch { /* ignore */ }
    blocks.push({ x: tileX, y: tileY, name, team });
  } else if (!hadEntity && !hadDataNew) {
    const consecutives = u8();
    i += consecutives;
  }
}
console.log('block pass consumed:', pos, 'of', mapEnd);

// cores + spawns
for (const b of blocks) {
  if (b.name.includes('core') || b.name === 'spawn') console.log('BLD', b);
}

// ore census
const oreCount = new Map<string, number>();
for (let i = 0; i < n; i++) {
  const nm = ores[i] !== 0 ? blockNames[ores[i]] : null;
  if (nm) oreCount.set(nm, (oreCount.get(nm) ?? 0) + 1);
}
console.log('ore census:', [...oreCount.entries()].map(([k, v]) => `${k}=${v}`).join(' '));

// block id pass (ids only) — for ASCII dump
const blockPassIds = new Int16Array(n);
{
  let p2 = blockPassStart;
  const i16b = () => { const v = data.readInt16BE(p2); p2 += 2; return v; };
  const u8b = () => data[p2++];
  for (let i = 0; i < n; i++) {
    const bid = i16b();
    blockPassIds[i] = bid;
    const packed = u8b();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    if (hadDataNew) { u8b(); u8b(); u8b(); p2 += 4; }
    let isCenter = true;
    if (hadEntity) isCenter = data[p2++] === 1;
    if (hadEntity && isCenter) {
      const clen = shortChunks ? data.readUInt16BE(p2) : data.readInt32BE(p2);
      p2 += shortChunks ? 2 : 4; p2 += clen;
    } else if (!hadEntity && !hadDataNew) {
      const consecutives = u8b();
      i += consecutives;
    }
  }
}
function blockIdAt(x: number, y: number): string | null {
  const id = blockPassIds[y * width + x];
  return id !== 0 ? blockNames[id] : null;
}

// ASCII dump around the first core (39x27 tiles), T=core, #=wall/boulder, .=floor
// (NOTE: the shipped msav has NO ores — genfilters add them at runtime)
const core = blocks.find((b) => b.name.includes('core'));
if (core) {
  console.log(`\nASCII around core (${core.x},${core.y}) — 39x27:`);
  const coreSet = new Set(blocks.filter((b) => b.name.includes('core')).map((b) => `${b.x},${b.y}`));
  for (let dy = -13; dy <= 13; dy++) {
    let row = '';
    for (let dx = -19; dx <= 19; dx++) {
      const x = core.x + dx; const y = core.y + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) { row += ' '; continue; }
      if (coreSet.has(`${x},${y}`)) row += 'T';
      else {
        const bn = blockIdAt(x, y);
        row += bn ? (bn.includes('boulder') ? 'b' : '#') : '.';
      }
    }
    console.log(row);
  }
}
