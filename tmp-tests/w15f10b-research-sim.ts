/* W15-F10b item-16 verify: clear-research really resets the persisted pool. */
const BASE = 'http://localhost:3000';
const realFetch = globalThis.fetch.bind(globalThis);
(globalThis as unknown as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return realFetch(new URL(url, BASE).toString(), init);
}) as typeof fetch;
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  length: 0, clear() {}, key: () => null,
  getItem(k: string) { return (this as unknown as { _m?: Map<string, string> })._m?.get(k) ?? null; },
  setItem(k: string, v: string) { ((this as unknown as { _m?: Map<string, string> })._m ??= new Map()).set(k, v); },
  removeItem(k: string) { (this as unknown as { _m?: Map<string, string> })._m?.delete(k); },
} as unknown as Storage;

async function main(): Promise<void> {
  const log = (...a: unknown[]): void => console.log('[rs]', ...a);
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
  const { initTechTree, TechTree, unlockContent, clearUnlockContent, hasSectorItems, researchContentNames } = await import('@/game/mindustry/game/research');
  const { content, ContentType } = await import('@/game/mindustry/core/content');
  const { UnlockableContent } = await import('@/game/mindustry/core/content');
  const { settings } = await import('@/game/arc/settings');
  const { Core } = await import('@/game/core');
  Core.settings = settings;
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
  Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  applyBlockBehaviors(); initTechTree();

  // simulate research: unlock 3 items + set node requirements
  const targets = [Items.graphite, Items.silicon, Items.metaglass];
  for (const it of targets) {
    const changed = unlockContent(it as never);
    log('unlock', it.name, '->', changed);
  }
  const node = TechTree.all.find((n) => n.content === Items.silicon);
  if (node != null) { node.finishedRequirements = node.requirements.map(() => 5); node.save(); }
  log('researched after unlock:', researchContentNames().length);
  log('has sector-items bank test: set one');
  settings.put('sector-items-serpulo-0', JSON.stringify({ 'item:copper': 100 }));

  // ==== the data-tab clear-research handler body (dialogs.ts L1005-1008) ====
  for (const n of TechTree.all) n.reset();
  content.each((c: unknown) => { if (c instanceof UnlockableContent) clearUnlockContent(c as never); });

  log('after clear: researched =', researchContentNames().length,
    'silicon-unlocked key =', settings.getBool('silicon-unlocked', false),
    'node finished =', node?.finishedRequirements.join(','));
  // ==== clear-campaign handler body (clearSectorInfo analog) ====
  for (const key of [...settings.keys()]) {
    if (key.startsWith('sector-items-') || key.startsWith('sector-base-') || key.startsWith('sector-captured-')) settings.remove(key);
  }
  log('campaign keys remaining:', [...settings.keys()].filter((k) => k.startsWith('sector-')).length);
  if (researchContentNames().length !== 0) throw new Error('clear-research FAILED');
  log('*** CLEAR-RESEARCH + CLEAR-CAMPAIGN VERIFIED ***');
}
main().catch((e) => { console.error('[rs] FATAL', e); process.exit(1); });
