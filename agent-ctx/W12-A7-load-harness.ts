/**
 * W12-A7 headless load harness: boot content (no DOM), load groundZero.msav
 * through the REAL port load path (MapIO.loadMap → SaveIO.load → readMap →
 * world tiles), then dump the resulting world: floor/ore/wall distributions,
 * buildings, spawn markers, state.rules. Compares against the vanilla ground
 * truth (agent-ctx/W12-A7-parse-groundzero.ts output).
 */
import { readFileSync } from 'node:fs';
import { Fi } from '@/game/arc/files/fi';

// ---- minimal browser globals some modules may probe -------------------------
// (kept empty; modules are supposed to be headless-safe)
for (const key of ['__game'] as const) {
  void key;
}

class NodeFi extends Fi {
  constructor(private abs: string, path: string) {
    super(path, 'internal');
  }
  readBytes(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array(readFileSync(this.abs)));
  }
}

async function main(): Promise<void> {
  // Mirror the launcher's static import order (boot/launcher.ts L36-46) so the
  // world/building/block module cycles resolve without TDZ.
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

  Items.load();
  StatusEffects.load();
  Liquids.load();
  Bullets.load();
  UnitTypes.load();
  Blocks.load();
  Weathers.load();
  Planets.load();
  SectorPresets.load();

  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  const { Team } = await import('@/game/mindustry/core/teams');

  const fi = new NodeFi(
    '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav',
    'maps/serpulo/groundZero.msav',
  );

  // --- replicate MapIO.loadMap exactly ---
  const info = await MapIO.createMap(fi, false);
  console.log('meta: name=%s w=%s h=%s version=%s', info.tags.get('name'), info.width, info.height, info.version);
  const filters = mapFilters(info.tags);
  console.log('parsed genfilters:', filters.length, filters.map((f) => (f as unknown as { constructor: { name: string } }).constructor.name).join(','));
  const useContext = filters.length !== 0 ? world.filterContext(filters) : world.context;
  await SaveIO.load(fi, useContext);

  // --- dump world ---
  console.log('\nworld size:', world.width(), 'x', world.height());
  const floorCount = new Map<string, number>();
  const oreCount = new Map<string, number>();
  const wallCount = new Map<string, number>();
  const buildings: string[] = [];
  const spawns: string[] = [];
  for (const tile of world.tiles) {
    if (tile === null) continue;
    floorCount.set(tile.floor.name, (floorCount.get(tile.floor.name) ?? 0) + 1);
    if (tile.overlay.id !== 0) {
      oreCount.set(tile.overlay.name, (oreCount.get(tile.overlay.name) ?? 0) + 1);
      if (tile.overlay.name === 'spawn') spawns.push(`(${tile.x},${tile.y})`);
    }
    if (tile.block.id !== 0) wallCount.set(tile.block.name, (wallCount.get(tile.block.name) ?? 0) + 1);
    if (tile.build !== null && tile.isCenter()) {
      buildings.push(`${tile.block.name} @ (${tile.x},${tile.y}) team=${tile.getTeam().id}`);
    }
  }
  const top = (m: Map<string, number>, label: string, k = 20): void => {
    const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    console.log(`--- ${label} (total ${total}) ---`);
    for (const [name, count] of sorted) console.log(`  ${name}: ${count}`);
  };
  top(floorCount, 'floors');
  top(oreCount, 'ores/overlays');
  top(wallCount, 'walls/blocks', 30);
  console.log('--- buildings ---');
  for (const b of buildings) console.log(' ', b);
  console.log('--- spawn overlay tiles ---');
  console.log(' ', spawns.join(' ') || 'NONE');

  // --- rules after load ---
  console.log('\n--- state.rules (from save meta rules tag) ---');
  const r = state.rules;
  console.log('waves=%s waveTimer=%s waveSpacing=%s attackMode=%s', r.waves, r.waveTimer, r.waveSpacing, r.attackMode);
  console.log('waveTeam=%s defaultTeam=%s', r.waveTeam?.name, r.defaultTeam?.name);
  console.log('spawns(wave list).length=%s', r.spawns.length);
  for (const s of r.spawns.slice(0, 10)) {
    console.log('  wave-unit:', JSON.stringify(s));
  }
  console.log('loadout:', JSON.stringify(r.loadout));
  console.log('sector:', r.sector, 'env:', r.env, 'planet:', r.planet);

  // teams with cores
  for (const data of state.teams.getActive()) {
    if (data.cores.length > 0) console.log('team', data.team.id, data.team.name, 'cores:', data.cores.length);
  }
  const sharded = Team.sharded;
  console.log('sharded cores:', sharded.data().cores.length);
}

void main().catch((e) => {
  console.error('HARNESS FAILED:', e);
  process.exit(1);
});
