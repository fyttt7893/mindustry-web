process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });
import { readFileSync, readdirSync } from 'node:fs';
import { inflate } from '/home/z/my-project/src/game/arc/util/deflate';
import { SaveIO, readRegion, readStringMap, wrapBytes } from '/home/z/my-project/src/game/mindustry/io/saveio';

const dirs = ['default', 'serpulo', 'erekir', 'serpulo/hidden'];
const classCount = new Map<string, number>();
let noGenfilters = 0, withGenfilters = 0, buildLt83 = 0;
for (const dir of dirs) {
  for (const f of readdirSync(`/home/z/my-project/public/assets/maps/${dir}`)) {
    if (!f.endsWith('.msav')) continue;
    try {
      const bytes = new Uint8Array(readFileSync(`/home/z/my-project/public/assets/maps/${dir}/${f}`));
      const stream = wrapBytes(await inflate(bytes));
      SaveIO.readHeader(stream);
      stream.readInt();
      const tags = new Map<string, string>();
      readRegion('meta', stream, (input) => { for (const [k, v] of readStringMap(input)) tags.set(k, v); });
      const gen = tags.get('genfilters') ?? '';
      const build = parseInt(tags.get('build') ?? '-1', 10);
      if (!gen) {
        noGenfilters++;
        if (build > 0 && build < 83) buildLt83++;
      } else {
        withGenfilters++;
        const re = /class:([\w.]+)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(gen))) classCount.set(m[1], (classCount.get(m[1]) ?? 0) + 1);
      }
    } catch (e) {
      console.log('ERR', dir + '/' + f, (e as Error).message);
    }
  }
}
console.log('no-genfilters maps:', noGenfilters, '(build<83 with data baked:', buildLt83 + ')');
console.log('with-genfilters maps:', withGenfilters);
console.log('filter classes used:', JSON.stringify([...classCount.entries()].sort((a, b) => b[1] - a[1]), null, 1));
