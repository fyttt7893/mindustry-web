import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const by = new Map(parsed.regions.map(r => [r.name, r]));
for (const n of ['duo','duo-preview','duo-outline','scatter','scatter-preview','salvo','salvo-preview','cyclone','cyclone-preview','sublimate','sublimate-preview','titan','titan-preview','scathe','scathe-preview','smite','smite-preview','malign','malign-preview','lustre','lustre-preview','lancer','meltdown','breach','breach-preview','diffuse','diffuse-preview','disperse','disperse-preview','afflict','afflict-preview','wave','wave-preview']) {
  const r = by.get(n);
  console.log(n.padEnd(20), r ? `${r.width}x${r.height}` : 'MISSING');
}
