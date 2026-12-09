(g => {
  const s = g.state;
  s.stats.enemyUnitsDestroyed = Math.max(s.stats.enemyUnitsDestroyed, 2);
  return 'FF3-OK destroyed=' + s.stats.enemyUnitsDestroyed + ' (obj13 done next tick; obj14 finish Timer ~7s -> allowWaves -> P2)';
})(window.__game)
