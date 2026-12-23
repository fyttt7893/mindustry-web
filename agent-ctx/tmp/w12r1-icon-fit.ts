/* W12-R1: quantify registerIcon fit-math deviation — dims of every icons.properties
   "-ui" region on the logo (UI) page, Java Scaling.fit vs our min(w,size) math.
   Java (Fonts.java L137-163): size=(int)(lineHeight/scaleY)=20;
   fit = min(20/w, 20/h) (UPSCALES); w=(int)(w*fit), h=(int)(h*fit);
   xoffset=(size-w)/2, yoffset=(size-h)/2-size, xadvance=size.
   Ours (icons.ts L1426-1443): outW=min(w,20), scale=outW/w (never upscales,
   height unconstrained), no int casts. */
import { readFileSync } from 'node:fs';

const AATLS = '/home/z/my-project/public/assets/sprites/sprites.aatls';
const ICONS = '/home/z/my-project/src/game/mindustry/ui/icons.ts';

function rdStr(view: DataView, st: { pos: number }): string {
  const len = view.getUint16(st.pos); st.pos += 2;
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(st.pos + i));
  st.pos += len;
  return s;
}

// parse atlas
const data = readFileSync(AATLS);
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
let pos = 6;
const pages: { image: string }[] = [];
const regions: { name: string; page: number; w: number; h: number }[] = [];
while (pos < data.length) {
  const marker = view.getUint8(pos++);
  if (marker !== 1) throw new Error('bad marker');
  const st = { pos };
  const image = rdStr(view, st);
  view.getInt16(st.pos); st.pos += 2; view.getInt16(st.pos); st.pos += 2;
  for (let i = 0; i < 4; i++) view.getUint8(st.pos++);
  const count = view.getInt32(st.pos); st.pos += 4;
  const pageIdx = pages.length;
  pages.push({ image });
  for (let j = 0; j < count; j++) {
    const name = rdStr(view, st);
    view.getInt16(st.pos); st.pos += 2; // left
    view.getInt16(st.pos); st.pos += 2; // top
    const w = view.getInt16(st.pos); st.pos += 2;
    const h = view.getInt16(st.pos); st.pos += 2;
    if (view.getUint8(st.pos++)) st.pos += 8; // offsetX/Y + originalW/H (4 shorts)
    if (view.getUint8(st.pos++)) st.pos += 8;
    if (view.getUint8(st.pos++)) st.pos += 8;
    regions.push({ name, page: pageIdx, w, h });
  }
  pos = st.pos;
}
const logoPage = regions.find((r) => r.name === 'logo')!.page;
console.log('logo page:', pages[logoPage].image);

// parse ICONS_PROPERTIES names+textures from icons.ts
const src = readFileSync(ICONS, 'utf8');
const m = /ICONS_PROPERTIES = `([\s\S]*?)`/.exec(src)!;
const entries: { code: number; name: string; tex: string }[] = [];
for (const line of m[1].split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const eq = t.indexOf('=');
  const [name, tex] = t.slice(eq + 1).split('|');
  entries.push({ code: parseInt(t.slice(0, eq), 10), name, tex });
}
console.log('icons.properties entries:', entries.length);

const byName = new Map(regions.map((r) => [r.name, r]));
let overlap = 0, undersized = 0, flippedRisk = 0, same = 0;
const worst: { name: string; w: number; h: number; jw: number; jh: number; ow: number; oh: number }[] = [];
for (const e of entries) {
  const r = byName.get(e.tex);
  if (!r) { continue; }
  if (r.page !== logoPage) continue; // Java skips non-UI-page regions
  const size = 20; // def lineHeight 20 (EXACT_METRICS mindustry-font@18)
  const jScale = Math.min(size / r.w, size / r.h);
  const jw = Math.trunc(r.w * jScale), jh = Math.trunc(r.h * jScale);
  const ow = Math.min(r.w, size);
  const oscale = ow / r.w;
  const oh = Math.trunc(r.h * oscale);
  if (oh > size) overlap++;
  if (jw > ow + 0.001 || jh > oh + 0.001) undersized++;
  if (jw === ow && jh === oh) same++; else worst.push({ name: e.name, w: r.w, h: r.h, jw, jh, ow, oh });
}
console.log(`on UI page: overlap(too tall)=${overlap} undersized(Java bigger)=${undersized} exact-same=${same}`);
worst.sort((a, b) => (b.oh - b.jh) - (a.oh - a.jh));
console.log('\nworst mismatches (name, region w x h, Java w x h, ours w x h):');
for (const x of worst.slice(0, 25)) console.log(`  ${x.name}: ${x.w}x${x.h} -> java ${x.jw}x${x.jh}, ours ${x.ow}x${x.oh}`);
console.log('\nberyllium + a few specific:');
for (const nm of ['beryllium', 'copper', 'lead', 'tungsten', 'thorium', 'sand', 'coal', 'scrap']) {
  const e = entries.find((x) => x.name === nm);
  if (!e) { console.log(`  ${nm}: NOT in icons.properties`); continue; }
  const r = byName.get(e.tex);
  if (!r) { console.log(`  ${nm}: region ${e.tex} missing`); continue; }
  const size = 20;
  const jScale = Math.min(size / r.w, size / r.h);
  const ow = Math.min(r.w, size);
  console.log(`  ${nm}: region ${r.w}x${r.h} page${r.page} -> java ${Math.trunc(r.w * jScale)}x${Math.trunc(r.h * jScale)} ours ${ow}x${Math.trunc(r.h * (ow / r.w))}`);
}
