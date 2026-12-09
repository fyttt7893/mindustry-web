/**
 * W19-A9 #16 E2E headless: load the REAL groundZero.msav through MapIO into
 * the world (the exact campaign start path minus UI) and report the unit-cap
 * chain: builds, registered cores per team, unitCapModifier, effective cap.
 */
const origFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  origFetch(
    typeof input === 'string' && input.startsWith('/') ? 'http://localhost:3000' + input : input,
    init,
  )) as typeof fetch;

import { state } from '../../src/game/mindustry/core/state';
import { Team } from '../../src/game/mindustry/core/teams';
import { world } from '../../src/game/mindustry/world/world';

async function main(): Promise<void> {
  const { Items } = await import('../../src/game/mindustry/content/items');
  const { StatusEffects } = await import('../../src/game/mindustry/content/statuses');
  const { Liquids } = await import('../../src/game/mindustry/content/liquids');
  const { UnitTypes } = await import('../../src/game/mindustry/content/units');
  const { Blocks } = await import('../../src/game/mindustry/content/blocks');
  const { Weathers } = await import('../../src/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('../../src/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();

  const { MapIO } = await import('../../src/game/mindustry/io/mapio');
  const { Fi } = await import('../../src/game/arc/files/fi');

  state.reset();
  state.rules.sector = 'serpulo-170';
  state.rules.waves = true;

  const fi = new Fi('maps/serpulo/groundZero.msav', 'internal');
  console.log('[load] groundZero.msav exists:', await fi.exists());
  await MapIO.loadMap(fi, world.context);

  const d = Team.sharded.data();
  const cores = d.cores.map((c) => {
    const b = (c as { block?: { name: string; unitCapModifier: number; size: number } | null }).block;
    return b ? `${b.name}(mod=${b.unitCapModifier},size=${b.size})` : 'noblock';
  });
  const r = state.rules;
  const eff = Math.max(0, r.unitCapVariable ? r.unitCap + d.unitCap : r.unitCap);
  console.log(JSON.stringify({
    builds: world.builds().length,
    width: world.width(), height: world.height(),
    shardedCores: d.cores.length,
    coreBlocks: cores,
    dataUnitCap: d.unitCap,
    rulesUnitCap: r.unitCap,
    unitCapVariable: r.unitCapVariable,
    defaultTeam: r.defaultTeam.name,
    effectiveCap: eff,
    otherTeams: Team.all.filter((t) => t !== undefined && t.data ? undefined : undefined) && undefined,
  }, null, 1));
  // per-team core census
  for (const t of Team.baseTeams) {
    if (t === null) continue;
    const td = t.data();
    if (td.cores.length > 0) console.log(`team ${t.name}: cores=${td.cores.length} unitCap=${td.unitCap}`);
  }
  console.log(eff > 0 ? `E2E OK: effective cap = ${eff}` : 'E2E FAIL: effective cap 0');
}

void main().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
