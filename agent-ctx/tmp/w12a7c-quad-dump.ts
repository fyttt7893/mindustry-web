import { readFileSync } from 'node:fs';
import { Fi } from '@/game/arc/files/fi';
class NodeFi extends Fi {
  constructor(private abs: string, path: string) { super(path, 'internal'); }
  readBytes(): Promise<Uint8Array> { return Promise.resolve(new Uint8Array(readFileSync(this.abs))); }
}
async function main() {
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('@/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();
  const { Core } = await import('@/game/core');
  const { TextureAtlas, parseAatls } = await import('@/game/arc/graphics/region');
  const { Texture } = await import('@/game/arc/graphics/texture');
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  const pageTex = parsed.pages.map((p) => { const t = new Texture(); t.width = p.width; t.height = p.height; return t; });
  const atlas = new TextureAtlas();
  for (const p of pageTex) atlas.textures.push(p);
  for (const region of parsed.regions) {
    const t = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = pageTex[t._page] ?? pageTex[0]!;
    region.setRegion(t._left, t._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region); atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;
  const { Draw } = await import('@/game/arc/graphics/batch');
  const marker = atlas.opt('scale_marker');
  Draw.scl = marker !== null && marker.width > 0 ? 1 / marker.width : 0.25;
  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  state.reset();
  state.rules.sector = 'serpulo-0';
  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  await SaveIO.load(fi, filters.length !== 0 ? world.filterContext(filters) : world.context);
  const { blockrenderer } = await import('@/game/mindustry/graphics/blockrenderer');
  const { CacheLayer } = await import('@/game/mindustry/world/block');
  blockrenderer.debugRecordNames = true;
  state.rules.editor = false;
  blockrenderer.floor.reload();
  // tile (113,29) → chunk (3,0)
  const cx = Math.trunc(113 / 30), cy = Math.trunc(29 / 30);
  const mesh = blockrenderer.floor.chunkMesh(cx, cy, CacheLayer.walls)!;
  console.log('chunk', cx, cy, 'quads:', mesh.quads, 'debugNames:', mesh.debugNames?.length);
  const tx = 113 * 8, ty = 29 * 8;
  let qi = 0;
  for (const seg of mesh.segments) {
    for (let q = 0; q < seg.quads; q++, qi++) {
      const o = q * 24;
      const xs = [seg.data[o]!, seg.data[o + 6]!, seg.data[o + 12]!, seg.data[o + 18]!];
      const ys = [seg.data[o + 1]!, seg.data[o + 7]!, seg.data[o + 13]!, seg.data[o + 19]!];
      const qx = (Math.min(...xs) + Math.max(...xs)) / 2, qy = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (Math.abs(qx - tx) <= 14 && Math.abs(qy - ty) <= 14) {
        console.log(`q#${qi} name=${mesh.debugNames?.[qi]} center=(${qx.toFixed(2)},${qy.toFixed(2)}) size=${(Math.max(...xs)-Math.min(...xs)).toFixed(2)}x${(Math.max(...ys)-Math.min(...ys)).toFixed(2)} uv=(${seg.data[o+2]!.toFixed(4)},${seg.data[o+3]!.toFixed(4)})-(${seg.data[o+12]!.toFixed(4)},${seg.data[o+7]!.toFixed(4)})`);
      }
    }
  }
  // also print the snow-pine region uv for reference
  const r = Core.atlas!.opt('snow-pine')!;
  console.log('snow-pine region: u=', r.u.toFixed(6), 'u2=', r.u2.toFixed(6), 'v=', r.v.toFixed(6), 'v2=', r.v2.toFixed(6), 'tex', r.texture!.width, r.texture!.height);
}
void main().catch((e) => { console.error('FAILED', e); process.exit(1); });
