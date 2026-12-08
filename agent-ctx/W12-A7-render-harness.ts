/**
 * W12-A7 render-cache harness: after loading groundZero.msav through the real
 * load path, build the FloorRenderer chunk cache HEADLESSLY (CPU vertex path,
 * debugRecordNames) and dump which atlas regions get drawn per cache layer.
 * Compare against vanilla expectations (snow1-3, basalt1-3, ice1-3, wall
 * variants, snow-pine, ore sprites, spawn marker, core-zone…).
 */
import { readFileSync } from 'node:fs';
import { Fi } from '@/game/arc/files/fi';

class NodeFi extends Fi {
  constructor(private abs: string, path: string) {
    super(path, 'internal');
  }
  readBytes(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array(readFileSync(this.abs)));
  }
}

async function main(): Promise<void> {
  // content boot (launcher order)
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets } = await import('@/game/mindustry/content/planets');
  const { SectorPresets } = await import('@/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  // atlas with stub textures (no GL)
  const { Core } = await import('@/game/core');
  const { TextureAtlas, TextureAtlasOptions, parseAatls } = await import('@/game/arc/graphics/region');
  const { Texture } = await import('@/game/arc/graphics/texture');
  void TextureAtlasOptions;
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  const stubTexture = new Texture(1, 1);
  const atlas = new TextureAtlas();
  for (const page of parsed.pages) atlas.textures.push(stubTexture);
  for (const region of parsed.regions) {
    const tagged = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = stubTexture;
    region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region);
    atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;

  // load the map (real path)
  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  await SaveIO.load(fi, filters.length !== 0 ? world.filterContext(filters) : world.context);

  // build the floor cache with name recording
  const { blockrenderer, CacheLayer } = await import('@/game/mindustry/graphics/blockrenderer');
  const { CacheLayer: CL } = await import('@/game/mindustry/world/block');
  void CacheLayer;
  blockrenderer.debugRecordNames = true;
  state.rules.editor = false; // make sure we're not in editor mode
  blockrenderer.floor.reload();

  console.log('chunks:', blockrenderer.floor.chunksX, 'x', blockrenderer.floor.chunksY,
    'quadsTotal:', blockrenderer.floor.quadsTotal);

  // aggregate names per layer across all chunks
  const layers = [CL.water, CL.mud, CL.tar, CL.slag, CL.arkycite, CL.cryofluid, CL.space, CL.normal, CL.walls];
  for (const layer of layers) {
    const counts = new Map<string, number>();
    for (let cx = 0; cx < blockrenderer.floor.chunksX; cx++) {
      for (let cy = 0; cy < blockrenderer.floor.chunksY; cy++) {
        const mesh = blockrenderer.floor.chunkMesh(cx, cy, layer);
        if (mesh == null || mesh.debugNames == null) continue;
        for (const n of mesh.debugNames) counts.set(n, (counts.get(n) ?? 0) + 1);
      }
    }
    if (counts.size === 0) continue;
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    console.log(`\n=== layer ${CL[layer]} (${total} quads) ===`);
    for (const [n, c] of sorted) console.log(`  ${n}: ${c}`);
  }
}

void main().catch((e) => {
  console.error('HARNESS FAILED:', e);
  process.exit(1);
});
