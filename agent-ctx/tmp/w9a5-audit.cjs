#!/usr/bin/env node
/* W9-A5 audit: port content names vs bundle keys vs Java ground truth. Dev-only, not shipped. */
const fs = require('fs');

const ROOT = '/home/z/my-project';
const REF = '/home/z/mindustry-ref/mindustry/core/src/mindustry/content';

// type -> [portFile, javaFile, prefix]
const MAPS = {
  item: ['src/game/mindustry/content/items.ts', `${REF}/Items.java`, 'item'],
  liquid: ['src/game/mindustry/content/liquids.ts', `${REF}/Liquids.java`, 'liquid'],
  status: ['src/game/mindustry/content/statuses.ts', `${REF}/StatusEffects.java`, 'status'],
  weather: ['src/game/mindustry/content/weathers.ts', `${REF}/Weathers.java`, 'weather'],
  unit: ['src/game/mindustry/content/units.ts', `${REF}/UnitTypes.java`, 'unit'],
  planet: ['src/game/mindustry/content/planets.ts', `${REF}/Planets.java`, 'planet'],
  block: ['src/game/mindustry/content/blocks.ts', `${REF}/Blocks.java`, 'block'],
};

function extract(src, quote) {
  const names = [];
  const re = new RegExp(`new\\s+[A-Za-z_$][\\w$]*\\(${quote}([^${quote}]+)${quote}`, 'g');
  let m;
  while ((m = re.exec(src))) names.push(m[1]);
  return names;
}

// parse .properties keys (only need key names)
const bundleKeys = new Set(
  fs.readFileSync(`${ROOT}/public/assets/bundles/bundle.properties`, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => (l.includes('=') ? l.slice(0, l.indexOf('=')).trim() : l)),
);

let totalMissing = 0;
for (const [type, [portFile, javaFile, prefix]] of Object.entries(MAPS)) {
  const portNames = extract(fs.readFileSync(`${ROOT}/${portFile}`, 'utf8'), "'");
  const javaSrc = fs.existsSync(javaFile) ? fs.readFileSync(javaFile, 'utf8') : '';
  const javaNames = extract(javaSrc, '"');
  const javaSet = new Set(javaNames);
  // derived Java names (single-arg OreBlock / construct blocks)
  if (type === 'block') {
    for (let i = 1; i <= 16; i++) javaSet.add(`build${i}`);
    javaSet.add('air');
  }
  const missing = [];
  for (const n of portNames) {
    if (!bundleKeys.has(`${prefix}.${n}.name`)) missing.push({ n, inJava: javaSet.has(n) });
  }
  totalMissing += missing.length;
  console.log(`\n=== ${type} (${portNames.length} port names; ${javaNames.length} java ctor names) ===`);
  const grouped = { alsoMissingInJava: [], javaHasIt: [] };
  for (const m of missing) (m.inJava ? grouped.javaHasIt : grouped.alsoMissingInJava).push(m.n);
  console.log(`  no bundle key, JAVA ALSO has no key (fallback-to-name in Java too): ${grouped.alsoMissingInJava.length}`);
  console.log('   ', grouped.alsoMissingInJava.join(', '));
  console.log(`  no bundle key but JAVA name exists (expected: ores/hidden/derived): ${grouped.javaHasIt.length}`);
  console.log('   ', grouped.javaHasIt.join(', '));
}
console.log(`\nTOTAL missing bundle keys: ${totalMissing}`);
