(() => {
  const g = __game;
  const res = { keys: Object.keys(g), world: null, cores: [], worldProc: [], ores: [], player: null, cam: null, coreItems: null };
  try {
    const w = g.world;
    res.world = { w: w.width(), h: w.height() };
    // scan tiles for cores / processors / ore near center
    const cx = Math.floor(w.width() / 2), cy = Math.floor(w.height() / 2);
    let found = 0;
    for (let y = 0; y < w.height(); y++) {
      for (let x = 0; x < w.width(); x++) {
        const t = w.tiles.get ? w.tiles.get(x, y) : null;
        if (!t) continue;
        const bn = t.block?.name || t.block?.localizedName || '';
        const on = t.overlay?.name || '';
        if (bn && /core|processor/i.test(bn)) {
          const b = t.build;
          (bn.toLowerCase().includes('world') || /processor/.test(bn) ? res.worldProc : res.cores).push({ x, y, block: bn, build: !!b, bname: b ? (b.block?.name || '') : '' });
          found++;
        }
        if (on && on.startsWith('ore-')) { res.ores.push({ x, y, o: on }); }
        if (found > 30) break;
      }
      if (found > 30) break;
    }
    res.oreCount = res.ores.length;
    res.ores = res.ores.slice(0, 12);
  } catch (e) { res.worldErr = String(e); }
  try {
    const c = g.renderer.camera;
    res.cam = { x: Math.round(c.position.x), y: Math.round(c.position.y), scale: Math.round(c.zoom * 100) / 100, sw: c.screenWidth, sh: c.screenHeight };
  } catch (e) { res.camErr = String(e); }
  try {
    const st = g.state;
    res.stateKeys = Object.keys(st).slice(0, 30);
    const pl = st.players?.[0] || st.player;
    if (pl) {
      const u = pl.unit ? (typeof pl.unit === 'function' ? pl.unit() : pl.unit) : null;
      res.player = u ? { x: Math.round(u.x), y: Math.round(u.y), type: u.type?.name || '', mine: !!u.mineTile } : { exists: true };
    }
  } catch (e) { res.playerErr = String(e); }
  return JSON.stringify(res);
})()
