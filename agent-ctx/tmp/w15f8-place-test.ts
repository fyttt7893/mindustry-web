// W15-F8 static verification: canPlaceOn gates (ThermalGenerator, CoreBlock,
// UnitAssembler family, UnitCargoLoader) against a synthetic world.
// Run: cd /home/z/my-project && bun agent-ctx/tmp/w15f8-place-test.ts
import '@/game/boot/launcher'; // module-graph eval order (fixes cycles)
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import { world } from '@/game/mindustry/world/world';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import type { Block } from '@/game/mindustry/world/block';

// launcher.ts contentcreate order (L250-259)
Items.load();
StatusEffects.load();
Liquids.load();
Bullets.load();
UnitTypes.load();
Blocks.load();
applyBlockBehaviors();

const team = Team.sharded;
let pass = 0, fail = 0;
function check(name: string, cond: boolean): void {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}`); }
}
function place(block: Block, x: number, y: number, rotation = 0): boolean {
  const tile = world.tile(x, y);
  if (tile === null) return false;
  return block.canPlaceOn(tile, team, rotation);
}
function fill(x0: number, y0: number, w: number, h: number, floor: Block): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      world.tiles.getn(x, y).setFloor(floor);
    }
  }
}

// --- ThermalGenerator (turbine condenser) ----------------------------------
console.log('ThermalGenerator.canPlaceOn');
world.loadGenerator(24, 24, (tiles) => {
  tiles.fill();
  for (const t of tiles) t.setFloor(Blocks.stone);
  // 3x3 steam vents at (5,5)-(7,7)
  fill(5, 5, 3, 3, Blocks.stoneVent);
  // 3x3 hotrock at (12,12)
  fill(12, 12, 3, 3, Blocks.hotrock);
});
check('turbine-condenser on 3x3 vents = valid', place(Blocks.turbineCondenser, 6, 6));
check('turbine-condenser on plain stone = invalid', !place(Blocks.turbineCondenser, 15, 5));
// 8 of 9 tiles vent (sum 8 < 8.9999)
world.tiles.getn(7, 7).setFloor(Blocks.stone);
check('turbine-condenser with 8 vent tiles = invalid', !place(Blocks.turbineCondenser, 6, 6));
world.tiles.getn(7, 7).setFloor(Blocks.stoneVent);
check('thermal-generator (2x2) on hotrock = valid', place(Blocks.thermalGenerator, 13, 13));
check('thermal-generator on stone = invalid', !place(Blocks.thermalGenerator, 18, 18));

// --- CoreBlock --------------------------------------------------------------
console.log('CoreBlock.canPlaceOn / canReplace');
world.loadGenerator(24, 24, (tiles) => {
  tiles.fill();
  for (const t of tiles) t.setFloor(Blocks.sand);
  fill(2, 2, 5, 5, Blocks.coreZone); // core-zone floor
});
state.rules.editor = false;
state.rules.infiniteResources = true;
check('core on plain sand (no core) = invalid', !place(Blocks.coreShard, 15, 15));
check('core on core-zone floor = valid (no items needed)', place(Blocks.coreShard, 4, 4));
check('core-bastion (requiresCoreZone) on core-zone = valid', place(Blocks.coreBastion, 4, 4));
check('core-bastion on sand = invalid', !place(Blocks.coreBastion, 15, 15));

// seed a team core (shard) at 15,15, then upgrade it
const coreTile = world.tiles.getn(15, 15);
coreTile.setBlock(Blocks.coreShard, team, 0);
check('team has a core registered', team.core() !== null);
check('core-foundation upgrading core-shard = valid', place(Blocks.coreFoundation, 15, 15));
check('core-shard re-placing on same-size core = invalid', !place(Blocks.coreShard, 15, 15));
check('core-bastion upgrading on sand (requiresCoreZone) = invalid', !place(Blocks.coreBastion, 15, 15));
check('canReplace: foundation replaces shard', Blocks.coreFoundation.canReplace(Blocks.coreShard));
check('canReplace: shard does NOT replace foundation', !Blocks.coreShard.canReplace(Blocks.coreFoundation));
state.rules.editor = true;
check('core in editor anywhere = valid', place(Blocks.coreShard, 20, 20));
state.rules.editor = false;

// --- UnitAssembler family ---------------------------------------------------
console.log('UnitAssembler.canPlaceOn / Module');
world.loadGenerator(64, 64, (tiles) => {
  tiles.fill();
  for (const t of tiles) t.setFloor(Blocks.basalt);
});
world.tiles.getn(10, 10).setBlock(Blocks.tankAssembler, team, 0);
check('assembler placed, team building registered', team.data().buildings.length > 0);
check('second assembler far away = valid', place(Blocks.shipAssembler, 40, 40));
// overlapping area: same spot region (areaSize 13 → 104px box centered 12 tiles away)
check('second assembler overlapping first = invalid', !place(Blocks.shipAssembler, 12, 10));
// module: must sit at the assembler area edge on the correct side
// assembler at (10,10) rot 0 → spawn +len = 8*(13+5)/2=72px → x=10*8+4+72=156 → tile ~19,10
const modOk = place(Blocks.basicAssemblerModule, 19, 10, 0);
check('module at assembler area edge (19,10) rot0 = valid', modOk);
check('module floating far away = invalid', !place(Blocks.basicAssemblerModule, 40, 40, 0));

// --- UnitCargoLoader --------------------------------------------------------
console.log('UnitCargoLoader.canPlaceOn');
check('cargo loader under unit cap = valid', place(Blocks.unitCargoLoader, 30, 30));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
