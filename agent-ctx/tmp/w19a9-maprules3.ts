import { readFileSync } from 'node:fs';
import { inflate } from '../../src/game/arc/util/deflate';
import { ByteBuf, readUTFBytes } from '../../src/game/arc/util/io';

function wrap(bytes: Uint8Array): ByteBuf {
  const b = new ByteBuf(bytes.length || 1);
  b.writeBytes(bytes);
  return b;
}
async function tagsOf(path: string): Promise<Map<string, string>> {
  const data = await inflate(new Uint8Array(readFileSync(path)));
  const b = wrap(data);
  for (let i = 0; i < 4; i++) b.readByte();
  b.readInt();
  const metaLen = b.readInt();
  const meta = wrap(b.readBytes(metaLen));
  const n = meta.readShort();
  const m = new Map<string, string>();
  for (let i = 0; i < n; i++) m.set(readUTFBytes(meta), readUTFBytes(meta));
  return m;
}
for (const p of process.argv.slice(2)) {
  const tags = await tagsOf(p);
  const r = tags.get('rules') ?? '';
  console.log('====', p.split('/').pop());
  for (const key of ['unitCapVariable', 'unitCap', 'waves:', 'attackMode', 'editor:', 'pvp', 'disableUnitCap']) {
    const i = r.indexOf(key);
    if (i >= 0) console.log('  ', r.slice(i, i + 40).split(/[,{]/)[0]);
    else console.log('   (absent)', key);
  }
}
