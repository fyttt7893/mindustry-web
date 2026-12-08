(g => {
  const s = g.state, r = s.rules, cam = g.renderer.camera;
  const core = g.world.build(276, 107);
  const pu = g.control.input.playerUnit();
  const be = g.content.getByName(0, 'beryllium');
  return JSON.stringify({
    isGame: s.isGame, paused: s.isPaused, wave: s.wave, enemies: s.enemies,
    wavetime: Math.round(s.wavetime), waveTimer: r.waveTimer, attackMode: r.attackMode,
    sector: r.sector, planet: r.planet, map: s.map ? (s.map.name + ' ' + s.map.width + 'x' + s.map.height) : null,
    env: r.env, attributes: r.attributes ? { heat: r.attributes.heat } : null,
    lim: [r.limitMapArea ? 1 : 0, r.limitX, r.limitY, r.limitWidth, r.limitHeight],
    cam: [Math.round(cam.position.x), Math.round(cam.position.y)],
    scale: +g.renderer.getScale().toFixed(3), cscale: +g.renderer.camerascale.toFixed(3),
    locked: g.control.input.locked(),
    player: pu == null ? null : [Math.round(pu.x), Math.round(pu.y), pu.type ? pu.type.name : '?', pu.dead ? 'DEAD' : 'alive',
      pu.canBuild ? 'canBuild' : 'noBuild', pu.type ? pu.type.buildSpeed : -1, pu.type ? pu.type.mineTier : -1,
      pu.type ? pu.type.mineWalls : null],
    placing: g.control.input.isPlacing ? g.control.input.isPlacing() : null,
    selBlock: g.control.input.block ? g.control.input.block.name : null,
    rotation: g.control.input.rotation,
    plans: g.control.input.plans ? g.control.input.plans.length : null,
    coreItems: core && core.items ? ['bery:' + core.items.get(be)] : null,
    corePos: core ? [Math.round(core.x), Math.round(core.y), core.block.size] : null,
    objCount: r.objectives ? r.objectives.length : null
  });
})(window.__game)
