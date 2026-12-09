(() => {
  const g = window.__game;
  const dlg = g.UI.campaign;
  const out = [];
  const seen = new Set();
  const stageOf = (el) => { const p = { x: el.width / 2, y: el.height / 2 }; el.localToStageCoordinates(p); return { x: Math.round(p.x), y: Math.round(p.y) }; };
  const walk = (el, depth) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    const txt = (typeof el.getText === 'function' && el.getText()) ? String(el.getText()).slice(0, 16) : null;
    if (txt) {
      out.push({
        t: txt, cls: el.constructor.name, local: { x: Math.round(el.x), y: Math.round(el.y), w: Math.round(el.width), h: Math.round(el.height) },
        sc: { x: el.scaleX, y: el.scaleY }, org: { x: el.originX, y: el.originY },
        tr: el.translation ? { x: Math.round(el.translation.x), y: Math.round(el.translation.y) } : null,
        stage: stageOf(el),
      });
    }
    for (const k of (el.children || [])) walk(k, depth + 1);
  };
  walk(dlg, 0);
  const dg = { x: dlg.x, y: dlg.y, w: dlg.width, h: dlg.height, sc: { x: dlg.scaleX, y: dlg.scaleY }, org: { x: dlg.originX, y: dlg.originY } };
  return JSON.stringify({ planet: dlg.planet ? dlg.planet.name : null, dialog: dg, items: out });
})()
