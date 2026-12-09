import { readFileSync } from 'fs';
// List which turret plain/preview/outline regions exist (W13-A2b H1 body-region check).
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
const turrets = ['duo','scatter','scorch','hail','arc','wave','lancer','swarmer','salvo','fuse','ripple','cyclone','foreshadow','spectre','meltdown','segment','parallax','tsunami','breach','diffuse','sublimate','titan','disperse','afflict','lustre','scathe','smite','malign'];
for (const t of turrets) {
  const row = [t];
  for (const suf of ['', '-preview', '-outline', '-top', '-liquid', '-heat', '-base']) {
    row.push((names.has(t + suf) ? 'Y' : '-') + suf);
  }
  console.log(row.join('  '));
}
