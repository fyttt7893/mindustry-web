/**
 * W11-R4 probe: exact walk of vanilla building chunks (verifies the port's
 * read chain consumes them byte-exactly). Default target: Onset breach chunks
 * (ItemTurret rev 2). Usage: npx tsx agent-ctx/W11-R4-breach-walk.ts [map] [blockName]
 * Mirrors SaveVersion.readMap framing + BuildingComp.writeBase/module formats.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const mapPath = process.argv[2] ?? '/home/z/mindustry-ref/mindustry/core/assets/maps/erekir/onset.msav';
const want = process.argv[3] ?? 'breach';
const data = inflateSync(readFileSync(mapPath));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const f32 = () => { const v = data.readFloatBE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

pos = 4;
const version = i32();
console.log(`${mapPath} v${version}`);
{ const len = i32(); pos += len; } // meta
if (version >= 12) { const len = i32(); pos += len; } // patches
const blockNames: (string | null)[] = [null];
{ const len = i32(); const end = pos + len; const mapped = u8();
  for (let i = 0; i < mapped; i++) { const type = u8(); const total = u16();
    for (let j = 0; j < total; j++) { const nm = utf(); if (type === 1) blockNames[j] = nm; } }
  pos = end; }
if (version === 11) { const len = i32(); pos += len; } // v11: patches AFTER content
{ const len = i32(); const end = pos + len; // map region
  const width = u16(), height = u16(); const n = width * height;
  for (let i = 0; i < n; i++) { i16(); i16(); i += u8(); } // floor/overlay RLE
  const shortChunks = version >= 4 && version <= 9;
  let found = 0;
  for (let i = 0; i < n; i++) {
    const bid = i16(); const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    if (hadDataNew) { u8(); u8(); u8(); i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = u8() !== 0;
    if (hadEntity && isCenter) {
      const clen = shortChunks ? u16() : i32(); const cend = pos + clen;
      if (name === want) {
        const rev = u8();
        const health = f32(); const rot = u8(); const team = u8(); const bver = u8(); const enabled = u8(); const mods = u8();
        let m = mods; let desc = `rev${rev} hp${health.toFixed(0)} rot${rot & 0x7f} team${team} bver${bver} en${enabled} mods${m.toString(2).padStart(8, '0')}`;
        if ((m & 1) !== 0) { const c = i16(); for (let k = 0; k < c; k++) { i16(); i32(); } desc += ` items=${c}`; }
        if ((m & 2) !== 0) { const c = i16(); for (let k = 0; k < c; k++) i32(); f32(); desc += ` power(links=${c})`; }
        if ((m & 4) !== 0) { const c = i16(); for (let k = 0; k < c; k++) { i16(); f32(); } desc += ` liq=${c}`; }
        if ((m & 16) !== 0) { f32(); f32(); desc += ' timescale'; }
        if ((m & 32) !== 0) { i32(); desc += ' disabler'; }
        if (bver <= 2) { u8(); }
        if (bver >= 3) { desc += ` eff=${u8()},${u8()}`; }
        if (bver === 4) { i32(); i32(); desc += ' visflags'; }
        // --- block-specific body starts here (add per-class walks as needed) ---
        if (name === 'breach') { // ItemTurret: Turret f/f + b count + (s,s)*
          const reload = f32(); const trotation = f32();
          const cnt = u8(); desc += ` reload=${reload.toFixed(1)} rot=${trotation.toFixed(1)} ammo=${cnt}`;
          for (let k = 0; k < cnt; k++) desc += ` [item${i16()} x${i16()}]`;
        } else {
          desc += ` (body NOT walked — ${cend - pos} bytes)`;
          pos = cend;
        }
        console.log(`${name}: ${desc}`);
        console.log(`  consumed ${pos}/${cend} (${cend - pos} left)${pos > cend ? ' !!!OVERREAD' : ''}`);
        found++;
      } else pos = cend;
    } else if (!hadEntity && !hadDataNew) { i += u8(); }
  }
  if (found === 0) console.log(`no '${want}' chunks found`);
  pos = end; }
