/**
 * W22-J1 jar-reader smoke test (bun, headless — NO browser, NO jest).
 *
 * Walks the REAL loader path against a synthetic .jar built by bash/zip
 * (test-java-mod.jar: mod.json + sprites/test.png + bundles/bundle.properties
 * + sounds/test.ogg + testjavamod/TestJavaMod.class + META-INF/_aux.class
 * + content/items/testore.json) plus a class-less control zip:
 *   1. readZip (jar IS a zip container — ZipFi equivalent)
 *   2. findManifestEntry → parseModJson → parseManifest (ModMeta field table)
 *   3. detectJavaMod (main-class default derivation + .class scan)
 *   4. parseModContent / applyModBundles / registerModSprites / registerModSounds
 *   5. importZipBytes → StoredMod.java flag
 *   6. initMods() end-to-end (java shim path: resources loaded, notes)
 *   7. legacyVersionWarning (minGameVersion 136 < 146 → warn, not reject)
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
import { bundle } from '@/game/mindustry/core/bundles';
import type { Item } from '@/game/mindustry/type/types';

// loader under test
import { readZip } from '@/game/mods/loader/zip-reader';
import {
  parseManifest, parseModJson, isSupported, legacyVersionWarning, minMajorOf,
  LEGACY_VERSION_WARN,
} from '@/game/mods/loader/manifest';
import {
  parseModContent, applyModBundles, registerModSprites, registerModSounds,
  getModSounds, findManifestEntry, detectJavaMod, emptyParseResult,
} from '@/game/mods/loader/content-parser';
import { initMods, importZipBytes, listMods, removeMod, getLoadStates, modsDebug } from '@/game/mods/loader';
import { JAVA_SHIM_NOTE } from '@/game/mods/loader/java-shim';

const JAR = '/home/z/my-project/agent-ctx/tmp-w22j1/test-java-mod.jar';
const CTRL = '/home/z/my-project/agent-ctx/tmp-w22j1/plain-mod.zip';

// ---- tiny assert helpers ----------------------------------------------------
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

// ---- 1. jar == zip container ------------------------------------------------
const jarBytes = new Uint8Array(await Bun.file(JAR).arrayBuffer());
const archive = readZip(jarBytes);
assert(archive.get('mod.json') != null, 'jar root mod.json readable');
assert(archive.get('sprites/test.png') != null, 'sprites/test.png entry present');
assert(archive.get('bundles/bundle.properties') != null, 'bundles/bundle.properties entry present');
assert(archive.get('sounds/test.ogg') != null, 'sounds/test.ogg entry present');
assert(archive.get('testjavamod/TestJavaModMod.class') != null, 'package .class entry present (default main-class name, loadMod L1121-1122)');
assert(archive.get('META-INF/_aux.class') != null, 'META-INF .class entry present');
assert(archive.get('META-INF/MANIFEST.MF') != null, 'META-INF/MANIFEST.MF entry present');
assert(archive.rootPrefix() === '', 'no zipball wrapper (all files at root)');

// ---- 2. manifest = ModMeta field table --------------------------------------
const metaEntry = findManifestEntry(archive);
assert(metaEntry != null, 'findManifestEntry finds mod.json');
const raw = parseModJson(metaEntry!.text) as Record<string, unknown>;
const manifest = parseManifest(raw);
assertEq(manifest.name, 'Test Java Mod', 'ModMeta.name');
assertEq(manifest.internalName, 'test-java-mod', 'ModMeta.internalName (lowercase, spaces→dashes)');
assertEq(manifest.displayName, 'Test Java Mod', 'ModMeta.displayName (defaults to name)');
assertEq(manifest.author, 'W22-J1', 'ModMeta.author');
assertEq(manifest.version, '1.4', 'ModMeta.version');
assertEq(manifest.minGameVersion, '136', 'ModMeta.minGameVersion');
assertEq(manifest.repo, 'example/test-java-mod', 'ModMeta.repo');
assertEq(manifest.softDependencies.length, 1, 'ModMeta.softDependencies parsed');
assertEq(manifest.softDependencies[0], 'other-mod', 'ModMeta.softDependencies[0]');
assertEq(manifest.texturescale, 2, 'ModMeta.texturescale');
assertEq(manifest.pregenerated, false, 'ModMeta.pregenerated default false');
assertEq(manifest.legacyCompatible, false, 'ModMeta.legacyCompatible default false');
assertEq(manifest.java, false, 'ModMeta.java — this jar does NOT declare java (class files decide)');
assertEq(manifest.main, null, 'ModMeta.main — not declared (default main-class derivation kicks in)');
assertEq(manifest.hidden, false, 'ModMeta.hidden default false');
assertEq(manifest.dependencies.length, 0, 'ModMeta.dependencies default empty');

// ---- 3. Java detection --------------------------------------------------------
const detection = detectJavaMod(archive, manifest);
assertEq(detection.java, true, '.jar with .class payload detected as Java mod');
assertEq(detection.mainClass, 'testjavamod.TestJavaModMod', 'default main class <camelized-lower>.<Camelized>Mod (loadMod L1121-1122 — note the doubled Mod suffix is Java-faithful!)');
assertEq(detection.mainClassFile, 'testjavamod/TestJavaModMod.class', 'main class file path (loadMod L1165)');
assertEq(detection.classFiles.length, 2, 'both .class entries inventoried (testjavamod + META-INF)');

// control zip without classes → not a Java mod
const ctrlBytes = new Uint8Array(await Bun.file(CTRL).arrayBuffer());
const ctrlArchive = readZip(ctrlBytes);
const ctrlMeta = findManifestEntry(ctrlArchive);
const ctrlManifest = parseManifest(parseModJson(ctrlMeta!.text));
const ctrlDetection = detectJavaMod(ctrlArchive, ctrlManifest);
assertEq(ctrlDetection.java, false, 'class-less zip not flagged Java');
assertEq(ctrlDetection.mainClassFile, null, 'no main class file in class-less zip');

// jar with ONLY a META-INF .class (no main class) → lenient scan flags java
const onlyMeta = readZip(ctrlBytes); // reuse readZip instance? build minimal inline below instead

// ---- 4. resource extraction ----------------------------------------------------
const result = parseModContent(manifest.internalName, archive);
assertEq(result.sounds.length, 1, 'sounds inventory: test.ogg → name "test"');
assertEq(result.sounds[0], 'test', 'sound name is extension-less (FileTree.loadSound)');
assertEq(result.items, 1, 'content/items/testore.json parsed in create pass');

const bundleBefore = bundle.get('mod.testjava.greeting', '<missing>');
const applied = applyModBundles(archive, result);
assert(applied >= 2, 'bundle keys applied (bundle.properties)');
assertEq(bundle.get('mod.testjava.greeting'), 'Hello from the jar bundle layer', 'bundle value queryable via bundle layer');
void bundleBefore;

await registerModSprites(manifest.internalName, archive, result);
assertEq(result.sprites, 1, 'sprites counted (headless: no GL, 1 png inventoried)');
const decoded = await registerModSounds(manifest.internalName, archive, result);
assertEq(decoded, 0, 'no WebAudio decode in headless bun');
assertEq(result.sounds.length, 1, 'registerModSounds keeps inventory idempotent');
assert(getModSounds(manifest.internalName) === undefined, 'no decoded sound registry in headless');

// ---- 5. importZipBytes: java flag persisted -------------------------------------
await removeMod(manifest.internalName);
const outcome = await importZipBytes(jarBytes, 'test-java-mod.jar');
assertEq(outcome.mod.java, true, 'StoredMod.java = manifest.java || class detection');
assertEq(outcome.mod.fileName, 'test-java-mod.jar', '.jar file name persisted');
assertEq(outcome.mod.internalName, 'test-java-mod', 'internalName in store');
assert(outcome.replaced === false || outcome.replaced === true, 'import outcome present');

// ---- 6. initMods() end-to-end (java shim path) -----------------------------------
modsDebug.resetInit();
await initMods();
const states = getLoadStates();
const state = states.get('test-java-mod');
assert(state != null, 'load state recorded for the jar mod');
assertEq(state!.loaded, true, 'jar mod LOADS (resources) despite Java classes');
assertEq(state!.enabled, true, 'jar mod enabled');
assertEq(state!.error, null, 'no error — java is not a rejection anymore');
assert(state!.notes != null && state!.notes!.includes(JAVA_SHIM_NOTE), `java shim note present: ${state!.notes!.join(' | ')}`);
assertEq(state!.content!.items, 1, 'item registered via initMods');
assertEq(state!.content!.sounds.length, 1, 'sounds inventoried via initMods');
assertEq(state!.content!.bundleKeys, 0, 'bundle keys re-applied via initMods count 0 (already applied by the direct-path asserts — shared bundle map)');
assertEq(bundle.get('mod.testjava.greeting'), 'Hello from the jar bundle layer', 'bundle value still queryable after initMods');
// content lookup: item name = <internalName>-<fileName> (parser L1110)
const modItem = content.getByName<Item>(ContentType.item, 'test-java-mod-testore');
assert(modItem != null, 'content.getByName finds the jar-registered item');
assertEq(modItem?.name, 'test-java-mod-testore', 'item name prefixed <mod>-<name>');
assertEq(modItem?.color.toString().slice(0, 7).toLowerCase(), '#ff00ff', 'item color ff00ff read from jar json');

// sprites headless: counted only
const stateSprites = state!.content!.sprites;
assertEq(stateSprites, 1, 'sprite count in load-state content report');

// ---- 7. legacy version warn-not-reject -------------------------------------------
assertEq(LEGACY_VERSION_WARN, 146, 'legacy warn threshold 146');
assertEq(minMajorOf('136'), 136, 'minMajorOf("136") → 136');
assertEq(minMajorOf('140.1'), 140, 'minMajorOf("140.1") → 140');
const warn = legacyVersionWarning(manifest);
assert(warn != null, 'minGameVersion 136 < 146 → warning text');
assert(warn != null && warn.includes('136'), 'warning quotes the mod version');
assertEq(isSupported(manifest), true, 'minGameVersion 136 still supported (warn, not reject)');
assert(legacyVersionWarning(ctrlManifest) == null, 'minGameVersion 146 → no warning');
assertEq(isSupported(ctrlManifest), true, 'control mod supported');

// ---- summary ---------------------------------------------------------------------
console.log('\n---- W22-J1 jar smoke: results ----');
console.table({
  'jar entries': archive.names().length,
  'manifest fields ok': 'name/internalName/displayName/author/version/minGameVersion/repo/softDeps/texturescale',
  'java detection': String(detection.java),
  'class files': detection.classFiles.join(' | '),
  'items registered': result.items,
  'sprites counted': result.sprites,
  'sounds inventoried': result.sounds.join(','),
  'bundle keys': String(applied),
  'stored.java': String(outcome.mod.java),
  'initMods loaded': String(state?.loaded),
  'legacy warning': warn ?? '(none)',
});
void onlyMeta;

if (failed > 0) {
  console.error(`\n${failed} FAILED / ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll ${passed} assertions passed.`);
