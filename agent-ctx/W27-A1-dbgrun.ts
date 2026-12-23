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

await MapIO.loadMap(new Fi('maps/serpulo/groundZero.msav', 'internal'), world.context);
state.set(State.playing);
state.rules.waves = false;
state.rules.fog = false;
state.rules.infiniteResources = true;

const laserDrill = Blocks.laserDrill;
const powerSource = content.getByName<Block>(ContentType.block, 'power-source');
const powerNode = Blocks.powerNode;
const spot = { x: 125, y: 131 };
for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
  const tt = world.tile(spot.x + ox, spot.y + oy);
  if (tt != null && tt.overlay.name === 'air') tt.setOverlay(Blocks.oreCopper);
}
constructFinish(new BuildPlan(spot.x, spot.y, 0, laserDrill), Team.sharded);
constructFinish(new BuildPlan(spot.x + 4, spot.y, 0, powerNode), Team.sharded);
constructFinish(new BuildPlan(spot.x + 7, spot.y, 0, powerSource as Block), Team.sharded);

const drill = world.build(spot.x, spot.y)!;
const node = world.build(spot.x + 4, spot.y)!;
const src = world.build(spot.x + 7, spot.y)!;
console.log('drill in builds():', world.builds().includes(drill), 'node:', world.builds().includes(node), 'src:', world.builds().includes(src));
console.log('same graph:', drill.power?.graph === src.power?.graph, drill.power?.graph === node.power?.graph);
console.log('graph all:', drill.power?.graph.toString?.());
console.log('src block:', src.block?.name, 'outputsPower:', src.block?.outputsPower, 'buildType:', (src.block as unknown as { buildType?: unknown }).buildType?.name ?? typeof (src.block as unknown as { buildType?: () => unknown }).buildType);
console.log('src build ctor:', src.constructor?.name);
console.log('drill build ctor:', drill.constructor?.name, 'node ctor:', node.constructor?.name);

Time.update();
logic.update();
console.log('after 1 update: drill status=', drill.power?.status, 'eff=', (drill as unknown as { efficiency: number }).efficiency, 'src prodEff=', (src as unknown as { productionEfficiency?: number }).productionEfficiency);
Time.update();
logic.update();
console.log('after 2 updates: drill status=', drill.power?.status, 'eff=', (drill as unknown as { efficiency: number }).efficiency);

// isolate: run the graph update directly
drill.power!.graph.update();
console.log('after manual graph.update: drill status=', drill.power?.status, 'eff=', (drill as unknown as { efficiency: number }).efficiency);
console.log('isMenu=', state.isMenu, 'isPaused=', state.isPaused, 'isEditor=', state.isEditor, 'isPlaying=', state.is(State.playing));
drill.update();
console.log('after manual drill.update: eff=', (drill as unknown as { efficiency: number }).efficiency, 'timeDrilled=', (drill as unknown as { timeDrilled: number }).timeDrilled);

console.log('env rules env=', (state.rules as unknown as { env?: number }).env, 'laser supportsEnv:', laserDrill.supportsEnv((state.rules as unknown as { env?: number }).env ?? 0));
console.log('src enabled=', src.enabled, 'drill enabled=', drill.enabled, 'node enabled=', node.enabled);
console.log('graph:', drill.power?.graph.toString?.());
console.log('graph producers:', (drill.power?.graph as unknown as { producers: unknown[] }).producers.length, 'consumers:', (drill.power?.graph as unknown as { consumers: unknown[] }).consumers.length);
console.log('src getPowerProduction=', src.getPowerProduction());
console.log('drill shouldConsumePower=', drill.shouldConsumePower);
Time.update(); logic.update();
console.log('after: status=', drill.power?.status, 'needed=', drill.power?.graph.getLastPowerNeeded?.(), 'produced=', drill.power?.graph.getLastPowerProduced?.());
console.log('limitMapArea=', (state.rules as unknown as { limitMapArea?: boolean }).limitMapArea,
  'disableOutsideArea=', (state.rules as unknown as { disableOutsideArea?: boolean }).disableOutsideArea,
  'limitX/Y/W/H=', (state.rules as unknown as { limitX?: number }).limitX, (state.rules as unknown as { limitY?: number }).limitY,
  (state.rules as unknown as { limitWidth?: number }).limitWidth, (state.rules as unknown as { limitHeight?: number }).limitHeight);
console.log('drill allowUpdate=', drill.allowUpdate(), 'supportsEnv=', drill.block!.supportsEnv((state.rules as unknown as { env?: number }).env ?? 0));
