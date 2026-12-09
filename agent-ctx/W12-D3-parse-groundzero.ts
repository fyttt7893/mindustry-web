/**
 * W12-D3: parse groundZero.msav (serpulo) — extract meta tags (rules/waves JSON),
 * map dims, floor/ore/block statistics, core + spawn positions, core building items.
 * Mirrors SaveVersion.readMap byte layout (adapted from W10-A4a-parse-onset.ts).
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
const metaTags: Record<string, string> = {};
{
  const len = i32();
  const end = pos + len;
  const size = i16();
  for (let i = 0; i < size; i++) metaTags[utf()] = utf();
  pos = end;
}
for (const k of Object.keys(metaTags).sort()) {
  const v = metaTags[k];
  if (k === 'rules' || k === 'waves' || k === 'genfilters' || k === 'viewpos' || k === 'name' || k === 'width' || k === 'height' || k === 'wave' || k === 'wavetime' || k === 'oregen' || k === 'sectorPreset' || k === 'playerteam' || k === 'nocores') {
    console.log(`tag ${k}: ${v}`);
  }
}
// extract loadout + waves + spawn-related fields from rules JSON
try {
  const rules = JSON.parse(metaTags.rules ?? '{}');
  console.log('\nRULES FIELDS OF INTEREST:');
  for (const key of ['loadout', 'waves', 'waveSpacing', 'initialWaveSpacing', 'waveTeam', 'attackMode', 'winWave', 'sector', 'planet', 'env', 'fog', 'staticFog', 'limitMapArea', 'waveTimer', 'spawns', 'enemyCoreBuildReact', 'buildSpeedMultiplier', ' unitBuildSpeedMultiplier']) {
    if (key in rules) console.log(` rules.${key} =`, JSON.stringify(rules[key]).slice(0, 600));
  }
  console.log(' rules keys:', Object.keys(rules).sort().join(', '));
} catch (e) { console.log('rules parse fail', e); }

if (version >= 12) { const len = i32(); pos += len; }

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
    if (type === 1) names.forEach((n, j) => { blockNames[j] = n; });
  }
  pos = end;
}

// --- map region ---
{
  const len = i32();
  const end = pos + len;
  const width = u16();
  const height = u16();
  const n = width * height;
  console.log(`map ${width}x${height}`);
  const floorCounts = new Map<number, number>();
  const oreCounts = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const f = i16();
    const o = i16();
    const consec = u8();
    const total = 1 + consec;
    floorCounts.set(f, (floorCounts.get(f) ?? 0) + total);
    if (o !== 0) oreCounts.set(o, (oreCounts.get(o) ?? 0) + total);
    i += consec;
  }
  const show = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
    .map(([id, c]) => `#${id}=${c}`).join(' ');
  console.log('floor ids (top):', show(floorCounts));
  console.log('ore ids:', show(oreCounts));

  // block pass
  const shortChunks = version >= 4 && version <= 9;
  const blockCounts = new Map<string, number>();
  const cores: { name: string; x: number; y: number; chunkLen: number }[] = [];
  const otherBuildings: { name: string; x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const tileX = i % width, tileY = Math.trunc(i / width);
    const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    if (hadDataNew) { u8(); u8(); u8(); i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    if (name !== 'air') blockCounts.set(name, (blockCounts.get(name) ?? 0) + 1);
    if (hadEntity && isCenter) {
      const clen = shortChunks ? u16() : i32();
      if (clen > 100000 || clen < 0) { console.log(`SUSPECT chunk len ${clen} at tile ${i} (${tileX},${tileY}) name=${name} — desync!`); break; }
      const chunkStart = pos;
      pos += clen;
      if (name.includes('core')) cores.push({ name, x: tileX, y: tileY, chunkLen: clen });
      else otherBuildings.push({ name, x: tileX, y: tileY });
      if (name.includes('core')) {
        // chunk: revision byte, then readBase: health f, rot b, team b, [version b, enabled b, moduleBits ub], ItemModule...
        let p = chunkStart;
        const revision = data[p++];
        const health = data.readFloatBE(p); p += 4;
        const rot = data[p++];
        const team = data[p++];
        let versionB = 0, moduleBits = 1 | (1 << 3); // core: items only → moduleBits defaults 1|8
        let vOff = p;
        if ((rot & 0b10000000) !== 0) {
          versionB = data[p++];
          if (versionB >= 1) p++; // enabled byte
          if (versionB >= 2) moduleBits = data[p++];
        }
        console.log(`core @(${tileX},${tileY}) name=${name} rev=${revision} health=${health.toFixed(0)} team=${team} rot=${rot & 0x7f} bversion=${versionB} moduleBits=${moduleBits.toString(2)} chunk=${clen}B`);
        console.log('core chunk hex:', data.subarray(chunkStart, chunkStart + Math.min(clen, 64)).toString('hex'));
        if ((moduleBits & 1) !== 0) {
          // ItemModule.read: byte legacy flag? -> see ItemModule: read(read, legacy)
          const legacy = versionB === 0;
          console.log(` item module starts @${p} (legacy=${legacy}):`, data.subarray(p, p + 24).toString('hex'));
        }
      }
    } else if (!hadEntity && !hadDataNew) {
      // consecutives byte ONLY for entity-less, data-less tiles (non-center multiblock cells have NO consec byte)
      const consecutives = u8();
      if (name !== 'air') blockCounts.set(name, (blockCounts.get(name) ?? 0) + consecutives);
      i += consecutives;
    }
  }
  // Note: overlay spawn is stored in floor pass? No: 'spawn' is an overlay — in map region overlays are part of floor/ore ids.
  const showB = [...blockCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([n2, c]) => `${n2}=${c}`).join(' ');
  console.log('blocks (top):', showB);
  console.log('cores:', JSON.stringify(cores));
  console.log('other buildings (first 40):', JSON.stringify(otherBuildings.slice(0, 40)));
  // floor/ore id→name resolution (floors are blocks in the content list)
  const idName = (id: number) => blockNames[id] ?? `#${id}`;
  console.log('floor id→name:', [...floorCounts.keys()].sort((a, b) => (floorCounts.get(b) ?? 0) - (floorCounts.get(a) ?? 0)).map(id => `${idName(id)}=${floorCounts.get(id)}`).join(' '));
  console.log('ore id→name:', [...oreCounts.keys()].map(id => `${idName(id)}=${oreCounts.get(id)}`).join(' '));
  pos = end;
}
console.log('done. remaining bytes:', data.length - pos);
