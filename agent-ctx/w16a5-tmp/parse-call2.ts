// v2: registration order = lambda$registerPackets$N methods (N in encounter
// order); each lambda body contains exactly one `new XCallPacket`.
import fs from 'node:fs';
const path = process.argv[2];
const b = fs.readFileSync(path);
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
    case 1: { const len = u2(); utf8[i] = b.slice(p, p+len).toString('utf8'); p += len; break; }
    case 7: clsName[i] = u2(); break;
    case 9: case 10: case 11: case 12: case 17: case 18: p += 4; break;
    case 15: p += 3; break;
    case 16: p += 2; break;
    case 3: case 4: p += 4; break;
    case 8: p += 2; break;
    case 19: case 20: p += 2; break;
    case 5: case 6: p += 8; i++; break;
    default: throw new Error(`cp tag ${tag} at ${i}`);
  }
}
u2(); u2(); u2();
const ifc = u2(); for (let i = 0; i < ifc; i++) u2();
const fields = u2();
for (let i = 0; i < fields; i++) { u2(); u2(); u2(); skipAttrs(false); }

const lambdaPackets = new Map<number, string>(); // N -> packet class
let registerIdxCount = 0;
const methods = u2();
for (let i = 0; i < methods; i++) {
  u2(); const nameIdx = u2(); u2();
  const name = utf8[nameIdx] ?? '';
  const isReg = name === 'registerPackets';
  const m = /^lambda\$registerPackets\$(\d+)$/.exec(name);
  skipAttrs(isReg, m ? Number(m[1]) : null);
}
function skipAttrs(parse: boolean, lambdaN: number | null) {
  const n = u2();
  for (let i = 0; i < n; i++) {
    const nameAttrIdx = u2();
    const len = u4();
    const attrName = utf8[nameAttrIdx];
    if (attrName === 'Code' && parse) {
      parseCode(lambdaN!);
    } else {
      p += len;
    }
  }
}
function parseCode(lambdaN: number) {
  u2(); u2();
  const codeLen = u4();
  const code = b.slice(p, p + codeLen); p += codeLen;
  const found: string[] = [];
  for (let i = 0; i < codeLen; i++) {
    if (code[i] === 0xbb) {
      const idx = (code[i + 1] << 8) | (code[i + 2] & 0xff);
      const nameIdx = clsName[idx];
      const cls = nameIdx ? utf8[nameIdx] : `#${idx}`;
      if (cls.includes('CallPacket')) found.push(cls);
    }
  }
  if (found.length === 1) lambdaPackets.set(lambdaN, found[0]);
  const exLen = u2(); p += exLen * 8;
  const an = u2();
  for (let a = 0; a < an; a++) { u2(); const l = u4(); p += l; }
}
const ns = [...lambdaPackets.keys()].sort((a, z) => a - z);
let id = 6;
for (const n of ns) {
  console.log(`${id++} ${lambdaPackets.get(n)}  (lambda$registerPackets$${n})`);
}
console.error(`lambdas: ${ns.length}, first=${ns[0]}, last=${ns[ns.length-1]}`);
