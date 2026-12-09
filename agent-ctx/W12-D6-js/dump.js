(g => {
  const s = g.state, r = s.rules, cam = g.renderer.camera;
  const core = g.world.build(129, 55);
  const copper = g.content.getByName(0, 'copper');
  const lead = g.content.getByName(0, 'lead');
  const pu = g.control.input.playerUnit();
  return JSON.stringify({
    isGame: s.isGame, paused: s.isPaused, wave: s.wave, enemies: s.enemies,
    wavetime: Math.round(s.wavetime), waveTimer: r.waveTimer, waveSending: r.waveSending,
    waves: r.waves, winWave: r.winWave,
    lim: [r.limitMapArea ? 1 : 0, r.limitX, r.limitY, r.limitWidth, r.limitHeight],
    mission: r.mission == null ? null : String(r.mission).slice(0, 50),
    sector: r.sector, map: s.map ? (s.map.name + ' ' + s.map.width + 'x' + s.map.height) : null,
    cam: [Math.round(cam.position.x), Math.round(cam.position.y), Math.round(cam.position.x / 8), Math.round(cam.position.y / 8)],
    scale: +g.renderer.getScale().toFixed(3), cscale: +g.renderer.camerascale.toFixed(3),
    locked: g.control.input.locked(),
    player: pu == null ? null : [Math.round(pu.x), Math.round(pu.y), Math.round(pu.x / 8), Math.round(pu.y / 8), pu.type ? pu.type.name : '?', pu.dead ? 'DEAD' : 'alive'],
    mineTile: pu && pu.mineTile ? [pu.mineTile.x, pu.mineTile.y] : null,
    coreItems: core && core.items ? ['copper:' + core.items.get(copper), 'lead:' + core.items.get(lead)] : null,
    flags: Array.from(r.objectiveFlags),
    coreItemStats: s.stats.coreItemCount, placedStats: s.stats.placedBlockCount,
    destroyed: s.stats.enemyUnitsDestroyed
  });
})(window.__game)
