/**
 * W22-J2 smoke: Java mod shim load path (bun, headless).
 * Builds a synthetic .jar (stored zip) with a hand-crafted .class file
 * (valid JVM constant pool) + a content/ item resource, imports it, runs
 * initMods() and asserts the downgrade contract:
 *   resources loaded, class metadata scanned, logic skipped, no crash.
 */
// ---- boot-order imports (browser-real entry order; same as W22-J1 smoke) ----
import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import {
  initMods, importZipBytes, getLoadStates, persistenceAvailable,
  detectJavaMod, readZip, scanJavaClasses, scanClassFile, javaShimRegistry,
  JAVA_SHIM_NOTE, JavaModStub, ShimItem, ShimBlock,
} from '@/game/mods/loader/index';
import { parseManifest, parseModJson } from '@/game/mods/loader/manifest';

// ---- base content graph (launcher.ts L301-309 order) ----
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load(); applyBlockBehaviors();

// ---- zip writer (STORED entries, CRC32) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i])! & 0xFF]! ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zip(files: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameB = enc.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameB.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true);
    lv.setUint16(4, 20, true);      // version needed
    lv.setUint16(6, 0, true);       // flags
    lv.setUint16(8, 0, true);      // method STORED
    lv.setUint16(10, 0, true);      // time
    lv.setUint16(12, 0x21, true);   // date (1996-01-01)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameB.length, true);
    local.set(nameB, 30);
    local.set(data, 30 + nameB.length);
    locals.push(local);
    const central = new Uint8Array(46 + nameB.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014B50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameB.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameB, 46);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(offset + cdSize + 22);
  let p = 0;
  for (const chunk of [...locals, ...centrals]) { out.set(chunk, p); p += chunk.length; }
  const eocd = p; // EOCD starts here (end of central directory)
  const ev = new DataView(out.buffer);
  ev.setUint32(eocd, 0x06054B50, true);
  ev.setUint16(eocd + 8, files.length, true);
  ev.setUint16(eocd + 10, files.length, true);
  ev.setUint32(eocd + 12, cdSize, true);
  ev.setUint32(eocd + 16, offset, true);
  return out;
}

// ---- hand-crafted .class file (JVM constant pool, JVMS §4) ----
function synthClass(): Uint8Array {
  const enc = new TextEncoder();
  const utf8 = (s: string): Uint8Array => { const b = enc.encode(s); const out = new Uint8Array(b.length + 2); new DataView(out.buffer).setUint16(0, b.length); out.set(b, 2); return out; };
  // tag-prefixed pool entries: [tag, ...payload]
  const entries: [number, ...Uint8Array[]][] = [
    [1, utf8('com/test/TestMod')],        // 1: this class name
    [1, utf8('mindustry/mod/Mod')],        // 2: superclass name
    [1, utf8('test-ore')],                 // 3: content-name literal
    [1, utf8('Test Ore Display')],         // 4: display literal
    [1, utf8('()V')],                      // 5: descriptor (must be filtered)
    [1, utf8('Code')],                     // 6: JVM noise (must be filtered)
    [7, new Uint8Array([0, 1])],           // 7: Class → utf8 slot 1
    [7, new Uint8Array([0, 2])],           // 8: Class → utf8 slot 2
    [1, utf8('Lcom/foo/Bar;')],            // 9: descriptor (must be filtered)
  ];
  const payloadLen = entries.reduce((s, [tag, ...parts]) => s + 1 + parts.reduce((a, b) => a + b.length, 0), 0);
  const out = new Uint8Array(10 + 2 + payloadLen + 6);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0xCAFEBABE);
  v.setUint16(4, 0);            // minor
  v.setUint16(6, 52);            // major (Java 8)
  v.setUint16(8, entries.length + 1); // pool count (slots 1..9)
  let p = 10;
  for (const [tag, ...parts] of entries) {
    out[p] = tag; p += 1;
    for (const part of parts) { out.set(part, p); p += part.length; }
  }
  v.setUint16(p, 0x0021); p += 2; // access_flags public super
  v.setUint16(p, 7); p += 2;       // this_class → slot 7
  v.setUint16(p, 8);               // super_class → slot 8
  return out;
}

const enc = new TextEncoder();
const modJson = enc.encode(JSON.stringify({
  name: 'Test Java Mod',
  displayName: 'Test Java Mod',
  author: 'smoke',
  version: '1.0',
  description: 'synthetic java mod for the W22-J2 shim smoke',
  main: 'com.test.TestMod',
  minGameVersion: '146',
  java: false, // detection must trigger via the .class payload anyway
}));
const itemJson = enc.encode(JSON.stringify({ name: 'Test Ore', description: 'smoke item' }));
const jar = zip([
  ['mod.json', modJson],
  ['com/test/TestMod.class', synthClass()],
  ['com/test/Broken.class', enc.encode('not a class file')], // malformed → unreadable path
  ['content/items/test-ore.json', itemJson],
]);
await Bun.write('/tmp/w22j2-test.jar', jar);

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) console.log(`  ok: ${label}${detail !== undefined ? ` (${String(detail)})` : ''}`);
  else { failures++; console.error(`  FAIL: ${label}${detail !== undefined ? ` — ${String(detail)}` : ''}`); }
}

// ---- scanner unit checks ----
const archive = readZip(jar);
const manifest = parseManifest(parseModJson(new TextDecoder().decode(archive.get('mod.json')!.data)));
const detection = detectJavaMod(archive, manifest);
check('detectJavaMod.java', detection.java);
check('detectJavaMod.mainClassFile', detection.mainClassFile === 'com/test/TestMod.class', detection.mainClassFile);
check('detectJavaMod.classFiles', detection.classFiles.length === 2, detection.classFiles.join(','));

const scan = scanJavaClasses(archive, detection);
check('scan.classes', scan.classes === 1, scan.classes);
check('scan.unreadable', scan.unreadable === 1, scan.unreadable);
check('scan.mainClassName', scan.mainClassName === 'com/test/TestMod', scan.mainClassName);
check('scan.mainSuperClass', scan.mainSuperClass === 'mindustry/mod/Mod', scan.mainSuperClass);
check('scan.constants contain display literal', scan.constants.includes('Test Ore Display'), JSON.stringify(scan.constants));
check('scan.contentHints', scan.contentHints.includes('test-ore'), JSON.stringify(scan.contentHints));
check('scan filters descriptors/noise', !scan.constants.includes('()V') && !scan.constants.includes('Code') && !scan.constants.some((s) => s.includes('Lcom/foo')));

const broken = scanClassFile(enc.encode('not a class file'));
check('scanClassFile malformed → null', broken === null);

// ---- shim stub API no-op checks ----
const stub = new JavaModStub('com.test.TestMod');
stub.init(); stub.loadContent(); stub.packSprites({ has: () => false, get: () => null });
stub.registerClientCommands({ register: () => undefined });
new ShimItem('test-ore');
new ShimBlock('test-block');
check('javaShimRegistry.mod', javaShimRegistry.mods.length === 1);
check('javaShimRegistry.items', javaShimRegistry.items[0]?.localName === 'test-ore');
check('javaShimRegistry.blocks', javaShimRegistry.blocks[0]?.localName === 'test-block');
javaShimRegistry.reset();

// ---- end-to-end: import + boot load ----
const main = async (): Promise<void> => {
  const { mod } = await importZipBytes(jar, 'test-java-mod.jar');
  check('stored.java flag', mod.java === true);
  await initMods();
  const state = getLoadStates().get(mod.internalName);
  check('state exists', state != null);
  check('state.loaded (no crash)', state?.loaded === true);
  check('state.error null', state?.error == null);
  check('state.notes[0] is the shim note', state?.notes?.[0] === JAVA_SHIM_NOTE, state?.notes?.[0]);
  check('state.notes mention main class', (state?.notes ?? []).some((n) => n.includes('com/test/TestMod')), state?.notes?.[1]);
  check('resources loaded: 1 item', state?.content?.items === 1, state?.content?.items);
  check('no content errors', (state?.content?.errors.length ?? 1) === 0);
  console.log(`notes: ${JSON.stringify(state?.notes)}`);
};

await main();
console.log(failures === 0 ? 'SMOKE PASS (persistent=' + persistenceAvailable() + ')' : `SMOKE FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
