(g => {
  let best = null;
  for (let x = 116; x <= 138; x++) {
    for (let y = 40; y <= 56; y++) {
      const t = g.world.tile(x, y);
      if (t && t.overlay && t.overlay.name === 'ore-copper') {
        const d = (x - 103.2) * (x - 103.2) + (y - 45.9) * (y - 45.9);
        if (best === null || d < best.d) best = { d: d, x: x, y: y };
      }
    }
  }
  if (best === null) return 'NO-ORE-FOUND';
  const ore = g.world.tile(best.x, best.y);
  const scr = g.renderer.worldToScreen(ore.worldx(), ore.worldy());
  const ax = Math.max(best.x - 3, 91), ay = best.y;
  const appr = g.world.tile(ax, ay);
  const scr2 = g.renderer.worldToScreen(appr.worldx(), appr.worldy());
  const m = g.renderer.worldToScreen(1096, 424);
  return JSON.stringify({
    ore: [best.x, best.y],
    oreScreen: [Math.round(scr.x), Math.round(scr.y)],
    appr: [ax, ay],
    apprScreen: [Math.round(scr2.x), Math.round(scr2.y)],
    markerScreen: [Math.round(m.x), Math.round(m.y)]
  });
})(window.__game)
