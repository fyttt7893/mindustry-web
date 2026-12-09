/** W18-A10: list block names + counts in groundZero.msav content region. */
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

pos = 4; // magic
const version = i32();
// meta region
{
  const len = i32();
  pos += len;
}
let patches = 0;
if (version >= 12) {
  const len = i32();
  pos += len;
  patches = 1;
}
// content region
const blockNames = new Map();
{
  const len = i32();
  const end = pos + len;
  const mapped = u8x();
  function u8x() { const v = data[pos++]; return v; }
  for (let i = 0; i < mapped; i++) {
    const type = u8x();
    const total = u16x();
    function u16x() { const v = data.readUInt16BE(pos); pos += 2; return v; }
    const names = [];
    for (let j = 0; j < total; j++) {
      const n = utf();
      names.push(n);
      blockNames.set(n, (blockNames.get(n) ?? 0));
    }
    if (type === 1) {
      names.forEach((n, j) => { blockNames.set(n, j); });
    }
  }
  pos = end;
}
writeFileSync('/tmp/gz-blocks.txt', [...blockNames.keys()].sort().join('\n'));
console.log('block names:', blockNames.size);
console.log([...blockNames.keys()].filter(n => /processor|switch|message|logic|world/.test(n)).join('\n'));
