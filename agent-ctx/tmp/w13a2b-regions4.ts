import { readFileSync } from 'fs';
const adata = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const av = new DataView(adata.buffer, adata.byteOffset, adata.byteLength);
let pos = 6;
const rdStr = () => { const len = av.getUint16(pos); pos += 2; const s = Buffer.from(adata.buffer, adata.byteOffset + pos, len).toString('utf8'); pos += len; return s; };
const rdB = () => av.getUint8(pos++);
const rdS = () => { const v = av.getInt16(pos); pos += 2; return v; };
const rdI = () => { const v = av.getInt32(pos); pos += 4; return v; };
const names = new Set<string>();
while (pos < adata.length) { rdB(); rdStr(); rdS(); rdS(); rdB(); rdB(); rdB(); rdB(); const count = rdI();
  for (let j = 0; j < count; j++) { const name = rdStr(); rdS(); rdS(); rdS(); rdS(); if (rdB()) { rdS(); rdS(); rdS(); rdS(); } if (rdB()) { rdS(); rdS(); rdS(); rdS(); } if (rdB()) { rdS(); rdS(); rdS(); rdS(); } names.add(name); } }
for (const w of ['duo-barrel-l-outline','duo-barrel-r-outline','scatter-mid-outline','salvo-side-r-outline','salvo-barrel-outline','cyclone-barrel-1-outline','diffuse-front-l-outline','sublimate-back-l-outline','sublimate-nozzle-l-outline','titan-barrel-outline','titan-side-r-outline','disperse-blade-l-outline','afflict-blade-l-outline','lustre-inner-l-outline','lustre-mid-outline','scathe-blade-l-outline','scathe-missile-outline','smite-blade-l-outline','smite-spine-l-outline','malign-front-l-outline','malign-spine-l-outline','malign-mouth-outline','turret-outline-0']) {
  console.log((names.has(w) ? 'Y ' : '- ') + w);
}
