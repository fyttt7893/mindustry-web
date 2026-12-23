process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });
import { readFileSync } from 'node:fs';
import { inflate } from '/home/z/my-project/src/game/arc/util/deflate';
import { SaveIO, readRegion, readStringMap, wrapBytes } from '/home/z/my-project/src/game/mindustry/io/saveio';

for (const name of ['wasteland', 'archipelago', 'maze', 'fortress', 'groundZero']) {
  const path = name === 'groundZero'
    ? '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav'
    : `/home/z/my-project/public/assets/maps/default/${name}.msav`;
  const bytes = new Uint8Array(readFileSync(path));
  const stream = wrapBytes(await inflate(bytes));
  SaveIO.readHeader(stream);
  const version = stream.readInt();
  const tags: [string, string][] = [];
  readRegion('meta', stream, (input) => {
    for (const [k, v] of readStringMap(input)) tags.push([k, v]);
  });
  console.log(`\n=== ${name} (v${version}) ===`);
  for (const [k, v] of tags) {
    const out = v.length > 120 ? v.slice(0, 120) + `... (${v.length} chars)` : v;
    console.log(`  ${k}: ${out}`);
  }
}
