/**
 * W20-A8 standalone numeric check of the push-apart algorithm transcribed in
 * entities/physics.ts stepBodies() vs Java PhysicsWorld.update (L148-207).
 * Copies the exact loop (same constants/guards) with in-memory bodies.
 */
interface B { x: number; y: number; radius: number; mass: number; layer: number; collided: boolean; local: boolean; }

const SCL = 1.25; // PhysicsWorld.scl
const R = 0.6;    // unitCollisionRadiusScale

function mkUnit(x: number, y: number, hitSize: number, layer = 0): B {
  return { x, y, radius: hitSize * R, mass: hitSize * hitSize * Math.PI, layer, collided: false, local: true };
}

/** Exact transcription of stepBodies' resolution loop (quad-free, all pairs = same candidate set). */
function step(bodies: B[]): void {
  for (const b of bodies) { b.collided = false; }
  for (const body of bodies) {
    if (!body.local || body.layer < 0) continue;
    for (const other of bodies) {
      if (other === body || other.collided || other.layer !== body.layer) continue;
      const rs = body.radius + other.radius;
      const dx = body.x - other.x, dy = body.y - other.y;
      const dst = Math.sqrt(dx * dx + dy * dy);
      if (dst < rs) {
        let vx: number, vy: number;
        if (dx === 0 && dy === 0) {
          const ang = Math.random() * 360;
          vx = Math.cos(ang * Math.PI / 180) * (rs - dst);
          vy = Math.sin(ang * Math.PI / 180) * (rs - dst);
        } else {
          const s = (rs - dst) / dst;
          vx = dx * s; vy = dy * s;
        }
        const ms = body.mass + other.mass;
        const m1 = other.mass / ms, m2 = body.mass / ms;
        body.x += (vx * m1) / SCL;
        body.y += (vy * m1) / SCL;
        other.x -= (vx * m2) / SCL;
        other.y -= (vy * m2) / SCL;
      }
    }
    body.collided = true;
  }
}

function maxOverlap(bodies: B[]): number {
  let worst = 0;
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      if (a.layer !== b.layer) continue;
      const rs = a.radius + b.radius;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      worst = Math.max(worst, rs - d);
    }
  }
  return worst;
}

// ── Case 1: two equal daggers (hitSize 8), exactly stacked → random direction split.
{
  const a = mkUnit(100, 100, 8), b = mkUnit(100, 100, 8);
  const pair = [a, b];
  const o0 = (a.radius + b.radius) - Math.hypot(a.x - b.x, a.y - b.y);
  step(pair);
  const o1 = maxOverlap(pair);
  step(pair);
  const o2 = maxOverlap(pair);
  console.log(`[1] stacked daggers: overlap ${o0.toFixed(3)} → ${o1.toFixed(3)} → ${o2.toFixed(3)} (expect ~0.8× decay, moved to random dir)`);
  console.log(`    positions after: (${a.x.toFixed(2)},${a.y.toFixed(2)}) (${b.x.toFixed(2)},${b.y.toFixed(2)}) symmetric=${Math.hypot(a.x-100, a.y-100) === Math.hypot(b.x-100, b.y-100)}`);
}

// ── Case 2: mass ratio dagger (8) vs fortress (hitSize 28?) — fortress barely moves.
{
  const a = mkUnit(0, 0, 8);       // dagger mass 64π
  const b = mkUnit(6, 0, 28);      // big unit mass 784π
  const ax0 = a.x, bx0 = b.x;
  step([a, b]);
  const da = Math.abs(a.x - ax0), db = Math.abs(b.x - bx0);
  console.log(`[2] mass ratio: dagger moved ${da.toFixed(3)}, big moved ${db.toFixed(3)}, ratio=${(da / db).toFixed(2)} (expect ~massB/massA=${(784 / 64).toFixed(2)})`);
}

// ── Case 3: 3×3 grid cluster of daggers compressed to a point → spreads to non-overlapping.
{
  const units: B[] = [];
  for (let i = 0; i < 9; i++) units.push(mkUnit(50 + (i % 3) * 2, 50 + Math.floor(i / 3) * 2, 8));
  for (let f = 0; f < 30; f++) step(units);
  console.log(`[3] 9-dagger clump: maxOverlap after 30 frames = ${maxOverlap(units).toFixed(4)} (expect < 0.001)`);
  // all pairwise distances
  let minD = Infinity;
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) minD = Math.min(minD, Math.hypot(units[i].x - units[j].x, units[i].y - units[j].y));
  console.log(`    min pairwise distance = ${minD.toFixed(2)} (rs = ${(2 * 8 * R).toFixed(2)} → expect ≥ rs)`);
}

// ── Case 4: layers — ground unit and flyer at same spot never separate.
{
  const g = mkUnit(10, 10, 8, 0);   // layerGround
  const f = mkUnit(10, 10, 8, 2);   // layerFlying
  step([g, f]);
  console.log(`[4] cross-layer: ground(${g.x.toFixed(2)},${g.y.toFixed(2)}) flying(${f.x.toFixed(2)},${f.y.toFixed(2)}) — expect both unchanged (10,10)`);
}

// ── Case 5: naval (layer 3) vs ground (layer 0) at same spot never separate (UnderwaterMoveComp).
{
  const n = mkUnit(0, 0, 12, 3);
  const g = mkUnit(0, 0, 8, 0);
  step([n, g]);
  console.log(`[5] naval vs ground: naval(${n.x.toFixed(2)},${n.y.toFixed(2)}) ground(${g.x.toFixed(2)},${g.y.toFixed(2)}) — expect both unchanged (0,0)`);
}

// ── Case 6: physics=false (missile): excluded upstream in begin() — not a step() concern. Skip.
// ── Case 7: convergence frame-by-frame overlap decay for 2 daggers (expect ×0.2/frame equal mass).
{
  const a = mkUnit(0, 0, 8), b = mkUnit(6, 0, 8);
  const pair = [a, b];
  let prev = maxOverlap(pair);
  const decays: number[] = [];
  for (let f = 0; f < 4; f++) { step(pair); const cur = maxOverlap(pair); decays.push(cur / prev); prev = cur; }
  console.log(`[7] per-frame overlap decay: ${decays.map(d => d.toFixed(3)).join(', ')} (expect ~0.200 each)`);
}
