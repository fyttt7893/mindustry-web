/**
 * W10-F8c harness (agent-ctx/tmp — NOT part of the build). Extends w10f8b-harness:
 * uses the REAL content pipeline (Blocks.load() → real force-projector def with
 * buildType → REAL ForceProjectorBuild from defense.ts) and the REAL blockrenderer
 * dispatch (drawBlocks → hasDrawOverride → build.draw()), then decodes the batch
 * vertex payloads for dome quads + traces which draw path ran.
 */
(globalThis as Record<string, unknown>).ImageData = class FakeImageData {};

const GLC: Record<string, number> = {
  TEXTURE_2D: 0x0de1, RGBA: 6408, RGBA8: 0x8058, UNSIGNED_BYTE: 5121, FLOAT: 5126,
  TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_MAG_FILTER: 0x2800, LINEAR: 0x2601, NEAREST: 0x2600,
  ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82, VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30,
  STATIC_DRAW: 0x88e4, DYNAMIC_DRAW: 0x88e8, TRIANGLES: 4, UNSIGNED_SHORT: 5123,
  VERTEX_ARRAY_BINDING: 0x85b5, TEXTURE0: 0x84c0, BLEND: 0x0be2,
  SRC_ALPHA: 0x0302, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303, FUNC_ADD: 0x8006,
};
interface Buf { bytes: Uint8Array; }
const buffers = new Map<unknown, Buf>();
const captures: { data: Uint8Array }[] = [];
let drawCalls = 0;
const fakeRaw: unknown = new Proxy({}, {
  get(_t, prop: string) {
    if (prop in GLC) return GLC[prop];
    switch (prop) {
      case 'createBuffer': return () => ({ id: buffers.size });
      case 'createTexture': return () => ({ tex: true });
      case 'createShader': return () => ({ sh: true });
      case 'createProgram': return () => ({ pr: true });
      case 'createVertexArray': return () => ({ vao: true });
      case 'getShaderParameter': return () => true;
      case 'getProgramParameter': return () => true;
      case 'getShaderInfoLog': return () => '';
      case 'getProgramInfoLog': return () => '';
      case 'getUniformLocation': return () => ({ u: true });
      case 'getAttribLocation': return () => 0;
      case 'bindBuffer': return (target: number, buf: unknown) => { (fakeRaw as { lastBuf?: unknown }).lastBuf = buf; };
      case 'bufferData': return (target: number, sizeOrData: number | Uint8Array) => {
        const b = (fakeRaw as { lastBuf?: unknown }).lastBuf as { id: number } | undefined;
        const size = typeof sizeOrData === 'number' ? sizeOrData : sizeOrData.byteLength;
        if (b) buffers.set(b, { bytes: new Uint8Array(size) });
      };
      case 'bufferSubData': return (target: number, offset: number, data: Uint8Array, srcOff?: number, len?: number) => {
        const b = (fakeRaw as { lastBuf?: unknown }).lastBuf as { id: number } | undefined;
        const payload = len !== undefined ? data.subarray(srcOff ?? 0, (srcOff ?? 0) + len) : data;
        captures.push({ data: payload.slice() });
        if (b && buffers.has(b)) buffers.get(b)!.bytes.set(payload, offset);
      };
      case 'drawElements': return () => { drawCalls++; };
      default: return () => undefined;
    }
  },
});
const fakeGl = { raw: fakeRaw };

async function main() {
  const { readFileSync } = await import('node:fs');
  const batchMod = await import('../../src/game/arc/graphics/batch');
  const { Draw, Fill, SpriteBatch } = batchMod;
  const { SpriteShader } = await import('../../src/game/arc/graphics/shaders');
  const { GL } = await import('../../src/game/arc/graphics/gl');
  const glw = new GL(fakeRaw as never);
  const { TextureAtlas } = await import('../../src/game/arc/graphics/region');
  const { Texture } = await import('../../src/game/arc/graphics/texture');
  const { Core } = await import('../../src/game/core');
  const { content, ContentType } = await import('../../src/game/mindustry/core/content');
  const layer = await import('../../src/game/mindustry/graphics/layer');
  await import('../../src/game/mindustry/graphics/renderer');
  const br = await import('../../src/game/mindustry/graphics/blockrenderer');
  const { world } = await import('../../src/game/mindustry/world/world');
  const { Building } = await import('../../src/game/mindustry/world/building');
  const bridge = await import('../../src/game/mindustry/world/blocks/behavior-bridge');
  const { Team } = await import('../../src/game/mindustry/core/teams');
  const { Color } = await import('../../src/game/arc/graphics/color');
  const defense = await import('../../src/game/mindustry/world/blocks/defense');

  // 1. real atlas over the real aatls bytes (fake page textures)
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const atlas = await TextureAtlas.load(aatls, {
    baseUrl: '',
    loadTexture: async (page) => Texture.empty(fakeRaw as never, page.width, page.height),
  });
  Core.atlas = atlas as never;
  console.log('[boot] atlas regions:', atlas.regions.length, 'white:', !!atlas.opt('white'),
    'force-projector:', !!atlas.opt('force-projector'));

  // 2. real batch + shader
  const batch = new SpriteBatch(glw as never, new SpriteShader(glw as never) as never);
  Draw.setBatch(batch);
  Draw.scl = 0.25;
  bridge.registerRegionProvider((name) => atlas.opt(name));

  // 3. REAL content pipeline (launcher contentcreate order — launcher.ts L249-258)
  const items = await import('../../src/game/mindustry/content/items');
  const statuses = await import('../../src/game/mindustry/content/statuses');
  const liquids = await import('../../src/game/mindustry/content/liquids');
  const bulletsC = await import('../../src/game/mindustry/entities/bullets');
  const unitsC = await import('../../src/game/mindustry/content/units');
  const { Blocks } = await import('../../src/game/mindustry/content/blocks');
  items.Items.load();
  statuses.StatusEffects.load();
  liquids.Liquids.load();
  bulletsC.Bullets.load();
  unitsC.UnitTypes.load();
  Blocks.load();
  const fp = Blocks.forceProjector as unknown as { id: number; name: string; size: number; cacheLayer: number; buildType: () => unknown };
  console.log('[content] forceProjector id:', fp.id, 'name:', fp.name, 'size:', fp.size,
    'cacheLayer:', (fp as unknown as { cacheLayer: unknown }).cacheLayer,
    'buildType:', fp.buildType.name, '→ instance:', fp.buildType().constructor.name);
  console.log('[content] instanceof ForceProjectorBuild:', fp.buildType() instanceof defense.ForceProjectorBuild);

  // 4. world + placement with the REAL block + REAL buildType
  world.loadGenerator(20, 20, (tiles) => {
    tiles.fill();
    tiles.get(10, 10)!.setBlock(fp as never, Team.sharded, 0, () => fp.buildType() as never);
  });
  const build = world.build(10, 10);
  if (build === null) throw new Error('build not placed');
  console.log('[place] build at', build.x, build.y, 'class:', build.constructor.name,
    'isForce:', build instanceof defense.ForceProjectorBuild,
    'hasDrawOverride:', build.draw !== Building.prototype.draw);
  const fpb = build as unknown as defense.ForceProjectorBuild;
  fpb.broken = false; fpb.radscl = 1; fpb.warmupv = 1; fpb.phaseHeat = 0; fpb.hit = 0; fpb.buildup = 0;

  // 5. camera + FULL renderer.draw() frame (exact live pass order)
  const { state, State } = await import('../../src/game/mindustry/core/state');
  const { renderer } = await import('../../src/game/mindustry/graphics/renderer');
  state.set(State.playing);
  Core.graphics = { width: 400, height: 300 } as never;
  renderer.initGL(glw as never);
  renderer.camera.yDown = false;
  renderer.resize(400, 300);
  renderer.camera.position.set(build.x, build.y);
  renderer.camera.update();
  br.blockrenderer.cameraProvider = () => renderer.camera;
  captures.length = 0;
  drawCalls = 0;
  renderer.draw();
  console.log('[frame] draw calls:', drawCalls, 'payloads:', captures.length,
    'queuedZ after (expect 0):', layer.queuedZ());

  // 6. decode payloads: which quads are dome geometry (gold, big, around center)?
  const cx = build.x, cy = build.y, R = 101.7;
  let dome = 0, base = 0, other = 0;
  const samples: string[] = [];
  for (const cap of captures) {
    const f = new Float32Array(cap.data.buffer, cap.data.byteOffset, cap.data.byteLength / 4);
    const u = new Uint32Array(cap.data.buffer, cap.data.byteOffset, cap.data.byteLength / 4);
    for (let q = 0; q < f.length / 24; q++) {
      const o = q * 24;
      const xs = [f[o], f[o + 6], f[o + 12], f[o + 18]];
      const ys = [f[o + 1], f[o + 7], f[o + 13], f[o + 19]];
      const c0 = u[o + 4];
      const mx = (xs[0] + xs[1] + xs[2] + xs[3]) / 4, my = (ys[0] + ys[1] + ys[2] + ys[3]) / 4;
      const d = Math.hypot(mx - cx, my - cy);
      const color = `rgba(${c0 & 0xff},${(c0 >>> 8) & 0xff},${(c0 >>> 16) & 0xff},${((c0 >>> 24) & 0xff) / 255})`;
      const span = Math.hypot(xs[0] - xs[2], ys[0] - ys[2]);
      if (d > 10 && span > 40) { dome++; if (samples.length < 8) samples.push(`  BIG quad@(${mx.toFixed(0)},${my.toFixed(0)}) d=${d.toFixed(0)} span=${span.toFixed(0)} ${color}`); }
      else if (d <= 30) base++;
      else other++;
    }
  }
  console.log('[quads] dome(big, ring):', dome, ' near-center(base):', base, ' other:', other);
  console.log(samples.join('\n'));
}
main().catch((e) => { console.error('HARNESS FAIL:', e); process.exit(1); });
