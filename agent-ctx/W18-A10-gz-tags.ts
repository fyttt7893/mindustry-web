/** W18-A10: dump groundZero.msav meta tags (rules/objectives) — gzip only. */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

pos = 4; // magic
i32(); // version
// meta region
{
  const len = i32();
  const end = pos + len;
  const size = i16();
  for (let i = 0; i < size; i++) {
    const k = utf(); const v = utf();
    if (k === 'rules' || k === 'description' || k === 'waves') {
      console.log(`\n=== tag ${k} ===`);
      console.log(v);
    } else {
      console.log(`${k} = ${v.slice(0, 120)}`);
    }
  }
  pos = end;
}
