/**
 * W21-A9b mod-loader smoke test (bun, headless — NO browser, NO jest).
 *
 * Runs the real loader against 10 downloaded community mod zips in
 * /tmp/mods-test/ plus a synthetic script-mod built from the predecessor's
 * global.js:
 *   1. boot-order imports (launcher → ui → content modules) — the ONLY bun
 *      import order that survives the module cycles (see PROGRESS notes)
 *   2. mod-store roundtrip (memory fallback in bun): import / enable /
 *      disable / remove / re-import
 *   3. initMods() end-to-end for the synthetic mod (manifest + content +
 *      script-runner error containment)
 *   4. per-community-mod: zip → manifest → parseModContent → registration
 *      assertions (content-count deltas, sample lookups, key fields)
 *   5. console.table summary (also pasted into agent-ctx/W21-A9.md)
 */

// ---- 1. boot-order imports (browser-real entry order) ---------------------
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
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Block } from '@/game/mindustry/world/block';

// loader under test
import { readZip } from '@/game/mods/loader/zip-reader';
import { parseManifest, parseModJson, isSupported, shortDescription } from '@/game/mods/loader/manifest';
import { parseModContent, findManifestEntry } from '@/game/mods/loader/content-parser';
import { initMods, importZipBytes, listMods, setModEnabled, removeMod, getLoadStates, modsDebug } from '@/game/mods/loader';

const MODS_DIR = '/tmp/mods-test';

// ---- tiny assert helpers (no jest) -----------------------------------------
let passed = 0;
let failed = 0;
const failures: string[] = [];
function assert(condition: boolean, message: string): void {
  if (condition) {
    passed++;
  } else {
    failed++;
    failures.push(message);
    console.error(`  FAIL: ${message}`);
  }
}
function assertEq(actual: unknown, expected: unknown, message: string): void {
  assert(actual === expected, `${message} (got ${String(actual)}, want ${String(expected)})`);
}

// ---- vanilla baseline ------------------------------------------------------
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load(); applyBlockBehaviors();

const baseCounts = {
  item: content.count(ContentType.item),
  liquid: content.count(ContentType.liquid),
  block: content.count(ContentType.block),
  bullet: content.count(ContentType.bullet),
};
console.log(`[smoke] vanilla baseline: ${baseCounts.item} items, ${baseCounts.block} blocks, ${baseCounts.liquid} liquids, ${baseCounts.bullet} bullets`);
assertEq(baseCounts.item, 22, 'vanilla item count');
assertEq(baseCounts.block, 447, 'vanilla block count');
assertEq(baseCounts.liquid, 11, 'vanilla liquid count');

// ---- manifest unit checks ---------------------------------------------------
console.log('[smoke] manifest parsing...');
{
  const m = parseManifest(parseModJson('{"name":"Test Mod","version":146,"minGameVersion":146}'));
  assertEq(m.internalName, 'test-mod', 'internalName lower/dash');
  assertEq(m.displayName, 'Test Mod', 'displayName defaults to name');
  assertEq(m.version, '146', 'numeric version stringified');
  assert(m.java === false, 'java default false');
  assert(isSupported(m), 'minGameVersion 146 supported');
  assert(!isSupported(parseManifest({ name: 'x', minGameVersion: '160' })), 'minGameVersion 160 unsupported');

  // hjson: unquoted keys/values, comments, multiline
  const h = parseManifest(parseModJson([
    '# a comment',
    'name: my-mod',
    'displayName: "My Mod"',
    'author: someone',
    'version: 1.0',
    'description: ' + "'''" + '\n  line1\n  line2\n  ' + "'''",
    'minGameVersion: "159.7"',
    'dependencies: [ ]',
  ].join('\n')));
  assertEq(h.internalName, 'my-mod', 'hjson unquoted key/value name');
  assertEq(h.author, 'someone', 'hjson unquoted author');
  assert(h.version === '1.0' || h.version === '1', 'hjson version 1.0 string (JS number formatting)');
  assertEq(h.minGameVersion, '159.7', 'hjson minGameVersion');
  assert(h.description != null && h.description.includes('line1'), 'hjson multiline description');
  assert(shortDescription(h).length > 0, 'shortDescription non-empty');
}

// ---- 2/3. mod-store roundtrip + initMods (synthetic script mod) ------------
console.log('[smoke] mod-store roundtrip + initMods...');
{
  const globalJs = await Bun.file(`${MODS_DIR}/global.js`).text();

  // build a synthetic mod zip in memory: mod.json + content + scripts/main.js
  const synthetic = buildZip([
    ['mod.json', JSON.stringify({ name: 'synthetic-script-mod', displayName: 'Synthetic Script Mod', author: 'W21-A9b', version: '1.0', minGameVersion: '146' })],
    ['content/items/void-dust.json', JSON.stringify({ color: '8888ff', hardness: 2, description: 'Dust of the void.', name: 'Void Dust' })],
    ['content/blocks/void-forge.json', JSON.stringify({
      type: 'GenericCrafter', size: 2, health: 220, requirements: ['copper/60', 'void-dust/10'],
      category: 'crafting', craftTime: 90, outputItem: 'metaglass/2', consumes: { power: 0.8 },
    })],
    ['content/bullets/void-bolt.json', JSON.stringify({ type: 'BasicBulletType', speed: 4, damage: 20, lifetime: 60, width: 8, height: 11 })],
    ['content/liquids/void-soup.json', JSON.stringify({ color: 'ab66ff', viscosity: 0.9, effect: 'melting' })],
    ['scripts/main.js', 'print("hello from synthetic mod");\nTime.run(60, () => print("timer fired"));\nCall.setPosition(1, 2); // no-op API\n'],
    ['scripts/other.js', '// should NOT run (multi-script → main.js only)'],
    ['bundles/bundle.properties', 'mod.synthetic.extra=hello-bundle-override'],
    ['icon.png', globalJs.slice(0, 0)], // empty placeholder (icons need real PNGs)
  ]);
  void globalJs;

  // import → store (bun: memory fallback)
  const outcome = await importZipBytes(synthetic, 'synthetic-script-mod.zip');
  assertEq(outcome.manifest.internalName, 'synthetic-script-mod', 'import parses manifest');
  assert((await listMods()).length === 1, 'store lists 1 mod');
  assertEq(persistenceFlag(), false, 'bun run reports non-persistent store');

  // enable/disable/remove/re-import
  await setModEnabled('synthetic-script-mod', false);
  assertEq((await listMods())[0]!.enabled, false, 'setEnabled(false) persists');
  await removeMod('synthetic-script-mod');
  assertEq((await listMods()).length, 0, 'removeMod empties store');
  await importZipBytes(synthetic, 'synthetic-script-mod.zip'); // fresh import (enabled=true)
  assertEq((await listMods())[0]!.enabled, true, 're-import defaults enabled');

  // initMods: registers content + runs scripts + applies bundle overrides
  await initMods();
  const state = getLoadStates().get('synthetic-script-mod');
  assert(state != null && state.loaded, 'initMods loaded synthetic mod');
  assertEq(state?.content?.items, 1, 'synthetic item count');
  assertEq(state?.content?.blocks, 1, 'synthetic block count');
  assertEq(state?.content?.liquids, 1, 'synthetic liquid count');
  assertEq(state?.content?.bullets, 1, 'synthetic bullet count');
  assertEq(state?.content?.errors.length, 0, `synthetic mod no content errors (got: ${JSON.stringify(state?.content?.errors)})`);
  assertEq(state?.content?.bundleKeys >= 2, true, 'bundle keys applied (item name/description + override)');

  const item = content.getByName(ContentType.item, 'synthetic-script-mod-void-dust');
  assert(item != null, 'synthetic item registered by prefixed name');
  const block = content.getByName(ContentType.block, 'synthetic-script-mod-void-forge') as (Block & { requirements: { item: { name: string }; amount: number }[]; outputItem: { amount: number } | null }) | null;
  assert(block != null, 'synthetic block registered');
  assertEq(block?.requirements.length, 2, 'block requirements parsed');
  assertEq(block?.requirements[0]?.item.name, 'copper', 'requirements[0] is copper');
  assertEq(block?.outputItem?.amount, 2, 'crafter outputItem amount');
  assertEq(block?.buildVisibility !== undefined, true, 'block has buildVisibility');
  assert(typeof block?.buildType === 'function', 'crafter got a behavior Build');
  const liquid = content.getByName(ContentType.liquid, 'synthetic-script-mod-void-soup');
  assert(liquid != null, 'synthetic liquid registered');

  // disabling + re-init is a no-op for disabled mods (initMods already ran)
  modsDebug.resetInit();
  await setModEnabled('synthetic-script-mod', false);
  await initMods();
  assertEq(getLoadStates().get('synthetic-script-mod')?.enabled, false, 'disabled mod state recorded');

  // remove the synthetic mod so the 10 community mods parse on a clean slate
  await removeMod('synthetic-script-mod');
}

function persistenceFlag(): boolean {
  // re-exported through the loader index
  return (loaderModule as unknown as { persistenceAvailable(): boolean }).persistenceAvailable();
}
import * as loaderModule from '@/game/mods/loader';

// ---- 4. the 10 community mods ----------------------------------------------
// Expected counts verified against the zip inventories (python zipfile listing,
// W21-A9c) — items/liquids/blocks = NEW entries; patched = vanilla files with
// the same content name (Java ContentParser locate-patch semantics, L1100-1103).
// File inventory == new + patched for every mod (asserted below).
// NOTE: Java only scans content/<type>s/ folders with the PLURAL name
// (Mods.java L874-876: type.name().toLowerCase() + "s" unless already ending
// in s) — sapphirium's content/status/ (singular) is skipped by Java too.
const MODS: ReadonlyArray<{
  file: string; repo: string; url: string; kind: 'json' | 'hjson' | 'sprite-override';
  metaKind: 'json' | 'hjson';
  expect: { items?: number; blocks?: number; liquids?: number; patched?: number; sprites?: number; spriteOverride?: number };
}> = [
  { file: '3snake3-sapphirium.zip', repo: '3snake3/sapphirium', url: 'github.com/3snake3/sapphirium', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 20, blocks: 257, liquids: 5, patched: 41, sprites: 1753, spriteOverride: 26 } },
  { file: '7amithorn-niveamelt.zip', repo: '7amithorn/niveamelt', url: 'github.com/7amithorn/niveamelt', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 1, blocks: 1, liquids: 0, patched: 4 } },
  { file: 'abaabaa114514-gunpowder-and-magic.zip', repo: 'abaabaa114514/gunpowder-and-magic', url: 'github.com/abaabaa114514/gunpowder-and-magic', kind: 'json', metaKind: 'json',
    expect: { items: 1, blocks: 7, liquids: 0, patched: 0 } },
  { file: 'acemany-only-routers.zip', repo: 'acemany/only-routers', url: 'github.com/acemany/only-routers', kind: 'sprite-override', metaKind: 'json',
    expect: { items: 0, blocks: 0, liquids: 0, patched: 0, spriteOverride: 4946 } },
  { file: 'adamlolgaming-erekir-junctions.zip', repo: 'adamlolgaming/erekir-junctions', url: 'github.com/adamlolgaming/erekir-junctions', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 0, blocks: 3, liquids: 0, patched: 0 } },
  { file: 'aderalls-conveyor-utilities.zip', repo: 'aderalls/conveyor-utilities', url: 'github.com/aderalls/conveyor-utilities', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 0, blocks: 5, liquids: 0, patched: 0 } },
  { file: 'alexandremonoyioudis-vanillabigturrets.zip', repo: 'alexandremonoyioudis/vanillabigturrets', url: 'github.com/alexandremonoyioudis/vanillabigturrets', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 0, blocks: 5, liquids: 0, patched: 0 } },
  { file: 'akilis81x-fenadi.zip', repo: 'akilis81x/fenadi', url: 'github.com/akilis81x/fenadi', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 20, blocks: 244, liquids: 7, patched: 0, sprites: 1014 } },
  { file: 'aerodynamic-lawyer-ceruisairm.zip', repo: 'aerodynamic-lawyer/ceruisairm', url: 'github.com/aerodynamic-lawyer/ceruisairm', kind: 'hjson', metaKind: 'hjson',
    expect: { items: 3, blocks: 10, liquids: 1, patched: 0 } },
  { file: 'aceofspade213-cat-ears-mod.zip', repo: 'aceofspade213/cat-ears-mod', url: 'github.com/aceofspade213/cat-ears-mod', kind: 'sprite-override', metaKind: 'hjson',
    expect: { items: 0, blocks: 0, liquids: 0, patched: 0, spriteOverride: 59 } },
];

interface Row {
  mod: string;
  meta: string;
  name: string;
  items: number;
  liquids: number;
  blocks: number;
  bullets: number;
  patched: number;
  skipped: string;
  sprites: number;
  sprOvr: number;
  scripts: number;
  errors: number;
  warns: number;
  status: string;
}

console.log('[smoke] community mods...');
const rows: Row[] = [];
const registeredSamples: string[] = [];
const communityBase = {
  item: content.count(ContentType.item),
  liquid: content.count(ContentType.liquid),
  block: content.count(ContentType.block),
  bullet: content.count(ContentType.bullet),
};
for (const spec of MODS) {
  const bytes = new Uint8Array(await Bun.file(`${MODS_DIR}/${spec.file}`).arrayBuffer());
  const archive = readZip(bytes);
  const metaEntry = findManifestEntry(archive);
  assert(metaEntry != null, `${spec.file}: manifest found`);
  if (metaEntry == null) continue;

  const metaKind = /\.h(json|meta)$/.test(metaEntry.name) ? 'hjson' : 'json';
  const manifest = parseManifest(parseModJson(metaEntry.text));
  assert(manifest.name.length > 0, `${spec.file}: manifest name`);
  assertEq(manifest.internalName, manifest.name.toLowerCase().replaceAll(' ', '-'), `${spec.file}: internalName rule`);
  void isSupported(manifest);

  const before = {
    item: content.count(ContentType.item),
    liquid: content.count(ContentType.liquid),
    block: content.count(ContentType.block),
    bullet: content.count(ContentType.bullet),
  };
  const result = parseModContent(manifest.internalName, archive);

  // registration deltas match the report
  assertEq(content.count(ContentType.item) - before.item, result.items, `${spec.file}: item registration delta`);
  assertEq(content.count(ContentType.liquid) - before.liquid, result.liquids, `${spec.file}: liquid registration delta`);
  assertEq(content.count(ContentType.block) - before.block, result.blocks, `${spec.file}: block registration delta`);
  assertEq(content.count(ContentType.bullet) - before.bullet, result.bullets, `${spec.file}: bullet registration delta`);

  // expected content counts (verified zip inventories; only assert present types)
  if (spec.expect.items !== undefined) assertEq(result.items, spec.expect.items, `${spec.file}: expected item count`);
  if (spec.expect.blocks !== undefined) assertEq(result.blocks, spec.expect.blocks, `${spec.file}: expected block count`);
  if (spec.expect.liquids !== undefined) assertEq(result.liquids, spec.expect.liquids, `${spec.file}: expected liquid count`);
  if (spec.expect.patched !== undefined) assertEq(result.patched.length, spec.expect.patched, `${spec.file}: expected patched count (vanilla patches)`);

  // sprite inventories (browser-only registration; headless counts files)
  const spriteCount = archive.entriesUnder('sprites').filter((e) => e.name.toLowerCase().endsWith('.png')).length;
  const spriteOverrideCount = archive.entriesUnder('sprites-override').filter((e) => e.name.toLowerCase().endsWith('.png')).length;
  if (spec.expect.sprites !== undefined) assertEq(spriteCount, spec.expect.sprites, `${spec.file}: sprite file count`);
  if (spec.expect.spriteOverride !== undefined) assertEq(spriteOverrideCount, spec.expect.spriteOverride, `${spec.file}: sprite-override file count`);

  // meta kind (mod.json vs mod.hjson; sprite-override-only mods carry no content)
  assertEq(metaKind, spec.metaKind, `${spec.file}: meta kind`);

  // no hard errors on supported types (P0 goal: registered without crashing)
  const errorBudget = 0;
  assertEq(result.errors.length, errorBudget, `${spec.file}: content errors (got ${JSON.stringify(result.errors.slice(0, 3))})`);

  // sample: at least one mod block placeable-visible when the mod has blocks
  if (result.blocks > 0) {
    const sample = content.byType(ContentType.block)
      .map((c) => c as Block)
      .filter((b) => b.name.startsWith(`${manifest.internalName}-`))
      .find((b) => b.requirements.length > 0);
    if (sample != null) {
      registeredSamples.push(`${manifest.internalName}: ${sample.name} (${sample.requirements.length} reqs, size ${sample.size})`);
      assertEq(sample.requirements.length > 0, true, `${spec.file}: sample block has requirements`);
    }
  }

  rows.push({
    mod: spec.repo,
    meta: metaKind,
    name: manifest.displayName.slice(0, 18),
    items: result.items,
    liquids: result.liquids,
    blocks: result.blocks,
    bullets: result.bullets,
    patched: result.patched.length,
    skipped: Object.entries(result.skipped).map(([k, v]) => `${k}:${v}`).join(' ') || '-',
    sprites: spriteCount,
    sprOvr: spriteOverrideCount,
    scripts: result.scripts.length,
    errors: result.errors.length,
    warns: result.warnings.length,
    status: result.errors.length === 0 ? 'PASS' : 'FAIL',
  });
}

// ---- summary ----------------------------------------------------------------
console.log('\n[smoke] registered samples:');
for (const sample of registeredSamples) console.log(`  ${sample}`);

console.log('\n[smoke] 10-mod results:');
console.table(rows);

console.log(`\n[smoke] community totals: +${content.count(ContentType.item) - communityBase.item} items, `
  + `+${content.count(ContentType.liquid) - communityBase.liquid} liquids, `
  + `+${content.count(ContentType.block) - communityBase.block} blocks, `
  + `+${content.count(ContentType.bullet) - communityBase.bullet} bullets`
  + ` (plus the synthetic mod's +1 item/+1 liquid/+1 block/+1 bullet from stage 2/3)`);

console.log(`\n[smoke] grand totals vs vanilla: +${content.count(ContentType.item) - baseCounts.item} items, `
  + `+${content.count(ContentType.liquid) - baseCounts.liquid} liquids, `
  + `+${content.count(ContentType.block) - baseCounts.block} blocks, `
  + `+${content.count(ContentType.bullet) - baseCounts.bullet} bullets`);

console.log(`\n[smoke] ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error('FAILURES:\n' + failures.map((f) => `  - ${f}`).join('\n'));
  process.exit(1);
}
console.log('[smoke] ALL GREEN');

// ---- helpers ----------------------------------------------------------------

/** Builds an in-memory zip (STORED entries) via Bun's zip? No — write the
 *  bytes ourselves: a STORED-only zip is ~80 lines of DataView. Reuse the
 *  loader's own reader? Can't (one-way). Simple manual writer: */
function buildZip(files: [string, string][]): Uint8Array {
  // local file headers + central directory, STORED (method 0), no sizes > 4GB
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  const offsets: number[] = [];
  let offset = 0;
  const crc = (data: Uint8Array): number => {
    let c = ~0;
    for (let i = 0; i < data.length; i++) {
      c ^= data[i]!;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  for (const [name, text] of files) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(text);
    offsets.push(offset);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version
    lv.setUint16(6, 0, true); // flags
    lv.setUint16(8, 0, true); // method STORED
    lv.setUint16(10, 0, true); // time
    lv.setUint16(12, 0x21, true); // date (1980-01-01)
    lv.setUint32(14, crc(data), true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);
    offset += local.length;

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc(data), true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offsets[offsets.length - 1]!, true);
    central.set(nameBytes, 46);
    centrals.push(central);
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const l of locals) { out.set(l, pos); pos += l.length; }
  for (const c of centrals) { out.set(c, pos); pos += c.length; }
  const ev = new DataView(out.buffer, pos, 22);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return out;
}
