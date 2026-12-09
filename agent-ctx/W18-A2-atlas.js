#!/usr/bin/env node
// Parse sprites.aatls (same format as port region.ts) and dump page filters
// + check horizontal/vertical gaps between adjacent sprite rects.
const fs = require('fs');
const path = process.argv[2] || '/home/z/my-project/public/assets/sprites/sprites.aatls';
const data = fs.readFileSync(path);
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
let pos = 0;
const rdStr = () => { const len = view.getUint16(pos); pos += 2; const s = data.slice(pos, pos + len).toString('utf8'); pos += len; return s; };
const rdByte = () => view.getUint8(pos++);
const rdShort = () => { const v = view.getInt16(pos); pos += 2; return v; };
const rdInt = () => { const v = view.getInt32(pos); pos += 4; return v; };
if (String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') throw new Error('bad header');
pos = 6;
const FILTERS = ['nearest', 'linear', 'mipmap', 'mipmapNN', 'mipmapLN', 'mipmapNL', 'mipmapLL'];
const pages = [];
while (pos < data.length) {
  const marker = rdByte();
  if (marker !== 1) throw new Error('bad page marker at ' + pos);
  const image = rdStr();
  const w = rdShort(), h = rdShort();
  const min = FILTERS[rdByte()], mag = FILTERS[rdByte()];
  const wrapX = rdByte(), wrapY = rdByte();
  const count = rdInt();
  const regions = [];
  for (let j = 0; j < count; j++) {
    const name = rdStr();
    const left = rdShort(), top = rdShort(), rw = rdShort(), rh = rdShort();
    const hasOff = rdByte(); if (hasOff) { rdShort(); rdShort(); rdShort(); rdShort(); }
    const hasSplits = rdByte(); if (hasSplits) { rdShort(); rdShort(); rdShort(); rdShort(); }
    const hasPads = rdByte(); if (hasPads) { rdShort(); rdShort(); rdShort(); rdShort(); }
    regions.push({ name, left, top, w: rw, h: rh });
  }
  pages.push({ image, w, h, min, mag, wrapX, wrapY, count, regions });
}
for (const p of pages) {
  console.log(`PAGE ${p.image} ${p.w}x${p.h} min=${p.min} mag=${p.mag} wrap=(${p.wrapX},${p.wrapY}) regions=${p.count}`);
}
// Gap analysis on the main page (sprites.png)
const p = pages[0];
const rects = p.regions;
let minHorGap = 1e9, minVerGap = 1e9, touching = 0, overlap = 0;
for (let i = 0; i < rects.length; i++) {
  for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const yOverlap = a.top < b.top + b.h && b.top < a.top + a.h;
    const xOverlap = a.left < b.left + b.w && b.left < a.left + a.w;
    if (xOverlap && yOverlap) { overlap++; continue; }
    if (yOverlap) {
      const gap = b.left >= a.left + a.w ? b.left - (a.left + a.w) : a.left - (b.left + b.w);
      if (gap < minHorGap) minHorGap = gap;
      if (gap === 0) touching++;
    }
    if (xOverlap) {
      const gap = b.top >= a.top + a.h ? b.top - (a.top + a.h) : a.top - (b.top + b.h);
      if (gap < minVerGap) minVerGap = gap;
      if (gap === 0) touching++;
    }
  }
}
console.log(`main page: ${rects.length} rects; overlapping=${overlap} touching=${touching} minHorGap=${minHorGap} minVerGap=${minVerGap}`);
// Print a few sample regions for duct/conveyor/floors
for (const want of ['duct-top-1', 'duct-bottom-1', 'conveyor-0-0', 'item-copper', 'grass1', 'sand1', 'stone1', 'cross', 'center', 'source-bottom', 'duct-router', 'duct-router-top']) {
  const r = rects.find(x => x.name === want);
  console.log(want, r ? `${r.left},${r.top} ${r.w}x${r.h}` : 'MISSING');
}
