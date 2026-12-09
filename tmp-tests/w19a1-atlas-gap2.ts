// W19-A1 round2: 过滤别名后检查真重叠 + gap=0 相邻对
import { parseAatls } from '../src/game/arc/graphics/region';
import { readFileSync } from 'node:fs';

const data = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const { pages, regions } = parseAatls(new Uint8Array(data));

type Tagged = { _page: number; _left: number; _top: number };
const perPage: { left: number; top: number; w: number; h: number; name: string }[][] = pages.map(() => []);
for (const r of regions) {
  const t = r as unknown as Tagged;
  perPage[t._page].push({ left: t._left, top: t._top, w: r.packedWidth, h: r.packedHeight, name: r.name });
}

// 1. true overlaps (different rects)
let trueOverlap = 0, aliasOverlap = 0;
pages.forEach((p, i) => {
  const rs = perPage[i];
  const byRect = new Map<string, number>();
  // unique rects
  const rects = new Map<string, { left: number; top: number; w: number; h: number }>();
  for (const r of rs) rects.set(`${r.left},${r.top},${r.w},${r.h}`, { left: r.left, top: r.top, w: r.w, h: r.h });
  const uniq = [...rects.values()];
  const cells = new Map<string, number[]>();
  uniq.forEach((r, idx) => {
    const cx0 = (r.left / 64) | 0, cx1 = ((r.left + r.w - 1) / 64) | 0;
    const cy0 = (r.top / 64) | 0, cy1 = ((r.top + r.h - 1) / 64) | 0;
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const k = `${cx},${cy}`;
      let arr = cells.get(k); if (!arr) { arr = []; cells.set(k, arr); } arr.push(idx);
    }
  });
  for (const idxs of cells.values()) {
    for (let a = 0; a < idxs.length; a++) for (let b = a + 1; b < idxs.length; b++) {
      const A = uniq[idxs[a]], B = uniq[idxs[b]];
      if (A.left < B.left + B.w && B.left < A.left + A.w && A.top < B.top + B.h && B.top < A.top + A.h) {
        trueOverlap++;
        if (trueOverlap <= 10) console.log(`TRUE-OVERLAP p${i}: [${A.left},${A.top} ${A.w}x${A.h}] vs [${B.left},${B.top} ${B.w}x${B.h}]`);
      }
    }
  }
  console.log(`page ${i}: ${rs.length} regions, ${uniq.length} unique rects`);
});
console.log('true overlapping unique-rect pairs:', trueOverlap);

// 2. gap histogram between horizontally adjacent unique rects (same row band)
pages.forEach((p, i) => {
  const rects = [...new Map(perPage[i].map(r => [`${r.left},${r.top},${r.w},${r.h}`, r])).values()];
  const hist = new Map<number, number>();
  for (const A of rects) {
    // find rects whose left edge is right of A's right edge, vertically overlapping, take nearest
    let best = -1, bestGap = Infinity;
    for (const B of rects) {
      if (B === A) continue;
      const gap = B.left - (A.left + A.w);
      if (gap < 0) continue;
      if (A.top < B.top + B.h && B.top < A.top + A.h && gap < bestGap) { bestGap = gap; best = 1; }
    }
    if (best > 0) hist.set(bestGap, (hist.get(bestGap) ?? 0) + 1);
  }
  const sorted = [...hist.entries()].sort((x, y) => x[0] - y[0]).slice(0, 6);
  console.log(`page ${i} nearest-right-neighbor gap histogram (gap:count):`, sorted.join('  '));
  // examples of gap 0 or 1
  let shown = 0;
  for (const A of rects) {
    for (const B of rects) {
      if (B === A) continue;
      const gap = B.left - (A.left + A.w);
      if (gap === 0 && A.top < B.top + B.h && B.top < A.top + A.h) {
        const na = perPage[i].filter(r => r.left === A.left && r.top === A.top && r.w === A.w && r.h === A.h).map(r => r.name).slice(0, 2);
        const nb = perPage[i].filter(r => r.left === B.left && r.top === B.top && r.w === B.w && r.h === B.h).map(r => r.name).slice(0, 2);
        console.log(`  GAP0 p${i}: ${na} [${A.left},${A.top} ${A.w}x${A.h}] → ${nb} [${B.left},${B.top} ${B.w}x${B.h}]`);
        shown++;
        if (shown >= 10) return;
      }
    }
  }
});
