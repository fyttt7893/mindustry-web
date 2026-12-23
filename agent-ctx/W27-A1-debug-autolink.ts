/**
 * W27-A1 debug: why does the power node autolink fail headlessly?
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
import { PowerNodeBuild } from '@/game/mindustry/world/blocks/powerblocks';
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

const place = (block: typeof Blocks.laserDrill, x: number, y: number): void => {
  constructFinish(new BuildPlan(x, y, 0, block), Team.sharded);
};

place(Blocks.laserDrill, 10, 10);
place(Blocks.powerSource ?? ({} as never), 22, 10);
place(Blocks.powerNode, 15, 10);

const node = world.build(15, 10)!;
const drill = world.build(10, 10)!;
console.log('node is PowerNodeBuild:', node instanceof PowerNodeBuild);
console.log('node block:', node.block?.name, 'hasPower', node.block?.hasPower);
console.log('drill block:', drill.block?.name, 'hasPower', drill.block?.hasPower, 'power', drill.power != null);
console.log('node team:', node.team?.name, 'drill team:', drill.team?.name);
console.log('node x,y:', node.x, node.y, 'drill x,y:', drill.x, drill.y);
console.log('drill in world.builds():', world.builds().includes(drill));
console.log('node in world.builds():', world.builds().includes(node));
console.log('drill connectedPower:', drill.block?.connectedPower, 'consumesPower:', drill.block?.consumesPower);
console.log('laserRange stats:', JSON.stringify((node as unknown as { laserRange: number }).laserRange));

// manually run the potential-links scan and report why candidates fail
const nodeB = node as PowerNodeBuild;
let candidates = 0;
nodeB.getPotentialLinks((other) => {
  console.log('WOULD LINK:', other.block?.name, other.tileX, other.tileY);
});
console.log('scan done; links now:', node.power?.links.length);
console.log('drill power links:', JSON.stringify(drill.power?.links));
console.log('drill graph:', String(drill.power?.graph));
console.log('node graph:', String(node.power?.graph));
console.log('same graph:', drill.power?.graph === node.power?.graph);
