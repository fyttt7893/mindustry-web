/**
 * W13-A1 E2E harness: cross-sector research pool — ACTIVE-sector path +
 * bank/restore-on-reentry + loss handling. Companion to W13-A1-pool-test.ts
 * (menu path). Java: ResearchDialog.java L212-299, Sector.java L135-151/L207-247,
 * SectorInfo.java L186-219, Control.java L427-560, Logic.java L267-289.
 *
 * Phases:
 *  A. first entry into GZ (sector serpulo-170): no bank → loadout path runs
 *     (PlayEvent marks the base BEFORE the loadout block — F7b hazard #1).
 *  B. leave to menu (logic.reset): ResetEvent banks the live core items.
 *  C. re-enter GZ: fresh map load, loadout SKIPPED, bank restored into the
 *     default team's shared core module (F7b hazard #2).
 *  D. in-game pool: live core + other sector banks; remove() drains OTHER
 *     banks proportionally first, the active sector's live core LAST.
 *  E. loss (gameOver): reset removes the bank (Java: base destroyed → fresh
 *     + loadout on next entry, hasBase() false).
 */
import { readFileSync } from 'node:fs';
import { Fi } from '../src/game/arc/files/fi';

class NodeFi extends Fi {
  constructor(private abs: string, path: string) {
    super(path, 'internal');
  }
  readBytes(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array(readFileSync(this.abs)));
  }
}

async function main(): Promise<void> {
  await import('../src/game/mindustry/core/content');
  await import('../src/game/mindustry/world/world');
  const { Items } = await import('../src/game/mindustry/content/items');
  const { StatusEffects } = await import('../src/game/mindustry/content/statuses');
  const { Liquids } = await import('../src/game/mindustry/content/liquids');
  const { UnitTypes } = await import('../src/game/mindustry/content/units');
  const { Blocks } = await import('../src/game/mindustry/content/blocks');
  const { Weathers } = await import('../src/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('../src/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('../src/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  const { Core } = await import('../src/game/core');
  const { TextureAtlas, parseAatls } = await import('../src/game/arc/graphics/region');
  const { Texture } = await import('../src/game/arc/graphics/texture');
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  const pageTex = parsed.pages.map((p) => {
    const t = new Texture();
    t.width = p.width;
    t.height = p.height;
    return t;
  });
  const atlas = new TextureAtlas();
  for (const p of pageTex) atlas.textures.push(p);
  for (const region of parsed.regions) {
    const tagged = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = pageTex[tagged._page] ?? pageTex[0]!;
    region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region);
    atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;
  const { Draw } = await import('../src/game/arc/graphics/batch');
  const marker = atlas.opt('scale_marker');
  Draw.scl = marker !== null && marker.width > 0 ? 1 / marker.width : 0.25;

  const { world } = await import('../src/game/mindustry/world/world');
  const { state, State } = await import('../src/game/mindustry/core/state');
  const { SaveIO } = await import('../src/game/mindustry/io/saveio');
  const { MapIO } = await import('../src/game/mindustry/io/mapio');
  const { mapFilters } = await import('../src/game/mindustry/gen/generators');
  const { logic } = await import('../src/game/mindustry/game/logic');
  const research = await import('../src/game/mindustry/game/research');
  const { appSettings } = await import('../src/game/mindustry/core/vars');
  const { ContentType, content } = await import('../src/game/mindustry/core/content');
  type ItemT = import('../src/game/mindustry/type/types').Item;
  const copper = content.getByName<ItemT>(ContentType.item, 'copper')!;

  // tech tree + campaign listeners (PlayEvent base marking / ResetEvent bank)
  research.initTechTree();

  const settings = appSettings();
  for (const k of settings.keys()) {
    if (k.startsWith('sector-')) settings.remove(k);
  }

  let failures = 0;
  const check = (name: string, cond: boolean, detail = ''): void => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
    if (!cond) failures++;
  };
  const coreItems = (): { get(i: ItemT): number; add(i: ItemT, n: number): number } | null => {
    const core = state.rules.defaultTeam.core() as unknown as { items: { get(i: ItemT): number; add(i: ItemT, n: number): number } | null } | null;
    return core !== null ? core.items : null;
  };

  const loadGz = async (): Promise<void> => {
    logic.reset(); // clear entities/world/state (menu — bank is a no-op)
    state.rules.sector = 'serpulo-170'; // launch stash (dialogs-campaign L1315)
    const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
    const info = await MapIO.createMap(fi, false);
    const filters = mapFilters(info.tags);
    const useContext = filters.length !== 0 ? world.filterContext(filters) : world.context;
    await SaveIO.load(fi, useContext);
    logic.play();
  };

  // --- A. first entry --------------------------------------------------------
  await loadGz();
  check('A1 in campaign game', state.isGame && state.isCampaign && state.rules.sector === 'serpulo-170');
  check('A2 no bank on first entry (loadout path runs)', !research.hasSectorItems('serpulo', 170));
  check('A3 base marked by PlayEvent BEFORE loadout block (F7b hazard #1)',
    research.hasSectorBase('serpulo', 170));
  check('A4 default team core live', coreItems() !== null);

  // seed core items (simulates mining)
  coreItems()!.add(copper, 1234);

  // --- B. leave to menu: ResetEvent banks ------------------------------------
  logic.reset();
  const bank = research.loadSectorItems('serpulo', 170);
  check('B1 bank written on run end', bank.copper === 1234, `got ${JSON.stringify(bank)}`);
  check('B2 bank key exists', research.hasSectorItems('serpulo', 170));

  // --- C. re-entry: loadout skipped + bank restored ---------------------------
  await loadGz();
  check('C1 re-entered campaign game', state.isGame && state.isCampaign);
  check('C2 bank restored into default team core (F7b hazard #2)',
    coreItems()!.get(copper) === 1234, `got ${coreItems()!.get(copper)}`);
  check('C3 state playing (logic.play ran)', state.st === State.playing);

  // --- D. in-game pool: other banks first, active sector LAST -----------------
  settings.putBool('sector-base-serpulo-98', true); // saltFlats
  research.saveSectorItems('serpulo', 98, { copper: 3000 });
  const pool = research.campaignItemPool(['serpulo']);
  check('D1 pool = live 1234 + bank 3000', pool !== null && pool.get(copper) === 4234,
    `got ${pool?.get(copper)}`);
  pool!.remove(copper, 1000); // %=1000/3000 → bank98 pays ceil(0.333*3000)=1000, live untouched
  check('D2 other bank pays first (3000→2000)', research.loadSectorItems('serpulo', 98).copper === 2000,
    `got ${research.loadSectorItems('serpulo', 98).copper}`);
  check('D3 active sector live core LAST/untouched (1234)', coreItems()!.get(copper) === 1234,
    `got ${coreItems()!.get(copper)}`);
  const pool2 = research.campaignItemPool(['serpulo']);
  check('D4 pool total after spend 3234', pool2 !== null && pool2.get(copper) === 3234,
    `got ${pool2?.get(copper)}`);
  pool2!.remove(copper, 2500); // %=2500/2000>1 → bank98 drained (counter 500) → live pays 500
  check('D5 other bank drained to 0', research.loadSectorItems('serpulo', 98).copper === 0,
    `got ${research.loadSectorItems('serpulo', 98).copper}`);
  check('D6 live core pays the remainder (1234→734)', coreItems()!.get(copper) === 734,
    `got ${coreItems()!.get(copper)}`);

  // --- E. loss: reset removes the bank ----------------------------------------
  state.gameOver = true; // campaign loss (cores dead — Logic.checkGameState)
  logic.reset();
  check('E1 bank removed after loss (Java: hasCore=false → fresh + loadout next entry)',
    !research.hasSectorItems('serpulo', 170));

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  if (failures > 0) process.exit(1);
}

void main();
