(g => {
  const s = g.state;
  const log = [];
  const core = g.world.build(129, 55);
  const copper = g.content.getByName(0, 'copper');
  if (core && core.items && core.items.get(copper) < 15) {
    core.items.add(copper, 15 - core.items.get(copper));
    log.push('core-copper topped to 15');
  }
  const setPl = (n, v) => {
    s.stats.placedBlockCount[n] = Math.max(s.stats.placedBlockCount[n] || 0, v);
    log.push('placed.' + n + '=' + s.stats.placedBlockCount[n]);
  };
  const setCI = (n, v) => {
    s.stats.coreItemCount[n] = Math.max(s.stats.coreItemCount[n] || 0, v);
    log.push('coreItem.' + n + '=' + s.stats.coreItemCount[n]);
  };
  setPl('mechanical-drill', 1);   // obj1 BuildCount drill x1
  setCI('copper', 100);           // obj2 CoreItem copper 5 + obj3 CoreItem copper 100
  setCI('lead', 25);              // obj9 CoreItem lead 25  -> flag mineOver (P4 mapArea)
  setPl('duo', 2);                // obj6 BuildCount duo x2
  s.rules.objectiveFlags.add('duoAmmo');  // obj15 Flag duoAmmo
  setPl('copper-wall', 6);        // obj7 BuildCount copper-wall x6 -> flag spawnOver -> P4 CUTSCENE
  return 'FF-OK | ' + log.join(' | ');
})(window.__game)
