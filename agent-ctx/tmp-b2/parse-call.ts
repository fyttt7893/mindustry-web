// Parse mindustry/gen/Call.class from the v159.7 server-release.jar and derive
// the exact Net.registerPacket registration order (packet IDs 6+).
// Method: parse constant pool + methods; registerPackets() invokes
// Net.registerPacket(X::new) via invokedynamic; each indy's bootstrap arg is a
// MethodHandle to synthetic lambda$registerPackets$N which news exactly one
// *CallPacket class. javac numbers lambdas in source order = registration order.
import { readFileSync } from 'node:fs';

const buf = readFileSync('/home/z/my-project/agent-ctx/tmp-b2/Call.class');
let p = 0;
const u1 = () => buf[p++];
const u2 = () => { const v = (buf[p] << 8) | buf[p + 1]; p += 2; return v; };
const u4 = () => { const v = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0; p += 4; return v; };

if (u4() !== 0xCAFEBABE) throw new Error('not a class file');
u2(); u2(); // minor, major
const cpCount = u2();
const cp: Array<Record<string, unknown> | null> = [null]; // 1-indexed
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  switch (tag) {
    case 1: { const len = u2(); const bytes = buf.subarray(p, p + len); p += len; cp[i] = { tag, s: bytes.toString('latin1') }; break; }
    case 3: case 4: cp[i] = { tag, v: u4() }; break;
    case 5: case 6: cp[i] = { tag, hi: u4(), lo: u4() }; i++; cp.push(null); break; // 2 slots
    case 7: case 8: case 16: case 19: case 20: cp[i] = { tag, idx: u2() }; break;
    case 9: case 10: case 11: case 12: case 17: case 18: cp[i] = { tag, a: u2(), b: u2() }; break;
    case 15: cp[i] = { tag, kind: u1(), ref: u2() }; break;
    default: throw new Error(`cp tag ${tag} at ${i}`);
  }
}
const utf8 = (i: number) => (cp[i] as { s: string }).s;
const clsName = (i: number) => { const e = cp[i] as { idx: number }; return utf8(e.idx).replace(/\//g, '.'); };
const natName = (i: number) => utf8((cp[i] as { a: number; b: number }).a);
const mhName = (i: number) => { const e = cp[i] as { kind: number; ref: number }; const mref = cp[e.ref] as { a: number; b: number }; return { cls: clsName(mref.a), name: natName(mref.b) }; };

u2(); u2(); u2(); // access, this, super
const ifcN = u2(); for (let i = 0; i < ifcN; i++) u2();
// fields
let fN = u2();
for (let i = 0; i < fN; i++) { u2(); u2(); u2(); const aN = u2(); for (let j = 0; j < aN; j++) { u2(); const len = u4(); p += len; } }
// methods
type M = { name: string; desc: string; code: Uint8Array };
const methods: M[] = [];
let mN = u2();
for (let i = 0; i < mN; i++) {
  u2(); const nameI = u2(), descI = u2(); const aN = u2();
  let code: Uint8Array | null = null;
  for (let j = 0; j < aN; j++) {
    const nameIdx = u2(); const len = u4(); const attrName = utf8(nameIdx);
    if (attrName === 'Code') {
      const end = p + len;
      u2(); u2(); const cl = u4(); code = buf.subarray(p, p + cl); p = end;
    } else p += len;
  }
  methods.push({ name: utf8(nameI), desc: utf8(descI), code: code ?? new Uint8Array(0) });
}
// class attributes → find BootstrapMethods
let cN = u2();
let bootstraps: Array<Array<number>> = [];
for (let i = 0; i < cN; i++) {
  const nameIdx = u2(); const len = u4(); const attrName = utf8(nameIdx);
  if (attrName === 'BootstrapMethods') {
    const end = p + len;
    const num = u2(); bootstraps = [];
    for (let b = 0; b < num; b++) {
      u2(); const argc = u2(); const args: number[] = [];
      for (let a = 0; a < argc; a++) args.push(u2());
      bootstraps.push(args);
    }
    p = end;
  } else p += len;
}

// find `new X` classes in lambda bodies
function news(code: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i + 2 < code.length; i++) {
    if (code[i] === 0xbb) { // new
      const idx = (code[i + 1] << 8) | code[i + 2];
      const e = cp[idx];
      if (e && (e as { tag: number }).tag === 7) out.push(clsName(idx));
    }
  }
  return out;
}

const lambdaNew = new Map<string, string[]>();
for (const m of methods) {
  const mm = /^lambda\$(.+)\$(\d+)$/.exec(m.name);
  if (mm) {
    const key = `${mm[1]}#${parseInt(mm[2], 10)}`;
    lambdaNew.set(key, news(m.code));
  }
}

// scan registerPackets (or clinit) for invokedynamic → bootstrap idx
function indyOrder(m: M): string[] {
  const out: string[] = [];
  const c = m.code;
  for (let i = 0; i + 4 < c.length; i++) {
    if (c[i] === 0xba) {
      const cpIdx = (c[i + 1] << 8) | c[i + 2];
      const entry = cp[cpIdx];
      let bidx = -1;
      if (entry && (entry as { tag: number }).tag === 18) bidx = (entry as { a: number; b: number }).a;
      if (bidx >= 0 && bidx < bootstraps.length) {
        // last MethodHandle arg is the impl method
        for (const arg of bootstraps[bidx]) {
          const e = cp[arg];
          if (e && (e as { tag: number }).tag === 15) {
            const { cls, name } = mhName(arg);
            out.push(`${cls}::${name}`);
          }
        }
      }
    }
  }
  return out;
}

const reg = methods.find((m) => m.name === 'registerPackets');
if (!reg) throw new Error('no registerPackets');
const order = indyOrder(reg);
console.log(`indy sites: ${order.length}`);
const ids: Array<{ id: number; lambda: string; cls: string[] }> = [];
for (let i = 0; i < order.length; i++) {
  const site = order[i];
  const mm = /lambda\$(.+)\$(\d+)$/.exec(site.split('::')[1]);
  const key = mm ? `${mm[1]}#${parseInt(mm[2], 10)}` : site;
  const cls = lambdaNew.get(key) ?? ['?'];
  ids.push({ id: 6 + i, lambda: site.split('::')[1], cls });
}
for (const e of ids) {
  console.log(`${String(e.id).padStart(3)} ${e.cls.join(',')}`);
}
