// W19-A1: 静态解析 sprites.aatls — 验证 atlas packing 间距（bleeding 风险分析）
import { parseAatls } from '../src/game/arc/graphics/region';
import { readFileSync } from 'node:fs';

const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const { pages, regions } = parseAatls(new Uint8Array(data));

console.log('pages:', pages.map(p => `${p.image} ${p.width}x${p.height} min=${p.minFilter} mag=${p.magFilter} wrap=${p.wrapX}`));
console.log('total regions:', regions.length);

// per-page occupancy grid: mark region pixel bounds, detect overlaps
type Tagged = { _page: number; _left: number; _top: number };
const perPage: { left: number; top: number; w: number; h: number; name: string }[][] = pages.map(() => []);
for (const r of regions) {
  const t = r as unknown as Tagged;
  perPage[t._page].push({ left: t._left, top: t._top, w: r.packedWidth, h: r.packedHeight, name: r.name });
}

let overlapCount = 0;
let minGap = Infinity;
pages.forEach((p, i) => {
  const rs = perPage[i];
  // grid bucket by 64px cells for O(n) overlap check
  const cells = new Map<string, number[]>();
  rs.forEach((r, idx) => {
    const cx0 = (r.left / 64) | 0, cx1 = ((r.left + r.w - 1) / 64) | 0;
    const cy0 = (r.top / 64) | 0, cy1 = ((r.top + r.h - 1) / 64) | 0;
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const k = `${cx},${cy}`;
        let arr = cells.get(k);
        if (!arr) { arr = []; cells.set(k, arr); }
        arr.push(idx);
      }
  });
  for (const idxs of cells.values()) {
    for (let a = 0; a < idxs.length; a++) for (let b = a + 1; b < idxs.length; b++) {
      const A = rs[idxs[a]], B = rs[idxs[b]];
      if (A.left < B.left + B.w && B.left < A.left + A.w && A.top < B.top + B.h && B.top < A.top + A.h) {
        overlapCount++;
        if (overlapCount < 8) console.log(`  OVERLAP p${i}: ${A.name} [${A.left},${A.top} ${A.w}x${A.h}] vs ${B.name} [${B.left},${B.top} ${B.w}x${B.h}]`);
      }
    }
  }
  // min gap between neighboring regions (sample: sort by left, check adjacent pairs)
  const sorted = [...rs].sort((x, y) => x.left - y.left);
  for (let a = 0; a < sorted.length - 1; a++) {
    const A = sorted[a], B = sorted[a + 1];
    if (B.left - (A.left + A.w) >= 0 && B.left - (A.left + A.w) < minGap) minGap = B.left - (A.left + A.w);
  }
});
console.log('overlapping region pairs:', overlapCount, ' min horizontal gap (adjacent-sorted sample):', minGap);

// item icons + serpulo floors + conveyor sprites: exact rects
const probe = ['item-copper', 'item-lead', 'item-1', 'conveyor-0-0', 'conveyor-1-0', 'conveyor-0-1', 'sand1', 'sand2', 'stone1', 'stone2', 'sand-floor', 'stone-wall', 'dune1', 'grass1', 'darksand1', 'moss1', 'shale-boulder', 'block-1', 'cliffmask00'];
for (const n of probe) {
  const r = regions.find(x => x.name === n);
  if (!r) { console.log(`  ${n}: NOT FOUND`); continue; }
  const t = r as unknown as Tagged;
  console.log(`  ${n}: page=${t._page} left=${t._left} top=${t._top} ${r.packedWidth}x${r.packedHeight}`);
}

// gap analysis around item-copper: nearest neighbors on same page
const copper = regions.find(x => x.name === 'item-copper') as unknown as Tagged;
const cp = perPage[copper._page].filter(r =>
  r !== copper && Math.abs(r.left - copper._left) < 64 && Math.abs(r.top - copper._top) < 64);
console.log('neighbors near item-copper (within 64px):');
for (const n of cp) console.log(`  ${n.name} [${n.left},${n.top} ${n.w}x${n.h}]`);

// gap analysis around a floor sprite (sand1)
const sand = regions.find(x => x.name === 'sand1') as unknown as Tagged;
if (sand) {
  const sp = perPage[sand._page].filter(r => r !== sand && Math.abs(r.left - sand._left) < 96 && Math.abs(r.top - sand._top) < 96);
  console.log('neighbors near sand1:');
  for (const n of sp) console.log(`  ${n.name} [${n.left},${n.top} ${n.w}x${n.h}]`);
}
