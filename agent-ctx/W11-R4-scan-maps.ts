/**
 * W11-R4 probe: scan ALL vanilla v159.7 maps — per map: save version, meta tag
 * keys (+rules JSON keys), building-chunk histogram per block name with the
 * chunk revision byte, entities-region count. Standalone node:zlib.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync, readdirSync } from 'node:fs';

const base = '/home/z/mindustry-ref/mindustry/core/assets/maps';
const files: string[] = [];
for (const dir of ['default', 'erekir', 'serpulo']) {
  for (const f of readdirSync(`${base}/${dir}`)) if (f.endsWith('.msav')) files.push(`${dir}/${f}`);
}

for (const rel of files) {
 try {
  const data = inflateSync(readFileSync(`${base}/${rel}`));
  let pos = 0;
  const u8 = () => data[pos++];
  const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
  const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
  const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
  const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

  if (data.toString('ascii', 0, 4) !== 'MSAV') throw new Error('bad magic');
  pos = 4;
  const version = i32();

  // meta
  const tags: Record<string, string> = {};
  {
    const len = i32(); const end = pos + len;
    const size = i16();
    for (let i = 0; i < size; i++) tags[utf()] = utf();
    pos = end;
  }
  if (version >= 12) { const len = i32(); pos += len; }
  const blockNames: (string | null)[] = [null];
  {
    const len = i32(); const end = pos + len;
    const mapped = u8();
    for (let i = 0; i < mapped; i++) {
      const type = u8(); const total = u16();
      for (let j = 0; j < total; j++) { const nm = utf(); if (type === 1) blockNames[j] = nm; }
    }
    pos = end;
  }
  if (version === 11) { const len = i32(); const end = pos + len; const amount = u8(); for (let i = 0; i < amount; i++) { const plen = i32(); pos += plen; } pos = end; }

  // map region
  const shortChunks = version >= 4 && version <= 9;
  const legacyTiles = version <= 3;
  const hist = new Map<string, { n: number; rev: number }>();
  const readChunkRev = (): number => {
    const len = shortChunks ? u16() : i32();
    const rev = u8(); pos += len - 1;
    return rev;
  };
  {
    const len = i32(); const end = pos + len;
    const width = u16(); const height = u16(); const n = width * height;
    for (let i = 0; i < n; i++) {
      i16(); i16(); i += u8();
    }
    for (let i = 0; i < n; i++) {
      const bid = i16();
      const name = blockNames[bid] ?? `?${bid}`;
      if (legacyTiles) {
        // legacy: no packed byte; chunk if hasBuilding
        // (approximate: assume all v1-3 assets have no builds except core; skip detailed)
        break;
      }
      const packed = u8();
      const hadEntity = (packed & 1) !== 0;
      const hadDataOld = shortChunks && (packed & 2) !== 0;
      const hadDataNew = (packed & 4) !== 0;
      if (hadDataNew) { u8(); u8(); u8(); i32(); }
      let isCenter = true;
      if (hadEntity) isCenter = u8() !== 0;
      if (hadEntity && isCenter) {
        const key = name;
        const rev = readChunkRev();
        const e = hist.get(key) ?? { n: 0, rev };
        e.n++; hist.set(key, e);
      } else if (!hadEntity && hadDataOld) {
        u8();
      } else if (!hadEntity && !hadDataNew && !hadDataOld) {
        i += u8();
      }
    }
    pos = end;
  }
  // entities region (mapping + teams + world entities) — just count entities
  let entityCount = -1;
  {
    const len = i32(); const end = pos + len;
    const mapAmt = i16(); for (let i = 0; i < mapAmt; i++) { i16(); utf(); }
    const teamc = i32();
    for (let i = 0; i < teamc; i++) {
      i32(); const blocks = i32();
      for (let j = 0; j < blocks; j++) { i16(); i16(); i16(); i16(); /* config obj — best effort */ pos = end; break; }
      break; // can't safely skip config objects; bail
    }
    pos = end;
  }

  const rules = tags.rules ?? '';
  const objectivesMatch = rules.match(/objectives:\s*\[/);
  const objectivesLen = rules.match(/objectives:\s*\[([^\]]*)\]/)?.[1]?.split(/(?<=[,\]}])\s*(?=[A-Za-z])/).filter(Boolean).length;
  const planetMatch = rules.match(/planet:([A-Za-z]+)/)?.[1];
  console.log(`\n=== ${rel} v${version} ${tags.name ?? ''} ${tags.width}x${tags.height}`);
  console.log(`  tags: ${Object.keys(tags).sort().join(',')}`);
  console.log(`  rules objectives: ${objectivesMatch ? `present (~${objectivesLen ?? '?'} entries)` : 'absent'} planet=${planetMatch ?? '?'} rulesLen=${rules.length}`);
  const entries = [...hist.entries()].sort((a, b) => b[1].n - a[1].n);
  console.log(`  building chunks (${entries.reduce((s, [, v]) => s + v.n, 0)}): ` + entries.map(([k, v]) => `${k}:${v.n}(r${v.rev})`).join(' '));
 } catch (e) {
  console.log(`\n=== ${rel} FAILED: ${(e as Error).message}`);
 }
}
