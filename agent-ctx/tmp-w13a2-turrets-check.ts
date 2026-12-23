import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = new Set(parsed.regions.map(r => r.name));
const turrets = ['duo','scatter','salvo','swarmer','fuse','ripple','cyclone','spectre','meltdown','lancer','foreshadow',
  'breach','diffuse','sublimate','titan','disperse','afflict','lustre','scathe','smite','malign','parallax','segment','prime'];
for (const t of turrets) {
  console.log(t.padEnd(11),
    'region=' + (names.has(t) ? 'Y' : '-'),
    'preview=' + (names.has(t + '-preview') ? 'Y' : '-'),
    'outline=' + (names.has(t + '-outline') ? 'Y' : '-'),
    'heat=' + (names.has(t + '-heat') ? 'Y' : '-'),
    'liquid=' + (names.has(t + '-liquid') ? 'Y' : '-'),
    'top=' + (names.has(t + '-top') ? 'Y' : '-'),
    'base=' + (names.has(t + '-base') ? 'Y' : '-'));
}
