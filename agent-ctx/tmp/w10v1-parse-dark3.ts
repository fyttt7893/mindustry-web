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
  // block pass
  const shortChunks = version >= 4 && version <= 9;
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const tileX = i % width;
    const tileY = Math.trunc(i / width);
    const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    let dByte = -1, fdByte = -1;
    if (hadDataNew) { dByte = u8(); fdByte = u8(); u8(); i32(); }
    if (['299,127','300,127','301,127','280,208','281,208','298,127','302,127','299,126','300,128','279,208','282,208','276,107','290,105','295,130','285,200'].includes(tileX + ',' + tileY)) {
      console.log(`DATA (${tileX},${tileY}) block=${name} data=${dByte} floorData=${fdByte} entity=${hadEntity}`);
    }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    if (hadEntity && isCenter) {
      const clen = shortChunks ? u16() : i32();
      const chunk = data.subarray(pos, pos + clen);
      pos += clen;
      if (name.includes('processor') || name === 'world-cell' || name.includes('message') || name === 'switch') {
        seen.set(name, (seen.get(name) ?? 0) + 1);
        console.log(`\n=== ${name} @ (${tileX}, ${tileY}) chunk=${clen}B ===`);
        // parse building chunk: Building.readBase
        let p = 0;
        const rf = () => { const v = chunk.readFloatBE(p); p += 4; return v; };
        const rb = () => chunk[p++];
        const ri = () => { const v = chunk.readInt32BE(p); p += 4; return v; };
        const health = rf();
        const rot = rb();
        const team = rb();
        let versionB = 0;
        if ((rot & 0b10000000) !== 0) {
          versionB = rb();
          let moduleBits = rb();
          if (versionB >= 1) rb(); // enabled
          console.log(`  health=${health.toFixed(0)} team=${team} rot=${rot & 0x7f} bver=${versionB} modules=${moduleBits}`);
          // read modules per bitmask — we must know which. For processors: no items/power/liquids normally.
          // module bits: 1=items, 2=power, 4=liquids, 16=timeScale, 32=lastDisabler
          // We can't generically skip module bodies; but processors have none of them. Assume 0 here, verify by parse success.
          if (versionB <= 2) rb();
          if (versionB >= 3) { rb(); rb(); }
          if (versionB >= 4) { const v = Number(chunk.readBigInt64BE(p)); p += 8; void v; }
        } else {
          console.log(`  health=${health.toFixed(0)} team=${team} rot=${rot} (legacy)`);
          rb(); // legacy consume bool
        }
        // now the building-specific read: LogicBuild — version byte? Java: read version via this.version()
        // Building.readAll: readBase then read(read, revision) where revision is the CHUNK's first byte...
        // Actually in saveio the chunk begins with revision byte b(), then readAll. Let me redo: chunk[0] is revision!
        console.log('  first bytes:', Array.from(chunk.slice(0, 24)));
        if (name.includes('processor')) {
          try {
            // Java LogicBuild.read: revision = chunk[0]; if revision >= 1 → int len + zlib config
            // But wait — the revision is consumed by saveio before readAll. Chunk starts with revision? No:
            // SaveVersion.readMap: readChunkReads → input.b() = revision, then tile.build.readAll(input, revision).
            // So chunk[0] = revision.
            const rev = chunk[0];
            console.log('  revision:', rev);
            // The building body from offset 1: readBase consumed above was WRONG (started at 0).
            // Re-parse from offset 1:
            p = 1;
            const rf2 = () => { const v = chunk.readFloatBE(p); p += 4; return v; };
            const rb2 = () => chunk[p++];
            const ri2 = () => { const v = chunk.readInt32BE(p); p += 4; return v; };
            rf2(); // health
            const rot2 = rb2();
            const team2 = rb2();
            let vb = 0;
            let modules = 0;
            if ((rot2 & 0b10000000) !== 0) {
              vb = rb2();
              if (vb >= 1) rb2();
              if (vb >= 2) modules = rb2();
              if (vb <= 2) rb2();
              if (vb >= 3) { rb2(); rb2(); }
              if (vb >= 4) p += 8;
            } else {
              rb2();
            }
            console.log(`  team=${team2} bver=${vb} modules=${modules} — body p=${p}`);
            if (rev >= 1) {
              const len2 = ri2();
              const blob = chunk.subarray(p, p + len2);
              p += len2;
              const inner = inflateSync(blob);
              let q = 0;
              const iver = inner[q++];
              const codeLen = inner.readInt32BE(q); q += 4;
              const code = inner.toString('utf8', q, q + codeLen); q += codeLen;
              const linkCount = inner.readInt32BE(q); q += 4;
              const links: string[] = [];
              for (let li = 0; li < linkCount; li++) {
                const l = inner.readUInt16BE(q); q += 2;
                const nm = inner.toString('utf8', q, q + l); q += l;
                const x = inner.readInt16BE(q); q += 2;
                const y = inner.readInt16BE(q); q += 2;
                links.push(`${nm}@(${x},${y})`);
              }
              console.log(`  configVersion=${iver} codeLen=${codeLen} links=[${links.join(', ')}]`);
              // tail fields (Java LogicBuild.read): varcount, memory, ipt, tag, iconTag, waits, accumulator
              console.log(`  tail after config (p=${p}/${chunk.length}):`, Array.from(chunk.slice(p)));
              const varcount = ri2();
              console.log(`  varcount=${varcount}`);
              for (let vi = 0; vi < varcount; vi++) {
                // readUTF name + TypeIO.readObjectBoxed — dump raw bytes to inspect
                const slen = chunk.readUInt16BE(p);
                console.log(`   var[${vi}] name@${p} slen=${slen}:`, Array.from(chunk.slice(p, p + slen + 2 + 24)));
                // cannot generically skip; break out
                break;
              }
              if (varcount === 0) {
                const memory = ri2();
                console.log(`  memory=${memory}`);
                const ipt = chunk.readInt16BE(p); p += 2;
                console.log(`  ipt=${ipt}`);
                const tagExists = chunk[p++];
                let tag: string | null = null;
                if (tagExists !== 0) {
                  const tl = chunk.readUInt16BE(p); p += 2;
                  tag = chunk.toString('utf8', p, p + tl); p += tl;
                }
                const iconTag = chunk.readUInt16BE(p); p += 2;
                const waits = chunk.readUInt16BE(p); p += 2;
                console.log(`  tag=${JSON.stringify(tag)} iconTag=${iconTag} waits=${waits}`);
                p += waits * 6;
                const accumulator = chunk.readFloatBE(p); p += 4;
                console.log(`  accumulator=${accumulator} — consumed ${p}/${chunk.length}`);
              }
              console.log('  --- CODE ---');
              console.log(code.split('\n').map((l) => '    ' + l).join('\n'));
              console.log('  --- END CODE ---');
            } else {
              console.log('  (revision 0 — legacy string config)');
            }
          } catch (e) {
            console.log('  config parse failed:', (e as Error).message);
          }
        }
      }
    } else if (!hadEntity && !hadDataNew) {
      const consecutives = u8();
      i += consecutives;
    }
  }
  console.log('\n--- logic-family blocks seen ---');
  for (const [k, v] of seen) console.log(`  ${k} x${v}`);
  console.log('block pass consumed:', pos, 'of', end);
}
