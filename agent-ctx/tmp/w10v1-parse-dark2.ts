/**
 * W10-A4a probe: parse onset.msav (erekir) fully — extract all world-processor
 * building chunks + their logic code (Java LogicBlock write format:
 * int len + zlib(version 1 + int codeLen + code + int linkCount + links)).
 * Standalone (node:zlib only), mirrors SaveVersion.readMap byte layout.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/mindustry-ref/mindustry/core/assets/maps/erekir/onset.msav';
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
{
  const len = i32();
  const end = pos + len;
  const size = i16();
  const tags: Record<string, string> = {};
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  console.log('meta name=%s width=%s height=%s', tags.name, tags.width, tags.height);
  for (const [k, v] of Object.entries(tags)) {
    if (k === 'rules' || k === 'waves' || k === 'research') {
      console.log(`  tag ${k}: ${v.length > 300 ? v.slice(0, 300) + `… (${v.length} ch)` : v}`);
    }
  }
  pos = end;
}

if (version >= 12) {
  const len = i32();
  pos += len;
  console.log('patches skipped, len', len);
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
    if (type === 1) names.forEach((n, j) => { blockNames[j] = n; });
  }
  pos = end;
}

if (version === 11) {
  // Save11: patches AFTER content header, simplified string-only patches
  const len = i32();
  const end = pos + len;
  const amount = u8();
  for (let i = 0; i < amount; i++) {
    const plen = i32();
    pos += plen;
  }
  console.log('v11 patches skipped:', amount, 'entries, region len', len);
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
  for (let i = 0; i < n; i++) {
    i16(); // floor
    i16(); // ore
    const consecutives = u8();
    i += consecutives;
  }
  // block pass (W10-V1: dump tile data bytes at target tiles)
  const targets = new Set(['299,127','300,127','301,127','280,208','281,208','298,127','302,127','299,126','300,128','279,208','282,208','276,107','290,105','295,130','285,200']);
  for (let i = 0; i < n; i++) {
    if (pos < 0 || pos > 180338) { console.log('DESYNC at i=', i, 'pos=', pos); break; }
    const bid = i16();
    const tileX = i % width;
    const tileY = Math.trunc(i / width);
    const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    let d = -1, fd = -1, od = -1, ed = -1;
    if (hadDataNew) { d = u8(); fd = u8(); od = u8(); ed = i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    const key = tileX + ',' + tileY;
    if (targets.has(key) || name.includes('processor')) {
      console.log(`(${tileX},${tileY}) block=${name} data=${d} floorData=${fd} overlayData=${od} extra=${ed} entity=${hadEntity}`);
    }
    if (hadEntity && isCenter) {
      const clen = (version >= 4 && version <= 9) ? u16() : i32();
      pos += clen;
    }
  }
}

console.log('done');
