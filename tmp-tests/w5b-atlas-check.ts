// Parse the .aatls atlas and dump core-related region names + sizes.
import { readFileSync } from 'node:fs';

const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
let pos = 0;
const rdStr = (): string => {
  const len = view.getUint16(pos); pos += 2;
  const s = data.subarray(pos, pos + len).toString('utf8'); pos += len;
  return s;
};
const rdByte = (): number => view.getUint8(pos++);
const rdShort = (): number => { const v = view.getInt16(pos); pos += 2; return v; };
const rdInt = (): number => { const v = view.getInt32(pos); pos += 4; return v; };

if (String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') throw new Error('bad header');
pos = 6;
const regions: { name: string; page: string; w: number; h: number }[] = [];
const pages: string[] = [];
while (pos < data.length) {
  if (rdByte() !== 1) throw new Error(`bad marker at ${pos}`);
  const image = rdStr();
  rdShort(); rdShort(); rdByte(); rdByte(); rdByte(); rdByte();
  const count = rdInt();
  pages.push(image);
  for (let j = 0; j < count; j++) {
    const name = rdStr();
    rdShort(); rdShort();
    const w = rdShort(), h = rdShort();
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
    if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
    regions.push({ name, page: image, w, h });
  }
}
console.log('pages:', pages.join(', '));
console.log('total regions:', regions.length);
console.log('\n--- core regions ---');
for (const r of regions) {
  if (/core/.test(r.name) && !/cores/.test(r.name)) console.log(`${r.name}  ${r.w}x${r.h}  [${r.page}]`);
}
console.log('\n--- team overlay candidates (core) ---');
for (const r of regions) {
  if (/team/.test(r.name) && /core|shard|foundation|nucleus|bastion|citadel|acropolis/.test(r.name)) console.log(`${r.name}  ${r.w}x${r.h}`);
}
console.log('\n--- glow/light candidates ---');
for (const r of regions) {
  if (/glow|light|circle-white|circle-shadow/.test(r.name)) console.log(`${r.name}  ${r.w}x${r.h}`);
}
