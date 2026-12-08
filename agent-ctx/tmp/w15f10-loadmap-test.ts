// W15-F10 harness: run the REAL MapIO.loadMap + SaveIO.load on a built-in .msav
// headlessly (bun, no DOM/GL) — reproduces the Custom Game → Play load stage.
// If this throws, that is the "cannot enter custom game maps" stall.
(globalThis as Record<string, unknown>).ImageData = class FakeImageData {};

async function main() {
  const { readFileSync } = await import('node:fs');
  const { world } = await import('../../src/game/mindustry/world/world');
  const { state } = await import('../../src/game/mindustry/core/state');
  const { MapIO } = await import('../../src/game/mindustry/io/mapio');
  const mapsMod = await import('../../src/game/mindustry/maps/maps');
  const { Fi } = await import('../../src/game/arc/files/fi');

  // Boot the content registries far enough for block-id mapping (launcher.ts
  // contentcreate order, L250-262 — pure data, no GL).
  const { Items } = await import('../../src/game/mindustry/content/items');
  const { StatusEffects } = await import('../../src/game/mindustry/content/statuses');
  const { Liquids } = await import('../../src/game/mindustry/content/liquids');
  const { UnitTypes } = await import('../../src/game/mindustry/content/units');
  const { Blocks } = await import('../../src/game/mindustry/content/blocks');
  const { Weathers } = await import('../../src/game/mindustry/content/weathers');
  const { Planets } = await import('../../src/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load();
  void UnitTypes; Blocks.load(); void Weathers; void Planets;
  const { applyBlockBehaviors } = await import('../../src/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();
  const { content, ContentType } = await import('../../src/game/mindustry/core/content');
  const blocks = content.byType(ContentType.block);
  console.log('air block:', content.getByName(ContentType.block, 'air') !== null, 'blocks:', blocks.length);

  // 1) createMap meta read (the same reader the map list uses)
  const path = '/home/z/my-project/public/assets/maps/default/fork.msav';
  const buf = readFileSync(path);
  const fi = new Fi('maps/default/fork.msav', 'internal');
  // Fi.readBytes on 'internal' fetches; stub it with the file bytes
  (fi as unknown as { readBytes: () => Promise<Uint8Array> }).readBytes = () =>
    Promise.resolve(new Uint8Array(buf));

  const info = await MapIO.createMap(fi, false);
  console.log('createMap OK:', info.name, info.width + 'x' + info.height, 'tags:', [...info.tags.keys()].length);

  // 2) applyRules on a GameMap built from that info (Gamemode.survival = 0)
  const map = (mapsMod as unknown as { GameMap: { fromInfo(i: unknown): unknown } }).GameMap.fromInfo(info) as {
    name(): string; applyRules(mode: number): unknown; spawns: number; teams: Map<string, unknown>;
  };
  console.log('GameMap:', String(map), 'name:', map.name());
  const rules = map.applyRules(0) as object;
  console.log('applyRules OK:', JSON.stringify(Object.keys(rules)).slice(0, 120));

  // 3) the FULL load stage: MapIO.loadMap(fi, world.context)
  state.reset();
  const t0 = Date.now();
  await MapIO.loadMap(fi, world.context);
  console.log('MapIO.loadMap OK in', Date.now() - t0, 'ms; tiles:', world.width(), 'x', world.height());

  // 4) logic.beginRun tail bits that need no GL: state.rules assignment
  console.log('state.rules.tags after load:', state.rules.name ?? '(none)');
  console.log('HARNESS PASS');
}

main().catch((e) => {
  console.error('HARNESS FAIL:', e);
  process.exit(1);
});
