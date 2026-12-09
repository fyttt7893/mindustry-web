/**
 * W12-A7 probe: parse serpulo/groundZero.msav fully — ground truth for
 * complaint #9 (Ground Zero map mismatch). Adapted from W10-A4a-parse-onset.ts.
 * Dumps: meta tags (rules/waves/genfilters), floor/ore/wall distributions,
 * building placements (name/x/y/team), spawn markers, wave list.
 * Standalone (node:zlib only), mirrors SaveVersion.readMap byte layout.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav';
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

// --- meta region ---
const tags: Record<string, string> = {};
{
  const len = i32();
  const end = pos + len;
  const size = i16();
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  pos = end;
}
console.log('meta tags:', Object.keys(tags).join(', '));
console.log('  name=%s author=%s width=%s height=%s', tags.name, tags.author, tags.width, tags.height);
for (const [k, v] of Object.entries(tags)) {
  if (k === 'rules' || k === 'waves' || k === 'genfilters' || k === 'research' || k === 'description') {
    console.log(`\n=== tag ${k} (${v.length} ch) ===`);
    console.log(v.length > 3000 ? v.slice(0, 3000) + '…' : v);
  }
}

if (version >= 12) {
  const len = i32();
  pos += len;
  console.log('\npatches skipped, len', len);
}

// --- content region ---
const blockNames: (string | null)[] = [null];
{
  const len = i32();
  const end = pos + len;
  const mapped = u8();
  for (let i = 0; i < mapped; i++) {
    const type = u8();
    const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    if (type === 1) { names.forEach((n, j) => { blockNames[j] = n; }); }
  }
  pos = end;
}
console.log('\nblock list entries:', blockNames.filter(Boolean).length);

if (version === 11) {
  const len = i32();
  pos += len;
}

// --- map region ---
const floorCount = new Map<string, number>();
const oreCount = new Map<string, number>();
const wallCount = new Map<string, number>();
const buildings: { name: string; x: number; y: number; team: number }[] = [];
const spawnPositions: { x: number; y: number }[] = [];
{
  const len = i32();
  const end = pos + len;
  const width = u16();
  const height = u16();
  const n = width * height;
  console.log(`\nmap ${width}x${height}`);
  for (let i = 0; i < n; i++) {
    const floorid = i16();
    const oreid = i16();
    const consecutives = u8();
    const floorName = blockNames[floorid] ?? `?${floorid}`;
    const oreName = oreid !== 0 ? (blockNames[oreid] ?? `?${oreid}`) : null;
    for (let j = i; j <= i + consecutives && j < n; j++) {
      floorCount.set(floorName, (floorCount.get(floorName) ?? 0) + 1);
      if (oreName !== null) {
        oreCount.set(oreName, (oreCount.get(oreName) ?? 0) + 1);
        if (oreName === 'spawn') spawnPositions.push({ x: j % width, y: Math.trunc(j / width) });
      }
    }
    i += consecutives;
  }
  // block pass
  const shortChunks = version >= 4 && version <= 9;
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const tileX = i % width;
    const tileY = Math.trunc(i / width);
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
      wallCount.set(name, (wallCount.get(name) ?? 0) + 1);
      // team byte at offset 6 ([0]=revision,[1..4]=health,[5]=rotation,[6]=team)
      if (chunk.length > 6) {
        const team = chunk[6]!;
        buildings.push({ name, x: tileX, y: tileY, team });
      } else {
        buildings.push({ name, x: tileX, y: tileY, team: -1 });
      }
    } else if (!hadEntity && !hadDataNew) {
      const consecutives = u8();
      if (name !== 'air') {
        wallCount.set(name, (wallCount.get(name) ?? 0) + 1 + consecutives);
      }
      i += consecutives;
    } else if (!hadEntity && hadDataNew) {
      wallCount.set(name, (wallCount.get(name) ?? 0) + 1);
    }
  }
  console.log('map region consumed:', pos, 'of', end);
}

const top = (m: Map<string, number>, label: string, k = 20): void => {
  const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  console.log(`\n--- ${label} (total ${total}) ---`);
  for (const [name, count] of sorted) console.log(`  ${name}: ${count}`);
};
top(floorCount, 'floors');
top(oreCount, 'ores/overlays');
top(wallCount, 'walls/blocks', 30);

console.log('\n--- buildings (name, x, y, team) ---');
for (const b of buildings) console.log(`  ${b.name} @ (${b.x}, ${b.y}) team=${b.team}`);

console.log(`\n--- spawn markers (overlay spawn) count=${spawnPositions.length} ---`);
for (const s of spawnPositions.slice(0, 40)) console.log(`  (${s.x}, ${s.y})`);
