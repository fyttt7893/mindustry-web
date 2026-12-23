import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = new Set(parsed.regions.map(r => r.name));
// which turrets have a block-<name>-full composite in the atlas?
const turrets = ['duo','scatter','salvo','swarmer','fuse','ripple','cyclone','spectre','meltdown','lancer','foreshadow',
  'breach','diffuse','sublimate','titan','disperse','afflict','lustre','scathe','smite','malign','parallax','segment','prime'];
for (const t of turrets) {
  console.log(t.padEnd(11), 'full=' + (names.has('block-' + t + '-full') ? 'Y' : '-'));
}
// also conveyor for the generic-convention control
console.log('conveyor full=' + (names.has('block-conveyor-full') ? 'Y' : '-'));
