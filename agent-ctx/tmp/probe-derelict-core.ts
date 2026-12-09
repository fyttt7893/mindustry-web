import { readFileSync } from 'node:fs';
import { Fi } from '@/game/arc/files/fi';

class NodeFi extends Fi {
  constructor(private abs: string, path: string) { super(path, 'internal'); }
  readBytes(): Promise<Uint8Array> { return Promise.resolve(new Uint8Array(readFileSync(this.abs))); }
}

async function main(): Promise<void> {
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
  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  const { Team } = await import('@/game/mindustry/core/teams');
  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  await SaveIO.load(fi, filters.length !== 0 ? world.filterContext(filters) : world.context);

  for (const data of state.teams.getActive()) {
    console.log('team', data.team.id, data.team.name, 'cores:', data.cores.length,
      'buildings:', (data as unknown as { buildings?: unknown[] }).buildings?.length ?? 'n/a');
    for (const c of data.cores) console.log('   core:', (c as unknown as { block: { name: string }; x: number; y: number }).block.name, (c as unknown as {x:number}).x, (c as unknown as {y:number}).y);
  }
  const derelict = Team.derelict;
  const dd = derelict.data() as unknown as { cores: Array<{ block: { name: string }; x: number; y: number; dead: boolean; tile?: { x: number; y: number } }> };
  for (const c of dd.cores) console.log('derelict core:', c.block.name, c.x, c.y, 'dead=', c.dead, 'tile=', c.tile?.x, c.tile?.y);
  // where does team 0 build list have core blocks
  const builds = (dd as unknown as { buildings?: Array<{ block: { name: string }; x: number; y: number }> }).buildings ?? [];
  const coreBuilds = builds.filter((b) => b.block.name.includes('core'));
  console.log('derelict builds:', builds.length, 'core-like:', coreBuilds.map((b) => `${b.block.name}@(${b.x},${b.y})`));
  void Team;
}
void main().catch((e) => { console.error('FAIL', e); process.exit(1); });
