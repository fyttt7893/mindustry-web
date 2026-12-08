/* W12-D3: dump atlas regions of interest from our aatls files (analysis tool, not part of build). */
import { readFileSync } from 'node:fs';

function rdStr(view: DataView, state: { pos: number }): string {
  const len = view.getUint16(state.pos); state.pos += 2;
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(state.pos + i));
  state.pos += len;
  return s;
}

function parseAatls(data: Buffer) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 6; // skip AATLS + version
  const pages: any[] = [];
  const regions: any[] = [];
  while (pos < data.length) {
    const st = { pos };
    const marker = view.getUint8(st.pos++);
    if (marker !== 1) throw new Error(`Invalid page marker at ${st.pos}`);
    const image = rdStr(view, st);
    const w = view.getInt16(st.pos); st.pos += 2;
    const h = view.getInt16(st.pos); st.pos += 2;
    const min = view.getUint8(st.pos++);
    const mag = view.getUint8(st.pos++);
    const wrapX = view.getUint8(st.pos++);
    const wrapY = view.getUint8(st.pos++);
    const count = view.getInt32(st.pos); st.pos += 4;
    pages.push({ image, w, h, count });
    for (let i = 0; i < count; i++) {
      const name = rdStr(view, st);
      const left = view.getInt16(st.pos); st.pos += 2;
      const top = view.getInt16(st.pos); st.pos += 2;
      const rw = view.getInt16(st.pos); st.pos += 2;
      const rh = view.getInt16(st.pos); st.pos += 2;
      const hasOffsets = view.getUint8(st.pos++);
      if (hasOffsets) st.pos += 8;
      const hasSplits = view.getUint8(st.pos++);
      if (hasSplits) st.pos += 8;
      const hasPads = view.getUint8(st.pos++);
      if (hasPads) st.pos += 8;
      regions.push({ name, page: image, left, top, w: rw, h: rh, splits: hasSplits, pads: hasPads, offsets: hasOffsets });
    }
    pos = st.pos;
  }
  return { pages, regions };
}

const base = '/home/z/my-project/public/assets/sprites/';
const files = ['sprites.aatls'];
try {
  const fs = readFileSync(base + 'sprites2.aatls'); files.push('sprites2.aatls');
} catch {}
const all: any[] = [];
for (const f of ['sprites.aatls', 'sprites2.aatls', 'sprites3.aatls', 'sprites4.aatls']) {
  try {
    const buf = readFileSync(base + f);
    const parsed = parseAatls(buf);
    console.log(`# ${f}: pages=${JSON.stringify(parsed.pages.map((p: any) => p.image + ' ' + p.w + 'x' + p.h + ' n=' + p.count))}`);
    for (const r of parsed.regions) all.push(r);
  } catch (e) { console.log(`# ${f}: MISSING`); }
}

const wants = process.argv.slice(2);
const map = new Map(all.map(r => [r.name, r]));
for (const want of wants) {
  const r = map.get(want);
  if (r) console.log(`${want}: ${r.w}x${r.h} @(${r.left},${r.top}) page=${r.page} splits=${r.splits} pads=${r.pads}`);
  else console.log(`${want}: NOT FOUND`);
}
if (!wants.length) console.log(`total regions: ${all.length}`);
