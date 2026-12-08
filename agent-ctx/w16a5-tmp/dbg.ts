import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]);
let p = 0;
const u1 = () => b[p++];
const u2 = () => { const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
const u4 = () => { const v = (b[p] << 24) | (b[p+1] << 16) | (b[p+2] << 8) | b[p+3]; p += 4; return v >>> 0; };
console.log('magic', u4().toString(16), 'minor', u2(), 'major', u2());
const cpCount = u2();
console.log('cp entries', cpCount);
const utf8: (string|undefined)[] = new Array(cpCount);
const clsName: number[] = new Array(cpCount);
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  switch (tag) {
    case 1: { const len = u2(); utf8[i] = b.slice(p, p+len).toString('utf8'); p += len; break; }
    case 7: clsName[i] = u2(); break;
    case 9: case 10: case 11: case 12: case 17: case 18: p += 4; break;
    case 19: case 20: p += 2; break;
    case 15: p += 3; break;
    case 16: p += 2; break;
    case 3: case 4: p += 4; break;
    case 8: p += 2; break;
    case 5: case 6: p += 8; i++; break;
    default: throw new Error(`cp tag ${tag} at ${i} (p=${p})`);
  }
}
console.log('this class:', utf8[clsName[u2()]] ?? '?');
u2();
const ifc = u2(); for (let i = 0; i < ifc; i++) u2();
const fields = u2();
console.log('fields', fields);
for (let i = 0; i < fields; i++) { u2(); u2(); u2(); skip(false); }
const methods = u2();
console.log('methods', methods);
for (let i = 0; i < methods; i++) {
  const acc = u2(); const nameIdx = u2(); u2();
  console.log(' method:', utf8[nameIdx]);
  skip(utf8[nameIdx] === 'registerPackets');
}
function skip(parse: boolean) {
  const n = u2();
  for (let i = 0; i < n; i++) {
    u2(); const len = u4();
    if (parse) { console.log('  attr len', len); } else p += len;
  }
}
