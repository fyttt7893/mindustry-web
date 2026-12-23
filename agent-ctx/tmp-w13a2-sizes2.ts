import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const by = new Map(parsed.regions.map(r => [r.name, r]));
for (const n of ['duo-barrel-l','duo-barrel-r','cyclone-barrel-1','cyclone-barrel-2','cyclone-barrel-3','salvo-barrel','salvo-side-l','scatter-mid','sublimate-nozzle-l','sublimate-back-l','sublimate-front-l','titan-barrel','titan-side-l','diffuse-front-l','disperse-mid','disperse-side-l','disperse-blade-l','afflict-blade-l','lustre-mid','scathe-mid','scathe-missile','smite-mid','smite-blade-l','smite-front-l','malign-mouth','malign-mid','malign-end','malign-front-l','malign-back-l','malign-spine-l','malign-main','block-1','block-2','block-3','block-4','reinforced-block-2','reinforced-block-3','reinforced-block-4','reinforced-block-5','duo','scatter','cyclone','diffuse','sublimate','titan','afflict']) {
  const r = by.get(n);
  console.log(n.padEnd(22), r ? `${r.width}x${r.height}` : 'MISSING');
}
