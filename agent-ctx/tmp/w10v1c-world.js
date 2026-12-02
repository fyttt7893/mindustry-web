(() => {
  const g = __game;
  const w = g.world;
  const r = g.renderer;
  const canvas = g.Core.app.canvas;
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  const cores = [];
  for (const b of w.builds()) if (b.block && b.block.name.includes('core')) {
    let copper = -1;
    try { copper = b.items.get(g.content.getByName(0, 'copper')); } catch (e) { copper = 'err'; }
    cores.push({ x: b.tile.x, y: b.tile.y, n: b.block.name, copper });
  }
  const core = cores[0] || { x: 145, y: 51 };
  const copper = [];
  for (let dy = -32; dy <= 32; dy++) {
    for (let dx = -32; dx <= 32; dx++) {
      const x = core.x + dx, y = core.y + dy;
      const t = w.tile(x, y);
      if (!t) continue;
      const drop = t.drop();
      if (drop && drop.name === 'copper') copper.push({ x, y, b: t.block ? t.block.name : '?' });
    }
  }
  const w2s = (tx, ty) => { const v = r.worldToScreen(tx * 8 + 4, ty * 8 + 4, cssW, cssH); return [Math.round(v.x), Math.round(v.y)]; };
  const unit = g.control.playerUnit();
  return JSON.stringify({
    state: g.state.getState(), paused: g.state.isPaused, gameOver: g.state.gameOver,
    waves: g.state.rules.waves, infinite: g.state.rules.infiniteResources,
    map: g.state.map.name, planet: g.state.rules.planet,
    cam: { x: Math.round(r.camera.position.x), y: Math.round(r.camera.position.y), w: Math.round(r.camera.width), h: Math.round(r.camera.height) },
    css: { cssW, cssH },
    cores,
    copperCount: copper.length,
    copperSample: copper.slice(0, 40),
    unit: unit ? { x: Math.round(unit.x), y: Math.round(unit.y), tx: Math.round(unit.x / 8), ty: Math.round(unit.y / 8) } : null,
    plans: g.control.input.plans.length,
    placing: g.control.isPlacing() ? (g.control.selectedBlock()?.name ?? null) : null,
    coreScreen: w2s(core.x, core.y),
  });
})()
