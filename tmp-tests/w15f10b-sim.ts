/* W15-F10b headless custom-game entry sim (throwaway).
 * Reproduces: Play -> Custom Game -> (map card) -> Play -> control.playMap
 * without UI: startGame(map, {rules: map.applyRules(mode)}).
 * Verdict metric: does state reach State.playing, and where does it throw?
 */
const BASE = 'http://localhost:3000';
const realFetch = globalThis.fetch.bind(globalThis);
(globalThis as unknown as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return realFetch(new URL(url, BASE).toString(), init);
}) as typeof fetch;

// localStorage shim (arc Settings)
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  length: 0, clear() {}, key: () => null,
  getItem(k: string) { return (this as unknown as { _m?: Map<string, string> })._m?.get(k) ?? null; },
  setItem(k: string, v: string) { ((this as unknown as { _m?: Map<string, string> })._m ??= new Map()).set(k, v); },
  removeItem(k: string) { (this as unknown as { _m?: Map<string, string> })._m?.delete(k); },
} as unknown as Storage;

async function main(): Promise<void> {
  const log = (...a: unknown[]): void => console.log('[sim]', ...a);

  // content init (launcher.ts order)
  // launcher.ts import order (L36-46) — breaks the building/effects cycle
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('@/game/mindustry/content/planets');
  const { initTechTree } = await import('@/game/mindustry/game/research');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
  Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  applyBlockBehaviors();
  initTechTree();
  log('content ok');

  const { maps } = await import('@/game/mindustry/maps/maps');
  await maps.loadDefaultMaps();
  log('maps loaded:', maps.all.length);

  const { state, State, Gamemode } = await import('@/game/mindustry/core/state');
  log('state before: isMenu=', state.isMenu, 'isGame=', state.isGame);

  // pick the first DEFAULT_MAP_NAMES map (what the custom game dialog shows)
  const DEFAULTS = new Set(['maze','fortress','labyrinth','islands','tendrils','caldera','wasteland','shattered','fork','triad','mudFlats','moltenLake','archipelago','debrisField','domain','veins','glacier','passage']);
  const map = maps.all.find((m) => m.fi !== null && DEFAULTS.has(m.fi.nameWithoutExtension())) ?? maps.all[0];
  if (map == null) throw new Error('no maps at all');
  log('map:', map.name(), map.fi?.path(), 'w=', map.width, 'h=', map.height, 'spawns=', map.spawns, 'teams=', map.teams.size);

  // simulate the MapPlayDialog preview validation (fills spawns/teams)
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  try {
    const prev = await MapIO.generatePreviewData(map as never);
    log('preview ok spawns=', prev.spawns, 'teams=', [...prev.teams]);
  } catch (e) {
    log('PREVIEW FAILED:', e instanceof Error ? e.stack : e);
  }

  const { startGame } = await import('@/game/mindustry/core/game');
  const rules = map.applyRules(Gamemode.survival);
  log('rules: sector=', rules.sector, 'pvp=', rules.pvp, 'attack=', rules.attackMode, 'editor=', rules.editor);

  try {
    await startGame(map, { rules, mode: Gamemode.survival });
    log('startGame RESOLVED');
  } catch (e) {
    log('startGame THREW:', e instanceof Error ? e.stack : e);
  }
  log('state after: isMenu=', state.isMenu, 'isGame=', state.isGame, 'state=', State[state.getState?.() ?? State.menu], 'wave=', state.wave, 'sector=', state.rules.sector);
  log('world size:', (await import('@/game/mindustry/world/world')).world.width(), 'x', (await import('@/game/mindustry/world/world')).world.height());
}

main().catch((e) => { console.error('[sim] FATAL', e); process.exit(1); });
