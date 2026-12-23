/**
 * W19-A9 #16 headless harness: unit-cap data chain (Java Units.getCap
 * L119-125 / TeamData.unitCap accumulation via BlockIndexer L216/L614).
 *
 * Verifies in bun (no browser):
 *  1. content values: coreShard 8 / coreFoundation 16 / coreNucleus 24
 *     (Blocks.java L3138/3150/3163), sizes 3/4/5;
 *  2. TeamData.unitCap getter sums registered cores' unitCapModifier;
 *  3. register/unregister (world.ts addBuild/removeBuild paths) update it;
 *  4. WorldLoadEvent handler (world.ts L83-113) clears + rebuilds cores;
 *  5. the exact unitsGetCap formula (hud.ts L1723 / Units.java L124) yields
 *     8 for one shard core under default rules (unitCap=0, variable=true);
 *  6. Units.canCreate gate (payloads.ts canCreateUnit) opens at cap 8.
 */
import { state } from '../../src/game/mindustry/core/state';
import { Team } from '../../src/game/mindustry/core/teams';
import { world } from '../../src/game/mindustry/world/world';
import { Events, WorldLoadEvent } from '../../src/game/mindustry/core/events';

let failures = 0;
const check = (name: string, cond: boolean, detail = ''): void => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
};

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

  // 1. content values
  check('coreShard.unitCapModifier = 8', Blocks.coreShard.unitCapModifier === 8, `got ${Blocks.coreShard.unitCapModifier}`);
  check('coreFoundation.unitCapModifier = 16', Blocks.coreFoundation.unitCapModifier === 16, `got ${Blocks.coreFoundation.unitCapModifier}`);
  check('coreNucleus.unitCapModifier = 24', Blocks.coreNucleus.unitCapModifier === 24, `got ${Blocks.coreNucleus.unitCapModifier}`);
  check('sizes 3/4/5', Blocks.coreShard.size === 3 && Blocks.coreFoundation.size === 4 && Blocks.coreNucleus.size === 5,
    `${Blocks.coreShard.size}/${Blocks.coreFoundation.size}/${Blocks.coreNucleus.size}`);

  // 2. registration + getter
  state.reset();
  const shard = { block: Blocks.coreShard, team: Team.sharded } as never;
  state.teams.registerCore(shard);
  check('1 shard core → unitCap 8', Team.sharded.data().unitCap === 8, `got ${Team.sharded.data().unitCap}`);
  const found = { block: Blocks.coreFoundation, team: Team.sharded } as never;
  state.teams.registerCore(found);
  check('+ foundation → 24', Team.sharded.data().unitCap === 24, `got ${Team.sharded.data().unitCap}`);
  state.teams.unregisterCore(shard);
  check('− shard → 16', Team.sharded.data().unitCap === 16, `got ${Team.sharded.data().unitCap}`);

  // 3. WorldLoadEvent handler clears (empty world → no cores)
  Events.fire(new WorldLoadEvent());
  check('WorldLoadEvent clear → 0', Team.sharded.data().unitCap === 0 && Team.sharded.data().cores.length === 0,
    `cap=${Team.sharded.data().unitCap} cores=${Team.sharded.data().cores.length}`);

  // 4. re-register + effective cap under default rules
  state.teams.registerCore(shard);
  const r = state.rules;
  check('rules defaults: unitCap=0 variable=true', r.unitCap === 0 && r.unitCapVariable === true,
    `unitCap=${r.unitCap} variable=${r.unitCapVariable}`);
  check('defaultTeam = sharded', r.defaultTeam === Team.sharded, r.defaultTeam?.name ?? 'null');
  const eff = Math.max(0, r.unitCapVariable ? r.unitCap + r.defaultTeam.data().unitCap : r.unitCap);
  check('effective cap (unitsGetCap formula) = 8', eff === 8, `got ${eff}`);

  // 5. canCreate gate (payloads.ts canCreateUnit formula, countType 0 < cap)
  const gate = Math.max(0, r.unitCapVariable ? r.unitCap + r.defaultTeam.data().unitCap : r.unitCap);
  check('canCreate opens (0 < 8)', r.defaultTeam.data().countType({ id: 0 } as never) < gate,
    `countType=${r.defaultTeam.data().countType({ id: 0 } as never)} gate=${gate}`);

  void world;
  console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
