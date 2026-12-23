import { readFileSync, writeFileSync } from 'node:fs';
import { parseAatls } from '/home/z/my-project/src/game/arc/graphics/region';
const parsed = parseAatls(new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls')));
const out = parsed.pages.map((p) => ({ image: p.image, width: p.width, height: p.height }));
const regs = parsed.regions.map((r) => {
  const t = r as unknown as { _page: number; _left: number; _top: number };
  return { name: r.name, page: t._page, x: t._left, y: t._top, w: r.packedWidth, h: r.packedHeight };
});
writeFileSync('/tmp/w76-atlas.json', JSON.stringify({ pages: out, regions: regs }));
console.log('pages', out.length, 'regions', regs.length);
