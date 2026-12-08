/**
 * W13-A1 verification harness: cross-sector research pool math (menu path —
 * active=null, the case research.ts campaignItemPool serves in the menu /
 * custom games). Java reference: ResearchDialog.java L212-299.
 *
 * Checks:
 *  A. pool sums banks of every hasBase sector on the root planets, with
 *     Math.max(amount,0) clamps; a based sector WITHOUT a bank contributes 0
 *     (Java: sector save with empty info.items).
 *  B. sectors on OTHER planets are not pooled (rootPlanets filter).
 *  C. remove(): proportional deduction — percentage = amount /
 *     max(total - curAmount, 1); other banks pay ceil(%·available) capped by
 *     available AND the remaining counter; banks persist; active sector LAST
 *     (no active here → counter may remain, Java super.add display-only).
 *  D. remove() larger than all other banks' stock: drains every bank to the
 *     counter (percentage > 1 → ceil ≥ available → capped at available).
 *  E. bank helpers round-trip (bankCurrentSectorItems needs a live game —
 *     skipped headless; saveSectorItems/loadSectorItems/hasSectorItems
 *     covered via A-D persistence reads).
 *  F. campaignItemPool() no-arg fallback planets = ['serpulo'] in menu.
 */
import '../src/game/mindustry/core/content';
import { state } from '../src/game/mindustry/core/state';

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

  const { appSettings } = await import('../src/game/mindustry/core/vars');
  const research = await import('../src/game/mindustry/game/research');
  const { ContentType, content } = await import('../src/game/mindustry/core/content');
  const { Item } = await import('../src/game/mindustry/type/types');
  void Item;

  const settings = appSettings();
  const copper = content.getByName<import('../src/game/mindustry/type/types').Item>(ContentType.item, 'copper')!;
  const lead = content.getByName<import('../src/game/mindustry/type/types').Item>(ContentType.item, 'lead')!;
  if (copper == null || lead == null) throw new Error('copper/lead not registered');

  // scrub any persisted state from prior runs (memory store in bun anyway)
  for (const k of settings.keys()) {
    if (k.startsWith('sector-')) settings.remove(k);
  }

  // --- setup: 2 based+banked serpulo sectors, 1 based sector w/o bank,
  // 1 banked erekir sector (must NOT pool for serpulo roots) ---
  settings.putBool('sector-base-serpulo-170', true); // groundZero tile id
  settings.putBool('sector-base-serpulo-98', true); // saltFlats tile id
  settings.putBool('sector-base-serpulo-219', true); // crateredBattleground, based, never banked
  settings.putBool('sector-base-erekir-10', true); // onset tile id
  research.saveSectorItems('serpulo', 170, { copper: 5000 });
  research.saveSectorItems('serpulo', 98, { copper: 3000, lead: 100 });
  research.saveSectorItems('erekir', 10, { copper: 9999 });

  const serpuloPresets = (content.byType(ContentType.sector) as unknown as { name: string; planet: { name: string } | null; sector: number }[])
    .filter((p) => p.planet !== null && p.planet.name === 'serpulo');
  console.log(`[setup] serpulo presets: ${serpuloPresets.map((p) => `${p.name}#${p.sector}`).join(', ')}`);

  let failures = 0;
  const check = (name: string, cond: boolean, detail = ''): void => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
    if (!cond) failures++;
  };

  // --- A: pool totals (serpulo roots) ---
  const pool = research.campaignItemPool(['serpulo']);
  check('A1 pool non-null', pool !== null);
  if (pool === null) throw new Error('pool null');
  check('A2 copper total = 8000 (5000+3000; erekir excluded, no-bank sector contributes 0)',
    pool.get(copper) === 8000, `got ${pool.get(copper)}`);
  check('A3 lead total = 100', pool.get(lead) === 100, `got ${pool.get(lead)}`);

  // --- B: erekir roots pool excludes serpulo ---
  const erePool = research.campaignItemPool(['erekir']);
  check('B1 erekir pool copper = 9999', erePool !== null && erePool.get(copper) === 9999,
    `got ${erePool?.get(copper)}`);

  // --- C: proportional deduction (Java L254-267) ---
  // percentage = 100 / max(8000 - 0, 1) = 0.0125
  // bank serpulo-0: toRemove = min(100, ceil(0.0125*5000)=63) = 63 → 4937
  // bank serpulo-2: toRemove = min(37, ceil(0.0125*3000)=38) = 37 → 2963
  pool.remove(copper, 100);
  const b0 = research.loadSectorItems('serpulo', 170);
  const b2 = research.loadSectorItems('serpulo', 98);
  check('C1 serpulo-170 copper 5000→4937 (ceil(0.0125·5000)=63)', b0.copper === 4937, `got ${b0.copper}`);
  check('C2 serpulo-98 copper 3000→2963 (counter-capped 37)', b2.copper === 2963, `got ${b2.copper}`);
  check('C3 lead untouched', b2.lead === 100, `got ${b2.lead}`);
  const pool2 = research.campaignItemPool(['serpulo']);
  check('C4 pool total after spend = 7900', pool2 !== null && pool2.get(copper) === 7900,
    `got ${pool2?.get(copper)}`);

  // --- D: remove > total stock of others (percentage > 1 path) ---
  // fresh pool: copper 7900. remove 10000: %=10000/7900>1 → each bank pays
  // min(counter, available): serpulo-0 4937 (counter 5063), serpulo-2 2963
  // (counter 2100 remains, no active sector to absorb it)
  pool2!.remove(copper, 10000);
  const d0 = research.loadSectorItems('serpulo', 170);
  const d2 = research.loadSectorItems('serpulo', 98);
  check('D1 serpulo-170 drained to 0', d0.copper === 0, `got ${d0.copper}`);
  check('D2 serpulo-98 drained to 0', d2.copper === 0, `got ${d2.copper}`);
  check('D3 erekir bank untouched (different roots)', research.loadSectorItems('erekir', 10).copper === 9999);

  // --- F: no-arg fallback = serpulo in menu ---
  const fallback = research.campaignItemPool();
  check('F1 menu fallback pools serpulo only', fallback !== null && fallback.get(lead) === 100,
    `lead=${fallback?.get(lead)}`);
  // menu state sanity: not in game
  check('F2 state not in game (menu)', !state.isGame);

  // --- negative-clamp guard (Java Math.max(amount, 0)) ---
  research.saveSectorItems('serpulo', 170, { copper: -50, lead: 10 });
  settings.putBool('sector-base-serpulo-170', true); // groundZero tile id
  const neg = research.campaignItemPool(['serpulo']);
  check('G1 negative bank entries clamp to 0', neg !== null && neg.get(copper) === 0 && neg.get(lead) === 110,
    `copper=${neg?.get(copper)} lead=${neg?.get(lead)}`);

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  if (failures > 0) process.exit(1);
}

void main();
