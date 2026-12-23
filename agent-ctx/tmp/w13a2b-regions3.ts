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
// every region referenced by the 13 rigs (mirror parts expand to -r/-l; heat
// regions are unsuffixed + "-heat" even for mirrored parts — Java RegionPart.load)
const refs: [string, string][] = [
  // duo: 2x -barrel (mirrorless, recoilIndex) — wait, Java duo uses mirror? L3303: RegionPart("-barrel-l"/"-barrel-r") explicit, NOT mirror flag
  ['duo', 'duo-barrel-l'], ['duo', 'duo-barrel-r'],
  ['scatter', 'scatter-mid'],
  ['salvo', 'salvo-side-r'], ['salvo', 'salvo-side-l'], ['salvo', 'salvo-barrel'],
  ['cyclone', 'cyclone-barrel-3'], ['cyclone', 'cyclone-barrel-2'], ['cyclone', 'cyclone-barrel-1'],
  ['diffuse', 'diffuse-front-r'], ['diffuse', 'diffuse-front-l'],
  ['sublimate', 'sublimate-back-r'], ['sublimate', 'sublimate-back-l'], ['sublimate', 'sublimate-back-heat'],
  ['sublimate', 'sublimate-front-r'], ['sublimate', 'sublimate-front-l'], ['sublimate', 'sublimate-front-heat'],
  ['sublimate', 'sublimate-nozzle-r'], ['sublimate', 'sublimate-nozzle-l'], ['sublimate', 'sublimate-nozzle-heat'],
  ['titan', 'titan-barrel'], ['titan', 'titan-barrel-heat'], ['titan', 'titan-side-r'], ['titan', 'titan-side-l'], ['titan', 'titan-side-heat'],
  ['disperse', 'disperse-side-r'], ['disperse', 'disperse-side-l'],
  ['disperse', 'disperse-mid'], ['disperse', 'disperse-mid-heat'],
  ['disperse', 'disperse-blade-r'], ['disperse', 'disperse-blade-l'], ['disperse', 'disperse-blade-heat'],
  ['afflict', 'afflict-blade-r'], ['afflict', 'afflict-blade-l'], ['afflict', 'afflict-blade-heat'],
  ['afflict', 'afflict-blade-glow-heat'], // drawRegion=false → heat only
  ['lustre', 'lustre-blade-r'], ['lustre', 'lustre-blade-l'], ['lustre', 'lustre-blade-heat'],
  ['lustre', 'lustre-inner-r'], ['lustre', 'lustre-inner-l'], ['lustre', 'lustre-inner-heat'],
  ['lustre', 'lustre-mid'], ['lustre', 'lustre-mid-heat'],
  ['scathe', 'scathe-blade-r'], ['scathe', 'scathe-blade-l'], ['scathe', 'scathe-blade-heat'],
  ['scathe', 'scathe-side-r'], ['scathe', 'scathe-side-l'], ['scathe', 'scathe-side-heat'],
  ['scathe', 'scathe-mid'], ['scathe', 'scathe-mid-heat'],
  ['scathe', 'scathe-missile'], ['scathe', 'scathe-missile-heat'],
  ['scathe', 'scathe-missile-phase'], ['scathe', 'scathe-missile-surge'],
  ['smite', 'smite-mid'], ['smite', 'smite-mid-heat'],
  ['smite', 'smite-blade-r'], ['smite', 'smite-blade-l'], ['smite', 'smite-blade-heat'],
  ['smite', 'smite-front-r'], ['smite', 'smite-front-l'], ['smite', 'smite-front-heat'],
  ['smite', 'smite-back-r'], ['smite', 'smite-back-l'], ['smite', 'smite-back-heat'],
  ['smite', 'smite-blade-bar-r'], ['smite', 'smite-blade-bar-l'], ['smite', 'smite-blade-bar-heat'],
  ['smite', 'smite-spine-r'], ['smite', 'smite-spine-l'], ['smite', 'smite-spine-heat'],
  ['malign', 'malign-mouth'], ['malign', 'malign-mouth-heat'],
  ['malign', 'malign-end'],
  ['malign', 'malign-front-r'], ['malign', 'malign-front-l'], ['malign', 'malign-front-heat'],
  ['malign', 'malign-back-r'], ['malign', 'malign-back-l'], ['malign', 'malign-back-heat'],
  ['malign', 'malign-mid'], ['malign', 'malign-mid-heat'],
  ['malign', 'malign-spine-r'], ['malign', 'malign-spine-l'], ['malign', 'malign-spine-heat'],
];
let missing = 0;
for (const [turret, region] of refs) {
  if (!names.has(region)) { console.log(`MISSING  ${region}   (${turret})`); missing++; }
}
console.log(missing === 0 ? 'ALL PRESENT' : `${missing} missing of ${refs.length}`);
