// Probe the shipped atlas for the underline/cursor/selection regions' splits+pads.
import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const data = readFileSync('public/assets/sprites/sprites.aatls');
const { regions } = parseAatls(new Uint8Array(data));
for (const name of ['underline', 'underline-white', 'underline-disabled', 'underline-red', 'cursor', 'selection', 'button']) {
  const r = regions.find((x) => x.name === name);
  console.log(name, r ? JSON.stringify({ splits: r.splits, pads: r.pads, w: r.width, h: r.height }) : 'MISSING');
}
