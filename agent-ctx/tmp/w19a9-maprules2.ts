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
  b.readInt(); // version
  const metaLen = b.readInt();
  const meta = wrap(b.readBytes(metaLen));
  const n = meta.readShort();
  const m = new Map<string, string>();
  for (let i = 0; i < n; i++) m.set(readUTFBytes(meta), readUTFBytes(meta));
  return m;
}
for (const p of process.argv.slice(2)) {
  const tags = await tagsOf(p);
  console.log('====', p.split('/').pop(), 'tagCount', tags.size);
  for (const [k, v] of tags) {
    if (k === 'rules') {
      console.log('rules[len=' + v.length + ']:', v.slice(0, 400));
      try { const r = JSON.parse(v); console.log('unitCap =', r.unitCap, '| unitCapVariable =', r.unitCapVariable, '| waves =', r.waves, '| attack =', r.attackMode, '| editor =', r.editor); }
      catch (e) { console.log('PARSE FAIL:', (e as Error).message); console.log('...tail:', v.slice(-200)); }
    } else if (k !== 'description' && k !== 'name') {
      console.log(' ', k, '=', v.slice(0, 80));
    }
  }
}
