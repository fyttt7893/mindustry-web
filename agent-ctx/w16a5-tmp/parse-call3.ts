// v3: resolve invokedynamic (tag 18) -> BootstrapMethods -> MethodHandle (tag 15)
// -> Methodref (tag 10) -> Class = the *CallPacket registered, in call order.
import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]);
let p = 0;
const u1 = () => b[p++];
const u2 = () => { const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
const u4 = () => { const v = (b[p] << 24) | (b[p+1] << 16) | (b[p+2] << 8) | b[p+3]; p += 4; return v >>> 0; };
const indyOrder: number[] = [];
if (u4() !== 0xCAFEBABE) throw new Error('bad');
u2(); u2();
const cpCount = u2();
const utf8: (string | undefined)[] = new Array(cpCount);
const clsName: number[] = new Array(cpCount);
const cpTag: number[] = new Array(cpCount);
const cpA: number[] = new Array(cpCount);
const cpB: number[] = new Array(cpCount);
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  cpTag[i] = tag;
  switch (tag) {
    case 1: { const len = u2(); utf8[i] = b.slice(p, p+len).toString('utf8'); p += len; break; }
    case 7: clsName[i] = u2(); break;
    case 9: case 10: case 11: case 12: case 17: case 18: { cpA[i] = u2(); cpB[i] = u2(); break; }
    case 15: { u1(); cpA[i] = u2(); break; }  // MethodHandle: kind, ref
    case 16: case 8: case 19: case 20: u2(); break;
    case 3: case 4: p += 4; break;
    case 5: case 6: p += 8; i++; break;
    default: throw new Error(`tag ${tag} at ${i}`);
  }
}
const clsOf = (idx: number): string => { const n = clsName[idx]; return n ? (utf8[n] ?? '?') : `#${idx}`; };
u2(); u2(); u2();
const ifc = u2(); for (let i = 0; i < ifc; i++) u2();
const fields = u2();
for (let i = 0; i < fields; i++) { u2(); u2(); u2(); skipAttrs(null); }
const methods = u2();
for (let i = 0; i < methods; i++) {
  u2(); const nameIdx = u2(); u2();
  const name = utf8[nameIdx] ?? '';
  skipAttrs(name === 'registerPackets' ? 'code' : null);
}
// class attributes
const classAttrs = u2();
let bsm: number[][] = []; // bsm[idx] = args
for (let i = 0; i < classAttrs; i++) {
  const attrIdx = u2(); const len = u4();
  const attrName = utf8[attrIdx];
  if (attrName === 'BootstrapMethods') {
    const num = u2();
    bsm = new Array(num);
    for (let j = 0; j < num; j++) {
      const ref = u2(); const na = u2();
      const args: number[] = [ref];
      for (let k = 0; k < na; k++) args.push(u2());
      bsm[j] = args;
    }
  } else {
    p += len;
  }
}
function methodHandleTargetClass(cpi: number): string {
  const t = cpTag[cpi], a = cpA[cpi];
  if (t === 15) { // MethodHandle -> Methodref
    const ref = a;
    const mrefClassIdx = cpA[ref]; // Methodref: class idx
    return clsOf(mrefClassIdx);
  }
  return `?tag${t}`;
}

function skipAttrs(mode: 'code' | null) {
  const n = u2();
  for (let i = 0; i < n; i++) {
    const attrIdx = u2(); const len = u4();
    const attrName = utf8[attrIdx];
    if (mode === 'code' && attrName === 'Code') {
      u2(); u2();
      const codeLen = u4();
      const code = b.slice(p, p + codeLen); p += codeLen;
      let i2 = 0;
      while (i2 < codeLen) {
        const op = code[i2];
        if (op === 0xba) { // invokedynamic
          const idx = (code[i2+1] << 8) | (code[i2+2] & 0xff);
          // tag 18: cpA = bootstrap_method_index, cpB = nameAndType
          indyOrder.push(idx);
          i2 += 5; continue;
        }
        i2++;
      }
      const exLen = u2(); p += exLen * 8;
      const an = u2();
      for (let a = 0; a < an; a++) { u2(); const l = u4(); p += l; }
    } else {
      p += len;
    }
  }
}
const registered: string[] = indyOrder.map((idx) => {
  const bsmIdx = cpA[idx];
  const args = bsm[bsmIdx] ?? [];
  let cls = '?';
  for (let k = 1; k < args.length; k++) {
    const t = methodHandleTargetClass(args[k]);
    if (t.includes('CallPacket')) { cls = t; break; }
  }
  return cls;
});
let id = 6;
for (const c of registered) console.log(`${id++} ${c}`);
console.error(`count=${registered.length}`);
