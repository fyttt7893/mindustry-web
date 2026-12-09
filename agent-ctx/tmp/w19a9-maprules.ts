/** W19-A9 #16 probe: read the `rules` tag of shipped .msav maps without loading the game. */
import { readFileSync } from 'node:fs';
import { inflate } from '../../src/game/arc/util/deflate';
import { ByteBuf } from '../../src/game/arc/util/io';

const dec = new TextDecoder();
function wrap(bytes: Uint8Array): ByteBuf {
  const b = new ByteBuf(bytes.length || 1);
  b.writeBytes(bytes);
  return b;
}
function readUTF(b: ByteBuf): string {
  const len = b.readUShort();
  return dec.decode(b.readBytes(len));
}
function readStringMap(b: ByteBuf): Map<string, string> {
  const m = new Map<string, string>();
  const n = b.readShort();
  for (let i = 0; i < n; i++) m.set(readUTF(b), readUTF(b));
  return m;
}
async function tagsOf(path: string): Promise<Map<string, string>> {
  const data = await inflate(new Uint8Array(readFileSync(path)));
  const b = wrap(data);
  for (let i = 0; i < 4; i++) b.readByte(); // MSAV
  const version = b.readInt();
  const metaLen = b.readInt();
  const meta = wrap(b.readBytes(metaLen));
  const tags = readStringMap(meta);
  tags.set('__version', String(version));
  return tags;
}
for (const p of process.argv.slice(2)) {
  const tags = await tagsOf(p);
  const rulesRaw = tags.get('rules');
  console.log('====', p, 'v', tags.get('__version'));
  if (rulesRaw) {
    const r = JSON.parse(rulesRaw);
    console.log('unitCap =', r.unitCap, '| unitCapVariable =', r.unitCapVariable, '| waves =', r.waves,
      '| attack =', r.attackMode, '| pvp =', r.pvp, '| infiniteRes =', r.infiniteResources, '| editor =', r.editor);
  } else console.log('NO RULES. keys:', [...tags.keys()].join(','));
}
