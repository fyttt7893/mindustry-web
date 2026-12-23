import { readFileSync } from 'node:fs';
const { parseAatls } = await import('@/game/arc/graphics/region');
const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const parsed = parseAatls(aatls);
for (const name of ['snow-edge', 'ice-edge', 'basalt-edge', 'stone-edge', 'sand-edge', 'darksand-edge', 'hotrock-edge', 'magmarock-edge', 'deep-water-edge', 'darksand-water-edge', 'metal-floor-edge']) {
  const r = parsed.regions.find((x) => x.name === name);
  console.log(name, r ? `${r.width}x${r.height}` : 'MISSING');
}
