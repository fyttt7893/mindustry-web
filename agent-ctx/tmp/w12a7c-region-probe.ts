import { readFileSync } from 'node:fs';
const { parseAatls } = await import('@/game/arc/graphics/region');
const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const parsed = parseAatls(aatls);
for (const name of ['snow-pine', 'snow-wall1', 'snow-wall2', 'snow-wall-large', 'scale_marker']) {
  const r = parsed.regions.find((x) => x.name === name);
  console.log(name, r ? `w=${r.width} h=${r.height} pw=${r.packedWidth} ph=${r.packedHeight} u=${r.u} v=${r.v} page=${(r as any)._page}` : 'MISSING');
}
console.log('pages:', parsed.pages.map((p) => `${p.image} ${p.width}x${p.height}`).join(' | '));
const names = parsed.regions.filter((r) => r.width === 48 && r.height === 48).map((r) => r.name);
console.log('48x48 regions:', names.slice(0, 12).join(','));
const w32 = parsed.regions.filter((r) => r.width === 128).map((r) => r.name);
console.log('128px-wide regions:', w32.slice(0, 12).join(','));
