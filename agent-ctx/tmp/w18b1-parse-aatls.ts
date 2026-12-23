import { parseAatls } from '../../src/game/arc/graphics/region';
const data = new Uint8Array(await Bun.file('public/assets/sprites/sprites.aatls').arrayBuffer());
const { pages, regions } = parseAatls(data);
console.log('pages:', JSON.stringify(pages.map(p => ({ image: p.image, w: p.width, h: p.height, min: p.minFilter, mag: p.magFilter, wx: p.wrapX, wy: p.wrapY }))));
console.log('regions:', regions.length);
for (const n of ['item-copper','block-conveyor-0-0','block-conveyor-1-0','block-ductor-0','floorsand1','floor-sand1','sand1']) {
  const c = regions.find(r => r.name === n); console.log(n, c ? `${c.width}x${c.height}` : 'MISSING');
}
