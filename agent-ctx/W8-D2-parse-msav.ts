/**
 * W8-D2 probe: parse the floor/overlay RLE pass of a .msav map file directly
 * (standalone — no game imports) to determine whether ore overlay ids exist in
 * the FILE. Counts floor/ore id usage and prints the map's own content-header
 * block-name mapping for those ids.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/public/assets/maps/default/caldera.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

const magic = data.toString('ascii', 0, 4); pos = 4;
if (magic !== 'MSAV') throw new Error('bad magic ' + magic);
const version = i32();
console.log('save version:', version, 'file bytes:', data.length);
console.log('next 40 bytes:', Array.from(data.slice(pos, pos + 40)));

if (version < 12) {
  // v1-11: no patches region. But v1-3 legacy format has a DIFFERENT layout?
  // Probe: try meta as first region.
}

// regions: meta (string map), [v>=12 patches], content, map...
const region = (): string => {
  const len = i32();
  const start = pos;
  pos += len;
  return `region len=${len} @${start}`;
};

// --- meta region ---
try {
  const len = i32();
  const end = pos + len;
  const size = i16();
  const tags: Record<string, string> = {};
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  console.log('meta tags: name=%s width=%s height=%s (entries %d)', tags.name, tags.width, tags.height, size);
  for (const [k, v] of Object.entries(tags)) {
    console.log(`  tag ${k} = ${v.length > 120 ? v.slice(0, 120) + `… (${v.length} ch)` : v}`);
  }
  pos = end;
} catch (e) {
  console.log('meta parse failed:', (e as Error).message);
  process.exit(1);
}

if (version >= 12) {
  // patches region (v12 legacy / v13 asset-based)
  const len = i32();
  pos += len;
  console.log('patches skipped, len', len);
}

// --- content region ---
const blockNames: (string | null)[] = [null]; // id 0 = air by convention (not in header)
{
  const len = i32();
  const end = pos + len;
  const mapped = u8();
  const all: { type: number; names: string[] }[] = [];
  for (let i = 0; i < mapped; i++) {
    const type = u8();
    const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    all.push({ type, names });
  }
  for (const entry of all) {
    if (entry.type === 1) {
      // block type ordinal 1
      entry.names.forEach((n, j) => { blockNames[j] = n; });
    }
  }
  const blocks = all.find((a) => a.type === 1);
  console.log('content header block count:', blocks?.names.length);
  pos = end;
}

// --- map region: floor/overlay RLE pass + block pass ---
{
  const len = i32();
  const end = pos + len;
  const width = u16();
  const height = u16();
  const n = width * height;
  const floorCounts = new Map<number, number>();
  const oreCounts = new Map<number, number>();
  let tiles = 0;
  for (let i = 0; i < n; i++) {
    const floorid = i16();
    const oreid = i16();
    const consecutives = u8();
    const count = 1 + consecutives;
    floorCounts.set(floorid, (floorCounts.get(floorid) ?? 0) + count);
    if (oreid !== 0) oreCounts.set(oreid, (oreCounts.get(oreid) ?? 0) + count);
    tiles += count;
    i += consecutives;
  }
  console.log(`map ${width}x${height}, RLE tiles counted: ${tiles}`);
  console.log('--- floors (file id -> name x count) ---');
  for (const [id, c] of [...floorCounts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${id} -> ${blockNames[id] ?? '??'} x${c}`);
  }
  console.log('--- ores (file id -> name x count) ---');
  for (const [id, c] of [...oreCounts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${id} -> ${blockNames[id] ?? '??'} x${c}`);
  }

  // block pass (v4 short-chunk format)
  const blockCounts = new Map<number, number>();
  const legacy = version <= 3;
  const shortChunks = version >= 4 && version <= 9;
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const tileX = i % width;
    const tileY = Math.trunc(i / width);
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataOld = shortChunks && (packed & 2) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    if (hadDataNew) { u8(); u8(); u8(); i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    if (isCenter) blockCounts.set(bid, (blockCounts.get(bid) ?? 0) + 1);
    if (hadEntity) {
      if (isCenter) {
        // skip chunk (short chunk: ushort len; 10+: int len)
        const clen = shortChunks ? u16() : i32();
        pos += clen;
      }
    } else if (!hadDataNew) {
      if (hadDataOld) { u8(); } else {
        const consecutives = u8();
        const count = 1 + consecutives;
        blockCounts.set(bid, (blockCounts.get(bid) ?? 0) + count - 1);
        i += consecutives;
      }
    }
    void tileX; void tileY; void legacy;
  }
  console.log('--- blocks (file id -> name x approx count) ---');
  for (const [id, c] of [...blockCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
    console.log(`  ${id} -> ${blockNames[id] ?? '??'} x${c}`);
  }
  console.log('block pass consumed:', pos, 'of', end, '(remaining', end - pos, ')');
  pos = end;
}
