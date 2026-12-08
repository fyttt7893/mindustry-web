(g => {
  const out = []; const seen = new Set();
  const walk = (el) => {
    if (!el || seen.has(el) || out.length >= 60) return; seen.add(el);
    const nm = typeof el.name === 'string' ? el.name : null;
    let txt = null;
    try { txt = (typeof el.getText === 'function' && el.getText()) ? String(el.getText()).slice(0, 22) : null; } catch (e) { txt = null; }
    if (nm || txt) {
      const vis = el.isVisible ? el.isVisible() : true;
      if (vis) {
        const p = { x: el.width / 2, y: el.height / 2 };
        el.localToStageCoordinates(p);
        out.push((nm ? 'N:' + nm : 'T:' + txt) + '@' + Math.round(p.x) + ',' + Math.round(p.y));
      }
    }
    for (const c of (el.children || [])) walk(c);
  };
  walk(g.scene.root);
  return out.join('\n');
})(window.__game)
