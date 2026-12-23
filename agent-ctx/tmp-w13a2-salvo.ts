import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = parsed.regions.map(r => r.name).sort();
for (const t of ['salvo','scathe','smite','malign','lustre','disperse','breach','tsunami','ripple','spectre','foreshadow','fuse','swarmer','spirit']) {
  console.log(t + ':', names.filter(n => n.includes(t)).join(' '));
}
