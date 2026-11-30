process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });
import { readFileSync } from 'node:fs';
import { inflate } from '/home/z/my-project/src/game/arc/util/deflate';
import { SaveIO, readRegion, readStringMap, wrapBytes } from '/home/z/my-project/src/game/mindustry/io/saveio';
for (const p of ['/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', '/home/z/my-project/public/assets/maps/default/archipelago.msav', '/home/z/my-project/public/assets/maps/default/maze.msav']) {
  const bytes = new Uint8Array(readFileSync(p));
  const stream = wrapBytes(await inflate(bytes));
  SaveIO.readHeader(stream);
  stream.readInt();
  const tags = new Map<string, string>();
  readRegion('meta', stream, (input) => { for (const [k, v] of readStringMap(input)) tags.set(k, v); });
  console.log('\n====', p.split('/').pop(), '====');
  console.log(tags.get('genfilters'));
}
