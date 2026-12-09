import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = parsed.regions.map(r => r.name);
for (const pfx of ['afflict','lustre','smite','disperse','sublimate','diffuse','scathe','malign','titan','duo','scatter','salvo','cyclone','meltdown','lancer']) {
  console.log('== ' + pfx + ': ' + names.filter(n => n.startsWith(pfx + '-') || n === pfx).sort().join(' '));
}
