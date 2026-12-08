// W12-A6b: compute the planet-view lighting geometry — is the visible face lit?
import { PlanetGrid, PlanetRenderer3D, Planet3D, solarSystem, registerSectors, type SectorLike }
  from '@/game/mindustry/graphics/planet3d';
import { Vec3, V3_Y } from '@/game/arc/graphics/camera3d';

const fn = () => 0;
const gl: unknown = new Proxy({}, {
  get(_t, prop: string) {
    switch (prop) {
      case 'createVertexArray': return () => ({});
      case 'createBuffer': return () => ({});
      case 'createShader': return () => ({});
      case 'createProgram': return () => ({});
      case 'getShaderParameter': case 'getProgramParameter': return () => true;
      case 'getAttribLocation': return (_p: unknown, n: string) => n.length;
      case 'getUniformLocation': return (_p: unknown, n: string) => ({ n });
      case 'bufferData': return () => 0;
      default: return fn;
    }
  },
}) as WebGL2RenderingContext;

const r = new PlanetRenderer3D(gl as WebGL2RenderingContext);
const sys = solarSystem(r);
function fakeSectors(planet: Planet3D): SectorLike[] {
  return planet.grid.tiles.map((t) => ({
    tile: t, hasBase: () => false, hasEnemyBase: () => false, isCaptured: () => false,
    hasPreset: () => false, presetDifficulty: () => 0,
  }));
}
registerSectors(sys.serpulo, fakeSectors(sys.serpulo));
registerSectors(sys.erekir, fakeSectors(sys.erekir));
sys.serpulo.updatePosition();

const planet = sys.serpulo;
const rot = planet.getRotation();
console.log('serpulo getRotation():', rot.toFixed(2), 'orbitAngle:', planet.getOrbitAngle().toFixed(2));
console.log('serpulo position:', planet.position.x.toFixed(2), planet.position.y, planet.position.z.toFixed(2));

// lightDir in LOCAL space (as the shader receives it)
const lightLocal = new Vec3().setv(planet.solarSystem.position).sub(planet.position).rotate(V3_Y, rot).nor();
// world-space sun direction (for reference)
const sunDirWorld = new Vec3().setv(planet.solarSystem.position).sub(planet.position).nor();
console.log('lightDir LOCAL (shader):', lightLocal.x.toFixed(3), lightLocal.y.toFixed(3), lightLocal.z.toFixed(3));
console.log('sun dir WORLD:', sunDirWorld.x.toFixed(3), sunDirWorld.y.toFixed(3), sunDirWorld.z.toFixed(3));

// start sector (Ground Zero = tile 170) → camPos direction
const start = planet.sectors[planet.startSector] ?? planet.sectors[0]!;
const camDirLocal = new Vec3().setv(start.tile.v).rotate(V3_Y, -rot).nor();
console.log('startSector:', planet.startSector, 'tileDir:', start.tile.v.x.toFixed(3), start.tile.v.y.toFixed(3), start.tile.v.z.toFixed(3));
console.log('camPos dir (local):', camDirLocal.x.toFixed(3), camDirLocal.y.toFixed(3), camDirLocal.z.toFixed(3));
const dotCam = camDirLocal.dot(lightLocal);
console.log('dot(camDir, lightDir) =', dotCam.toFixed(3), '→', dotCam > 0.3 ? 'LIT side visible' : dotCam < -0.3 ? 'NIGHT side visible (!!)' : 'terminator view');

// erekir
const e = sys.erekir;
e.updatePosition();
const erot = e.getRotation();
const eLight = new Vec3().setv(e.solarSystem.position).sub(e.position).rotate(V3_Y, erot).nor();
const eStart = e.sectors[e.startSector] ?? e.sectors[0]!;
const eCam = new Vec3().setv(eStart.tile.v).rotate(V3_Y, -erot).nor();
console.log('\nerekir startSector:', e.startSector, 'dot(camDir, lightDir) =', eCam.dot(eLight).toFixed(3));

// What does the shader produce for a directly-camera-facing fragment?
// norc = ambient(1,1,1) * (0.01 + clamp((dot(n,l)+1)/2, 0, 1))
const facing = Math.max(0, Math.min(1, (dotCam + 1) / 2));
console.log('\nvisible-face shade factor =', (0.01 + facing).toFixed(3), '(1.01 = fully lit, 0.01 = pitch black)');
