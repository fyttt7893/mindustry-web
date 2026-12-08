import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]);
let p = 0;
const u1 = () => b[p++];
const u2 = () => { const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
const u4 = () => { const v = (b[p] << 24) | (b[p+1] << 16) | (b[p+2] << 8) | b[p+3]; p += 4; return v >>> 0; };
if (u4() !== 0xCAFEBABE) throw new Error('bad');
u2(); u2();
const cpCount = u2();
const utf8: (string | undefined)[] = new Array(cpCount);
const clsName: number[] = new Array(cpCount);
const cpRaw: { tag: number; a: number; bnum: number }[] = new Array(cpCount);
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  cpRaw[i] = { tag, a: 0, bnum: 0 };
  switch (tag) {
    case 1: { const len = u2(); utf8[i] = b.slice(p, p+len).toString('utf8'); p += len; break; }
    case 7: clsName[i] = u2(); break;
    case 9: case 10: case 11: case 12: case 17: case 18: { const a = u2(); const c = u2(); cpRaw[i].a = a; cpRaw[i].bnum = c; break; }
    case 15: { u1(); u2(); break; }
    case 16: case 8: case 19: case 20: u2(); break;
    case 3: case 4: p += 4; break;
    case 5: case 6: p += 8; i++; break;
    default: throw new Error(`tag ${tag} at ${i}`);
  }
}
const cls = (idx: number) => { const n = clsName[idx]; return n ? (utf8[n] ?? '?') : `#${idx}`; };
// Methodref(tag 10) -> Class.Name:nameAndType-desc
const mref = (idx: number): string => {
  const e = cpRaw[idx]; if (!e) return `#${idx}`;
  const cl = cls(e.a);
  const nt = cpRaw[e.bnum];
  const nm = nt ? utf8[nt.a] : '?';
  const dsc = nt ? utf8[nt.bnum] : '?';
  return `${cl}.${nm}:${dsc}`;
};
u2(); u2(); u2();
const ifc = u2(); for (let i = 0; i < ifc; i++) u2();
const fields = u2();
for (let i = 0; i < fields; i++) { u2(); u2(); u2(); skip(false); }
const methods = u2();
const names: string[] = [];
for (let i = 0; i < methods; i++) {
  u2(); const nameIdx = u2(); u2();
  const name = utf8[nameIdx] ?? '';
  names.push(name);
  skip(name === 'registerPackets');
}
function skip(parse: boolean) {
  const n = u2();
  for (let i = 0; i < n; i++) {
    const attrIdx = u2(); const len = u4();
    const attrName = utf8[attrIdx];
    if (parse && attrName === 'Code') {
      u2(); u2();
      const codeLen = u4();
      const code = b.slice(p, p + codeLen); p += codeLen;
      // linear scan, resolve interesting ops
      let i = 0;
      const out: string[] = [];
      while (i < codeLen) {
        const op = code[i];
        if (op === 0xb8 || op === 0xb6 || op === 0xb7 || op === 0xb9 || op === 0xba) { // invoke*
          const idx = (code[i+1] << 8) | (code[i+2] & 0xff);
          if (op === 0xba) {
            // invokedynamic: 0xba idx u2, 0 0
            out.push(`invokedynamic #${idx}`);
          } else {
            out.push(`invoke ${mref(idx)}`);
          }
          i += 3;
          continue;
        }
        if (op === 0xbb) { const idx = (code[i+1] << 8) | (code[i+2] & 0xff); out.push(`new ${cls(idx)}`); i += 3; continue; }
        // length table approximations: just advance 1 (enough — we only need resolution, mis-skips harmless)
        i++;
      }
      for (const l of out) console.log(l);
      const exLen = u2(); p += exLen * 8;
      const an = u2();
      for (let a = 0; a < an; a++) { u2(); const l = u4(); p += l; }
    } else {
      p += len;
    }
  }
}
console.error(names.filter(n => n.includes('lambda')).slice(0, 10).join('\n'));
console.error('total methods:', names.length);
