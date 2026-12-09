(() => {
  const g = window.__game; if (!g) return 'NO-GAME';
  const out = []; const seen = new Set();
  const walk = (el) => {
    if (!el || seen.has(el) || out.length > 400) return; seen.add(el);
    try {
      const vis = el.isVisible ? el.isVisible() : true;
      const txt = (typeof el.getText === 'function' && el.getText()) ? String(el.getText()).slice(0, 40) : null;
      const cls = el.constructor ? el.constructor.name : '?';
      const isBtn = /Button/.test(cls);
      if (vis && (txt || isBtn)) {
        const p = { x: el.width / 2, y: el.height / 2 };
        el.localToStageCoordinates(p);
        if (p.x > 0 && p.y > 0) {
          out.push({ t: txt || '', n: el.name ? String(el.name) : '', cls, x: Math.round(p.x), y: Math.round(p.y), w: Math.round(el.width), h: Math.round(el.height) });
        }
      }
    } catch (e) { /* skip element */ }
    for (const c of (el.children || [])) walk(c);
  };
  walk(g.scene.root);
  return JSON.stringify(out);
})()
