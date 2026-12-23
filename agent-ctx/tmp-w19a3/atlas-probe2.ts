// W19-A3 probe 2: find tank-fabricator regions and unit regions sizes
import { parseAatls } from '/home/z/my-project/src/game/arc/graphics/region';
import { readFileSync } from 'node:fs';

const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(data));
const names = parsed.regions.map((r) => r.name);
for (const n of names.filter((n) => n.includes('tank-fabricator'))) {
  const r = parsed.regions.find((x) => x.name === n)!;
  console.log(n, `${r.packedWidth}x${r.packedHeight} (orig ${r.originalWidth}x${r.originalHeight})`);
}
console.log('---units stell family---');
for (const n of names.filter((n) => n.startsWith('unit-stell'))) {
  const r = parsed.regions.find((x) => x.name === n)!;
  console.log(n, `${r.packedWidth}x${r.packedHeight} (orig ${r.originalWidth}x${r.originalHeight}) offset ${r.offsetX},${r.offsetY}`);
}
