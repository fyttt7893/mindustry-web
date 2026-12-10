(() => {
  const g = window.__game; if (!g) return 'NO-GAME';
  const out = []; const seen = new Set();
  const walk = (el) => {
    if (!el || seen.has(el) || out.length > 250) return; seen.add(el);
    const vis = el.isVisible ? el.isVisible() : true;
    const txt = (typeof el.getText === 'function' && el.getText()) ? String(el.getText()).slice(0,24) : null;
    if (txt && vis) {
      const p = { x: el.width/2, y: el.height/2 }; el.localToStageCoordinates(p);
      out.push({ t: txt, cls: el.constructor.name, x: Math.round(p.x), y: Math.round(p.y), w: Math.round(el.width), h: Math.round(el.height) });
    }
    for (const c of (el.children||[])) walk(c);
  };
  walk(g.scene.root);
  return JSON.stringify(out);
})()
