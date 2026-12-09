import { readFileSync } from 'node:fs';
const buf = readFileSync('/home/z/my-project/agent-ctx/tmp-b2/Call.class');
let p = 0;
const u1 = () => buf[p++];
const u2 = () => { const v = (buf[p] << 8) | buf[p + 1]; p += 2; return v; };
const u4 = () => { const v = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0; p += 4; return v; };
u4(); u2(); u2();
const cpCount = u2();
const cp: any[] = [null];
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
const clsName = (i: number) => utf8(cp[i].idx);
const natName = (i: number) => utf8(cp[i].a);
const mhName = (i: number) => { const e = cp[i]; const mref = cp[e.ref]; return clsName(mref.a) + '.' + natName(mref.b); };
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
// dump first 3 bootstrap entries resolved
for (let b = 0; b < 3; b++) {
  const args = bootstraps[b].map((a) => {
    const e = cp[a];
    if (!e) return '?';
    if (e.tag === 15) return `MH:${mhName(a)}`;
    if (e.tag === 16) return 'MT';
    if (e.tag === 7) return `C:${clsName(a)}`;
    if (e.tag === 9 || e.tag === 10 || e.tag === 11) return `R:${clsName(e.a)}.${natName(e.b)}`;
    return `t${e.tag}`;
  });
  console.log(`bs[${b}]`, JSON.stringify(args));
}
const reg = methods.find((m) => m.name === 'registerPackets');
const c = reg.code;
for (let i = 0; i + 4 < c.length && i < 40; i += 8) {
  if (c[i] !== 0xba) { console.log('non-indy at', i, c[i].toString(16)); break; }
  const cpIdx = (c[i + 1] << 8) | c[i + 2];
  const e = cp[cpIdx];
  if (e?.tag === 18) {
    const bs = bootstraps[e.a];
    const names = bs.map((a) => cp[a]?.tag === 15 ? mhName(a) : `t${cp[a]?.tag}`).filter((s) => !s.startsWith('t'));
    console.log(i / 8, 'indy', cpIdx, 'bs', e.a, JSON.stringify(names));
  } else {
    console.log(i / 8, 'cp entry tag', e?.tag);
  }
}
