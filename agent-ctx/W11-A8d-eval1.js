(() => {
  const g = window.__game;
  if (!g || !g.scene || !g.UI) return JSON.stringify({ boot: false });
  const c = document.querySelector('canvas');
  const r = c ? c.getBoundingClientRect() : null;
  const dlg = g.UI.campaign;
  dlg.show();
  const out = [];
  const seen = new Set();
  const walk = (el) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    try {
      if (typeof el.getText === 'function' && el.getText()) {
        const p = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
        el.localToStageCoordinates(p);
        out.push({ t: String(el.getText()).slice(0, 28), x: Math.round(p.x), y: Math.round(p.y), w: Math.round(el.width), h: Math.round(el.height) });
      }
    } catch (e) { out.push({ t: 'ERR:' + e.message }); }
    for (const k of (el.children || [])) walk(k);
  };
  walk(dlg);
  return JSON.stringify({
    boot: true,
    canvas: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
    core: { w: g.Core.graphics.width, h: g.Core.graphics.height },
    planet: dlg.planet ? dlg.planet.name : null,
    texts: out,
  });
})()
