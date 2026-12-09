import { parseAatls } from '/home/z/my-project/src/game/arc/graphics/region';
import { readFileSync } from 'fs';
const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const { regions } = parseAatls(new Uint8Array(data));
const names = ['scale_marker', 'unit-stell-full', 'unit-stell', 'block-tank-fabricator', 'block-tank-fabricator-out', 'block-tank-fabricator-top', 'block-tank-fabricator-dark', 'block-ground-factory', 'block-mech-fabricator', 'block-ship-fabricator', 'unit-flare-full'];
for (const n of names) {
  const r = regions.find(x => x.name === n);
  console.log(n.padEnd(30), r ? `${r.packedWidth}x${r.packedHeight}` : 'MISSING');
}
