import { readFileSync } from 'fs';
import { inflate } from '@/game/arc/util/deflate';
import { SaveIO, wrapBytes, readStringMap, readRegion } from '@/game/mindustry/io/saveio';

async function main() {
  const data = readFileSync('/home/z/my-project/public/assets/maps/default/caldera.msav');
  const bytes = new Uint8Array(data);
  const stream = wrapBytes(await inflate(bytes));
  SaveIO.readHeader(stream);
  stream.readInt();
  const tags = new Map<string, string>();
  readRegion('meta', stream, (input) => {
    for (const [k, v] of readStringMap(input)) tags.set(k, v);
  });
  console.log('tag keys:', [...tags.keys()].join(','));
  const rules = tags.get('rules');
  if (rules) console.log('rules:', rules.slice(0, 3000));
}
void main();
