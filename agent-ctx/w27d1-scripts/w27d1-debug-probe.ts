/** W27-D1 debug probe — assembler geometry + power link internals. */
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
import { UnitAssemblerBuild } from '@/game/mindustry/world/blocks/units';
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
import type { Block } from '@/game/mindustry/world/block';

await MapIO.loadMap(new Fi('maps/erekir/onset.msav', 'internal'), world.context);
state.set(State.playing);
state.rules.waves = false;

const ax = 256, ay = 256;
for (let x = ax - 10; x < ax + 30; x++) {
  for (let y = ay - 10; y < ay + 30; y++) {
    const t = world.tile(x, y);
    if (t !== null && t.block.name !== 'air') t.setAir();
  }
}

const vanquish = UnitTypes.vanquish;
const conquer = UnitTypes.conquer;
console.log('vanquish hitSize', vanquish.hitSize, 'flying', vanquish.flying);
console.log('conquer hitSize', conquer.hitSize, 'flying', conquer.flying);

const tankAssembler = Blocks.tankAssembler as Block;
constructFinish(new BuildPlan(ax, ay, 0, tankAssembler), Team.sharded);
const asm = world.build(ax, ay) as UnitAssemblerBuild;
console.log('assembler build x,y =', asm.x, asm.y, ' (expected anchor-center', ax * 8, ay * 8, ')');
const spawn = asm.getUnitSpawn();
console.log('spawn =', spawn.x, spawn.y, '(d4(0)=(1,0) → east 72)');
console.log('block.hasPower', (asm.block as Block).hasPower, 'consumesPower', (asm.block as Block).consumesPower, 'connectedPower', (asm.block as Block).connectedPower);
console.log('consumers:', (asm.block as unknown as { consumers: unknown[] }).consumers?.length);
console.log('power module:', asm.power !== null ? 'present' : 'NULL', 'graph:', asm.power?.graph !== null ? 'present' : 'NULL');

const powerSource = content.getByName<Block>(ContentType.block, 'power-source')!;
const powerNode = Blocks.powerNode as Block;
constructFinish(new BuildPlan(ax - 8, ay, 0, powerSource), Team.sharded);
constructFinish(new BuildPlan(ax - 4, ay, 0, powerNode), Team.sharded);
Time.update(); logic.update();
Time.update(); logic.update();
const node = world.build(ax - 4, ay)!;
const src = world.build(ax - 8, ay)!;
console.log('node power links:', (node as unknown as { power: { links: unknown[] } }).power.links.length);
console.log('assembler in node links?', (node as unknown as { power: { links: number[] } }).power.links.includes(asm.pos()));
console.log('assembler power.status =', asm.power?.status, ' graph === node graph?', asm.power?.graph === (node as unknown as { power: { graph: unknown } }).power.graph);
console.log('same graph as src?', asm.power?.graph === (src as unknown as { power: { graph: unknown } }).power.graph);
console.log('src block:', src.block?.name, 'outputsPower', src.block?.outputsPower);

// module geometry east: anchor (ax+18, ay), rotation 2
const moduleBlock = content.getByName<Block>(ContentType.block, 'basic-assembler-module')!;
const mTile = world.tile(ax + 18, ay)!;
console.log('moduleFits at (ax+18, ay) rot 2 →', asm.moduleFits(moduleBlock, mTile.x * 8, mTile.y * 8, 2));
console.log('module canPlaceOn →', moduleBlock.canPlaceOn(mTile, Team.sharded, 2));
constructFinish(new BuildPlan(ax + 18, ay, 2, moduleBlock), Team.sharded);
Time.update(); logic.update();
const mod = world.build(ax + 18, ay)!;
console.log('module build ctor:', mod.constructor.name, 'link:', (mod as unknown as { link: unknown }).link === asm);
console.log('assembler modules:', asm.modules.length, 'currentTier:', asm.currentTier);

// ---- graph internals ----
const g = asm.power!.graph!;
for (let i = 0; i < 6; i++) {
  Time.update(); logic.update();
}
console.log('graph:', g.toString ? g.toString() : 'no-toString');
console.log('needed:', g.getPowerNeeded(), 'produced:', g.getPowerProduced());
console.log('satisfaction:', g.getSatisfaction(), 'status now:', asm.power?.status);
console.log('node links:', (node as unknown as { power: { links: number[] } }).power.links.map((p) => p), 'assembler pos', asm.pos(), 'src pos', src.pos());
const srcBuild = src as unknown as { getPowerProduction: () => number; enabled: boolean };
console.log('src getPowerProduction():', srcBuild.getPowerProduction(), 'enabled:', srcBuild.enabled);

// ---- why disabled? ----
const srcAny = src as unknown as { allowUpdate: () => boolean; block: { supportsEnv: (e: number) => boolean } };
console.log('src allowUpdate():', srcAny.allowUpdate());
console.log('rules env:', state.rules.env, 'supportsEnv:', srcAny.block.supportsEnv(state.rules.env));
console.log('limitMapArea:', state.rules.limitMapArea, 'disableOutsideArea:', state.rules.disableOutsideArea, 'limit rect:', state.rules.limitX, state.rules.limitY, state.rules.limitWidth, state.rules.limitHeight);
console.log('team derelict?', src.team === Team.derelict, src.team);
console.log('assembler allowUpdate:', (asm as unknown as { allowUpdate: () => boolean }).allowUpdate(), 'enabled:', asm.enabled);
