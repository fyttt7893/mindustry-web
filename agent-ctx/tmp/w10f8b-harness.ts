/**
 * W10-F8b scratch harness v3 (agent-ctx/tmp — NOT part of the build).
 * Boots the REAL modules (SpriteBatch+shader, TextureAtlas over the real
 * sprites.aatls, world+tile+Building, blockrenderer.drawBlocks, layer drawZ/
 * flushZ) against a recording fake GL, places a force projector with a 1:1
 * copy of ForceProjectorBuild.draw/drawShield, runs the dispatch, and decodes
 * the batch's vertex buffer to see whether dome quads are emitted.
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
  const { Draw, Fill, Lines, SpriteBatch } = batchMod;
  const { SpriteShader } = await import('../../src/game/arc/graphics/shaders');
  const { GL } = await import('../../src/game/arc/graphics/gl');
  const glw = new GL(fakeRaw as never);
  const { TextureAtlas } = await import('../../src/game/arc/graphics/region');
  const { Texture } = await import('../../src/game/arc/graphics/texture');
  const { Core } = await import('../../src/game/core');
  const { content, ContentType } = await import('../../src/game/mindustry/core/content');
  const layer = await import('../../src/game/mindustry/graphics/layer');
  await import('../../src/game/mindustry/graphics/renderer'); // evaluate first: breaks the bun TDZ cycle (renderer→blockrenderer→vars→renderer)
  const br = await import('../../src/game/mindustry/graphics/blockrenderer');
  const { world } = await import('../../src/game/mindustry/world/world');
  const { Building } = await import('../../src/game/mindustry/world/building');
  const bridge = await import('../../src/game/mindustry/world/blocks/behavior-bridge');
  const { Team } = await import('../../src/game/mindustry/core/teams');
  const { Color } = await import('../../src/game/arc/graphics/color');
  const { Mathf } = await import('../../src/game/arc/util/math');
  const { FxFlags } = await import('../../src/game/mindustry/entities/effects');
  const { CacheLayer } = await import('../../src/game/mindustry/world/block');

  // 1. real atlas over the real aatls bytes (fake page textures)
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const atlas = await TextureAtlas.load(aatls, {
    baseUrl: '',
    loadTexture: async (page) => Texture.empty(fakeRaw as never, page.width, page.height),
  });
  Core.atlas = atlas as never;
  console.log('[boot] atlas regions:', atlas.regions.length, 'white found:', !!atlas.opt('white'));

  // 2. real batch + shader
  const batch = new SpriteBatch(glw as never, new SpriteShader(glw as never) as never);
  Draw.setBatch(batch);
  Draw.scl = 0.25;
  bridge.registerRegionProvider((name) => atlas.opt(name));

  // 3. fake content blocks: air (id 0) + force-projector (id 1)
  const blockArr = content.byType(ContentType.block) as unknown[];
  const air = {
    id: 0, name: 'air', size: 1, offset: 0, health: 1, timers: 7, solid: false, update: false,
    isStatic: () => false, isMultiblock: () => false, cacheLayer: CacheLayer.normal,
    blockChanged: () => {}, hasPower: false, hasItems: false, hasLiquids: false,
    variants: 0, drawTeamOverlay: false, drawCracks: false, hasBuilding: () => false,
    isDarkened: () => false, supportsEnv: () => true, emits: false, absorbLasers: false, insulated: false,
  };
  const fpBlock = {
    id: 1, name: 'force-projector', size: 3, offset: 8, health: 150 * 3, timers: 7, solid: true, update: true,
    isStatic: () => false, isMultiblock: () => true, cacheLayer: CacheLayer.normal,
    blockChanged: () => {}, hasPower: true, hasItems: true, hasLiquids: true,
    variants: 0, drawTeamOverlay: true, drawCracks: true, hasBuilding: () => true,
    flags: new Set<string>(), baseExplosiveness: 0, itemCapacity: 0, clipSize: 0, consumeBuilder: [],
    supportsEnv: () => true, envRequired: 0, placeableOn: () => true, outputsItems: false,
    isDarkened: () => false, emits: false, absorbLasers: false, insulated: false, inEditor: true,
    // ForceProjectorBlock stat fields (blocks-def.ts L2091-2104 + content row)
    radius: 101.7, phaseRadiusBoost: 80, phaseShieldBoost: 400, sides: 6,
    shieldRotation: 0, shieldHealth: 750, cooldownNormal: 1.5, cooldownLiquid: 1.2,
    cooldownBrokenBase: 0.35, phaseUseTime: 350, coolantConsumption: 0.1,
    consumeCoolant: true, crashDamageMultiplier: 2,
  };
  blockArr.push(air, fpBlock);

  // 4. ForceProjectorBuild — 1:1 copy of defense.ts L787-1035 draw surface
  const { Building: B } = { Building };
  class MyForceBuild extends bridge.BehaviorBuild {
    broken = true;
    buildup = 0;
    radscl = 0;
    hit = 0;
    warmupv = 0;
    phaseHeat = 0;
    private get fpStats() { return bridge.st<typeof fpBlock>(this.block); }
    realRadius(): number {
      const s = this.fpStats;
      return ((s.radius ?? 101.7) + this.phaseHeat * (s.phaseRadiusBoost ?? 80)) * this.radscl;
    }
    override warmup(): number { return this.warmupv; }
    draw(): void {
      // === defense.ts L964-979 (verbatim) ===
      if (!bridge.canDraw()) return;
      const base = bridge.findRegion(this.block.name);
      if (base !== null) Draw.rect(base, this.x, this.y);
      const s = this.fpStats;
      if (this.buildup > 0) {
        const top = bridge.findRegion(`${this.block.name}-top`);
        if (top !== null) {
          Draw.color(Color.white, (this.buildup / (s.shieldHealth ?? 700)) * 0.75);
          Draw.rect(top, this.x, this.y);
          Draw.z(layer.Layer.blockAdditive);
          Draw.batch!.setBlendFunc(0x0302, 0x0001);
          Draw.rect(top, this.x, this.y);
          Draw.batch!.blend();
          Draw.color();
          Draw.z(layer.Layer.block);
        }
      }
      this.drawShield();
    }
    drawShield(): void {
      // === defense.ts L982-1016 (verbatim, FxFlags.animateShields default true) ===
      if (this.broken) { Draw.reset(); return; }
      const radius = this.realRadius();
      if (radius > 0.001) {
        const s = this.fpStats;
        const sides = s.sides ?? 6;
        const rotation = s.shieldRotation ?? 0;
        const color = new Color().setc(this.team.color).lerp(Color.white, Mathf.clamp(this.hit, 0, 1));
        layer.drawZ(layer.Layer.shields + 0.001 * this.hit, () => {
          if (FxFlags.animateShields) {
            Draw.z(layer.Layer.shields + 0.001 * this.hit);
            Draw.color(color);
            Fill.poly(this.x, this.y, sides, radius, rotation);
          } else {
            Draw.z(layer.Layer.shields);
            Draw.color(color);
            Lines.stroke(1.5);
            Draw.alpha(0.09 + Mathf.clamp(0.08 * this.hit, 0, 1));
            Fill.poly(this.x, this.y, sides, radius, rotation);
            Draw.alpha(1);
            Lines.poly(this.x, this.y, sides, radius, rotation);
          }
          Draw.reset();
        });
      } else {
        Draw.reset();
      }
    }
  }

  // 5. world + placement
  world.loadGenerator(20, 20, (tiles) => {
    tiles.fill();
    const tile = tiles.get(10, 10)!;
    tile.setBlock(fpBlock as never, Team.sharded, 0, () => new MyForceBuild() as never);
  });
  const build = world.build(10, 10);
  if (build === null) throw new Error('build not placed');
  console.log('[place] build at', build.x, build.y, 'class ok:', build instanceof MyForceBuild);
  build.broken = false; build.radscl = 1; build.warmupv = 1; build.phaseHeat = 0; build.hit = 0; build.buildup = 0;

  // 6. camera + FULL renderer.draw() frame (the exact live pass order)
  const { state, State } = await import('../../src/game/mindustry/core/state');
  const { renderer } = await import('../../src/game/mindustry/graphics/renderer');
  state.set(State.playing);
  Core.graphics = { width: 400, height: 300 } as never;
  renderer.initGL(glw as never); // real init path (fake GL underneath)
  renderer.camera.yDown = false;
  renderer.resize(400, 300);
  renderer.camera.position.set(build.x, build.y);
  renderer.camera.update();
  br.blockrenderer.cameraProvider = () => renderer.camera;
  captures.length = 0;
  drawCalls = 0;
  // prime camera tile cache exactly like live (processBlocks ran once in initGL resize? ensure fresh)
  renderer.draw();
  console.log('[frame] renderer.draw() done. gl draw calls:', drawCalls, 'payloads:', captures.length);
  console.log('[frame] queuedZ after draw (expect 0 — flushed):', layer.queuedZ());

  // 7. decode captured vertex payloads: pos.xy uv.xy color u32 pad (24B stride)
  const cx = build.x, cy = build.y, R = 101.7;
  let domeFill = 0, domeStroke = 0, baseSprite = 0, other = 0;
  const domeQuads: string[] = [];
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
      if (d > 1 && d < R + 2 && Math.abs(d - R) < R * 0.9 && Math.hypot(xs[0] - xs[2], ys[0] - ys[2]) > 2) {
        // large quad centered near the ring: dome geometry
        domeFill++;
        if (domeQuads.length < 6) domeQuads.push(`  quad@(${mx.toFixed(0)},${my.toFixed(0)}) d=${d.toFixed(0)} ${color}`);
      } else if (d <= 30) {
        baseSprite++;
      } else {
        other++;
      }
    }
  }
  console.log('[quads] near-ring(dome-ish):', domeFill, ' near-center(base/team):', baseSprite, ' other:', other);
  console.log(domeQuads.join('\n'));
}

main().catch((e) => { console.error('HARNESS FAIL:', e); process.exit(1); });
