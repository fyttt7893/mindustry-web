/**
 * W27-D1 — UnitAssembler static asserts (content wiring + Java constants).
 * (run: bun agent-ctx/w27d1-scripts/w27d1-static-asserts.ts)
 *
 * Complements w27d1-assembler-sim.ts (behavioral, 40/40) with the static side:
 * block-class wiring (applyPayloadEconomy consumers/multipliers), placement
 * gate attachment, plan stat carriers vs Java Blocks.java L6558-6610, and the
 * W27-D1 additions (module tier field, drawPlace exports, gap-registry fix).
 */
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const realFetch = globalThis.fetch;
(globalThis as unknown as { fetch: unknown }).fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.pathname : (url as Request).url;
  if (u.startsWith('/assets/')) {
    const f = Bun.file('/home/z/my-project/public' + u);
    if (await f.exists()) return new Response(await f.arrayBuffer(), { status: 200 });
    return new Response('', { status: 404 });
  }
  return realFetch(url as never, init as never);
}) as typeof fetch;

import '@/game/mindustry/content/units';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import {
  UnitAssemblerBuild, UnitAssemblerModuleBuild,
  assemblerDrawPlace, assemblerModuleDrawPlace,
} from '@/game/mindustry/world/blocks/units';
import { ConsumePayloadDynamic } from '@/game/mindustry/world/blocks/units';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();

// capture the gap-registry log lines while applyBlockBehaviors runs
// (the gap report goes through console.debug — apply.ts reportGaps L887)
const logged: string[] = [];
const origLog = console.log;
const origDebug = console.debug ?? console.log;
console.log = (...args: unknown[]) => { logged.push(args.join(' ')); origLog(...args); };
console.debug = (...args: unknown[]) => { logged.push(args.join(' ')); origDebug(...args); };
applyBlockBehaviors();
console.log = origLog;
console.debug = origDebug;

const results: { name: string; ok: boolean; detail?: string }[] = [];
let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  results.push({ name, ok, detail: detail === undefined ? undefined : String(detail) });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined && !ok ? '  → ' + String(detail) : ''}`);
}

import { world } from '@/game/mindustry/world/world';
import { state, State } from '@/game/mindustry/core/state';
import { logic } from '@/game/mindustry/game/logic';
import { Team } from '@/game/mindustry/core/teams';
import { Time } from '@/game/arc/util/time';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { constructFinish } from '@/game/mindustry/world/blocks/buildblock';
import { Fi } from '@/game/arc/files/fi';
import { MapIO } from '@/game/mindustry/io/mapio';
import { content, ContentType } from '@/game/mindustry/core/content';
import { ConsumePower, ConsumeLiquid } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';

await MapIO.loadMap(new Fi('maps/erekir/onset.msav', 'internal'), world.context);
state.set(State.playing);
state.rules.waves = false;

// ---------------------------------------------------------------------------
// [S1] placement gates attached (apply.ts wiring, Java canPlaceOn chain)
// ---------------------------------------------------------------------------
for (const name of ['tank-assembler', 'ship-assembler', 'mech-assembler']) {
  const b = content.getByName<Block>(ContentType.block, name)!;
  check(`S1 canPlaceOn attached: ${name}`, b.canPlaceOn.name === 'unitAssemblerCanPlaceOn',
    b.canPlaceOn.name);
}
check('S1b canPlaceOn attached: basic-assembler-module',
  content.getByName<Block>(ContentType.block, 'basic-assembler-module')!.canPlaceOn.name === 'unitAssemblerModuleCanPlaceOn');

// ---------------------------------------------------------------------------
// [S2] consumers registered (Java UnitAssembler.init L159-169 + applyPayloadEconomy)
// ---------------------------------------------------------------------------
for (const name of ['tank-assembler', 'ship-assembler', 'mech-assembler']) {
  const b = content.getByName<Block>(ContentType.block, name)!;
  const hasPayload = (b as unknown as { consumers: unknown[] }).consumers.some((c) => c instanceof ConsumePayloadDynamic);
  const hasPower = (b as unknown as { consumers: unknown[] }).consumers.some((c) => c instanceof ConsumePower);
  const hasLiquid = (b as unknown as { consumers: unknown[] }).consumers.some(
    (c) => c instanceof ConsumeLiquid && (c as ConsumeLiquid).liquid.name === 'cyanogen');
  check(`S2 consumers (payload+power+cyanogen): ${name}`, hasPayload && hasPower && hasLiquid,
    `payload=${hasPayload} power=${hasPower} liquid=${hasLiquid}`);
  // Java initCapacities L178-179: every consumer's multiplier = unitCost(team)
  let allUnitCost = true;
  for (const c of (b as unknown as { consumers: Array<{ multiplier?: (build: { team: Team }) => number }> }).consumers) {
    if (typeof c.multiplier === 'function') {
      // Rules.unitCost(Team.sharded) = unitCostMultiplier(1) * team(1) = 1
      if (c.multiplier({ team: Team.sharded }) !== state.rules.unitCost(Team.sharded)) allUnitCost = false;
    }
  }
  check(`S2b consumer multipliers = unitCost: ${name}`, allUnitCost);
}

// ---------------------------------------------------------------------------
// [S3] plan stat carriers vs Java Blocks.java L6558-6604
// ---------------------------------------------------------------------------
check('S3 tank plans [vanquish, conquer], time 3000/10800, areaSize 13, size 5',
  (() => {
    const b = Blocks.tankAssembler as unknown as {
      plans: Array<{ unit: string; time: number; requirements: Array<{ unit?: string; block?: string; amount: number }> }>;
      areaSize: number; size: number;
    };
    return b.plans.length === 2 && b.plans[0].unit === 'vanquish' && b.plans[1].unit === 'conquer'
      && b.plans[0].time === 60 * 50 && b.plans[1].time === 60 * 60 * 3
      && b.plans[1].requirements[0].unit === 'locus' && b.plans[1].requirements[0].amount === 6
      && b.plans[1].requirements[1].block === 'carbide-wall-large' && b.plans[1].requirements[1].amount === 20
      && b.areaSize === 13 && b.size === 5;
  })());
check('S3b ship plans [quell, disrupt] / mech plans [tecta, collaris]',
  (() => {
    const s = Blocks.shipAssembler as unknown as { plans: Array<{ unit: string }> };
    const m = Blocks.mechAssembler as unknown as { plans: Array<{ unit: string }> };
    return s.plans[0].unit === 'quell' && s.plans[1].unit === 'disrupt'
      && m.plans[0].unit === 'tecta' && m.plans[1].unit === 'collaris';
  })());

// ---------------------------------------------------------------------------
// [S4] module tier field (Java UnitAssemblerModule.java L22, W27-D1 blocks-def)
// ---------------------------------------------------------------------------
const moduleBlock = content.getByName<Block>(ContentType.block, 'basic-assembler-module')!;
check('S4 basic-assembler-module tier = 1 (Java L22)',
  (moduleBlock as unknown as { tier: number }).tier === 1);
check('S4b module buildType = UnitAssemblerModuleBuild',
  moduleBlock.buildType!() instanceof UnitAssemblerModuleBuild);

// ---------------------------------------------------------------------------
// [S5] drawPlace exports (W27-D1, Java L86-98 / Module.java L39-46)
// ---------------------------------------------------------------------------
check('S5 assemblerDrawPlace / assemblerModuleDrawPlace exported',
  typeof assemblerDrawPlace === 'function' && typeof assemblerModuleDrawPlace === 'function');

// ---------------------------------------------------------------------------
// [S6] moduleFits geometry constants (Java L342-355, vanilla areaSize 13)
// ---------------------------------------------------------------------------
const ax = 256, ay = 100;
for (let x = ax - 10; x < ax + 30; x++) {
  for (let y = ay - 10; y < ay + 30; y++) {
    const t = world.tile(x, y);
    if (t !== null && t.block.name !== 'air') t.setAir();
  }
}
constructFinish(new BuildPlan(ax, ay, 0, Blocks.tankAssembler as Block), Team.sharded);
const asm = world.build(ax, ay) as UnitAssemblerBuild;
Time.update(); logic.update();
const spawn = asm.getUnitSpawn();
check('S6 spawn = center + d4(rot) * tilesize*(areaSize+size)/2 (L336-340)',
  Math.abs(spawn.x - (ax * 8 + 8 * (13 + 5) / 2)) < 1e-9);
check('S6b module edge Chebyshev dst = tilesize*areaSize/2 - tilesize/2 = 48 (L353-354)',
  asm.moduleFits(moduleBlock, (ax + 18) * 8, ay * 8, 2)
  && !asm.moduleFits(moduleBlock, (ax + 18) * 8, (ay + 7) * 8, 2));

// ---------------------------------------------------------------------------
// [S7] gap registry no longer lists the verified payload-economy family
// ---------------------------------------------------------------------------
const gapLog = logged.join('\n');
const removed = ['tank-assembler', 'ship-assembler', 'mech-assembler', 'basic-assembler-module',
  'payload-loader', 'payload-unloader', 'constructor', 'large-constructor',
  'unit-cargo-loader', 'unit-cargo-unload-point'];
check('S7 stale gap rows removed (W27-D1 apply.ts)',
  !removed.some((n) => gapLog.includes(`\n  - ${n}:`)),
  removed.filter((n) => gapLog.includes(`- ${n}:`)).join(','));
check('S7b payload-mass-driver gap rows kept (genuinely unported)',
  gapLog.includes('- payload-mass-driver:'));

// ---------------------------------------------------------------------------
console.log('──────────────────────────────────────────');
console.log(`W27-D1 static asserts: ${results.length - failures}/${results.length} checks passed`);
if (failures > 0) {
  console.log('FAILED:');
  for (const r of results.filter((r) => !r.ok)) console.log(`  ${r.name} ${r.detail ?? ''}`);
  process.exit(1);
}
process.exit(0);
