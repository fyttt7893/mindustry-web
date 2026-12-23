/** Scratch: find who registers the phantom derelict core. */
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
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');

  // instrument registerCore
  const teams = state.teams as unknown as {
    registerCore: (core: { team: { name: string }; block: { name: string }; tileX: number; tileY: number }) => void;
    unregisterCore: (core: { team: { name: string } }) => void;
  };
  const origReg = teams.registerCore.bind(teams);
  const origUnreg = teams.unregisterCore.bind(teams);
  teams.registerCore = (core) => {
    console.log('registerCore:', core.block.name, '@', core.tileX, core.tileY, 'team=', core.team.name);
    origReg(core);
  };
  teams.unregisterCore = (core) => {
    console.log('unregisterCore:', core.block.name, 'team=', core.team.name);
    origUnreg(core);
  };

  state.reset();
  state.rules.sector = 'serpulo-0';
  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  await SaveIO.load(fi, filters.length !== 0 ? world.filterContext(filters) : world.context);

  const { Team } = await import('@/game/mindustry/core/teams');
  const dc = Team.derelict.data().cores as Array<{ team: { name: string }; tileX: number; tileY: number }>;
  console.log('\nderelict cores after load:', dc.length, dc.map((c) => `${c.block?.name ?? '?'}@(${c.tileX},${c.tileY}) team=${c.team.name}`));
  const sc = Team.sharded.data().cores as Array<{ team: { name: string } }>;
  console.log('sharded cores after load:', sc.length, sc.map((c) => `team=${c.team.name}`));
  if (dc[0] != null && sc[0] != null) console.log('same object?', dc[0] === (sc[0] as unknown as object));
  // building index lists (phantom check):
    const der = Team.derelict.data() as unknown as { buildings: Array<{ block: { name: string }; team: { name: string } }>; getBuildings: (b: unknown) => unknown[] };
    const names = der.buildings.map((b) => `${b.block.name}(${b.team.name})`);
    const counts: Record<string, number> = {};
    for (const n of names) counts[n] = (counts[n] ?? 0) + 1;
    console.log('derelict buildings index:', JSON.stringify(counts));
    const coreShard = (Blocks as unknown as Record<string, { name: string }>).coreShard;
    console.log('derelict getBuildings(core-shard):', der.getBuildings(coreShard).length);
    const sha = Team.sharded.data() as unknown as { buildings: Array<{ block: { name: string } }> };
    const scounts: Record<string, number> = {};
    for (const b of sha.buildings) scounts[b.block.name] = (scounts[b.block.name] ?? 0) + 1;
    console.log('sharded buildings index:', JSON.stringify(scounts));
}
void main().catch((e) => { console.error('FAILED', e); process.exit(1); });
