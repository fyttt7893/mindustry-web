// W19-A3 probe: scale_marker / unit-stell-full / tank-fabricator sizes in the port atlas
import { parseAatls } from '/home/z/my-project/src/game/arc/graphics/region';
import { readFileSync } from 'node:fs';

const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(data));
for (const name of ['scale_marker', 'unit-stell-full', 'unit-stell', 'block-tank-fabricator', 'block-tank-fabricator-dark', 'factory-top-3', 'factory-out-3', 'unit-elude-full', 'unit-locus-full']) {
  const r = parsed.regions.find((x) => x.name === name);
  console.log(name, r ? `${r.packedWidth}x${r.packedHeight} (orig ${r.originalWidth}x${r.originalHeight})` : 'MISSING');
}
