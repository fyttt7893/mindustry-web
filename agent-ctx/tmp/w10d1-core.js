(() => {
  const g = __game;
  const w = g.world;
  const res = {};
  // camera
  const c = g.renderer.camera;
  res.cam = { x: c.position.x, y: c.position.y, w: c.width, h: c.height, zoom: c.zoom };
  // player via control
  try {
    const ctl = g.control;
    res.ctlKeys = Object.keys(ctl).slice(0, 25);
    const inp = ctl.input;
    if (inp) {
      res.inputKeys = Object.keys(inp).slice(0, 40);
      const pl = inp.player;
      if (pl) {
        res.playerObj = Object.keys(pl).slice(0, 20);
        const u = typeof pl.unit === 'function' ? pl.unit() : pl.unit;
        res.unit = u ? { x: u.x, y: u.y, type: u.type?.name, mineTile: u.mineTile ? { x: u.mineTile.x, y: u.mineTile.y } : null, mine: !!u.mineTile } : null;
      }
    }
  } catch (e) { res.ctlErr = String(e); }
  // scan around player core (275,107) for walls / ores / buildings
  const near = [];
  for (let y = 87; y < 128; y++) {
    for (let x = 255; x < 300; x++) {
      const t = w.tiles.get(x, y);
      if (!t) continue;
      const bn = t.block?.name || '';
      const on = t.overlay?.name || '';
      if ((bn && /wall|ore|processor|source/i.test(bn)) || (on && on.startsWith('ore-'))) {
        near.push({ x, y, b: bn, o: on, build: !!t.build });
      }
    }
  }
  res.near = near.slice(0, 60);
  res.nearCount = near.length;
  // core items
  try {
    const t = w.tiles.get(276, 107);
    const b = t?.build;
    if (b) {
      res.coreBuildKeys = Object.keys(b).slice(0, 40);
      const items = b.items;
      if (items) {
        res.coreItems = {};
        const ks = Object.keys(items);
        for (const k of ks) { const v = items[k]; if (typeof v === 'number' && v > 0) res.coreItems[k] = v; }
      }
    }
  } catch (e) { res.coreErr = String(e); }
  return JSON.stringify(res);
})()
