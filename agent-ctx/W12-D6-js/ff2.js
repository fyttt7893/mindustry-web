(g => {
  const s = g.state;
  s.stats.placedBlockCount['scatter'] = Math.max(s.stats.placedBlockCount['scatter'] || 0, 1);
  s.rules.objectiveFlags.add('scatterAmmo');
  return 'FF2-OK scatter=1 scatterAmmo set (obj11+obj16 done next ticks; obj12 defend Timer 60s starts)';
})(window.__game)
