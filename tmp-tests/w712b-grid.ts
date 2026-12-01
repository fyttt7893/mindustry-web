/**
 * W7-12b smoke test — PlanetGrid port + campaign planet model invariants.
 * (tmp-tests is excluded from tsconfig.check.json; run with: bun tmp-tests/w712b-grid.ts)
 */
import { campaignPlanets, PlanetGrid } from '../src/game/mindustry/ui/dialogs-campaign';

const g0 = PlanetGrid.create(0);
const g1 = PlanetGrid.create(1);
const g2 = PlanetGrid.create(2);
const g3 = PlanetGrid.create(3);
console.log('grid0', g0.tiles.length, g0.corners.length, g0.edges.length); // 12 20 30
console.log('grid1', g1.tiles.length, g1.corners.length, g1.edges.length); // 32 60 90
console.log('grid2', g2.tiles.length, g2.corners.length, g2.edges.length); // 92 180 270
console.log('grid3', g3.tiles.length, g3.corners.length, g3.edges.length); // 272 540 810

let bad = 0;
for (const grid of [g0, g1, g2, g3]) {
  for (const t of grid.tiles) {
    if (t.tiles.some((x) => x == null)) { bad++; console.log('null tile-nb', grid.size, t.id); }
    if (t.corners.some((x) => x == null)) { bad++; console.log('null corner', grid.size, t.id); }
    if (t.edges.some((x) => x == null)) { bad++; console.log('null edge', grid.size, t.id); }
    if (t.corners.length !== t.edgeCount) { bad++; console.log('edgeCount mismatch', grid.size, t.id); }
    // symmetric adjacency
    for (const n of t.tiles) {
      if (!n.tiles.includes(t)) { bad++; console.log('asym', grid.size, t.id, n.id); }
    }
    // corner ring: consecutive corners share an edge
    for (let i = 0; i < t.corners.length; i++) {
      const a = t.corners[i]!, b = t.corners[(i + 1) % t.corners.length]!;
      if (!a.corners.includes(b)) { bad++; console.log('corner ring break', grid.size, t.id, i); }
    }
  }
}
console.log('bad', bad);

for (const p of campaignPlanets) {
  const start = p.getStartSector();
  console.log(p.name, 'sectors', p.sectors.length, 'start', start.id, start.name(),
    'threat', start.displayThreat(), 'unlocked', start.unlocked());
}
