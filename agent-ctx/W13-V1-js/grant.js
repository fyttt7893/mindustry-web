(g => {
  // Unlock research (simulates researched content) + grant build items to the player core.
  const R = g.research;
  const core = g.world.build(276, 107);
  if (!core) return 'NO-CORE';
  const log = [];
  for (const n of ['turbine-condenser', 'plasma-bore', 'beam-node', 'beam-tower', 'breach', 'duct']) {
    const c = R.resolveContent(n);
    if (!c) { log.push(n + ':NOT-FOUND'); continue; }
    const changed = R.unlockContent(c);
    log.push(n + ':' + (changed ? 'unlocked' : 'already') + '/now=' + R.contentUnlockedNow(c) + '/place=' + (R.placementUnlocked ? R.placementUnlocked(c) : 'n/a'));
  }
  const items = { beryllium: 600, oxide: 100, silicon: 100, graphite: 100, tungsten: 100 };
  for (const k in items) {
    const it = g.content.getByName(0, k);
    if (it) { const before = core.items.get(it); core.items.add(it, items[k]); log.push(k + ':' + before + '->' + core.items.get(it)); }
    else log.push(k + ':ITEM-NOT-FOUND');
  }
  return 'GRANT-OK | ' + log.join(' | ');
})(window.__game)
