/**
 * W27-D1 — UnitAssembler 矩阵校验 / Tier 升级 / 载荷消费 headless 仿真
 * (run: bun agent-ctx/w27d1-scripts/w27d1-assembler-sim.ts)
 *
 * Java source of truth: /home/z/mindustry-ref/Mindustry-160.8/core/src/
 *   mindustry/world/blocks/units/UnitAssembler.java
 *   mindustry/world/blocks/units/UnitAssemblerModule.java
 *
 * Covers, at the code level:
 *  [A] buildType wiring (applyPayloadEconomy, units.ts W20-A6 + this wave)
 *  [B] matrix validation: UnitAssembler.canPlaceOn area-overlap check
 *      (UnitAssembler.java L101-107), UnitAssemblerModule.canPlaceOn link
 *      requirement (UnitAssemblerModule.java L49-51), moduleFits (L342-355)
 *  [C] tier upgrade: checkTier contiguous-tier walk (L367-381), plan()
 *      clamp (L387-390), lastTier change resets progress (L445-452)
 *  [D] payload economy: acceptPayload allowance (L726-732), yeetPayload →
 *      blocks PayloadSeq (L692-699), progress rate edelta*unitBuildSpeed*eff
 *      /plan.time (L531), spawned() consume + unit output (L547-575)
 *
 * Geometry note: Mindustry rotation 0 = EAST (Geometry.d4[0] = (1,0)), so a
 * rotation-0 assembler's 13×13 construction area sits 9 tiles east; the
 * tier-1 module sits at anchor+18 tiles east pointing west (rotation 2).
 * The whole scenario is placed INSIDE state.rules' map-area limit (onset
 * confines the playable region — outside it, allowUpdate() is false and
 * nothing powers or updates).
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
// direct import → units.ts module scope registers the WorldLoadBeginEvent
// hook that wires the whole payload economy (applyPayloadEconomy)
import { UnitAssemblerBuild, UnitAssemblerModuleBuild } from '@/game/mindustry/world/blocks/units';
import { BuildPayload, UnitPayload } from '@/game/mindustry/world/blocks/payloads';
import { getUnitAI } from '@/game/mindustry/ai';
import { AssemblerAI } from '@/game/mindustry/ai/types/assembler-ai';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();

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
import { Groups } from '@/game/mindustry/entities/groups';
import type { Block } from '@/game/mindustry/world/block';

await MapIO.loadMap(new Fi('maps/erekir/onset.msav', 'internal'), world.context);
state.set(State.playing);
state.rules.waves = false;
state.rules.fog = false;
state.rules.infiniteResources = false; // NORMAL rules — consumer gating active

const results: { name: string; ok: boolean; detail?: string }[] = [];
let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): boolean {
  results.push({ name, ok, detail: detail === undefined ? undefined : String(detail) });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined && !ok ? '  → ' + String(detail) : ''}`);
  return ok;
}

// ---------------------------------------------------------------------------
// [A] wiring — applyPayloadEconomy attached the Build classes (WorldLoadBeginEvent)
// ---------------------------------------------------------------------------
const tankAssembler = Blocks.tankAssembler as Block;
check('A1 buildType(tank-assembler) → UnitAssemblerBuild',
  tankAssembler.buildType !== null && tankAssembler.buildType!() instanceof UnitAssemblerBuild);
const moduleBlock = content.getByName<Block>(ContentType.block, 'basic-assembler-module')!;
check('A2 buildType(basic-assembler-module) → UnitAssemblerModuleBuild',
  moduleBlock.buildType !== null && moduleBlock.buildType!() instanceof UnitAssemblerModuleBuild);
check('A3 plans: 2 tiers, areaSize 13 (Blocks.java L6558-6572)',
  (tankAssembler as unknown as { plans: unknown[] }).plans.length === 2
  && (tankAssembler as unknown as { areaSize: number }).areaSize === 13);

// ---------------------------------------------------------------------------
// scenario geometry — inside the map-area limit; onset is wall-packed, so
// the test clears walls (terrain is not under test). Windows must hold no
// existing buildings (t.build === null) and no nearby units.
// ---------------------------------------------------------------------------
function clearRegion(x0: number, y0: number, w: number, h: number): void {
  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      const t = world.tile(x, y);
      if (t !== null && t.block.name !== 'air') t.setAir();
    }
  }
}
function regionClear(x0: number, y0: number, w: number, h: number): boolean {
  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      const t = world.tile(x, y);
      if (t === null || t.block.name !== 'air' || t.solid()) return false;
    }
  }
  return true;
}
function dronesInPosition(asm: UnitAssemblerBuild): number {
  let n = 0;
  for (const u of asm.units) {
    const ai = getUnitAI(u);
    if (ai instanceof AssemblerAI && ai.inPosition()) n++;
  }
  return n;
}

// map-area limit (Rules.limitX/Y/Width/Height, tiles) — allowUpdate() domain
const r = state.rules as unknown as {
  limitMapArea: boolean; disableOutsideArea: boolean;
  limitX: number; limitY: number; limitWidth: number; limitHeight: number;
};
const limX0 = r.limitMapArea ? r.limitX + 2 : 80;
const limY0 = r.limitMapArea ? r.limitY + 2 : 80;
const limX1 = r.limitMapArea ? r.limitX + r.limitWidth - 3 : world.width() - 80;
const limY1 = r.limitMapArea ? r.limitY + r.limitHeight - 3 : world.height() - 80;
console.log(`map-area limit: x [${limX0},${limX1}] y [${limY0},${limY1}]`);

function windowOk(x0: number, y0: number, w: number, h: number): boolean {
  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      const t = world.tile(x, y);
      if (t === null || t.build !== null) return false; // existing building — keep away
    }
  }
  // no units near the window center (spawn-area occupancy, L679-685)
  const cx = (x0 + w / 2) * 8, cy = (y0 + h / 2) * 8;
  for (const u of Groups.unit.all) {
    if (Math.abs(u.x - cx) < 200 && Math.abs(u.y - cy) < 200) return false;
  }
  return true;
}

// window 1 for asm1: [ax-8, ax+31]×[ay-8, ay+31]; asm2 stacks 30 tiles south
// with its own 20-tall window [ax-8, ax+31]×[ay+22, ay+41]. The west power
// column (ax-8) must sit INSIDE the map-area limit — outside it allowUpdate()
// is false and nothing powers. Total y span: [ay-8, ay+41] = 50 tiles.
let ax = -1, ay = -1;
for (let x = limX0 + 8; x <= limX1 - 31 && ax === -1; x += 2) {
  for (let y = limY0 + 8; y <= limY1 - 41 && ax === -1; y += 2) {
    if (windowOk(x - 8, y - 8, 40, 40) && windowOk(x - 8, y + 22, 40, 20)) { ax = x; ay = y; }
  }
}
check('B0 scenario windows inside map-area limit', ax !== -1, `(${ax},${ay})`);
if (ax === -1) { console.log('ABORT'); process.exit(1); }
clearRegion(ax - 8, ay - 8, 40, 40);

const anchorTile = world.tile(ax, ay)!;

// ---------------------------------------------------------------------------
// [B] matrix validation — area overlap (canPlaceOn L101-107)
// ---------------------------------------------------------------------------
check('B1 assembler canPlaceOn fresh spot → true',
  tankAssembler.canPlaceOn(anchorTile, Team.sharded, 0));

constructFinish(new BuildPlan(ax, ay, 0, tankAssembler), Team.sharded);
const assembler = world.build(ax, ay) as UnitAssemblerBuild;
check('B2 placed build is UnitAssemblerBuild', assembler instanceof UnitAssemblerBuild);

// overlapping area: 8 tiles east → its area [ax+10.5..ax+23.5] ∩ [ax+2.5..ax+15.5]
const overlapTile = world.tile(ax + 8, ay)!;
check('B4 overlapping assembler area rejected (canPlaceOn L101-107)',
  !tankAssembler.canPlaceOn(overlapTile, Team.sharded, 0));

// module matrix: getLink → moduleFits. Anchor (ax+18, ay) rotation 2 (west):
// module center 9 tiles east of spawn, input edge at Chebyshev 48 (=13/2*8-4)
const moduleTile = world.tile(ax + 18, ay)!;
check('B5 module canPlaceOn at moduleFits position → true (Module.java L49-51)',
  moduleBlock.canPlaceOn(moduleTile, Team.sharded, 2));
// wrong position: 8 tiles east of the assembler → relativeTo returns -1
// (rotation mismatch, L349-350) → moduleFits false
const wrongTile = world.tile(ax + 10, ay)!;
check('B6 module canPlaceOn off-position → false',
  !moduleBlock.canPlaceOn(wrongTile, Team.sharded, 2));

// moduleFits direct (UnitAssembler.java L342-355)
const spawn = assembler.getUnitSpawn();
check('B7 moduleFits direct math (L342-355)',
  assembler.moduleFits(moduleBlock, moduleTile.x * 8, moduleTile.y * 8, 2)
  && !assembler.moduleFits(moduleBlock, wrongTile.x * 8, wrongTile.y * 8, 2));
check('B8 spawn point = 9 tiles east (getUnitSpawn L336-340)',
  Math.abs(spawn.x - (ax * 8 + 72)) < 0.01 && Math.abs(spawn.y - ay * 8) < 0.01);

// ---------------------------------------------------------------------------
// [C] tier upgrade — module link, checkTier, plan clamp, progress reset
// ---------------------------------------------------------------------------
check('C1 tier 0 before module (currentTier)', assembler.currentTier === 0);
check('C2 plan() at tier 0 → vanquish (plan() L387-390)',
  assembler.plan()!.unit === 'vanquish');

constructFinish(new BuildPlan(ax + 18, ay, 2, moduleBlock), Team.sharded);
const module = world.build(ax + 18, ay) as UnitAssemblerModuleBuild;
Time.update(); logic.update();
// second update: lastTier -1 → 1 (L450-452 walk) — from now on tier changes
// come from a valid tier and reset progress (the L445-452 semantics)
Time.update(); logic.update();
check('C3 module linked to assembler (findLink L75-83)',
  module instanceof UnitAssemblerModuleBuild && module.link === assembler);
check('C4 assembler.modules contains module (updateModules L357-360)',
  assembler.modules.includes(module));
check('C5 currentTier 1 after tier-1 module (checkTier L367-381)',
  assembler.currentTier === 1);
check('C6 plan() clamped to tier 1 → conquer',
  assembler.plan()!.unit === 'conquer');

// progress reset on tier change (updateTile L445-452: lastTier >= 0 → progress = 0)
assembler.progressv = 0.5;
world.tile(ax + 18, ay)!.setAir();          // remove module → checkTier → 0
Time.update(); logic.update();               // module onRemoved → removeModule
check('C7 module removal → tier back to 0', assembler.currentTier === 0);
Time.update(); logic.update();               // next updateTile: lastTier 1→0 reset
check('C8 tier drop resets progress (L445-452)', assembler.progressv === 0);
check('C9 plan() back to tier 0 → vanquish', assembler.plan()!.unit === 'vanquish');

// restore the module for the production phase
constructFinish(new BuildPlan(ax + 18, ay, 2, moduleBlock), Team.sharded);
const module2 = world.build(ax + 18, ay) as UnitAssemblerModuleBuild;
Time.update(); logic.update();
Time.update(); logic.update();
check('C10 module re-linked', module2.link === assembler && assembler.currentTier === 1);

// ---------------------------------------------------------------------------
// [D] payload economy — power + liquid + payload consumption → unit output
// ---------------------------------------------------------------------------
// power west of asm1: source then node (node placed() autolinks in-range)
// module power east: source2/node2 north-east of the module
const powerSource = content.getByName<Block>(ContentType.block, 'power-source')!;
const powerNode = Blocks.powerNode as Block;
constructFinish(new BuildPlan(ax - 8, ay, 0, powerSource), Team.sharded);
constructFinish(new BuildPlan(ax - 4, ay, 0, powerNode), Team.sharded);
constructFinish(new BuildPlan(ax + 16, ay - 8, 0, powerSource), Team.sharded);
constructFinish(new BuildPlan(ax + 16, ay - 4, 0, powerNode), Team.sharded);
Time.update(); logic.update();
Time.update(); logic.update();
check('D1 assembler powered (power.status > 0)', (assembler.power?.status ?? 0) > 0,
  `status=${assembler.power?.status}`);
check('D1b module powered', (module2.power?.status ?? 0) > 0,
  `status=${module2.power?.status}`);

// feed the tier-1 requirements: locus ×6 + carbide-wall-large ×20
// (Blocks.java L6565: conquer plan) — one payload per update so the yeet
// state machine (moveInPayload → yeetPayload, L504-507) processes each
const locusType = UnitTypes.locus;
const carbideWall = content.getByName<Block>(ContentType.block, 'carbide-wall-large')!;
let fed = 0, rejected = 0;
function feed(payload: UnitPayload | BuildPayload): void {
  if (assembler.acceptPayload(module2, payload)) {
    assembler.handlePayload(module2, payload);
    assembler.payVector.set(0, 0); // conveyance shortcut: payload arrives in place
    fed++;
  } else rejected++;
}
for (let i = 0; i < 6; i++) {
  feed(new UnitPayload(locusType.create(Team.sharded)));
  assembler.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update();
}
for (let i = 0; i < 20; i++) {
  feed(new BuildPayload(carbideWall, Team.sharded));
  assembler.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update();
}
check('D2 all 26 plan payloads accepted (acceptPayload L726-732)', fed === 26 && rejected === 0,
  `fed=${fed} rejected=${rejected}`);
check('D3 payloads yeeted into area seq: blocks.total() === 26 (yeetPayload L692-699)',
  assembler.blocks.total() === 26, `total=${assembler.blocks.total()}`);
check('D4 seq contents: locus 6, carbide-wall-large 20',
  assembler.blocks.get(locusType) === 6 && assembler.blocks.get(carbideWall) === 20);

// over-supply rejected: allowance reached (blocks.get >= amount*unitCost)
check('D5 acceptPayload rejects over-supply (allowance math)',
  !assembler.acceptPayload(module2, new BuildPayload(carbideWall, Team.sharded)));

// module-delivered payload path (Module.java updateTile L132-142):
// module accepts → moveInPayload → link.moduleFits → !wasOccupied →
// link.acceptPayload → link.yeetPayload → payload = null
// (make slack: remove one carbide so the plan has room for the delivery)
assembler.blocks.remove(carbideWall, 1);
const modulePayload = new BuildPayload(carbideWall, Team.sharded);
check('D6a module acceptPayload delegates to link (L110-112)',
  module2.acceptPayload(assembler, modulePayload));
module2.payload = modulePayload;
module2.payVector.set(0, 0);
Time.update(); logic.update();
check('D6 module updateTile yeets into assembler blocks (Module.java L138-141)',
  assembler.blocks.get(carbideWall) === 20 && module2.payload === null,
  `carbide=${assembler.blocks.get(carbideWall)} modulePayload=${module2.payload === null ? 'null' : 'held'}`);

// efficiency gating: power + payload satisfied; liquid topped up per tick
// (one more update first: efficiency reflects the tick's updateConsumption,
//  which ran while blocks was still one carbide short in the yeet tick)
assembler.liquids!.add(Liquids.cyanogen, 1);
Time.update(); logic.update();
check('D7 efficiency === 1 with requirements met (updateConsumption)',
  assembler.efficiency === 1, `eff=${assembler.efficiency}`);

// progress rate at unitBuildSpeed 1 (updateTile L531):
//   progress += edelta * unitBuildSpeed * eff / plan.time
// drones not yet in position → eff = 0 → progress stays 0
const p0 = assembler.progressv;
Time.update(); logic.update();
check('D8 progress gated by drone position (eff=0, L520/L531)',
  assembler.progressv === p0 && assembler.units.length === 0);

// fast-forward: unitBuildSpeed ×120 → drones + progress quickly
state.rules.unitBuildSpeedMultiplier = 120;
let ticks = 0;
const maxTicks = 3000;
const spawnedUnitsBefore = Groups.unit.all.filter((u) => u.team === Team.sharded).length;
while (ticks < maxTicks) {
  assembler.liquids!.add(Liquids.cyanogen, 1); // liquid supply stand-in
  Time.update(); logic.update();
  ticks++;
  const conquerCount = Groups.unit.all.filter((u) => u.team === Team.sharded && u.type === UnitTypes.conquer).length;
  if (conquerCount > 0) break;
}
const conquerUnits = Groups.unit.all.filter((u) => u.team === Team.sharded && u.type === UnitTypes.conquer);
check('D9 conquer unit produced (spawned L547-575)', conquerUnits.length === 1,
  `ticks=${ticks} conquer=${conquerUnits.length}`);
check('D10 all 4 assembly drones created', assembler.units.length === 4,
  `drones=${assembler.units.length}`);
check('D11 payload inventory consumed + cleared (spawned → consume → blocks.clear L572)',
  assembler.blocks.total() === 0, `total=${assembler.blocks.total()}`);
check('D12 progress reset after spawn (L570)', assembler.progressv === 0);
const spawnedDelta = Groups.unit.all.filter((u) => u.team === Team.sharded).length - spawnedUnitsBefore;
check('D13 net new units = 4 drones + 1 conquer', spawnedDelta === 5, `delta=${spawnedDelta}`);

// ---------------------------------------------------------------------------
// [E] progress-rate formula spot check (Java L531) — multiplier 1
// ---------------------------------------------------------------------------
state.rules.unitBuildSpeedMultiplier = 1;
// the produced conquer now stands on asm1's pad (wasOccupied L518) — use a
// fresh tier-0 assembler 30 tiles south for the pre-occupancy rate check
clearRegion(ax - 8, ay + 22, 40, 20);
const ax2 = ax, ay2 = ay + 30;
constructFinish(new BuildPlan(ax2, ay2, 0, tankAssembler), Team.sharded);
const asm2 = world.build(ax2, ay2) as UnitAssemblerBuild;
constructFinish(new BuildPlan(ax2 - 8, ay2, 0, powerSource), Team.sharded);
constructFinish(new BuildPlan(ax2 - 4, ay2, 0, powerNode), Team.sharded);
Time.update(); logic.update();
Time.update(); logic.update();
check('E0 second assembler powered', (asm2.power?.status ?? 0) > 0, `status=${asm2.power?.status}`);

// tier-0 plan: stell ×4 + tungsten-wall-large ×10 (Blocks.java L6562-6564)
const stellType = UnitTypes.stell;
const tungstenWall = content.getByName<Block>(ContentType.block, 'tungsten-wall-large')!;
let fed2 = 0;
for (let i = 0; i < 4; i++) {
  const p = new UnitPayload(stellType.create(Team.sharded));
  if (asm2.acceptPayload(asm2, p)) { asm2.handlePayload(asm2, p); asm2.payVector.set(0, 0); fed2++; }
  asm2.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update();
}
for (let i = 0; i < 10; i++) {
  const p = new BuildPayload(tungstenWall, Team.sharded);
  if (asm2.acceptPayload(asm2, p)) { asm2.handlePayload(asm2, p); asm2.payVector.set(0, 0); fed2++; }
  asm2.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update();
}
check('E1 second assembler tier-0 requirements fed (14 payloads)',
  fed2 === 14 && asm2.blocks.total() === 14, `fed=${fed2} total=${asm2.blocks.total()}`);

// warm up: drones created + flown into perimeter position
let warm = 0;
while (warm < 2400 && dronesInPosition(asm2) < 4) {
  asm2.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update(); warm++;
}
const before = asm2.progressv;
let effTicks = 0;
for (let i = 0; i < 60; i++) {
  asm2.liquids!.add(Liquids.cyanogen, 1);
  Time.update(); logic.update();
  if (dronesInPosition(asm2) === 4) effTicks++;
}
const planTime = asm2.plan()!.time; // 60*50 = 3000 (vanquish)
const deltaProgress = asm2.progressv - before;
// drones in position ⇒ eff = 1 ⇒ Δprogress = effTicks * 1 * 1 / 3000
const expected = effTicks / planTime;
check('E2 progress rate ≈ edelta*unitBuildSpeed*eff/plan.time (L531)',
  Math.abs(deltaProgress - expected) < expected * 0.1 + 1e-9,
  `Δ=${deltaProgress.toFixed(6)} expected≈${expected.toFixed(6)} (effTicks=${effTicks}/60 warm=${warm})`);
check('E2b drones reached position (warm loop)', effTicks >= 58,
  `effTicks=${effTicks} warm=${warm} drones=${asm2.units.length}`);

// ---------------------------------------------------------------------------
console.log('──────────────────────────────────────────');
console.log(`W27-D1 assembler sim: ${results.length - failures}/${results.length} checks passed`);
if (failures > 0) {
  console.log('FAILED:');
  for (const x of results.filter((x) => !x.ok)) console.log(`  ${x.name} ${x.detail ?? ''}`);
  process.exit(1);
}
process.exit(0);
