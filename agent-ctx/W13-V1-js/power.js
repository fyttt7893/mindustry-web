(g => {
  // Inspect power-relevant buildings near the core: links, satisfaction, enabled.
  const out = [];
  const seen = new Set();
  for (let x = 250; x <= 330; x++) {
    for (let y = 80; y <= 180; y++) {
      const b = g.world.build(x, y);
      if (!b || !b.block || b.block.name === 'air') continue;
      const key = b.block.name + ':' + Math.round(b.x / 8) + ',' + Math.round(b.y / 8);
      if (seen.has(key)) continue; seen.add(key);
      const e = { n: b.block.name, tx: Math.round(b.x / 8), ty: Math.round(b.y / 8), team: b.team && b.team.id != null ? b.team.id : '?', rot: b.rotation };
      try {
        if (b.power && b.power.graph) {
          e.sat = +b.power.graph.getSatisfaction().toFixed(3);
          e.bal = +b.power.graph.getPowerBalance().toFixed(3);
          e.links = b.power.links ? b.power.links.length : 0;
          e.status = b.power.status != null ? +b.power.status.toFixed(3) : null;
        }
      } catch (err) { e.perr = err.message; }
      try {
        if (b.items && b.items.total > 0) {
          const its = [];
          b.items.each(function (it, n) { if (its.length < 4) its.push(it.name + ':' + n); });
          e.items = its;
        }
      } catch (err) { }
      if (b.block.name === 'plasma-bore') {
        try { e.warmup = +(b.warmupv != null ? b.warmupv : -1); e.lastDrillSpeed = +b.lastDrillSpeed.toFixed(3); e.facingAmt = b.facingAmount; } catch (err) { }
      }
      out.push(e);
    }
  }
  return JSON.stringify(out);
})(window.__game)
