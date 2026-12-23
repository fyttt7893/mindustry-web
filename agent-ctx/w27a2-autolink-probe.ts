/**
 * W27-A2 probe — why did the power node autolink 0 links? Check each
 * valid() clause of powerNodeGetPotentialLinks against the drill.
 * Import order copied from W27-A1-harness.ts (units first — fixes bun TDZ).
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

import '@/game/mindustry/content/units';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';

Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();

import { world } from '@/game/mindustry/world/world';
import { state, State } from '@/game/mindustry/core/state';
import { logic } from '@/game/mindustry/game/logic';
import { Team } from '@/game/mindustry/core/teams';
import { Time } from '@/game/arc/util/time';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { constructFinish } from '@/game/mindustry/world/blocks/buildblock';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Block } from '@/game/mindustry/world/block';
import { Vars } from '@/game/mindustry/core/vars';

state.set(State.playing);
state.rules.waves = false;
state.rules.fog = false;
state.rules.infiniteResources = true;
state.rules.editor = false;

world.loadGenerator(48, 48, (tiles) => {
  tiles.fill();
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const t = tiles.getn(x, y);
      t.setFloor(Blocks.stone);
      if (x >= 8 && x <= 14 && y >= 8 && y <= 14) t.setOverlay(Blocks.oreCopper);
    }
  }
});

const laserDrill = Blocks.laserDrill;
const powerSource = content.getByName<Block>(ContentType.block, 'power-source');
const powerNode = Blocks.powerNode;

const place = (block: Block, x: number, y: number, rotation = 0): void => {
  const plan = new BuildPlan(x, y, rotation, block);
  constructFinish(plan, Team.sharded);
};

place(laserDrill, 10, 10);
place(powerSource, 22, 10);
place(powerNode, 15, 10);

const drillBuild = world.build(10, 10)!;
const nodeBuild = world.build(15, 10)!;
const srcBuild = world.build(22, 10)!;

// st() lookup — what stats does the node see?
const statsAny = nodeBuild.block as unknown as { laserRange?: number; maxNodes?: number; autolink?: boolean };
console.log('node block stats via direct fields:', JSON.stringify({
  laserRange: statsAny.laserRange, maxNodes: statsAny.maxNodes, autolink: statsAny.autolink,
}));
// blocks.ts stats path — check the actual definition
console.log('powerNode.size =', powerNode.size, 'offset =', powerNode.offset);

// clause-by-clause
console.log('\n--- valid() clauses for drill ---');
console.log('drill.tile !== node.tile:', drillBuild.tile !== nodeBuild.tile);
console.log('drill.block.connectedPower:', (drillBuild.block as unknown as { connectedPower?: boolean }).connectedPower);
console.log('drill.power != null:', drillBuild.power != null);
console.log('drill.block.outputsPower:', drillBuild.block.outputsPower, 'consumesPower:', drillBuild.block.consumesPower);
console.log('drill.team === node.team:', drillBuild.team === nodeBuild.team);
console.log('world.builds() count:', world.builds().length, '— contains drill?', world.builds().includes(drillBuild), 'src?', world.builds().includes(srcBuild), 'node?', world.builds().includes(nodeBuild));

// geometry
const tilesize = Vars.tilesize;
const srcx = nodeBuild.tile!.x * tilesize + powerNode.offset;
const srcy = nodeBuild.tile!.y * tilesize + powerNode.offset;
const s = drillBuild.block.size * tilesize;
console.log('\ngeometry: src=(' + srcx + ',' + srcy + ') range=' + (statsAny.laserRange ?? 6) * tilesize +
  ' drill rect x0=' + (drillBuild.x - s / 2) + ' y0=' + (drillBuild.y - s / 2) + ' size=' + s);

// run getPotentialLinks
let n = 0;
(nodeBuild as unknown as { getPotentialLinks: (cb: (b: unknown) => void) => void }).getPotentialLinks((b) => {
  n++;
  console.log('getPotentialLinks found:', (b as { block?: { name: string } }).block?.name);
});
console.log('getPotentialLinks total:', n);

// manual link like the game does on tap: node.configure(drill.pos())
const drillPos = drillBuild.pos();
console.log('\nmanual configure(drillPos):', (nodeBuild as unknown as { configure: (p: number) => void }).configure(drillPos));
console.log('node links after manual:', (nodeBuild.power?.links ?? []).length);

// tick 5 s and watch drill power
for (let i = 0; i < 300; i++) {
  Time.update();
  logic.update();
}
console.log('\nafter 5 s: drill eff=', drillBuild.efficiency.toFixed(3),
  'power.status=', drillBuild.power?.status.toFixed(3),
  'items=', drillBuild.items?.total,
  'graph=', drillBuild.power?.graph.toString());
console.log('node links:', nodeBuild.power?.links.length, 'graph:', nodeBuild.power?.graph.toString());
