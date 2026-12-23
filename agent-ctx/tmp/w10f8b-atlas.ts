import { parseAatls } from '../../src/game/arc/graphics/region';
import { readFileSync } from 'node:fs';
const data = new Uint8Array(readFileSync('public/assets/sprites/sprites.aatls'));
const { pages, regions } = parseAatls(data);
console.log('pages:', pages.map(p => `${p.image} ${p.width}x${p.height}`));
for (const name of ['white', 'force-projector', 'force-projector-top', 'circle', 'block-border', 'scale_marker', 'error']) {
  const r = regions.find(r => r.name === name);
  if (!r) { console.log(name, ': NOT FOUND'); continue; }
  const t = r as any;
  console.log(name, ': page', t._page, 'left', t._left, 'top', t._top, 'w', r.packedWidth, 'h', r.packedHeight);
}
console.log('total regions:', regions.length);
