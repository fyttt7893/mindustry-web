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
const wants = ['titan','titan-preview','titan-barrel','titan-side','titan-outline','afflict','afflict-preview','afflict-blade','afflict-blade-l','afflict-blade-r','afflict-blade-glow','duo','duo-preview','duo-barrel-l','duo-barrel-r','salvo','salvo-preview','salvo-side','salvo-barrel','lustre','lustre-preview','lustre-blade','lustre-inner','lustre-mid','smite','smite-preview','smite-mid','scathe','scathe-preview','scathe-missile','scathe-missile-phase','scathe-missile-surge','malign','malign-preview','malign-mouth','block-1','block-2','block-3','block-4','block-5','reinforced-block-2','reinforced-block-3','reinforced-block-4','reinforced-block-5'];
for (const w of wants) console.log((names.has(w) ? 'Y ' : '- ') + w);
console.log('total regions:', names.size);
