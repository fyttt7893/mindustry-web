import { parseAatls } from '/home/z/my-project/src/game/arc/graphics/region';
import { readFileSync } from 'fs';
const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const { regions } = parseAatls(new Uint8Array(data));
for (const n of ['tank-fabricator', 'tank-fabricator-out', 'tank-fabricator-top', 'tank-fabricator-dark', 'tank-fabricator-preview', 'ground-factory', 'ground-factory-out', 'ground-factory-top', 'mech-fabricator', 'ship-fabricator', 'refabricator']) {
  const r = regions.find(x => x.name === n);
  console.log(n.padEnd(30), r ? `${r.packedWidth}x${r.packedHeight}` : 'MISSING');
}
const facs = regions.filter(r => /fabricator|factory|assembler/.test(r.name)).map(r => r.name);
console.log('factory-ish regions:', facs.slice(0, 40).join(', '));
