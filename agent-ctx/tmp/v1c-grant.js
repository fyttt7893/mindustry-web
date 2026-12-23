(g => {
  const R = g.research;
  const core = g.world.build(276, 107);
  if (!core) return 'NO-CORE';
  const log = [];
  for (const n of ['beam-node', 'beam-tower', 'plasma-bore', 'turbine-condenser', 'duct']) {
    const c = R.resolveContent(n);
    if (!c) { log.push(n + ':NF'); continue; }
    R.unlockContent(c, { quiet: true });
    log.push(n + ':' + (R.contentUnlockedNow(c) ? 'OK' : 'FAIL'));
  }
  const items = { beryllium: 600, oxide: 100, silicon: 100, graphite: 100, tungsten: 100 };
  for (const k in items) {
    const it = g.content.getByName(0, k);
    if (it) core.items.add(it, items[k]); else log.push(k + ':ITEM-NF');
  }
  return 'GRANT | ' + log.join(' ');
})(window.__game)
