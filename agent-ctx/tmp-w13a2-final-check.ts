import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = new Set(parsed.regions.map(r => r.name));
for (const t of ['arc','scorch','hail','swarmer','segment','build-tower']) {
  console.log(t.padEnd(12), 'region=' + (names.has(t) ? 'Y' : '-'), 'heat=' + (names.has(t + '-heat') ? 'Y' : '-'),
    'preview=' + (names.has(t + '-preview') ? 'Y' : '-'), 'liquid=' + (names.has(t + '-liquid') ? 'Y' : '-'),
    'top=' + (names.has(t + '-top') ? 'Y' : '-'), 'base=' + (names.has(t + '-base') ? 'Y' : '-'));
}
