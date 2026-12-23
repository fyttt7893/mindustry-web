import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { importZipBytes, listMods, getLoadStates, initMods } from '@/game/mods/loader';
import { readZip } from '@/game/mods/loader/zip-reader';
import { parseManifest, parseModJson } from '@/game/mods/loader/manifest';
import { parseModContent, findManifestEntry } from '@/game/mods/loader/content-parser';

const files: [string, string][] = [
  ['mod.json', JSON.stringify({ name: 'synthetic-script-mod', displayName: 'S', version: '1.0', minGameVersion: '146' })],
  ['content/items/void-dust.json', JSON.stringify({ color: '8888ff', hardness: 2 })],
  ['content/blocks/void-forge.json', JSON.stringify({ type: 'GenericCrafter', size: 2, requirements: ['copper/60', 'void-dust/10'], category: 'crafting', craftTime: 90, outputItem: 'metaglass/2' })],
];
// reuse the smoke's zip builder (copy minimal)
const zip = buildZip(files);
const archive = readZip(zip);
console.log('direct parse:', JSON.stringify(parseModContent('synthetic-script-mod', archive)));
await importZipBytes(zip, 's.zip');
await initMods();
const st = getLoadStates().get('synthetic-script-mod');
console.log('state:', st == null ? 'NULL' : JSON.stringify({ loaded: st.loaded, error: st.error, items: st.content?.items, blocks: st.content?.blocks, errors: st.content?.errors }));
function buildZip(fs: [string, string][]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = []; const centrals: Uint8Array[] = []; const offsets: number[] = []; let offset = 0;
  const crc = (data: Uint8Array): number => { let c = ~0; for (let i = 0; i < data.length; i++) { c ^= data[i]!; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  for (const [name, text] of fs) {
    const nameBytes = encoder.encode(name); const data = encoder.encode(text);
    offsets.push(offset);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(12, 0x21, true);
    lv.setUint32(14, crc(data), true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30); local.set(data, 30 + nameBytes.length);
    locals.push(local); offset += local.length;
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(12, 0x21, true);
    cv.setUint32(16, crc(data), true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offsets[offsets.length - 1]!, true);
    central.set(nameBytes, 46);
    centrals.push(central);
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const l of locals) { out.set(l, pos); pos += l.length; }
  for (const c of centrals) { out.set(c, pos); pos += c.length; }
  const ev = new DataView(out.buffer, pos, 22);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, fs.length, true); ev.setUint16(10, fs.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  return out;
}
