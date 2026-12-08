(g => {
  const W = g.world, R = g.state.rules;
  const lim = { x: R.limitX, y: R.limitY, w: R.limitWidth, h: R.limitHeight, on: R.limitMapArea };
  const vents = [];
  const x0 = Math.max(0, lim.x - 24), x1 = Math.min(W.width() - 1, lim.x + lim.w + 24);
  const y0 = Math.max(0, lim.y - 24), y1 = Math.min(W.height() - 1, lim.y + lim.h + 24);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const t = W.tile(x, y);
    if (!t) continue;
    const fn = t.floor && t.floor.name ? t.floor.name : '';
    const bn = t.block && t.block.name ? t.block.name : '';
    if (fn.indexOf('vent') >= 0 || bn.indexOf('vent') >= 0) {
      const dEdge = Math.min(x - lim.x, y - lim.y, lim.x + lim.w - 1 - x, lim.y + lim.h - 1 - y);
      if (vents.length < 60) vents.push([x, y, dEdge, fn || bn]);
    }
  }
  vents.sort((a, b) => a[2] - b[2]);
  const cam = g.renderer.camera.position;
  const scr = (tx, ty) => { const p = g.renderer.worldToScreen(tx * 8 + 4, ty * 8 + 4); return [Math.round(p.x), Math.round(p.y)]; };
  const core = W.build(276, 107);
  let sector = null; try { sector = g.state.hasSector() ? g.state.getSector().name() : (g.state.sector ? String(g.state.sector) : null); } catch (e) { sector = 'ERR'; }
  return JSON.stringify({
    isGame: g.state.isGame, sector, lim, worldSize: [W.width(), W.height()],
    cam: [Math.round(cam.x), Math.round(cam.y)], scale: +g.renderer.getScale().toFixed(3),
    core: core ? core.block.name : 'MISSING',
    ventsNear: vents.slice(0, 10), ventCount: vents.length,
    scr_beamA: scr(294, 119), scr_beamB: scr(299, 119), scr_beamC: scr(289, 119),
    scr_turbine: scr(289, 116), scr_bore: scr(294, 114), scr_marker: scr(290, 110),
    scr_ventBest: vents.length ? scr(vents[0][0] + 1, vents[0][1] + 1) : null
  });
})(window.__game)
