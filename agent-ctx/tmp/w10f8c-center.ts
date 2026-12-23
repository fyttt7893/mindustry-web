(async () => {
  (globalThis as Record<string, unknown>).ImageData = class FakeImageData {};
  await import('../../src/game/mindustry/graphics/renderer');
  const { Building } = await import('../../src/game/mindustry/world/building');
  const { world } = await import('../../src/game/mindustry/world/world');
  const { Team } = await import('../../src/game/mindustry/core/teams');
  const items = await import('../../src/game/mindustry/content/items');
  const statuses = await import('../../src/game/mindustry/content/statuses');
  const liquids = await import('../../src/game/mindustry/content/liquids');
  const bulletsC = await import('../../src/game/mindustry/entities/bullets');
  const unitsC = await import('../../src/game/mindustry/content/units');
  const { Blocks } = await import('../../src/game/mindustry/content/blocks');
  items.Items.load(); statuses.StatusEffects.load(); liquids.Liquids.load();
  bulletsC.Bullets.load(); unitsC.UnitTypes.load(); Blocks.load();
  const fp: any = Blocks.forceProjector;
  console.log('fp size', fp.size, 'offset', fp.offset);
  world.loadGenerator(20, 20, (tiles) => {
    tiles.fill();
    tiles.get(10, 10)!.setBlock(fp as never, Team.sharded, 0, () => fp.buildType() as never);
  });
  const b = world.build(10, 10)!;
  const t = world.tile(10, 10)!;
  console.log('tile(10,10) worldx', t.worldx(), 'drawx', t.drawx(), 'block offset', t.block.offset);
  console.log('build.x', b.x, 'build.y', b.y, 'tileX', b.tileX, 'tileY', b.tileY);
  // footprint: which tiles link to the build?
  let fp2 = '';
  for (let y = 8; y <= 12; y++) { let row = ''; for (let x = 8; x <= 12; x++) row += world.build(x, y) === b ? 'X' : '.'; fp2 += row + '\n'; }
  console.log(fp2);
})();
