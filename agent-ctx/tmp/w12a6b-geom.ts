// W12-A6b headless harness: build the REAL planet meshes with a mock GL and
// validate geometry + camera math — no browser needed.
import { PlanetGrid, PlanetRenderer3D, Planet3D, solarSystem, registerSectors, Ptile, type SectorLike, PlanetParams3D }
  from '@/game/mindustry/graphics/planet3d';
import { Camera3D, Vec3 } from '@/game/arc/graphics/camera3d';

// ---- mock GL ----
const attribLocs = new Map<string, number>();
let nextAttrib = 0;
const buffers: ArrayBuffer[] = [];
function fn(ret: unknown = 0): (...a: unknown[]) => unknown {
  return () => ret;
}
const gl: unknown = new Proxy({}, {
  get(_t, prop: string) {
    switch (prop) {
      case 'createVertexArray': return () => ({ vao: true });
      case 'createBuffer': return () => ({ buf: true });
      case 'createShader': return () => ({ sh: true });
      case 'createProgram': return () => ({ prog: true });
      case 'createTexture': return () => ({ tex: true });
      case 'getShaderParameter':
      case 'getProgramParameter':
        return () => true;
      case 'getAttribLocation':
        return (prog: unknown, name: string) => {
          if (!attribLocs.has(name)) attribLocs.set(name, nextAttrib++);
          return attribLocs.get(name)!;
        };
      case 'getUniformLocation':
        return (prog: unknown, name: string) => ({ loc: name });
      case 'bufferData':
        return (target: number, data: ArrayBuffer | unknown, usage: number) => {
          if (target === 34962 && data instanceof ArrayBuffer) buffers.push(data);
        };
      case 'TEXTURE0': case 'TEXTURE1': return 0;
      default: {
        if (/^[A-Z0-9_]+$/.test(prop)) return 1; // enum constants
        return fn(0);
      }
    }
  },
}) as WebGL2RenderingContext;

// constants the mock needs as real numbers
(Object.getPrototypeOf(gl));

console.log('== building renderer + solar system ==');
const r = new PlanetRenderer3D(gl as WebGL2RenderingContext);
const sys = solarSystem(r);
console.log('planets:', sys.all.map((p) => `${p.name}(r=${p.radius},orbit=${p.orbitRadius.toFixed(2)},clip=${p.clipRadius.toFixed(2)},total=${p.totalRadius.toFixed(2)})`).join(' '));

// fake sectors: serpulo grid size 3, erekir 2
function fakeSectors(planet: Planet3D): SectorLike[] {
  return planet.grid.tiles.map((t) => ({
    tile: t,
    hasBase: () => false,
    hasEnemyBase: () => false,
    isCaptured: () => false,
    hasPreset: () => false,
    presetDifficulty: () => 0,
  }));
}
registerSectors(sys.serpulo, fakeSectors(sys.serpulo));
registerSectors(sys.erekir, fakeSectors(sys.erekir));
sys.serpulo.updatePosition();
sys.erekir.updatePosition();
console.log('serpulo pos:', sys.serpulo.position.x.toFixed(3), sys.serpulo.position.y.toFixed(3), sys.serpulo.position.z.toFixed(3));
console.log('erekir pos:', sys.erekir.position.x.toFixed(3), sys.erekir.position.y.toFixed(3), sys.erekir.position.z.toFixed(3));

// force mesh build
buffers.length = 0;
sys.serpulo.ensureMeshes();
const serpuloBuffers = buffers.slice();
console.log('\n== serpulo mesh built: buffers =', serpuloBuffers.length, 'sizes =', serpuloBuffers.map((b) => b.byteLength).join(','));

buffers.length = 0;
sys.erekir.ensureMeshes();
const erekirBuffers = buffers.slice();
console.log('== erekir mesh built: buffers =', erekirBuffers.length, 'sizes =', erekirBuffers.map((b) => b.byteLength).join(','));

// ---- analyze serpulo mesh (emit=true → stride 32: pos 3f, nrm 3f, col 4ub, emi 4ub) ----
function analyze(buf: ArrayBuffer, strideF: number, name: string, radius: number) {
  const f32 = new Float32Array(buf);
  const stride = strideF * 4;
  const n = buf.byteLength / stride;
  let nonFinite = 0, maxR = 0, minR = Infinity, colorSum = 0, outN = 0, inN = 0, emiSum = 0;
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < n; i++) {
    const o = i * strideF;
    const x = f32[o]!, y = f32[o + 1]!, z = f32[o + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) ||
      !Number.isFinite(f32[o + 3]!) || !Number.isFinite(f32[o + 4]!) || !Number.isFinite(f32[o + 5]!)) nonFinite++;
    const len = Math.hypot(x, y, z);
    if (len > maxR) maxR = len;
    if (len < minR) minR = len;
    // normal outward?
    const dot = f32[o + 3]! * x + f32[o + 4]! * y + f32[o + 5]! * z;
    if (dot > 0) outN++; else if (dot < 0) inN++;
    const cB = i * stride + 24;
    colorSum += (u8[cB]! + u8[cB + 1]! + u8[cB + 2]!) / 3;
    if (strideF >= 8) {
      const eB = i * stride + 28;
      emiSum += (u8[eB]! + u8[eB + 1]! + u8[eB + 2]! + u8[eB + 3]!) / 4;
    }
  }
  console.log(`${name}: verts=${n} stride=${stride}B nonFinite=${nonFinite} radiusRange=[${minR.toFixed(3)},${maxR.toFixed(3)}] (planet r=${radius})`);
  console.log(`   normals: outward=${outN} inward=${inN} (inward>0 → backface-culled with frontFace=CCW!)`);
  console.log(`   avgColorByte=${(colorSum / n).toFixed(1)} avgEmissiveByte=${strideF >= 8 ? (emiSum / n).toFixed(1) : 'n/a'}`);
}

if (serpuloBuffers[0]) analyze(serpuloBuffers[0], 8, 'serpulo-terrain(div6,emit)', 1);
if (erekirBuffers[0]) analyze(erekirBuffers[0], 7, 'erekir-terrain(div5)', 1);

// ---- winding check on the grid itself ----
function windingCheck(size: number, name: string) {
  const grid = PlanetGrid.create(size);
  let ccw = 0, cw = 0;
  for (const t of grid.tiles) {
    const c = t.corners;
    const a = c[0]!.v, b = c[1]!.v, d = c[2]!.v;
    const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
    const bx = d.x - a.x, by = d.y - a.y, bz = d.z - a.z;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const dot = nx * t.v.x + ny * t.v.y + nz * t.v.z;
    if (dot > 0) ccw++; else cw++;
  }
  console.log(`${name} grid(size=${size}): tiles=${grid.tiles.length} CCW-outward=${ccw} CW-inward=${cw}`);
}
windingCheck(3, 'serpulo');
windingCheck(2, 'erekir');

// ---- camera math exactly as render() does ----
console.log('\n== camera math (serpulo view, zoom 1) ==');
const cam = new Camera3D();
cam.fov = 60; cam.far = 150; cam.near = 1;
const W = 1280, H = 577;
const params = new PlanetParams3D(sys.serpulo);
params.camPos.set(0, 0, 4);
params.zoom = 1;
// emulate lookAt(startSector): camPos = tile.v.rotate(Y, -rot)
const start = sys.serpulo.sectors[sys.serpulo.startSector] ?? sys.serpulo.sectors[0]!;
params.camPos.setv(start.tile.v).rotate({ x: 0, y: 1, z: 0 } as Vec3, -sys.serpulo.getRotation());
cam.up.set(0, 1, 0);
cam.resize(W, H);
params.camPos.setLength((sys.serpulo.radius + sys.serpulo.camRadius) * 4 + (params.zoom - 1) * (sys.serpulo.radius + sys.serpulo.camRadius) * 2);
cam.position.setv(sys.serpulo.position).add(params.camPos);
cam.lookAt(sys.serpulo.position.x, sys.serpulo.position.y, sys.serpulo.position.z);
cam.update();
console.log('camPos len:', params.camPos.len().toFixed(3), 'cam pos:', cam.position.x.toFixed(2), cam.position.y.toFixed(2), cam.position.z.toFixed(2));
console.log('containsSphere(serpulo, clipRadius=1.8):', cam.containsSphere(sys.serpulo.position.x, sys.serpulo.position.y, sys.serpulo.position.z, sys.serpulo.clipRadius));
const c = cam.project(new Vec3(sys.serpulo.position.x, sys.serpulo.position.y, sys.serpulo.position.z), 0, 0, W, H);
console.log('projected planet center:', c.x.toFixed(1), c.y.toFixed(1), '(screen', W + 'x' + H + ')');
const edge = cam.project(new Vec3(sys.serpulo.position.x, sys.serpulo.position.y, sys.serpulo.position.z + sys.serpulo.radius), 0, 0, W, H);
console.log('projected planet +z edge:', edge.x.toFixed(1), edge.y.toFixed(1), '→ pixel radius ≈', Math.hypot(edge.x - c.x, edge.y - c.y).toFixed(1));
console.log('combined[0..3]:', Array.from(cam.combined.val.slice(0, 4)).map((v) => v.toFixed(3)).join(' '));
console.log('invPV finite:', Array.from(cam.invProjectionView.val).every(Number.isFinite));

// pick ray from screen center should hit the planet
const ray = cam.getPickRay(W / 2, H / 2);
console.log('pick ray origin:', ray.origin.x.toFixed(2), ray.origin.y.toFixed(2), ray.origin.z.toFixed(2), 'dir:', ray.direction.x.toFixed(3), ray.direction.y.toFixed(3), ray.direction.z.toFixed(3));
const hit = sys.serpulo.intersect(ray, sys.serpulo.radius);
console.log('center-ray hit sphere(r=1):', hit == null ? 'MISS' : `${hit.x.toFixed(2)},${hit.y.toFixed(2)},${hit.z.toFixed(2)}`);

// ---- atmosphere mesh (renderer ctor, div2 r1.5) ----
console.log('\n== renderer atmosphere buffer ==');
// the atmosphere mesh was built in the ctor before we started capturing; rebuild:
buffers.length = 0;
// @ts-expect-error reading protected for analysis
const atmoMesh = r.atmosphere as { glMesh: { vbo: unknown } };
console.log('atmosphere GlMesh exists:', atmoMesh != null);
