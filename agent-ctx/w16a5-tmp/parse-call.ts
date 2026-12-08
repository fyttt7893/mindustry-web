// Parses mindustry/gen/Call.class: extracts registerPackets()'s 'new XCallPacket'
// bytecode order = Net.registerPacket order = wire packet ids 6..
import fs from 'node:fs';

const b = fs.readFileSync(process.argv[2]);
let p = 0;
const u1 = () => b[p++];
const u2 = () => { const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
const u4 = () => { const v = (b[p] << 24) | (b[p+1] << 16) | (b[p+2] << 8) | b[p+3]; p += 4; return v >>> 0; };

if (u4() !== 0xCAFEBABE) throw new Error('not a class file');
u2(); u2();
const cpCount = u2();
const utf8: (string | undefined)[] = new Array(cpCount);
const clsName: number[] = new Array(cpCount);
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  switch (tag) {
    case 1: { // utf8
      const len = u2();
      utf8[i] = b.slice(p, p + len).toString('utf8'); p += len; break;
    }
    case 7: clsName[i] = u2(); break;              // Class
    case 9: case 10: case 11: case 12: case 17: case 18: p += 4; break;
    case 19: case 20: p += 2; break;
    case 15: p += 3; break;
    case 16: p += 2; break;
    case 3: case 4: p += 4; break;
    case 8: p += 2; break;
    case 5: case 6: p += 8; i++; break;
    default: throw new Error(`cp tag ${tag} at ${i}`);
  }
}
u2(); u2(); u2(); // access, this, super
const ifc = u2(); for (let i = 0; i < ifc; i++) u2();
const fields = u2();
for (let i = 0; i < fields; i++) { u2(); u2(); u2(); skipAttrs(false); }
const methods = u2();
for (let i = 0; i < methods; i++) {
  u2();
  const nameIdx = u2(); u2();
  const name = utf8[nameIdx]; if (process.env.DBG) console.error('m:', name, 'attrs parse:', name === 'registerPackets');
  skipAttrs(name === 'registerPackets');
}
function skipAttrs(parse: boolean) {
  const n = u2();
  for (let i = 0; i < n; i++) {
    u2(); // attr name idx
    const len = u4();
    if (parse) parseCode();
    else p += len;
  }
}
function parseCode() {
  u2(); u2();
  const codeLen = u4();
  const code = b.slice(p, p + codeLen); p += codeLen;
  const order: string[] = [];
  for (let i = 0; i < codeLen; i++) {
    if (code[i] === 0xbb) { // new
      const idx = (code[i + 1] << 8) | (code[i + 2] & 0xff);
      const nameIdx = clsName[idx];
      const cls = nameIdx ? utf8[nameIdx] : `#${idx}`;
      if (cls.includes('CallPacket')) order.push(cls);
    }
  }
  let id = 6;
  for (const c of order) console.log(`${id++} ${c}`);
  const exLen = u2(); p += exLen * 8;
  const an = u2();
  for (let a = 0; a < an; a++) { u2(); u4(); const l = u4(); p += l; }
}
