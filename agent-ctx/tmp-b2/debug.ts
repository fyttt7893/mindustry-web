import { readFileSync } from 'node:fs';
const buf = readFileSync('/home/z/my-project/agent-ctx/tmp-b2/Call.class');
let p = 0;
const u1 = () => buf[p++];
const u2 = () => { const v = (buf[p] << 8) | buf[p + 1]; p += 2; return v; };
const u4 = () => { const v = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0; p += 4; return v; };
u4(); u2(); u2();
const cpCount = u2();
const cp: Array<any> = [null];
for (let i = 1; i < cpCount; i++) {
  const tag = u1();
  if (tag === 1) { const len = u2(); cp[i] = { tag, s: buf.subarray(p, p + len).toString('latin1') }; p += len; }
  else if (tag === 3 || tag === 4) cp[i] = { tag, v: u4() };
  else if (tag === 5 || tag === 6) { cp[i] = { tag }; p += 8; i++; cp.push(null); }
  else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) cp[i] = { tag, idx: u2() };
  else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) cp[i] = { tag, a: u2(), b: u2() };
  else if (tag === 15) cp[i] = { tag, kind: u1(), ref: u2() };
  else throw new Error(`tag ${tag}`);
}
const utf8 = (i: number) => cp[i].s;
u2(); u2(); u2();
const ifcN = u2(); for (let i = 0; i < ifcN; i++) u2();
let fN = u2();
for (let i = 0; i < fN; i++) { u2(); u2(); u2(); const aN = u2(); for (let j = 0; j < aN; j++) { u2(); p += u4(); } }
const methods: any[] = [];
let mN = u2();
for (let i = 0; i < mN; i++) {
  u2(); const nameI = u2(); const descI = u2(); const aN = u2();
  let code: Uint8Array | null = null;
  for (let j = 0; j < aN; j++) {
    const ni = u2(); const len = u4();
    if (utf8(ni) === 'Code') { const end = p + len; u2(); u2(); const cl = u4(); code = buf.subarray(p, p + cl); p = end; }
    else p += len;
  }
  methods.push({ name: utf8(nameI), desc: utf8(descI), code: code ?? new Uint8Array(0) });
}
let cN = u2();
let bootstraps: number[][] = [];
for (let i = 0; i < cN; i++) {
  const ni = u2(); const len = u4();
  if (utf8(ni) === 'BootstrapMethods') {
    const end = p + len; const num = u2();
    for (let b = 0; b < num; b++) { u2(); const argc = u2(); const args: number[] = []; for (let a = 0; a < argc; a++) args.push(u2()); bootstraps.push(args); }
    p = end;
  } else p += len;
}
console.log('methods:', methods.map(m => `${m.name}(${m.code.length})`).join(' '));
console.log('bootstraps:', bootstraps.length);
const reg = methods.find(m => m.name === 'registerPackets');
const c = reg.code;
let baCount = 0;
for (let i = 0; i < c.length; i++) if (c[i] === 0xba) baCount++;
console.log('registerPackets code len', c.length, 'raw 0xba bytes:', baCount);
// first 60 bytes hex
console.log('head:', Array.from(c.subarray(0, 80)).map(b => b.toString(16).padStart(2, '0')).join(' '));
